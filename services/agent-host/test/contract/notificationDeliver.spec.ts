/** A notification must not pre-empt the turn in progress (#888). */

import { describe, expect, it } from "vitest";

import { createSessionBridge, type AguiEvent } from "../../src/bridge.js";
import type { AcpClient } from "../../src/acp/client.js";
import { createSandboxExecBackend } from "../../src/exec/sandboxExec.js";
import { createNotificationBus } from "../../src/notify/bus.js";
import { notificationTurn } from "../../src/notify/deliver.js";
import { createMemoryNotificationStore } from "../../src/notify/memoryStore.js";
import { acpClientFromTransport } from "../fakes/acpClientFromTransport.js";
import { createFakeAcpAgent } from "../fakes/fakeAcpAgent.js";
import { createFakeSandboxApi } from "../fakes/fakeSandboxApi.js";

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe("notification delivery", () => {
  it("waits for the running turn instead of cancelling it, and batches a burst into one turn", async () => {
    const agent = createFakeAcpAgent();
    agent.setScript([
      { emit: { sessionUpdate: "tool_call", toolCallId: "tc1", title: "run: git push" } as never },
      { finish: { stopReason: "end_turn" } },
    ]);
    agent.gate();
    const exec = createSandboxExecBackend(createFakeSandboxApi());
    const inner = acpClientFromTransport(agent.transport, exec);
    const sent: string[] = [];
    let cancels = 0;
    const client: AcpClient = {
      ...inner,
      prompt: (p) => (sent.push(p.prompt.map((b) => (b.type === "text" ? b.text : "")).join("\n")), inner.prompt(p)),
      cancel: (id) => (cancels++, inner.cancel(id)),
    };
    const bridge = createSessionBridge({
      config: { cwd: "/workspace", skillsDir: "/skills", agent: { command: "fake", args: [], env: {} }, sandbox: { name: "s", namespace: "ns" } },
      exec,
      acpClient: client,
    });
    const events: AguiEvent[] = [];
    bridge.onEvent((e) => events.push(e));
    await bridge.start();

    // The session manager's prompt(), reduced to what it passes the bridge.
    const sessions = {
      prompt: async (_id: string, text: string, _model?: string, priority?: number, interrupt?: undefined, _i?: undefined, _f?: undefined, source?: string) => {
        await bridge.prompt({ threadId: "t1", text, source }, priority ? { priority, interrupt } : undefined);
      },
    };
    const store = createMemoryNotificationStore();
    const bus = createNotificationBus({ store, deliverTurn: notificationTurn(sessions, () => {}), ownedConversations: () => ["c1"] });
    for (const job of ["j1", "j2"]) {
      await store.upsertSubscription(
        { conversationId: "c1", topic: "job.exited", resource: `job:${job}`, kind: "linked", filter: {}, delivery: "wake", once: true, createdBy: "implicit" },
        Date.now(),
      );
    }

    void bridge.prompt({ threadId: "t1", text: "Push the branch and open the PR." });
    await tick();
    for (const job of ["j1", "j2"]) {
      await bus.publish({ topic: "job.exited", source: "background job", resource: `job:${job}`, conversationId: "c1", title: `Job ${job} finished`, body: "exit 0", data: {} });
      await bus.pump();
    }
    agent.emit({ sessionUpdate: "tool_call_update", toolCallId: "tc1", status: "completed", content: "pushed" } as never);
    await tick();
    await tick();

    // The user's turn is still running: no cancel at the tool boundary, no yield.
    expect(cancels).toBe(0);
    expect(bridge.shouldYieldToQueue()).toBe(false);
    expect(events.some((e) => e.type === "RUN_FINISHED")).toBe(false);

    agent.setScript([{ finish: { stopReason: "end_turn" } }]);
    agent.releaseGate();
    await tick(30);

    const finishes = events.filter((e) => e.type === "RUN_FINISHED") as Array<{ cancelled?: boolean }>;
    expect(finishes.map((f) => f.cancelled === true)).toEqual([false, false]);
    expect(cancels).toBe(0);
    // Both notices arrive after it, in one turn.
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain("Job j1 finished");
    expect(sent[1]).toContain("Job j2 finished");
  });
});
