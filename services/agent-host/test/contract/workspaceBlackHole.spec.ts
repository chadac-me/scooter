/**
 * A turn never waits on the workspace. The workspace here is a black hole: every exec,
 * pod read and watch hangs forever. The turn-path modules are wired as index.ts wires
 * them, and every turn must still reach the agent.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { createSessionBridge } from "../../src/bridge.js";
import type { AcpProvider } from "../../src/acp/provider.js";
import {
  createMcpServerRegistry,
  offeredMcpServers,
  MCP_MANIFEST_PATH,
  type ExecLike,
  type OfferedMcpServer,
} from "../../src/agent/mcpServerRegistry.js";
import { createWorkspaceMcpProxy } from "../../src/agent/workspaceMcpProxy.js";
import { createSkillProviderRegistry, type ProviderExec } from "../../src/agent/skillProviders.js";
import { createWorkspaceAvailability, type PodWatchHandlers } from "../../src/agent/workspaceAvailability.js";
import { createWorkspaceExecBackend, type SandboxApiClient } from "../../src/exec/workspaceExec.js";
import { gateOnProvisioning } from "../../src/exec/provisionGate.js";
import { createFakeAcpAgent } from "../fakes/fakeAcpAgent.js";
import { acpClientFromTransport } from "../fakes/acpClientFromTransport.js";

const REF = { name: "sb", namespace: "ns" };
const CONV = "conv-1";
const TURN_MS = 3_000;

/** Never settles. */
const never = <T>(): Promise<T> => new Promise<T>(() => {});

/** A pod API where every call hangs. */
const blackHoleApi: SandboxApiClient = {
  mode: "k8s-exec",
  execute: () => never(),
  download: () => never(),
  upload: () => never(),
  uploadBinary: () => never(),
};

/** The pod once it answers: one declared, running server. */
const answeringPod: ExecLike & ProviderExec = {
  execute: async (req: { command: string; args?: string[] }) =>
    req.command === "systemctl"
      ? { stdout: "active\n", stderr: "", exitCode: 0 }
      : { stdout: JSON.stringify({ skills: [] }), stderr: "", exitCode: 0 },
  download: async (path: string) => {
    if (path !== MCP_MANIFEST_PATH) throw new Error(`download ${path}: No such file or directory`);
    return JSON.stringify({
      servers: [{ name: "alpha", displayName: "Alpha", description: "", port: 9700, path: "/mcp", unit: "mcp-alpha", autoStart: true }],
    });
  },
};

const platform: OfferedMcpServer = { type: "http", name: "scooter-env", url: "http://127.0.0.1:1/mcp", headers: [] };

const servers: Server[] = [];
const stops: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))));
});

type Event = { kind: "new"; servers: string[] } | { kind: "prompt-start" } | { kind: "prompt-end" };

