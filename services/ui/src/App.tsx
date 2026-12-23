/**
 * Conversation UI — session sidebar + the styled assistant-ui Thread, driven by
 * the agent-host's AG-UI stream. Messages, tool calls, and reasoning stream in
 * live as the agent works in the sandbox.
 */

import { Fragment, useContext } from "react";

import { RuntimeProvider, useConversationInterrupts } from "./RuntimeProvider.js";
import { Sidebar } from "./Sidebar.js";
import { RightPanel } from "./RightPanel.js";
import { ApprovalDetail, OverlayInterrupts } from "./InterruptPanel.js";
import { SyncingIndicator } from "./RunStatusBar.js";
import { ThreadErrorBoundary } from "./ThreadErrorBoundary.js";
import { ToolCallView } from "./ToolCallView.js";
import { ToolGroupOpen } from "./ToolGroupOpen.js";
import { ToolGroupCompact } from "./ToolGroupCompact.js";
import { CompactContext } from "./density.js";
import { SettingsPage } from "./SettingsPage.js";
import { NeedsAttentionPage } from "./NeedsAttentionPage.js";
import { ContribViewHost } from "./ContribView.js";
import { contribViews } from "./contribManifest.js";
import { useRoute, type View } from "./view.js";
import { mobileNav, useDrawer } from "./mobileNav.js";
import { StartingPodLanding } from "./DeadPodLanding.js";
import { useSandboxStatus } from "./SandboxPanel.js";
import { GlobalHeader } from "./GlobalHeader.js";
import { PhoneViewLinks } from "./SidebarNav.js";
import { Thread } from "@/components/assistant-ui/thread";
import { UpdateBanner } from "./UpdateBanner.js";

// Stable identities; a fresh object re-renders every message.
const OPEN_COMPONENTS = { ToolFallback: ToolCallView, ToolGroup: ToolGroupOpen };
const COMPACT_COMPONENTS = { ToolFallback: ToolCallView, ToolGroup: ToolGroupCompact };

/** Titles of the built-in pages; a contrib view brings its own label. */
const PAGE_TITLES: Partial<Record<View, string>> = { settings: "Settings", attention: "Needs attention" };

/** The Thread in an error boundary keyed to the render tick, so a transient runtime crash recovers on the next frame. */
export function GuardedThread() {
  const { renderTick } = useConversationInterrupts();
  const compact = useContext(CompactContext);
  return (
    <ThreadErrorBoundary resetKey={renderTick}>
      <Thread components={compact ? COMPACT_COMPONENTS : OPEN_COMPONENTS} />
    </ThreadErrorBoundary>
  );
}

/** The conversation area is always the thread, even when the pod is asleep; the only other state is the spinner while a Sandbox-tab Start is in flight. */
export function ConversationArea() {
  const { starting } = useSandboxStatus();
  if (starting) return <StartingPodLanding />;
  return (
    <>
      <SyncingIndicator />
      <GuardedThread />
      <ApprovalDetail />
    </>
  );
}

/** The dim/dismiss layer behind an open mobile drawer; it sits below the header (top-11) and the drawers (z-30), and desktop hides it via `desk:hidden`. */
function MobileDrawerBackdrop() {
  const drawer = useDrawer();
  if (drawer === "none") return null;
  return (
    <div
      data-testid="mobile-drawer-backdrop"
      aria-hidden
      onClick={() => mobileNav.close()}
      className="fixed inset-x-0 bottom-0 top-11 z-30 bg-black/40 desk:hidden"
    />
  );
}

export function App() {
  const route = useRoute();
  const view = route.view;
  const chat = view === "chat";
  const contribView = route.viewId ? contribViews()[route.viewId] : undefined;
  // A contrib view sits outside the runtime keyed on the open conversation, so switching
  // conversations keeps its state. Its <ChatPanel> brings its own.
  const Shell = route.viewId && contribView ? Fragment : RuntimeProvider;
  return (
    <div className="relative flex h-dvh">
      {/* Outside the Shell, so changing view keeps it mounted. */}
      <Sidebar app />
      {/* Dim + dismiss layer behind an open mobile drawer. */}
      <MobileDrawerBackdrop />
      <Shell>
        {/* Above every view, so a coachmark survives entering Settings. */}
        {Shell === RuntimeProvider && <OverlayInterrupts />}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile-only view links beside the drawer toggle, hidden at desk+. */}
          <GlobalHeader label={chat ? undefined : (PAGE_TITLES[view] ?? contribView?.label)} phoneExtras={<PhoneViewLinks />} />
          <UpdateBanner />
          {view === "settings" ? (
            <div className="min-h-0 flex-1">
              <SettingsPage />
            </div>
          ) : view === "attention" ? (
            <div className="min-h-0 flex-1">
              <NeedsAttentionPage />
            </div>
          ) : route.viewId && contribView ? (
            <div className="min-h-0 flex-1">
              <ContribViewHost id={route.viewId} view={contribView} />
            </div>
          ) : (
            <div className="relative flex min-h-0 flex-1">
              <main className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div className="min-h-0 flex-1">
                  {/* Provider "post" tool calls render as cards, and ToolGroupOpen keeps grouped tool calls expanded. */}
                  <ConversationArea />
                </div>
              </main>
              {/* Right-side tabbed panel (Sandbox, Approvals, Subagents, Shares). */}
              <RightPanel />
            </div>
          )}
        </div>
      </Shell>
    </div>
  );
}
