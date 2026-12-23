/**
 * A pending request on the Needs attention page, with its answers. A private
 * conversation shows only its title and the agent's task summary, and only its owner can
 * open it.
 */

import * as React from "react";
import { useState } from "react";
import { ChevronDown, ChevronRight, CircleAlert, Lock, ShieldQuestion } from "lucide-react";

import { BoxHeader, BoxRow } from "@/components/ui/box";
import { Button } from "@/components/ui/button";
import { Counter } from "@/components/ui/underline-nav";
import { cn } from "@/lib/utils";
import {
  DEFAULT_OPTIONS,
  answerInboxRequest,
  approvalInbox,
  type InboxOption,
  type InboxRequest,
} from "./approvalInbox.js";
import { openInChat } from "./contrib/views.js";

/** One request and its answers; `nested` leaves out its conversation. */
export function ApprovalRow({ req, nested = false }: { req: InboxRequest; nested?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = Date.now();
  const soon = req.expiresAt !== null && req.expiresAt - now < SOON_MS;
  const conv = req.conversation;
  const isPrivate = conv?.visibility === "private";
  // Others can't open a private conversation, so don't offer a link that would refuse them.
  const canOpen = conv && (!isPrivate || req.mine);
  const Icon = soon ? CircleAlert : ShieldQuestion;

  const answer = async (o: InboxOption) => {
    setBusy(o.optionId);
    setError(null);
    const err = await answerInboxRequest(req, o.optionId);
    setBusy(null);
    if (err) {
      setError(err);
      void approvalInbox.refresh();
      return;
    }
    approvalInbox.remove(req.requestId);
  };

  return (
    <BoxRow
      interactive
      role="listitem"
      className={cn(nested && "px-3 py-2.5")}
      data-testid="approval-row"
      data-request-id={req.requestId}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", soon ? "text-destructive" : "text-muted-foreground")} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
          <div className="min-w-0 flex-1">
            <p className="whitespace-pre-wrap break-words font-semibold">{req.message}</p>
            <MetaLine className="mt-1">
              <span className="rounded-md bg-muted px-1.5 text-foreground">{req.contrib}</span>
              {!nested && (
                <span title={req.ownerEmail ?? req.owner}>{req.mine ? "You" : (req.ownerName ?? req.ownerEmail ?? req.owner)}</span>
              )}
              {!nested && isPrivate && (
                <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 text-foreground">
                  <Lock className="size-3" aria-hidden /> Private
                </span>
              )}
              {!nested &&
                conv &&
                (canOpen ? (
                  <button
                    type="button"
                    className="min-w-0 break-words text-left text-brand underline-offset-2 hover:underline"
                    onClick={() => openInChat(conv.id)}
                  >
                    “{conv.title}”
                  </button>
                ) : (
                  <span className="min-w-0 break-words">“{conv.title}”</span>
                ))}
              {!nested && conv?.origin && <span>{conv.origin}</span>}
              <span>
                Waiting {shortSpan(now - req.createdAt)}
                {req.expiresAt !== null && (
                  <>
                    {" · "}
                    <span className={cn(soon && "text-destructive")}>expires in {shortSpan(req.expiresAt - now)}</span>
                  </>
                )}
              </span>
            </MetaLine>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
            {req.canDecide ? (
              (req.options ?? DEFAULT_OPTIONS).map((o) => (
                <Button
                  key={o.optionId}
                  size="sm"
                  variant="outline"
                  className={cn(o.kind.startsWith("reject") && "text-destructive hover:text-destructive")}
                  disabled={busy !== null}
                  onClick={() => void answer(o)}
                >
                  {busy === o.optionId ? "…" : o.name}
                </Button>
              ))
            ) : (
              <span className="text-xs text-muted-foreground">Waiting on an approver</span>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="px-2 text-muted-foreground has-[>svg]:px-2"
            >
              {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              {open ? "Hide details" : "Details"}
            </Button>
          </div>
        </div>
        {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        {open && (
          <dl className="mt-3 grid grid-cols-1 gap-x-3 gap-y-1 rounded-md border bg-muted/40 p-3 sm:grid-cols-[8rem_1fr] sm:gap-y-2">
            <dt className="text-muted-foreground">{req.mine ? "Approvers see" : "Task summary"}</dt>
            <dd className="whitespace-pre-wrap break-words">
              {req.summary ?? <span className="text-muted-foreground">No summary given; only the title above.</span>}
            </dd>
            {isPrivate && !req.mine && (
              <dd className="inline-flex items-center gap-1.5 text-xs text-muted-foreground sm:col-span-2">
                <Lock className="size-3" aria-hidden /> Private: only {req.ownerName ?? req.owner} can open this conversation.
              </dd>
            )}
          </dl>
        )}
      </div>
    </BoxRow>
  );
}

/** A muted meta line whose items are separated by middots, as in GitHub's notification rows. */
export function MetaLine({ className, children }: { className?: string; children: React.ReactNode }) {
  const items = React.Children.toArray(children);
  return (
    <div className={cn("flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground", className)}>
      {items.map((c, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span aria-hidden>·</span>}
          {c}
        </React.Fragment>
      ))}
    </div>
  );
}

/** "3m", "2h", "4d": how long ago, or how long until, `ms` from now. */
export function shortSpan(ms: number): string {
  const m = Math.max(0, Math.round(Math.abs(ms) / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`;
}

/** Expiry within this is shown in red. */
const SOON_MS = 15 * 60_000;

export function matches(r: InboxRequest, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [r.message, r.summary, r.owner, r.ownerName, r.ownerEmail, r.contrib, r.conversation?.title]
    .some((s) => s?.toLowerCase().includes(q));
}

/** A group's Box header: title and Counter, then the hint in muted text. */
export function GroupHeading({ title, hint, count }: { title: string; hint: string; count: number }) {
  return (
    <BoxHeader>
      <h2 className="shrink-0 font-semibold">{title}</h2>
      <Counter>{count}</Counter>
      <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">{hint}</span>
    </BoxHeader>
  );
}
