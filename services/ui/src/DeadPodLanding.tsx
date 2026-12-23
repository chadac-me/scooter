/**
 * The "coming back up" screen shown in the conversation area while an explicit
 * Sandbox-tab Start is in flight (state "starting"), so the click gives immediate
 * feedback while the pod is ContainerCreating. An asleep conversation renders its
 * thread off the persisted integrity stream and sending a message resumes the pod,
 * so this brief spinner is the only takeover.
 */

import { Loader2Icon } from "lucide-react";

/** GitHub's blankslate: centred muted icon, semibold title, one muted line. */
export function StartingPodLanding() {
  return (
    <div
      data-testid="starting-pod-landing"
      className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center"
    >
      <Loader2Icon className="mb-2 size-8 animate-spin text-muted-foreground" aria-hidden />
      <h2 className="text-xl font-semibold">Starting the conversation…</h2>
      <p className="max-w-md text-sm text-muted-foreground">
        Bringing the sandbox back up — this takes a few seconds.
      </p>
    </div>
  );
}
