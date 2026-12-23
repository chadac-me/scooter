/** Primer-shaped class strings shared by the Settings page's forms, lists and labels. */

import { cn } from "@/lib/utils";

export const INPUT =
  "h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const TEXTAREA =
  "w-full min-w-0 rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

export const LABEL = "text-sm font-semibold";

export const HELP = "text-xs text-muted-foreground";

/** A form drawn inside a Box: no frame of its own, the Box's hairlines divide it. */
export const FORM = "flex flex-col gap-4 p-4";

/** A list row matching BoxRow, for `<li>`s inside a Box. */
export const ROW = "flex list-none flex-col gap-2 px-4 py-3 text-sm sm:flex-row sm:items-start sm:gap-3";

export const ROW_LIST = "divide-y";

/** An empty, loading or unavailable note drawn as a Box row. */
export const NOTE_ROW = "px-4 py-6 text-center text-sm text-muted-foreground";

export const ROW_ACTIONS = "flex shrink-0 flex-wrap items-center gap-2";

export const DANGER = "text-destructive hover:bg-destructive/10 hover:text-destructive";

/** GitHub's Label: a rounded-full outlined token. */
export function pill(tone: "success" | "warning" | "muted" = "muted", extra?: string) {
  return cn(
    "inline-flex shrink-0 items-center rounded-full border px-2 text-xs leading-5 font-medium",
    tone === "success" && "border-success/40 text-success",
    tone === "warning" && "border-warning/40 text-warning",
    tone === "muted" && "text-muted-foreground",
    extra,
  );
}