/** A provider whose fake agent records each session's servers and each turn. */
function recordingProvider(kind: "goose" | "claude", events: Event[], exec: ReturnType<typeof createWorkspaceExecBackend>): AcpProvider {
  return {
    id: kind,
    kind,
    hotMcp: kind === "claude",
    priority: 0,
    eligible: () => true,
    createClient: () => {
      const agent = createFakeAcpAgent();
      agent.setScript([
        { emit: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ok" } } },
        { finish: { stopReason: "end_turn" } },
      ]);
      const client = acpClientFromTransport(agent.transport, exec);
      return new Proxy(client, {
        get(target, prop, recv) {
          const fn = Reflect.get(target, prop, recv) as unknown;
          if (prop === "newSession") {
            return (params: { mcpServers?: OfferedMcpServer[] }) => {
              events.push({ kind: "new", servers: (params.mcpServers ?? []).map((s) => s.name) });
              return (fn as (p: unknown) => Promise<unknown>).call(target, params);
            };
          }
          if (prop === "prompt") {
            return async (params: unknown) => {
              events.push({ kind: "prompt-start" });
              try {
                return await (fn as (p: unknown) => Promise<unknown>).call(target, params);
              } finally {
                events.push({ kind: "prompt-end" });
              }
            };
          }
          return fn;
        },
      });
    },
  };
}

/** agent-host's turn path, wired as index.ts does, over a workspace that never answers. */
async function blackHole(kind: "goose" | "claude", opts: { hungCreate?: boolean } = {}) {
  let on: PodWatchHandlers | undefined;
  const availability = createWorkspaceAvailability({
    watch: { start: (h) => (on = h), stop: () => {} },
    probe: () => never(),
  });
  availability.start();
  stops.push(() => availability.stop());

  let pod: Promise<ExecLike & ProviderExec> = never();
  const registry = createMcpServerRegistry({ workspaceFor: () => REF, connect: () => pod });
  const skills = createSkillProviderRegistry({
    providers: [{ id: "p", command: "provide", timeoutSec: 30, waitSec: 30, description: "" }],
    workspaceFor: () => REF,
    connect: () => pod,
    ready: (ref) => availability.state(ref) === "ready",
  });
  const proxy = createWorkspaceMcpProxy({
    baseUrl: "http://127.0.0.1:1",
    resolveConversation: (req) => (req.headers.authorization === "Bearer good" ? CONV : undefined),
    serverFor: (id, name) => {
      const known = registry.known(id);
      return known && (known.find((d) => d.name === name) ?? null);
    },
    podIPFor: () => availability.podTarget(REF)?.podIP,
    failed: () => availability.failed(REF),
  });
  const front = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => void proxy.handle(req, res, raw ? JSON.parse(raw) : undefined, "alpha"));
  });
  servers.push(front);
  await new Promise<void>((r) => front.listen(0, "127.0.0.1", r));
  const frontUrl = `http://127.0.0.1:${(front.address() as AddressInfo).port}/workspace-mcp/alpha`;

  const events: Event[] = [];
  // makeBridge gates exec, not the turn, on a create that may never land.
  const exec = createWorkspaceExecBackend(opts.hungCreate ? gateOnProvisioning(blackHoleApi, never) : blackHoleApi);
  const bridge = createSessionBridge({
    conversationId: CONV,
    config: {
      cwd: "/workspace",
      skillsDir: "/skills",
      agent: { command: "fake", args: [], env: {} },
      mcpServers: [platform],
    },
    exec,
    acpProviders: [recordingProvider(kind, events, exec)],
    workspaceUp: () => availability.state(REF) === "ready",
    resolveMcpServers: async (conv) => [
      platform,
      ...offeredMcpServers(await registry.running(conv), (d) => proxy.urlFor(d.name)),
    ],
    personalSkills: async () => {
      await skills.skills(CONV);
      return [];
    },
  });
  stops.push(() => bridge.stop());

  /** Sends a turn and returns ms until the agent got its prompt. */
  const turn = async (text: string): Promise<number> => {
    const before = events.filter((e) => e.kind === "prompt-start").length;
    const t0 = Date.now();
    const done = bridge.prompt({ threadId: "t1", text });
    while (events.filter((e) => e.kind === "prompt-start").length === before) {
      if (Date.now() - t0 > TURN_MS) throw new Error(`turn "${text}" never reached the agent`);
      await new Promise((r) => setTimeout(r, 10));
    }
    const ms = Date.now() - t0;
    await done;
    return ms;
  };

  const unblock = () => {
    pod = Promise.resolve(answeringPod);
    on?.synced([{ workspace: REF.name, name: "sb-0", podIP: "127.0.0.1", ready: true }]);
  };

  const block = () => {
    pod = never();
    on?.error(new Error("watch stalled"));
  };

  return { turn, events, frontUrl, unblock, block };
}

describe.each(["goose", "claude"] as const)("a turn never waits on a black-hole workspace (%s)", (kind) => {
  it("reaches the agent on the first and second turn, and the proxy answers 503 at once", async () => {
    const h = await blackHole(kind);

    expect(await h.turn("one")).toBeLessThan(TURN_MS);
    // A second turn has caches to consult, so it can wait where the first didn't.
    expect(await h.turn("two")).toBeLessThan(TURN_MS);

    const t0 = Date.now();
    const res = await fetch(h.frontUrl, {
      method: "POST",
      headers: { authorization: "Bearer good", "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    });
    expect(res.status).toBe(503);
    expect(Date.now() - t0).toBeLessThan(100);

    const offered = h.events.flatMap((e) => (e.kind === "new" ? e.servers : []));
    expect(offered.filter((n) => n.startsWith("workspace-")), "no workspace server was ever known").toEqual([]);
  });

  it("reaches the agent while the workspace's create never lands", async () => {
    const h = await blackHole(kind, { hungCreate: true });
    expect(await h.turn("one")).toBeLessThan(TURN_MS);
    expect(await h.turn("two")).toBeLessThan(TURN_MS);
  });

  it("keeps reaching the agent, on the same session, once a workspace it knew goes dark", async () => {
    const h = await blackHole(kind);
    h.unblock();
    await h.turn("one");
    await h.turn("two");
    const sessions = () => h.events.filter((e) => e.kind === "new").length;
    const before = sessions();

    h.block();
    expect(await h.turn("three")).toBeLessThan(TURN_MS);
    expect(await h.turn("four")).toBeLessThan(TURN_MS);
    expect(sessions(), "its workspace tools fail fast on the 503, so nothing is rebuilt").toBe(before);
  });

  it("gets the workspace's servers before the next turn once it answers, never mid-turn", async () => {
    const h = await blackHole(kind);
    await h.turn("one");

    h.unblock();
    await h.turn("two");
    // The registry's refresh lands in the background; the turn after sees it.
    await h.turn("three");

    const sessions = h.events.filter((e): e is Extract<Event, { kind: "new" }> => e.kind === "new");
    expect(sessions.at(-1)?.servers).toEqual(["scooter-env", "workspace-alpha"]);
    let inTurn = false;
    for (const e of h.events) {
      if (e.kind === "prompt-start") inTurn = true;
      if (e.kind === "prompt-end") inTurn = false;
      expect(e.kind === "new" && inTurn, "a session is never rebuilt during a turn").toBe(false);
    }
  });
});
