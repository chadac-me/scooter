// Bounds every k8s API request so a stalled API server can't hang a turn.

import { createConfiguration, ServerConfiguration, type KubeConfig, type RequestContext } from "@kubernetes/client-node";

/** Per-request cap; the client has none, and a stall otherwise costs ~130 s. */
export const K8S_REQUEST_TIMEOUT_MS = 5_000;

/** Makes `kc.makeApiClient` clients abort requests after `ms`, unless the caller passed its own signal. */
export function withRequestTimeout(kc: KubeConfig, ms = K8S_REQUEST_TIMEOUT_MS): KubeConfig {
  const timeout = {
    pre: async (ctx: RequestContext) => {
      if (!ctx.getSignal()) ctx.setSignal(AbortSignal.timeout(ms));
      return ctx;
    },
    post: async <T>(res: T) => res,
  };
  // Mirrors client-node's makeApiClient, which accepts no middleware.
  kc.makeApiClient = (Api) => {
    const cluster = kc.getCurrentCluster();
    if (!cluster) throw new Error("No active cluster!");
    return new Api(
      createConfiguration({
        baseServer: new ServerConfiguration(cluster.server, {}),
        authMethods: { default: kc },
        promiseMiddleware: [timeout],
      }),
    );
  };
  return kc;
}
