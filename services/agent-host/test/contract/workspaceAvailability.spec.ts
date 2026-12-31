// What the turn path knows of a workspace, from the pod watch alone.

import { describe, expect, it } from "vitest";

import {
  createWorkspaceAvailability,
  type PodView,
  type PodWatch,
  type PodWatchHandlers,
} from "../../src/agent/workspaceAvailability.js";

const ref = { name: "sb", namespace: "ns" };
const pod = (over: Partial<PodView> = {}): PodView => ({ workspace: "sb", name: "sb-0", podIP: "10.0.0.1", ready: true, ...over });

function setup(opts: { probe?: () => Promise<void> } = {}) {
  let on!: PodWatchHandlers;
  let starts = 0;
  const watch: PodWatch = {
    start: (h) => {
      on = h;
      starts++;
    },
    stop: () => {},
  };
  let t = 0;
  const readied: string[] = [];
  const av = createWorkspaceAvailability({
    watch,
    probe: opts.probe ?? (async () => {}),
    probeEveryMs: 5,
    failedForMs: 100,
    now: () => t,
  });
  av.onReady((s) => readied.push(s));
  av.start();
  return { av, on: () => on, starts: () => starts, readied, advance: (ms: number) => (t += ms) };
}

describe("workspace availability", () => {
  it("knows nothing is reachable before the first list", () => {
    const { av } = setup();
    expect(av.state(ref)).toBe("unreachable");
    expect(av.podTarget(ref)).toBeUndefined();
    av.stop();
  });

  it("reports none for a conversation with no workspace attached", () => {
    const { av, on } = setup();
    on().synced([pod()]);
    expect(av.state(undefined)).toBe("none");
    expect(av.podTarget(undefined)).toBeUndefined();
    av.stop();
  });

  it("follows the pod from absent to starting to ready, and says so once", () => {
    const { av, on, readied } = setup();
    on().synced([]);
    expect(av.state(ref)).toBe("provisioning");
    on().changed(pod({ ready: false, podIP: undefined }));
    expect(av.state(ref)).toBe("starting");
    on().changed(pod());
    expect(av.state(ref)).toBe("ready");
    expect(av.podTarget(ref)).toEqual({ name: "sb-0", podIP: "10.0.0.1" });
    on().changed(pod());
    expect(readied).toEqual(["sb"]);
    on().deleted(pod());
    expect(av.state(ref)).toBe("provisioning");
    av.stop();
  });

  it("marks a ready pod unreachable for a while after a failed read", () => {
    const { av, on, advance } = setup();
    on().synced([pod()]);
    av.failed(ref);
    expect(av.state(ref)).toBe("unreachable");
    expect(av.podTarget(ref)).toBeUndefined();
    advance(100);
    expect(av.state(ref)).toBe("ready");
    av.stop();
  });

  it("makes every workspace unreachable when the watch fails, and relists once the API answers", async () => {
    const { av, on, starts } = setup();
    on().synced([pod()]);
    on().error(new Error("watch closed"));
    expect(av.state(ref)).toBe("unreachable");
    await new Promise((r) => setTimeout(r, 30));
    expect(starts(), "the probe restarted the watch").toBeGreaterThan(1);
    on().synced([pod()]);
    expect(av.state(ref)).toBe("ready");
    av.stop();
  });

  it("makes every workspace unreachable when the API stops answering", async () => {
    let up = true;
    const { av, on } = setup({ probe: async () => { if (!up) throw new Error("timed out"); } });
    on().synced([pod()]);
    up = false;
    await new Promise((r) => setTimeout(r, 30));
    expect(av.state(ref)).toBe("unreachable");
    av.stop();
  });
});
