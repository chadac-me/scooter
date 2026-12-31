import { describe, it, expect, vi } from "vitest";

import { gateOnProvisioning, NoWorkspaceError } from "../../src/exec/provisionGate.js";
import type { SandboxApiClient } from "../../src/exec/workspaceExec.js";

const client = (): SandboxApiClient => ({
  mode: "direct",
  execute: vi.fn(async () => ({ stdout: "ok", stderr: "", exitCode: 0 }) as never),
  download: vi.fn(async () => "data"),
  upload: vi.fn(async () => {}),
  uploadBinary: vi.fn(async () => {}),
});

describe("gateOnProvisioning", () => {
  it("holds a workspace call until provisioning lands, then waits only once", async () => {
    let land!: () => void;
    const provisioned = vi.fn(() => new Promise<void>((r) => (land = r)));
    const inner = client();
    const gated = gateOnProvisioning(inner, provisioned);
    const first = gated.download("/a");
    await Promise.resolve();
    expect(inner.download).not.toHaveBeenCalled();
    land();
    await expect(first).resolves.toBe("data");
    await gated.upload("/b", "x");
    expect(provisioned).toHaveBeenCalledTimes(1);
  });

  it("fails each workspace call, not the turn, when provisioning fails", async () => {
    const inner = client();
    const gated = gateOnProvisioning(inner, async () => {
      throw new Error("no node has room");
    });
    await expect(gated.execute({ command: "ls" } as never)).rejects.toBeInstanceOf(NoWorkspaceError);
    await expect(gated.download("/a")).rejects.toThrow(/no workspace attached \(no node has room\); call restart_workspace/);
    expect(inner.execute).not.toHaveBeenCalled();
  });
});
