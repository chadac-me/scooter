/**
 * The header below `desk`, after GitHub's app: on a conversation, back to Chats, its title
 * (which opens its actions) and the Session sheet's button; elsewhere the wordmark and the
 * page's name. The tab bar covers every other way around.
 */

import { ChevronLeft } from "lucide-react";

import { AboutPopover } from "./AboutPopover.js";
import { HeaderConversationTitle } from "./HeaderConversationTitle.js";
import { useApprovalInterrupts } from "./InterruptPanel.js";
import { mobileNav, useDrawer } from "./mobileNav.js";
import { viewStore } from "./view.js";
import { Button } from "@/components/ui/button";

/** The way into the right panel's sheet, counting pending approvals. */
function SessionButton({ open }: { open: boolean }) {
  const waiting = useApprovalInterrupts().interrupts.length;
  return (
    <Button
      data-testid="mobile-panel-open"
      variant="outline"
      size="sm"
      aria-label={waiting > 0 ? `Session (${waiting} pending approvals)` : "Session"}
      aria-expanded={open}
      aria-haspopup="dialog"
      onClick={() => mobileNav.toggle("panel")}
      className="-mr-1 h-9 gap-1.5 px-2.5"
    >
      Session
      {waiting > 0 && (
        <span
          data-testid="mobile-panel-open-count"
          className="inline-flex min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-xs font-semibold text-white dark:bg-destructive/60"
        >
          {waiting > 99 ? "99+" : waiting}
        </span>
      )}
    </Button>
  );
}

/** `label` names a non-chat page; without one, it is the open conversation's header. */
export function PhoneHeader({ label }: { label?: string }) {
  const chat = label === undefined;
  const drawer = useDrawer();
  return (
    <header data-testid="app-header" className="flex h-11 shrink-0 items-center gap-2 border-b bg-header px-3 text-sm">
      {chat ? (
        <Button
          data-testid="mobile-nav-open"
          variant="ghost"
          size="icon-sm"
          aria-label="Back to chats"
          title="Chats"
          onClick={() => viewStore.set("chats")}
          className="-ml-2 size-10 shrink-0 text-muted-foreground"
        >
          <ChevronLeft />
        </Button>
      ) : (
        <AboutPopover wordmark />
      )}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {chat ? (
          <HeaderConversationTitle actions />
        ) : (
          <h1 data-testid="page-title" className="min-w-0 truncate text-sm font-semibold">
            {label}
          </h1>
        )}
      </div>
      {chat && <SessionButton open={drawer === "panel"} />}
    </header>
  );
}
