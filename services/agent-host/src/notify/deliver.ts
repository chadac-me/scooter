/** Turns a batch of notifications into a turn for the agent. */

import type { SessionId } from "../types.js";
import type { BusDeps } from "./bus.js";

interface Prompter {
  prompt(id: SessionId, text: string, model?: string, priority?: number, interrupt?: undefined, images?: undefined, files?: undefined, source?: string): Promise<void>;
}

/** Queues at normal priority: a notification waits for the running turn, since pre-empting
 *  cancels it like a user's Stop and nothing resumes it. Not awaited: prompt() resolves
 *  only when the run ends. */
export function notificationTurn(sessions: Prompter, onError: (e: unknown, conversationId: string) => void): BusDeps["deliverTurn"] {
  return async (id, text, source) => {
    void sessions
      .prompt(id as SessionId, text, undefined, undefined, undefined, undefined, undefined, source)
      .catch((e) => onError(e, id));
  };
}
