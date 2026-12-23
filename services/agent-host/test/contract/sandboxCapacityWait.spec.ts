// A sandbox Pending for cluster capacity (Unschedulable) waits; it is not a wedged run (#1653).

import { describe, it, expect } from "vitest";

import { createSessionBridge, type AguiEvent } from "../../src/bridge.js";
import type { AcpClient } from "../../src/acp/client.js";
import { createFakeAcpAgent } from "../fakes/fakeAcpAgent.js";
import { createFakeSandboxApi } from "../fakes/fakeSandboxApi.js";
import { createSandboxExecBackend } from "../../src/exec/sandboxExec.js";
import { acpClientFromTransport } from "../fakes/acpClientFromTransport.js";

const CONFIG = {
  cwd: "/workspace",
  skillsDir: "/skills",
  agent: { command: "fake", args: [], env: {} },
  sandbox: { name: "s", namespace: "ns" },
};

const UNSCHEDULABLE =
  "pod Pending (Unschedulable); FailedScheduling: 0/3 nodes are available: 3 Insufficient cpu.";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A cluster with no room for the pod until free() is called. */
function fullCluster() {
  let free = false;
  let probes = 0;
  return {
    free: () => void (free = true),
    probes: () => probes,
    // Polled the way agent-host polls the pod: Unschedulable until a node frees up.
    sandboxCapacity: async () => {
      probes++;
      return free ? undefined : UNSCHEDULABLE;
    },
    isFree: () => free,
  };
}

function setup(opts: {
  loadHistory?: () => Promise<[]>;
  clientFails?: () => boolean;
  deathRetryMax?: number;
  cluster: ReturnType<typeof fullCluster>;
}) {
  const agent = createFakeAcpAgent();
  agent.setScript([
    { emit: { sessionUpdate: "agent_message_chunk" as const, content: { type: "text" as const, text: "done" } } },
    { finish: { stopReason: "end_turn" } },
  ]);
  const exec = createSandboxExecBackend(createFakeSandboxApi());
  let clients = 0;
  const bridge = createSessionBridge({
    config: CONFIG,
    exec,
    acpClient: async (): Promise<AcpClient> => {
      clients++;
      if (opts.clientFails?.()) throw new Error(`no ready pod for sandbox ns/s: ${UNSCHEDULABLE}`);
      return acpClientFromTransport(agent.transport, exec);
    },
    setupTimeoutMs: 30,
    firstActivityTimeoutMs: 1_000,
    deathRetryMax: opts.deathRetryMax ?? 2,
    deathRetryBaseMs: 5,
    capacityPollMs: 20,
    sandboxCapacity: opts.cluster.sandboxCapacity,
    loadHistory: opts.loadHistory,
  });
  const events: AguiEvent[] = [];
  bridge.onEvent((e) => events.push(e));
  return { agent, bridge, events, clients: () => clients };
}

const code = (e: AguiEvent) => (e as { code?: string }).code;

