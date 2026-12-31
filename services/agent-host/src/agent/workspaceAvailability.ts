// Workspace readiness the turn path reads without waiting.

import { formatError, logger } from "../log.js";

import type { SandboxRef } from "../types.js";

const log = logger("workspace-availability");

/** `none`: the conversation has no workspace attached. */
export type Availability = "none" | "provisioning" | "starting" | "ready" | "unreachable";

/** One workspace pod as the watch reports it. */
export interface PodView {
  /** The Sandbox the pod backs. */
  workspace: string;
  name: string;
  podIP?: string;
  ready: boolean;
}

export interface PodWatchHandlers {
  /** The full set of pods, after each (re)list. */
  synced(pods: PodView[]): void;
  changed(pod: PodView): void;
  deleted(pod: PodView): void;
  error(err: unknown): void;
}

/** The k8s side: a list-then-watch of workspace pods in one namespace. */
export interface PodWatch {
  start(on: PodWatchHandlers): void;
  stop(): void;
}

export interface WorkspaceAvailabilityDeps {
  watch: PodWatch;
  /** A cheap API read; failing means the watch is untrusted. */
  probe(): Promise<void>;
  probeEveryMs?: number;
  /** How long a failed read keeps a pod `unreachable`. */
  failedForMs?: number;
  now?: () => number;
}

export interface WorkspaceAvailability {
  state(ref: SandboxRef | undefined): Availability;
  /** The ready pod's name and IP, only while `ready`. */
  podTarget(ref: SandboxRef | undefined): { name: string; podIP: string } | undefined;
  /** A workspace read failed. */
  failed(ref: SandboxRef): void;
  /** Called with the workspace name each time it becomes `ready`. */
  onReady(listener: (workspace: string) => void): () => void;
  start(): void;
  stop(): void;
}

export const PROBE_EVERY_MS = 15_000;
export const FAILED_FOR_MS = 5_000;

export function createWorkspaceAvailability(deps: WorkspaceAvailabilityDeps): WorkspaceAvailability {
  const now = deps.now ?? (() => Date.now());
  const failedForMs = deps.failedForMs ?? FAILED_FOR_MS;
  const pods = new Map<string, Map<string, PodView>>();
  const failedAt = new Map<string, number>();
  const listeners = new Set<(workspace: string) => void>();
  // Nothing is reachable until the first list.
  let healthy = false;
  let probeTimer: NodeJS.Timeout | undefined;
  let probing = false;

  const readyPod = (workspace: string): PodView | undefined =>
    [...(pods.get(workspace)?.values() ?? [])].find((p) => p.ready && p.podIP);

  const stateOf = (workspace: string): Availability => {
    if (!healthy) return "unreachable";
    if (!pods.get(workspace)?.size) return "provisioning";
    if (!readyPod(workspace)) return "starting";
    const at = failedAt.get(workspace);
    return at !== undefined && now() - at < failedForMs ? "unreachable" : "ready";
  };

  /** Runs `change`, then announces workspaces it made ready. */
  const notifying = (workspaces: string[], change: () => void) => {
    const before = new Map(workspaces.map((s) => [s, stateOf(s)]));
    change();
    for (const s of new Set([...workspaces, ...pods.keys()])) {
      if (before.get(s) === "ready" || stateOf(s) !== "ready") continue;
      for (const l of listeners) {
        try {
          l(s);
        } catch (err) {
          log.warn("an availability listener threw", { workspace: s, error: formatError(err) });
        }
      }
    }
  };

  const put = (p: PodView) => {
    let mine = pods.get(p.workspace);
    if (!mine) pods.set(p.workspace, (mine = new Map()));
    mine.set(p.name, p);
    if (p.ready) failedAt.delete(p.workspace);
  };

  const handlers: PodWatchHandlers = {
    synced(list) {
      notifying([...pods.keys(), ...list.map((p) => p.workspace)], () => {
        pods.clear();
        list.forEach(put);
        healthy = true;
      });
    },
    changed(p) {
      notifying([p.workspace], () => put(p));
    },
    deleted(p) {
      const mine = pods.get(p.workspace);
      mine?.delete(p.name);
      if (mine && !mine.size) pods.delete(p.workspace);
    },
    error(err) {
      if (healthy) log.warn("workspace pod watch failed; every workspace is unreachable until it relists", { error: formatError(err) });
      healthy = false;
    },
  };

  const probe = async () => {
    if (probing) return;
    probing = true;
    try {
      await deps.probe();
      // Relist after a failure, once the API answers again.
      if (!healthy) {
        deps.watch.stop();
        deps.watch.start(handlers);
      }
    } catch (err) {
      handlers.error(err);
    } finally {
      probing = false;
    }
  };

  return {
    state: (ref) => (ref ? stateOf(ref.name) : "none"),
    podTarget(ref) {
      if (!ref || stateOf(ref.name) !== "ready") return undefined;
      const p = readyPod(ref.name)!;
      return { name: p.name, podIP: p.podIP! };
    },
    failed(ref) {
      failedAt.set(ref.name, now());
    },
    onReady(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    start() {
      deps.watch.start(handlers);
      probeTimer = setInterval(() => void probe(), deps.probeEveryMs ?? PROBE_EVERY_MS);
      probeTimer.unref?.();
    },
    stop() {
      clearInterval(probeTimer);
      deps.watch.stop();
    },
  };
}
