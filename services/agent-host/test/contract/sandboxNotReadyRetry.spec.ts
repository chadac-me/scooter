// A never-ready sandbox fails a run once, without retries.

import { describe, it, expect } from "vitest";

import { createSessionBridge, type AguiEvent } from "../../src/bridge.js";
import { createSandboxExecBackend } from "../../src/exec/sandboxExec.js";
import { createFakeAcpAgent } from "../fakes/fakeAcpAgent.js";
import { createFakeSandboxApi } from "../fakes/fakeSandboxApi.js";
import { acpClientFromTransport } from "../fakes/acpClientFromTransport.js";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A bridge whose every run is dead on arrival. */
async function wedgedRun(sandboxNotReady?: () => string | undefined) {
  const agent = createFakeAcpAgent();
  agent.setScript([]);
  agent.gate();
  const exec = createSandboxExecBackend(createFakeSandboxApi());
  const bridge = createSessionBridge({
    config: { cwd: "/workspace", skillsDir: "/skills", agent: { command: "fake", args: [], env: {} }, sandbox: { name: "s", namespace: "ns" } },
    exec,
    acpClient: acpClientFromTransport(agent.transport, exec),
    firstActivityTimeoutMs: 20,
    deathRetryMax: 2,
    deathRetryBaseMs: 5,
    sandboxNotReady,
  });
  const events: AguiEvent[] = [];
  bridge.onEvent((e) => events.push(e));
  await bridge.start();
  void bridge.prompt({ threadId: "t1", text: "hello" });
  await tick(200);
  await bridge.stop();
  return events;
}

describe("a run on a never-ready sandbox", () => {
  it("is not retried, and says the sandbox is not ready and why", async () => {
    const events = await wedgedRun(() => "pod Pending (ContainerCreating); FailedAttachVolume x3: attach timed out");

    expect(events.filter((e) => e.type === "RUN_STARTED")).toHaveLength(1);
    expect(events.filter((e) => e.type === "RUN_RETRYING")).toHaveLength(0);
    const last = events.filter((e) => e.type === "RUN_ERROR").at(-1) as { code?: string; message?: string };
    expect(last.code).toBe("sandbox_not_ready");
    expect(last.message).toContain("FailedAttachVolume x3: attach timed out");
  });

  it("is still retried while the sandbox's pod wait hasn't failed", async () => {
    const events = await wedgedRun(() => undefined);

    expect(events.filter((e) => e.type === "RUN_RETRYING")).toHaveLength(2);
    expect(events.some((e) => (e as { code?: string }).code === "sandbox_not_ready")).toBe(false);
  });
});

/** A bridge whose first setup outlasts its deadline on a not-ready sandbox, then works. */
async function heldRun(waitForSandbox: (signal: AbortSignal) => Promise<boolean>) {
  const agent = createFakeAcpAgent();
  agent.setScript([
    { emit: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "done" } } },
    { finish: { stopReason: "end_turn" } },
  ]);
  const exec = createSandboxExecBackend(createFakeSandboxApi());
  let loads = 0;
  const bridge = createSessionBridge({
    config: { cwd: "/workspace", skillsDir: "/skills", agent: { command: "fake", args: [], env: {} }, sandbox: { name: "s", namespace: "ns" } },
    exec,
    acpClient: acpClientFromTransport(agent.transport, exec),
    setupTimeoutMs: 20,
    deathRetryMax: 2,
    deathRetryBaseMs: 5,
    sandboxNotReady: () => "pod Pending (ContainerCreating); FailedAttachVolume x3",
    waitForSandbox,
    loadHistory: async () => (loads++ === 0 && (await tick(100)), []),
  });
  const events: AguiEvent[] = [];
  bridge.onEvent((e) => events.push(e));
  await bridge.start();
  void bridge.prompt({ threadId: "t1", text: "hello" });
  return { agent, bridge, events };
}

describe("a run held for a not-ready sandbox (#1506)", () => {
  it("runs once the sandbox is up, and counts as running meanwhile", async () => {
    let ready!: (ok: boolean) => void;
    const { agent, bridge, events } = await heldRun(() => new Promise((r) => (ready = r)));
    await tick(160);
    const held = events.filter((e) => e.type === "RUN_ERROR").at(-1) as { code?: string; message?: string };
    expect(held.code).toBe("sandbox_not_ready");
    expect(held.message).toMatch(/FailedAttachVolume x3\. Your message is kept/);
    expect(events.filter((e) => e.type === "RUN_RETRYING")).toHaveLength(0);
    expect(bridge.queueState().running, "a held run must not be idle-suspended").toBe(true);
    expect(agent.startedCount()).toBe(0);

    ready(true);
    await tick(100);
    expect(agent.startedCount()).toBe(1);
    expect(events.filter((e) => e.type === "RUN_FINISHED")).toHaveLength(1);
    expect(bridge.queueState().running).toBe(false);
    await bridge.stop();
  });

  it("is dropped by Stop", async () => {
    const { agent, bridge, events } = await heldRun(
      (signal) => new Promise((r) => signal.addEventListener("abort", () => r(false))),
    );
    await tick(160);
    await bridge.cancel(undefined, true);
    await tick(50);
    expect(agent.startedCount()).toBe(0);
    expect(bridge.queueState().running).toBe(false);
    expect(events.filter((e) => e.type === "RUN_ERROR")).toHaveLength(2);
    await bridge.stop();
  });

  it("says to send it again once the hold gives up", async () => {
    const { agent, bridge, events } = await heldRun(async () => false);
    await tick(160);
    expect(agent.startedCount()).toBe(0);
    const last = events.filter((e) => e.type === "RUN_ERROR").at(-1) as { message?: string };
    expect(last.message).toMatch(/send the message again once the sandbox is up/);
    await bridge.stop();
  });
});
