/** A notification pre-empts the turn in progress only when its subscription asks (#888). */

import { describe, expect, it } from "vitest";

import { createSessionBridge, type AguiEvent } from "../../src/bridge.js";
import type { AcpClient } from "../../src/acp/client.js";
import { createWorkspaceExecBackend } from "../../src/exec/workspaceExec.js";
import { createNotificationBus } from "../../src/notify/bus.js";
import { notificationPriority } from "../../src/notify/deliver.js";
import { createMemoryNotificationStore } from "../../src/notify/memoryStore.js";
import { acpClientFromTransport } from "../fakes/acpClientFromTransport.js";
import { createFakeAcpAgent } from "../fakes/fakeAcpAgent.js";
import { createFakeSandboxApi } from "../fakes/fakeSandboxApi.js";

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** A bridge mid-tool on a user's turn, and a bus that prompts it as agent-host does. */
async function midTurn(interrupt: boolean) {
  const agent = createFakeAcpAgent();
  agent.setScript([
    { emit: { sessionUpdate: "tool_call", toolCallId: "tc1", title: "run: git push" } as never },
    { finish: { stopReason: "end_turn" } },
  ]);
  agent.gate();
  const exec = createWorkspaceExecBackend(createFakeSandboxApi());
  const inner = acpClientFromTransport(agent.transport, exec);
  const sent: string[] = [];
  const seen = { cancels: 0 };
  const client: AcpClient = {
    ...inner,
    prompt: (p) => (sent.push(p.prompt.map((b) => (b.type === "text" ? b.text : "")).join("\n")), inner.prompt(p)),
    cancel: (id) => (seen.cancels++, inner.cancel(id)),
  };
  const bridge = createSessionBridge({
    config: { cwd: "/workspace", skillsDir: "/skills", agent: { command: "fake", args: [], env: {} }, sandbox: { name: "s", namespace: "ns" } },
    exec,
    acpClient: client,
  });
  const events: AguiEvent[] = [];
  bridge.onEvent((e) => events.push(e));
  await bridge.start();

  const store = createMemoryNotificationStore();
  const bus = createNotificationBus({
    store,
    deliverTurn: async (_id, text, source, _ids, preempt) => {
      const [priority, policy] = notificationPriority(preempt);
      void bridge.prompt({ threadId: "t1", text, source }, priority ? { priority, interrupt: policy } : undefined);
      return true;
    },
    ownedConversations: () => ["c1"],
  });
  const jobs = ["j1", "j2"];
  for (const job of jobs) {
    await store.upsertSubscription(
      { conversationId: "c1", topic: "job.exited", resource: `job:${job}`, kind: "linked", filter: {}, delivery: "wake", interrupt, once: true, createdBy: "implicit" },
      Date.now(),
    );
  }

  void bridge.prompt({ threadId: "t1", text: "Push the branch and open the PR." });
  await tick();
  for (const job of jobs) {
    await bus.publish({ topic: "job.exited", source: "background job", resource: `job:${job}`, conversationId: "c1", title: `Job ${job} finished`, body: "exit 0", data: {} });
    await bus.pump();
  }
  const finishTool = async () => {
    agent.emit({ sessionUpdate: "tool_call_update", toolCallId: "tc1", status: "completed", content: "pushed" } as never);
    await tick();
    await tick();
  };
  const finishes = () => (events.filter((e) => e.type === "RUN_FINISHED") as Array<{ cancelled?: boolean }>).map((f) => f.cancelled === true);
  return { agent, bridge, sent, seen, finishTool, finishes };
}

describe("notification delivery", () => {
  it("waits for the running turn by default, and batches a burst into one turn", async () => {
    const { agent, bridge, sent, seen, finishTool, finishes } = await midTurn(false);
    await finishTool();

    // The user's turn is still running: no cancel at the tool boundary, no yield.
    expect(seen.cancels).toBe(0);
    expect(bridge.shouldYieldToQueue()).toBe(false);
    expect(finishes()).toEqual([]);

    agent.setScript([{ finish: { stopReason: "end_turn" } }]);
    agent.releaseGate();
    await tick(30);

    expect(finishes()).toEqual([false, false]);
    expect(seen.cancels).toBe(0);
    // Both notices arrive after it, in one turn.
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain("Job j1 finished");
    expect(sent[1]).toContain("Job j2 finished");
  });

  it("pre-empts for a subscription with interrupt set, but only once the tool call in flight has finished", async () => {
    const { seen, finishTool } = await midTurn(true);

    expect(seen.cancels).toBe(0);
    await finishTool();
    expect(seen.cancels).toBe(1);
  });
});
