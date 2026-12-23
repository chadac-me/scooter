/**
 * PanelSection: one collapsible section of the Session tab, with a left chevron, a
 * label and a Counter. The body stays mounted while collapsed, so a contrib
 * panel inside keeps its badge count current. The open state persists per browser.
 */

import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { Counter } from "@/components/ui/underline-nav";
import { cn } from "@/lib/utils";

const STORAGE_PREFIX = "scooter-panel-section-";

export function PanelSection({
  id,
  label,
  count = 0,
  anchor,
  children,
}: {
  /** Stable key for the test ids and the persisted open state. */
  id: string;
  label: string;
  count?: number;
  /** Its UI anchor id. */
  anchor?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => readOpen(id));
  const toggle = () => {
    setOpen(!open);
    writeOpen(id, !open);
  };
  const bodyId = `right-panel-section-body-${id}`;
  return (
    // GitHub's repo sidebar: sections divide with hairlines rather than sitting in boxes.
    <section data-testid={`right-panel-section-${id}`} data-open={open ? "true" : "false"} data-tour={anchor} className="border-t">
      <button
        type="button"
        data-testid={`right-panel-section-toggle-${id}`}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={toggle}
        className="flex w-full items-center justify-between gap-2 rounded-md py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 items-center gap-1">
          <ChevronRight className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")} aria-hidden />
          <span className="truncate">{label}</span>
        </span>
        {count > 0 && (
          <Counter data-testid={`right-panel-section-badge-${id}`} className="normal-case tracking-normal">
            {count}
          </Counter>
        )}
      </button>
      <div id={bodyId} hidden={!open} className="pb-3">
        {children}
      </div>
    </section>
  );
}

function readOpen(id: string): boolean {
  try {
    return globalThis.localStorage?.getItem(STORAGE_PREFIX + id) !== "0";
  } catch {
    return true;
  }
}

function writeOpen(id: string, open: boolean) {
  try {
    globalThis.localStorage?.setItem(STORAGE_PREFIX + id, open ? "1" : "0");
  } catch {
    // Storage can be unavailable (private mode); the toggle still works.
  }
}