describe("a run whose sandbox pod is Unschedulable", () => {
  it("waits for capacity past the setup deadline, then runs once, without spending retries", async () => {
    const cluster = fullCluster();
    // Setup can't finish while the pod has no node.
    const loadHistory = async (): Promise<[]> => {
      while (!cluster.isFree()) await sleep(5);
      return [];
    };
    const { agent, bridge, events, clients } = setup({ loadHistory, cluster });
    await bridge.start();
    const done = bridge.prompt({ threadId: "t1", text: "hello" });
    // Many setup deadlines pass while the cluster is full.
    await sleep(250);
    expect(bridge.queueState().waitingForCapacity).toContain("Insufficient cpu");
    cluster.free();
    await done;

    expect(events.filter((e) => e.type === "RUN_ERROR")).toEqual([]);
    expect(events.filter((e) => e.type === "RUN_FINISHED")).toHaveLength(1);
    // Every RUN_RETRYING says it is waiting for capacity, not retrying a wedged run.
    const retrying = events.filter((e) => e.type === "RUN_RETRYING");
    expect(retrying.length).toBeGreaterThan(0);
    expect(retrying.every((e) => code(e) === "sandbox_capacity")).toBe(true);
    expect((retrying[0] as { reason?: string }).reason).toContain("Insufficient cpu");
    // The wait's end is announced before the turn, so the card stops saying "waiting".
    const ended = events.findIndex((e) => e.type === "CAPACITY_WAIT_ENDED");
    expect(ended).toBeGreaterThan(events.lastIndexOf(retrying[retrying.length - 1]));
    expect(ended).toBeLessThan(events.findIndex((e) => e.type === "RUN_FINISHED"));
    // The agent session was set up once, not re-initialized per deadline.
    expect(clients()).toBe(1);
    expect(agent.startedCount()).toBe(1);
    expect(bridge.queueState().waitingForCapacity).toBeUndefined();
    await bridge.stop();
  });

  it("does not count setup failures during the wait against the retry budget", async () => {
    const cluster = fullCluster();
    // Setup gives up on the pod (a pod-wait deadline) every time while the cluster is full.
    const { bridge, events } = setup({ clientFails: () => !cluster.isFree(), cluster, deathRetryMax: 1 });
    const done = bridge.prompt({ threadId: "t1", text: "hello" });
    await sleep(250);
    cluster.free();
    await done;

    expect(events.filter((e) => e.type === "RUN_FINISHED" && !(e as { cancelled?: boolean }).cancelled)).toHaveLength(1);
    expect(events.filter((e) => e.type === "RUN_RETRYING").every((e) => code(e) === "sandbox_capacity")).toBe(true);
    // A failure the wait explains says so rather than ending the turn.
    expect(events.at(-1)?.type).toBe("RUN_FINISHED");
    await bridge.stop();
  });

  it("gives up after an explicit cap, keeping the message for the next run", async () => {
    const cluster = fullCluster();
    const loadHistory = async (): Promise<[]> => {
      while (!cluster.isFree()) await sleep(5);
      return [];
    };
    const capped = createSessionBridge({
      config: CONFIG,
      exec: createSandboxExecBackend(createFakeSandboxApi()),
      acpClient: acpClientFromTransport(createFakeAcpAgent().transport, createSandboxExecBackend(createFakeSandboxApi())),
      setupTimeoutMs: 30,
      capacityPollMs: 20,
      capacityWaitMs: 120,
      sandboxCapacity: cluster.sandboxCapacity,
      loadHistory,
    });
    const seen: AguiEvent[] = [];
    capped.onEvent((e) => seen.push(e));
    await capped.start();
    void capped.prompt({ threadId: "t1", text: "hello" }).catch(() => undefined);
    await sleep(400);

    const err = seen.filter((e) => e.type === "RUN_ERROR").at(-1) as { code?: string; message?: string } | undefined;
    expect(err?.code).toBe("sandbox_capacity");
    expect(err?.message).toContain("Insufficient cpu");
    // Parked, it still reads as held for capacity, so the idle sweep frees the slot.
    expect(capped.queueState().waitingForCapacity).toContain("Insufficient cpu");
    // Still queued, not dropped: a suspend persists it for the next run.
    expect(capped.drainQueue().map((q) => q.text)).toEqual(["hello"]);
    await capped.stop();
  });

  it("a prompt after a give-up starts a fresh wait and runs both messages", async () => {
    const cluster = fullCluster();
    const loadHistory = async (): Promise<[]> => {
      while (!cluster.isFree()) await sleep(5);
      return [];
    };
    const agent = createFakeAcpAgent();
    agent.setScript([]);
    const exec = createSandboxExecBackend(createFakeSandboxApi());
    const capped = createSessionBridge({
      config: CONFIG,
      exec,
      acpClient: acpClientFromTransport(agent.transport, exec),
      setupTimeoutMs: 30,
      capacityPollMs: 20,
      capacityWaitMs: 120,
      sandboxCapacity: cluster.sandboxCapacity,
      loadHistory,
    });
    const seen: AguiEvent[] = [];
    capped.onEvent((e) => seen.push(e));
    await capped.start();
    const first = capped.prompt({ threadId: "t1", text: "hello" });
    await sleep(300); // parked
    const errors = seen.filter((e) => e.type === "RUN_ERROR").length;
    const second = capped.prompt({ threadId: "t1", text: "again" });
    // Under the cap again, not given up at once on the old wait's clock.
    await sleep(60);
    expect(seen.filter((e) => e.type === "RUN_ERROR")).toHaveLength(errors);
    cluster.free();
    await Promise.all([first, second]);
    expect(seen.filter((e) => e.type === "RUN_FINISHED").length).toBeGreaterThan(0);
    await capped.stop();
  });
});
