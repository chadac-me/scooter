/**
 * The sidebar's nav: a link per listed contrib view, Needs attention, then
 * Settings. A view may register a badge, a hook returning a count, drawn as a red pill
 * on its link.
 */

import { Component, Suspense, lazy, type ComponentType, type ReactNode } from "react";
import { BellRing, LayoutGrid, Settings } from "lucide-react";

import type { ContribView } from "./contribTypes.js";
import { contribViews } from "./contribManifest.js";
import { contribModuleLoader } from "./contribTabs.js";
import { mobileNav } from "./mobileNav.js";
import { attentionCount, useAttention } from "./attention.js";
import { useRoute, viewStore } from "./view.js";
import { cn } from "@/lib/utils";

/** The views listed in the nav, by `order` then id. */
export function navViews(views: Record<string, ContribView>): [string, ContribView][] {
  return Object.entries(views)
    .filter(([, v]) => v.switcher)
    .sort(([a, x], [b, y]) => x.order - y.order || (a < b ? -1 : 1));
}

/** A link's count as a red pill; nothing at zero or below. */
export function NavBadge({ count }: { count: number }) {
  if (!(count > 0)) return null;
  return (
    <span
      data-testid="nav-badge"
      className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[10px] font-semibold leading-4 text-white"
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

/** A badge hook that fails to load or throws drops its pill only. */
class BadgeBoundary extends Component<{ children: ReactNode; entry: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn(`[ui] the nav badge ${this.props.entry} failed:`, error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

// One lazy component per entry, so re-renders never re-suspend.
const badgeCache = new Map<string, ComponentType>();
function lazyBadge(entry: string): ComponentType | undefined {
  const load = contribModuleLoader(entry);
  if (!load) return undefined;
  let C = badgeCache.get(entry);
  if (!C) {
    C = lazy(async () => {
      const mod = (await load()) as { default?: unknown };
      if (typeof mod.default !== "function") throw new Error(`${entry} has no default-exported hook`);
      const useCount = mod.default as () => number;
      return { default: () => <NavBadge count={useCount()} /> };
    });
    badgeCache.set(entry, C);
  }
  return C;
}

function ContribBadge({ entry }: { entry: string }) {
  const Badge = lazyBadge(entry);
  if (!Badge) return null;
  return (
    <BadgeBoundary entry={entry}>
      <Suspense fallback={null}>
        <Badge />
      </Suspense>
    </BadgeBoundary>
  );
}

interface NavLinkProps {
  testId: string;
  anchor: string;
  icon: ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  badge?: ReactNode;
}

function NavLink({ testId, anchor, icon, label, active, onClick, badge }: NavLinkProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      data-tour={anchor}
      aria-current={active ? "page" : undefined}
      onClick={() => {
        mobileNav.close();
        onClick();
      }}
      className={cn(
        "relative flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground/80 hover:bg-sidebar-accent/60 hover:text-foreground",
        // NavList's current item: filled, with a brand bar hung just outside its left edge.
        active &&
          "bg-sidebar-accent font-medium text-foreground before:absolute before:inset-y-1 before:-left-2 before:w-0.5 before:rounded-full before:bg-brand",
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-4" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 truncate">{label}</span>
      {badge}
    </button>
  );
}

/** Needs attention, badged with everything waiting on the user. */
function AttentionLink({ active }: { active: boolean }) {
  const waiting = attentionCount(useAttention());
  return (
    <NavLink
      testId="nav-attention"
      anchor="nav.attention"
      icon={<BellRing />}
      label="Needs attention"
      active={active}
      onClick={() => viewStore.set("attention")}
      badge={<NavBadge count={waiting} />}
    />
  );
}

/** The nav for `views`; `current` is a built-in page or a view id. */
export function SidebarNavView({ views, current }: { views: Record<string, ContribView>; current?: string }) {
  const listed = navViews(views);
  return (
    <nav aria-label="Views" data-testid="sidebar-nav" className="flex flex-col gap-px px-3 pb-3">
      {listed.length > 0 && (
        <div data-tour="nav.views" className="flex flex-col gap-px">
          {listed.map(([id, v]) => (
            <NavLink
              key={id}
              testId={`nav-view-${id}`}
              anchor={`view.${id}`}
              icon={<LayoutGrid />}
              label={v.label}
              active={current === id}
              onClick={() => viewStore.openView(id)}
              badge={v.badge && <ContribBadge entry={v.badge} />}
            />
          ))}
        </div>
      )}
      <AttentionLink active={current === "attention"} />
      <NavLink
        testId="nav-settings"
        anchor="nav.settings"
        icon={<Settings />}
        label="Settings"
        active={current === "settings"}
        onClick={() => viewStore.set("settings")}
      />
    </nav>
  );
}

/** The nav for this deployment's views, following the route. */
export function SidebarNav() {
  const route = useRoute();
  const current = route.view === "contrib" ? route.viewId : route.view;
  return <SidebarNavView views={contribViews()} current={current} />;
}

/** The listed views as icon buttons for the phone header, so they stay one tap from home; desk hides them, the sidebar shows its nav. */
export function PhoneViewLinksView({ views, current }: { views: Record<string, ContribView>; current?: string }) {
  const listed = navViews(views);
  if (listed.length === 0) return null;
  return (
    <nav aria-label="Views shortcuts" data-testid="phone-view-links" className="flex shrink-0 items-center desk:hidden">
      {listed.map(([id, v]) => (
        <button
          key={id}
          type="button"
          data-testid={`phone-view-${id}`}
          aria-label={v.label}
          title={v.label}
          aria-current={current === id ? "page" : undefined}
          onClick={() => {
            mobileNav.close();
            viewStore.openView(id);
          }}
          className={cn(
            "flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:size-4",
            current === id && "bg-accent text-foreground",
          )}
        >
          <LayoutGrid aria-hidden />
        </button>
      ))}
    </nav>
  );
}

/** The phone header's view links, following the route. */
export function PhoneViewLinks() {
  const route = useRoute();
  return <PhoneViewLinksView views={contribViews()} current={route.view === "contrib" ? route.viewId : undefined} />;
}
