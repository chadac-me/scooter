/**
 * The app's global header, after GitHub's: the mark and wordmark, a breadcrumb naming where
 * you are ("Conversations / <title>", or the page), then search, New conversation, Needs
 * attention with its count, the theme toggle and the account menu. Below `desk` it also
 * carries the drawer toggles.
 */

import { type ReactNode } from "react";
import { BellRing, Menu, PanelRight, PictureInPicture2, Plus, Search } from "lucide-react";

import { AboutPopover } from "./AboutPopover.js";
import { HeaderConversationTitle } from "./HeaderConversationTitle.js";
import { ThemePicker } from "./ThemePicker.js";
import { UserMenu } from "./UserMenu.js";
import { attentionCount, useAttention } from "./attention.js";
import { chatPath } from "./chatRoute.js";
import { folderStore } from "./folders.js";
import { mobileNav, useDrawer } from "./mobileNav.js";
import { currentConversation, sessionStore, useSessions } from "./sessions.js";
import { useRoute, viewStore } from "./view.js";
import { Button } from "@/components/ui/button";
import { Counter } from "@/components/ui/underline-nav";
import { cn } from "@/lib/utils";

/** Opens this conversation's `/chat/<id>` subpage in its own window, to sit beside any other tab. */
function PopOutChatButton() {
  useSessions(); // re-render when the selection or its server id changes
  const id = currentConversation()?.serverId();
  if (id === undefined) return null;
  return (
    <Button
      data-testid="pop-out-chat"
      variant="ghost"
      size="icon-sm"
      aria-label="Pop out chat"
      title="Pop out chat"
      onClick={() => window.open(chatPath(id), `scooter-chat-${id}`, "popup,width=480,height=820")}
      // A phone has no second window to pop out into.
      className="hidden text-muted-foreground desk:inline-flex"
    >
      <PictureInPicture2 />
    </Button>
  );
}

/** The header's search, bound to the same query as the sidebar's; typing lands on the chat list. */
function HeaderSearch() {
  const { query } = useSessions();
  return (
    <label className="relative hidden items-center desk:flex">
      <Search className="pointer-events-none absolute left-2 size-3.5 text-muted-foreground" aria-hidden />
      <input
        data-testid="header-search"
        type="search"
        value={query}
        onChange={(e) => {
          sessionStore.setQuery(e.target.value);
          if (viewStore.get() !== "chat") viewStore.set("chat");
        }}
        placeholder="Search chats…"
        aria-label="Search"
        className="h-7 w-56 rounded-md border border-input bg-background ps-7 pe-2 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </label>
  );
}

/** The bell: Needs attention, with everything waiting on the user as its count. */
function AttentionButton({ active }: { active: boolean }) {
  const waiting = attentionCount(useAttention());
  return (
    <Button
      data-testid="header-attention"
      variant="outline"
      size="icon-sm"
      aria-label={waiting > 0 ? `Needs attention (${waiting})` : "Needs attention"}
      aria-current={active ? "page" : undefined}
      title="Needs attention"
      onClick={() => viewStore.set("attention")}
      className={cn("relative text-muted-foreground", active && "bg-accent text-foreground")}
    >
      <BellRing />
      {waiting > 0 && (
        <Counter data-testid="header-attention-count" alert className="absolute -top-1.5 -right-1.5 min-w-4 px-1 text-[10px] leading-4">
          {waiting > 99 ? "99+" : waiting}
        </Counter>
      )}
    </Button>
  );
}

/** "Conversations / <title>" on the chat view, else the page's label. */
function Breadcrumb({ chat, label }: { chat: boolean; label?: string }) {
  if (!chat) {
    return (
      <h1 data-testid="page-title" className="min-w-0 truncate text-sm font-semibold">
        {label}
      </h1>
    );
  }
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-1.5">
      <span data-testid="breadcrumb-root" className="hidden shrink-0 text-muted-foreground sm:inline">
        Conversations
      </span>
      <span className="hidden text-muted-foreground sm:inline" aria-hidden>
        /
      </span>
      <HeaderConversationTitle actions />
    </nav>
  );
}

/**
 * `label` names a non-chat page; `phoneExtras` is what a phone header adds beside the
 * drawer toggle (the listed views, from the sidebar nav).
 */
export function GlobalHeader({ label, phoneExtras }: { label?: string; phoneExtras?: ReactNode }) {
  const route = useRoute();
  const chat = route.view === "chat" && label === undefined;
  const drawer = useDrawer();
  return (
    <header data-testid="app-header" className="flex h-11 shrink-0 items-center gap-2 border-b bg-header px-3 text-sm">
      {/* Mobile-only sidebar-drawer toggle, hidden at desk+. */}
      <Button
        data-testid="mobile-nav-open"
        variant="ghost"
        size="icon-sm"
        aria-label="Toggle sidebar"
        title="Conversations and views"
        aria-pressed={drawer === "sessions"}
        onClick={() => mobileNav.toggle("sessions")}
        className="-ml-1 text-muted-foreground desk:hidden"
      >
        <Menu />
      </Button>
      {phoneExtras}
      <AboutPopover wordmark />
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Breadcrumb chat={chat} label={label} />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <HeaderSearch />
        <Button
          data-testid="header-new"
          variant="outline"
          size="icon-sm"
          aria-label="New conversation"
          title="New conversation"
          onClick={() => {
            folderStore.newIn(null);
            if (viewStore.get() !== "chat") viewStore.set("chat");
          }}
          className="hidden text-muted-foreground sm:inline-flex"
        >
          <Plus />
        </Button>
        <AttentionButton active={route.view === "attention"} />
        {chat && (
          <>
            {/* Mobile-only right-panel toggle, hidden at desk+. */}
            <Button
              data-testid="mobile-panel-open"
              variant="ghost"
              size="icon-sm"
              aria-label="Toggle sandbox & approvals panel"
              title="Sandbox & approvals"
              aria-pressed={drawer === "panel"}
              onClick={() => mobileNav.toggle("panel")}
              className="text-muted-foreground desk:hidden"
            >
              <PanelRight />
            </Button>
            <PopOutChatButton />
          </>
        )}
        <ThemePicker />
        <UserMenu />
      </div>
    </header>
  );
}
