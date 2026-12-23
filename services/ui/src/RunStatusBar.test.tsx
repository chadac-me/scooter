/**
 * The Stop button gives immediate feedback.
 *
 * The run's terminal event round-trips through the integrity stream, so the bar
 * reads `cancelState` from context: "stopping" disables the button and shows
 * "Stopping…"; "failed" shows a re-enabled "Retry stop".
 */

import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { InlineRunStatus, ContextFillBar } from "./RunStatusBar.js";
import { InterruptContext, type InterruptContextValue } from "./RuntimeProvider.js";

function render(over: Partial<InterruptContextValue>): string {
  const value = {
    interrupts: [],
    submitResume: async () => {},
    conversationId: "c1",
    baseUrl: "",
    isRunning: true,
    activeTool: null,
    runStartedAt: null,
    contextFill: null,
    contextTokens: null,
    cancel: async () => {},
    cancelState: "idle",
    runError: null,
    queuedMessages: [],
    renderTick: 0,
    ...over,
  } as InterruptContextValue;
  return renderToStaticMarkup(createElement(InterruptContext.Provider, { value }, createElement(InlineRunStatus)));
}

/** Render the ContextFillBar with a given context value. */
function renderBar(over: Partial<InterruptContextValue>): string {
  const value = {
    contextFill: null, contextTokens: null, conversationId: "c1", isRunning: false, baseUrl: "",
    ...over,
  } as InterruptContextValue;
  return renderToStaticMarkup(createElement(InterruptContext.Provider, { value }, createElement(ContextFillBar)));
}

describe("RunStatusBar Stop feedback", () => {
  it("renders nothing when no run is active and no error", () => {
    expect(render({ isRunning: false, runError: null })).toBe("");
  });

  // The className carries literal "disabled:" Tailwind variants, so match the attribute form rather than the substring.
  const buttonDisabled = (html: string) => /<button[^>]*\sdisabled(=""|\s|>)/.test(html);

  it("idle-running: dot + a 'Working…' label + an ENABLED Stop button", () => {
    const html = render({ cancelState: "idle" });
    expect(html).toContain(">Stop<");
    expect(buttonDisabled(html)).toBe(false);
    expect(html).toContain('data-testid="thinking-indicator"');
    expect(html).toContain('aria-label="Scooter is working"');
    // No active tool name gives the generic "Working…" label.
    expect(html).toContain("Working…");
  });

  it("shows the ACTIVE TOOL + elapsed time so a long silent call is visibly working", () => {
    const html = render({ activeTool: "bash", runStartedAt: Date.now() - 125_000 });
    // Names the tool and how long it has been running.
    expect(html).toMatch(/Running bash…\s*2m/);
  });

  it("stopping: DISABLES the button + shows 'Stopping…' (the click is acknowledged)", () => {
    const html = render({ cancelState: "stopping" });
    expect(buttonDisabled(html)).toBe(true);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Stopping…");
    // The plain "Stop" label must be gone.
    expect(html).not.toContain(">Stop<");
  });

  it("failed: RE-ENABLES the button as 'Retry stop' + tells the user it didn't land", () => {
    const html = render({ cancelState: "failed" });
    expect(html).toContain("Retry stop");
    expect(buttonDisabled(html)).toBe(false);
    // (the apostrophe is HTML-escaped in static markup, so match up to it)
    expect(html).toContain("the run is still going");
  });

  it("run error (not running): shows the RUN_ERROR message as a visible banner", () => {
    const html = render({ isRunning: false, runError: "The agent could not start this run: 409" });
    expect(html).toContain('data-testid="run-error-bar"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("The agent could not start this run: 409");
    // A terminal error state, not the working/stop UI.
    expect(html).not.toContain("Scooter is working");
  });

  it("a LIVE run takes precedence over a stale error (the working bar wins)", () => {
    const html = render({ isRunning: true, runError: "old boom" });
    expect(html).toContain('data-testid="run-status-bar"');
    expect(html).toContain('aria-label="Scooter is working"');
    expect(html).not.toContain("run-error-bar");
  });

  it("auto-retry: shows the 'retrying (n/N)…' banner", () => {
    const html = render({ isRunning: false, runRetrying: { attempt: 2, max: 5 }, runError: "the agent died" });
    expect(html).toContain('data-testid="run-retrying-bar"');
    expect(html).toContain('role="status"');
    expect(html).toContain("retrying (2/5)");
  });

  it("a run held for cluster capacity says it is waiting, not retrying", () => {
    const why = "pod Pending (Unschedulable); FailedScheduling: 0/3 nodes are available: 3 Insufficient cpu.";
    const html = render({ isRunning: true, runRetrying: { attempt: 0, max: 5, waitingForCapacity: why } });
    expect(html).toContain('data-testid="run-retrying-bar"');
    expect(html).toContain("Waiting for cluster capacity");
    expect(html).toContain("Insufficient cpu");
    expect(html).not.toContain("stopped unexpectedly");
  });

  it("the retrying banner SUPERSEDES the death error banner (don't show both / a dead-end error mid-retry)", () => {
    const html = render({ isRunning: false, runRetrying: { attempt: 1, max: 5 }, runError: "the agent process exited" });
    expect(html).toContain('data-testid="run-retrying-bar"');
    expect(html).not.toContain('data-testid="run-error-bar"'); // the terminal error is hidden while retrying
  });
});

describe("ContextFillBar", () => {
  it("hidden until there's a reading", () => {
    expect(renderBar({ contextFill: null })).toBe("");
  });

  it("shows the fill % and turns red when nearly full", () => {
    const html = renderBar({ contextFill: 0.92, contextTokens: { used: 184000, total: 200000 } });
    expect(html).toContain('data-testid="context-fill-bar"');
    expect(html).toContain('data-fill="92"');
    expect(html).toContain(">92%<");
    expect(html).toContain("bg-destructive"); // >=90% → destructive (red)
  });

  it("uses a neutral color when well under the threshold", () => {
    const html = renderBar({ contextFill: 0.4 });
    expect(html).toContain('data-fill="40"');
    expect(html).not.toContain("bg-destructive");
    expect(html).not.toContain("bg-warning");
  });

  it("offers Compact once context is ≥50% and not mid-run", () => {
    const html = renderBar({ contextFill: 0.6, isRunning: false, conversationId: "c1" });
    expect(html).toContain('data-testid="compact-button"');
    expect(html).toContain(">Compact<");
  });

  it("hides Compact below 50% and while a run is in flight", () => {
    expect(renderBar({ contextFill: 0.3, isRunning: false })).not.toContain("compact-button");
    expect(renderBar({ contextFill: 0.8, isRunning: true })).not.toContain("compact-button");
  });
});


describe("RunStatusBar send-error banner", () => {
  it("shows a refused send as an alert even with no run active", () => {
    const html = render({ isRunning: false, sendError: "Your message was too large to send." });
    expect(html).toContain('data-testid="send-error-bar"');
    expect(html).toContain('role="alert"');
    expect(html).toContain("Your message was too large to send.");
    expect(html).toContain('data-testid="send-error-dismiss"');
  });

  it("shows the banner alongside the running indicator", () => {
    const html = render({ isRunning: true, sendError: "Your message wasn't sent (HTTP 502). Try again." });
    expect(html).toContain('data-testid="send-error-bar"');
    expect(html).toContain('data-testid="run-status-bar"');
  });

  it("renders no banner when there is no send error", () => {
    expect(render({ isRunning: true, sendError: null })).not.toContain("send-error-bar");
  });
});
