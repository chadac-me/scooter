// Holds workspace calls, not the turn, until the workspace is provisioned.

import type { SandboxApiClient } from "./workspaceExec.js";

/** No workspace could be attached for this call. */
export class NoWorkspaceError extends Error {
  constructor(cause: unknown) {
    super(`no workspace attached (${cause instanceof Error ? cause.message : String(cause)}); call restart_workspace to provision one`);
    this.cause = cause;
    this.name = "NoWorkspaceError";
  }
}

/** `client`, with every call waiting on `provisioned` first. */
export function gateOnProvisioning(client: SandboxApiClient, provisioned: () => Promise<void>): SandboxApiClient {
  let once: Promise<void> | undefined;
  const ready = () => (once ??= provisioned().catch((err: unknown) => Promise.reject(new NoWorkspaceError(err))));
  return {
    mode: client.mode,
    ...(client.waitingFor ? { waitingFor: () => client.waitingFor!() } : {}),
    execute: async (req, signal) => (await ready(), client.execute(req, signal)),
    download: async (path) => (await ready(), client.download(path)),
    upload: async (path, content) => (await ready(), client.upload(path, content)),
    uploadBinary: async (path, base64) => (await ready(), client.uploadBinary(path, base64)),
  };
}
