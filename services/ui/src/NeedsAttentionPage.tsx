/**
 * The Needs attention page: everything waiting on the user, longest-waiting first. "Needs
 * you" holds others' requests they may decide; "Your conversations" holds their own
 * conversations waiting on a question or approval, each with its pending requests inline.
 */

import { useState } from "react";
import { BellRing, Lock, Search } from "lucide-react";

import { Box, BoxRow } from "@/components/ui/box";
import { EmptyState } from "@/components/ui/empty-state";
import { useApprovalInbox, type InboxRequest } from "./approvalInbox.js";
import { ApprovalRow, GroupHeading, MetaLine, matches as matchesRequest, shortSpan } from "./ApprovalRow.js";
import { useAttention, type AttentionEntry } from "./attention.js";
import { StatusDot } from "./Sidebar.js";
import { linkName, serverKeyOf, sessionLabel, sessionStore, type Session } from "./sessions.js";
import { viewStore } from "./view.js";

export function matches(s: Session, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [s.title, s.origin, ...(s.links ?? []).map(linkName)].some((v) => v?.toLowerCase().includes(q));
}

function matchesEntry(e: AttentionEntry, query: string): boolean {
  return (e.session !== undefined && matches(e.session, query)) || e.requests.some((r) => matchesRequest(r, query));
}

export function NeedsAttentionPage() {
  const all = useAttention();
  const inbox = useApprovalInbox();
  const [query, setQuery] = useState("");
  const needsYou = all.needsYou.filter((r) => matchesRequest(r, query));
  const yours = all.yours.filter((e) => matchesEntry(e, query));
  return (
    <div className="h-full overflow-y-auto" data-testid="attention-page">
      <div className="mx-auto max-w-[1012px] px-4 py-6 desk:px-8">
        <div className="mb-4 border-b pb-4">
          <h1 className="text-xl font-normal">Needs attention</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Approvals waiting on you, and your conversations where the agent asked a question or is waiting on an
            approval.
          </p>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by title, owner, request or linked resource"
            aria-label="Filter conversations"
            className="h-8 w-full rounded-md border border-input bg-background pr-2 pl-8 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          />
        </div>
        {inbox.error && <p className="mt-3 text-sm text-destructive">{inbox.error}</p>}
        {inbox.unavailable.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground" data-testid="attention-unavailable">
            Couldn't reach {inbox.unavailable.join(", ")}; their requests may be missing.
          </p>
        )}
        {needsYou.length + yours.length === 0 ? (
          <Box className="mt-4">
            <EmptyState
              className="py-12"
              icon={<BellRing className="size-8" />}
              title={query ? "No matching conversations" : "Nothing waiting on you"}
              description={query ? undefined : "Questions and approvals waiting on your answer show up here."}
            />
          </Box>
        ) : (
          <>
            {needsYou.length > 0 && (
              <Box className="mt-4" data-testid="attention-needs-you">
                <GroupHeading title="Needs you" hint="You are a named approver" count={needsYou.length} />
                <div role="list">
                  {needsYou.map((r) => (
                    <ApprovalRow key={`${r.contrib}/${r.requestId}`} req={r} />
                  ))}
                </div>
              </Box>
            )}
            {yours.length > 0 && (
              <Box className="mt-4" data-testid="attention-yours">
                <GroupHeading title="Your conversations" hint="Waiting on your answer" count={yours.length} />
                <div role="list">
                  {yours.map((e) =>
                    e.session ? (
                      <Row key={e.key} s={e.session} requests={e.requests} since={e.since} />
                    ) : (
                      // Its conversation isn't listed, so the requests stand alone.
                      e.requests.map((r) => <ApprovalRow key={`${r.contrib}/${r.requestId}`} req={r} />)
                    ),
                  )}
                </div>
              </Box>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Row({ s, requests, since }: { s: Session; requests: InboxRequest[]; since: number }) {
  const open = () => {
    viewStore.set("chat");
    sessionStore.switchTo(s.id);
  };
  return (
    <BoxRow
      role="listitem"
      data-testid="attention-row"
      data-conversation-id={serverKeyOf(s)}
      className="flex-col items-stretch gap-0 p-0"
    >
      <button type="button" onClick={open} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-accent/40">
        <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
          <StatusDot dot="question" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{sessionLabel(s, "title")}</span>
          <MetaLine className="mt-1">
            {s.visibility === "private" && (
              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 text-foreground">
                <Lock className="size-3" aria-hidden /> Private
              </span>
            )}
            {s.kind === "subagent" && <span>Subagent</span>}
            {s.links?.slice(0, 3).map((l) => (
              <span key={`${l.source}:${l.url ?? linkName(l)}`}>{linkName(l)}</span>
            ))}
            {s.origin && <span>{s.origin}</span>}
            <span>Waiting {shortSpan(Date.now() - since)}</span>
          </MetaLine>
        </span>
      </button>
      {requests.length > 0 && (
        <div role="list" className="mx-4 mb-3 overflow-hidden rounded-md border sm:ml-11" data-testid="attention-approvals">
          {requests.map((r) => (
            <ApprovalRow key={`${r.contrib}/${r.requestId}`} req={r} nested />
          ))}
        </div>
      )}
    </BoxRow>
  );
}
