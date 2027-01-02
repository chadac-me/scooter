/** How a notification turn is queued. */

import { PRIORITY_INTERRUPT, type InterruptPolicy } from "../bridge.js";

/** The priority and policy a notification turn is prompted with. By default it queues
 *  behind the running turn, since pre-empting cancels that turn like a user's Stop and
 *  nothing resumes it. An interrupting one still lets an in-flight tool call finish. */
export function notificationPriority(interrupt: boolean): [priority: number | undefined, policy: InterruptPolicy | undefined] {
  return interrupt ? [PRIORITY_INTERRUPT, "thinking"] : [undefined, undefined];
}
