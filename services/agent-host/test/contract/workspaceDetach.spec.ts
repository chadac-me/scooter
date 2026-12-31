/** A conversation outlives a workspace it loses: it detaches, then reattaches on the next revive. */

import { describe, it, expect, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createSessionManager, type WorkspaceProvisioner, type SandboxRef } from "../../src/session/manager.js";
import { createFileConversationStore } from "../../src/session/fileStore.js";
import type { AguiEvent } from "../../src/bridge.js";

const fakeBridge = (prompts: string[]) => ({
  async start() {},
  async stop() {},
  async prompt(input: { text: string }) {
    prompts.push(input.text);
  },
  answerPermission: () => true,
  onEvent(_cb: (e: AguiEvent) => void) {},
  onPersist(_cb: (e: AguiEvent) => void) {
    return () => {};
  },
  onTitle() {},
  queueState: () => ({ running: false, currentRunMs: 0, queued: 0, maxQueuedPriority: 0 }),
});

function harness(root: string) {
  const prompts: string[] = [];
  const provisioner: WorkspaceProvisioner = {
    create: vi.fn(async (id: string) => ({ name: `conv-${id}`, namespace: "ns" })),
    suspend: vi.fn(async () => {}),
    resume: vi.fn(async (ref: SandboxRef) => ref),
    destroy: vi.fn(async () => {}),
  };
  const sessions = createSessionManager({
    provisioner,
    store: createFileConversationStore(root) as never,
    bridgeFactory: () => fakeBridge(prompts) as never,
  });
  return { provisioner, sessions, prompts };
}

describe("a lost workspace detaches from its conversation", () => {
  it("keeps the conversation, then attaches a new workspace on the next prompt", async () => {
    const root = mkdtempSync(join(tmpdir(), "detach-"));
    try {
      const { provisioner, sessions, prompts } = harness(root);
      const conv = await sessions.start("thread-detach");
      await sessions.prompt(conv.id, "one");
      await sessions.suspend(conv.id);

      // The Sandbox was deleted while suspended.
      vi.mocked(provisioner.resume).mockRejectedValueOnce(Object.assign(new Error("workspace not found"), { code: 404 }));
      await expect(sessions.revive(conv.id)).rejects.toThrow("workspace not found");
      expect(sessions.get(conv.id)?.workspace).toBeUndefined();
      expect(sessions.get(conv.id)?.status).not.toBe("ended");

      await sessions.prompt(conv.id, "two");
      expect(provisioner.create).toHaveBeenCalledTimes(2);
      expect(sessions.get(conv.id)?.workspace).toEqual({ name: conv.workspaceName, namespace: "ns" });
      // The fake never finishes a run, so revive requeues "one"; nothing is lost.
      expect(prompts).toContain("one");
      expect(prompts.at(-1)).toBe("two");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("detaches a workspace whose create failed, so the next prompt creates it again", async () => {
    const root = mkdtempSync(join(tmpdir(), "detach-create-"));
    try {
      const { provisioner, sessions, prompts } = harness(root);
      vi.mocked(provisioner.create).mockRejectedValueOnce(new Error("k8s stalled"));
      const conv = await sessions.start("thread-create-fails").catch(() => undefined);
      const id = conv?.id ?? ("thread-create-fails" as never);
      expect(sessions.get(id)?.workspace).toBeUndefined();

      await sessions.prompt(id, "hello");
      expect(sessions.get(id)?.workspace).toMatchObject({ namespace: "ns" });
      expect(prompts).toEqual(["hello"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("shares one workspace across a tree and reclaims it once, after the last holder ends", async () => {
    const root = mkdtempSync(join(tmpdir(), "detach-shared-"));
    try {
      const { provisioner, sessions } = harness(root);
      const parent = await sessions.start("thread-shared");
      const child = await sessions.spawnChild(parent.id, "thread-shared-child" as never, { prompt: "look" });
      expect(sessions.get(child.id)?.workspace).toEqual(sessions.get(parent.id)?.workspace);

      await sessions.end(child.id);
      expect(provisioner.destroy, "a subagent never reclaims its root's workspace").not.toHaveBeenCalled();
      expect(sessions.get(parent.id)?.workspace).toBeDefined();

      await sessions.end(parent.id);
      expect(provisioner.destroy).toHaveBeenCalledTimes(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("refuses a subagent spawned while its root is ending, so the reclaim orphans nothing", async () => {
    const root = mkdtempSync(join(tmpdir(), "detach-spawn-"));
    try {
      const { provisioner, sessions } = harness(root);
      const parent = await sessions.start("thread-ending");
      let release!: () => void;
      vi.mocked(provisioner.destroy).mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
      const ending = sessions.end(parent.id);
      await vi.waitFor(() => expect(provisioner.destroy).toHaveBeenCalled());
      await expect(sessions.spawnChild(parent.id, "thread-late-child" as never, { prompt: "x" })).rejects.toThrow("was ended");
      release();
      await ending;
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
