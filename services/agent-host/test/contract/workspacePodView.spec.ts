// The pod watch must map a real workspace pod to its Sandbox.

import { describe, expect, it } from "vitest";

import { podView } from "../../src/exec/k8sExec.js";

describe("podView", () => {
  it("names a pod whose workspace label the controller stripped", () => {
    const pod = {
      metadata: {
        name: "conv-2ymait",
        labels: { "agents.x-k8s.io/sandbox-name-hash": "1a2b3c4d" },
        ownerReferences: [{ apiVersion: "agents.x-k8s.io/v1beta1", kind: "Sandbox", name: "conv-2ymait", uid: "u" }],
      },
      status: { podIP: "10.0.0.5", phase: "Running", conditions: [{ type: "Ready", status: "True" }] },
    };
    expect(podView(pod as never)).toEqual([{ workspace: "conv-2ymait", name: "conv-2ymait", ready: true, podIP: "10.0.0.5" }]);
  });

  it("prefers the owning Sandbox over the pod name", () => {
    const pod = {
      metadata: {
        name: "warm-abc12",
        ownerReferences: [{ apiVersion: "agents.x-k8s.io/v1beta1", kind: "Sandbox", name: "conv-x", uid: "u" }],
      },
      status: {},
    };
    expect(podView(pod as never)).toMatchObject([{ workspace: "conv-x", name: "warm-abc12", ready: false }]);
  });
});
