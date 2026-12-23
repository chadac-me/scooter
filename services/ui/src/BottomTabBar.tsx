/**
 * The phone's bottom tab bar, after GitHub's app: Home, Chats, Needs attention (with its
 * count) and You. Shown on every phone screen except an open conversation, whose
 * composer takes the bottom.
 */

import { BellRing, House, MessagesSquare, UserRound, type LucideIcon } from "lucide-react";

import { attentionCount, useAttention } from "./attention.js";
import { useRoute, viewStore, type View } from "./view.js";
import { Counter } from "@/components/ui/underline-nav";
import { cn } from "@/lib/utils";

type Tab = { id: "home" | "chats" | "attention" | "you"; label: string; icon: LucideIcon };

export const TABS: readonly Tab[] = [
  { id: "home", label: "Home", icon: House },
  { id: "chats", label: "Chats", icon: MessagesSquare },
  { id: "attention", label: "Needs attention", icon: BellRing },
  { id: "you", label: "You", icon: UserRound },
];

/** The tab a view sits under: settings under You, a contrib view under Home. */
export function tabOf(view: View): Tab["id"] {
  if (view === "settings") return "you";
  if (view === "contrib") return "home";
  if (view === "chat") return "chats";
  return view;
}

export function BottomTabBarView({ current, waiting }: { current: Tab["id"]; waiting: number }) {
  return (
    <nav
      data-testid="tab-bar"
      aria-label="Main"
      className="flex shrink-0 border-t bg-header pb-[env(safe-area-inset-bottom)]"
    >
      {TABS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          data-testid={`tab-${id}`}
          aria-current={current === id ? "page" : undefined}
          onClick={() => viewStore.set(id)}
          className={cn(
            "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] text-muted-foreground",
            current === id && "font-semibold text-foreground",
          )}
        >
          <span className="relative">
            <Icon className="size-5" aria-hidden />
            {id === "attention" && waiting > 0 && (
              <Counter data-testid="tab-attention-count" alert className="absolute -top-1.5 left-3 min-w-4 px-1 text-[10px] leading-4">
                {waiting > 99 ? "99+" : waiting}
              </Counter>
            )}
          </span>
          {label}
        </button>
      ))}
    </nav>
  );
}

export function BottomTabBar() {
  const { view } = useRoute();
  const waiting = attentionCount(useAttention());
  return <BottomTabBarView current={tabOf(view)} waiting={waiting} />;
}
