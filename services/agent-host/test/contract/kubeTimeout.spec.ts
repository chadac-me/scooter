// A stalled API server fails a k8s request fast instead of hanging it.

import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { CoreV1Api, KubeConfig } from "@kubernetes/client-node";

import { withRequestTimeout } from "../../src/session/kubeTimeout.js";

describe("k8s request timeout", () => {
  let server: http.Server | undefined;
  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
  });

  const stalledApi = async (): Promise<KubeConfig> => {
    // Accepts every request and never answers it.
    server = http.createServer(() => {});
    await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
    const { port } = server.address() as AddressInfo;
    const kc = new KubeConfig();
    kc.loadFromOptions({
      clusters: [{ name: "c", server: `http://127.0.0.1:${port}`, skipTLSVerify: true }],
      users: [{ name: "u" }],
      contexts: [{ name: "x", cluster: "c", user: "u" }],
      currentContext: "x",
    });
    return kc;
  };

  it("aborts a request the API server never answers", async () => {
    const api = withRequestTimeout(await stalledApi(), 50).makeApiClient(CoreV1Api);
    const started = Date.now();
    await expect(api.readNamespace({ name: "default" })).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
  });
});
