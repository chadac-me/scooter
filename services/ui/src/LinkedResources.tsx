/**
 * Linked-resources panel — the external resources (GitHub PR / GitLab MR / Slack
 * thread / Jira ticket) a conversation came from, shown under a collapsible tab.
 *
 * The links arrive on the conversation-list stream, via the session store.
 */

import { useState } from "react";
import { ChevronRight } from "lucide-react";

import type { ConversationLink } from "./client.js";
import { useSessions } from "./sessions.js";
import { LinkText } from "./LinkText.js";
import { SourceBadge } from "./sourceIcon.js";
import { LinkStateIcon, linkStateLabel } from "./linkState.js";
import { Button } from "@/components/ui/button";

function linkLabel(l: ConversationLink): string {
  const kind = l.resourceType.replace(/_/g, " ");
  const name = l.title || `${l.source} ${kind}`;
  const state = linkStateLabel(l.state);
  return state ? `${state}: ${name}` : name;
}

/** A PR/MR with a known state shows it; anything else shows its source's mark. */
function LinkIcon({ link }: { link: ConversationLink }) {
  return linkStateLabel(link.state) ? <LinkStateIcon state={link.state} /> : <SourceBadge source={link.source} />;
}

/** At/above this many links the panel starts collapsed (it shares the column with the session list). */
export const AUTO_COLLAPSE_AT = 5;

/** Pure in `links` so the collapse rule is testable without the fetch. */
export function LinkedResourcesPanel({ links }: { links: ConversationLink[] }) {
  // null = no user choice yet; a click pins a boolean so a later poll can't re-collapse what the user opened.
  const [open, setOpen] = useState<boolean | null>(null);
  if (links.length === 0) return null;
  const isOpen = open ?? links.length < AUTO_COLLAPSE_AT;

  return (
    <div className="border-t border-sidebar-border px-2 py-2 text-sm" data-testid="linked-resources">
      <Button
        variant="ghost"
        size="xs"
        // GitHub list-group heading, the same as the sidebar's Starred / Recent headers.
        className="w-full justify-start gap-1.5 px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground"
        onClick={() => setOpen(!isOpen)}
        data-testid="linked-resources-toggle"
        aria-expanded={isOpen}
      >
        <ChevronRight aria-hidden className={"size-3.5 shrink-0 transition-transform " + (isOpen ? "rotate-90" : "")} />
        <span>Linked ({links.length})</span>
      </Button>
      {isOpen && (
        <ul className="mt-1 flex flex-col gap-px">
          {links.map((l, i) => (
            <li key={`${l.source}-${l.resourceType}-${i}`} data-testid="linked-resource">
              {l.url ? (
                <a
                  href={l.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-sidebar-accent/60"
                  title={linkLabel(l)}
                >
                  <LinkIcon link={l} />
                  <LinkText link={l} />
                </a>
              ) : (
                <span className="flex items-center gap-2 px-2 py-1.5" title={linkLabel(l)}>
                  <LinkIcon link={l} />
                  <LinkText link={l} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const NO_LINKS: ConversationLink[] = [];

export function LinkedResources() {
  const { sessions, currentId } = useSessions();
  const current = sessions.find((x) => x.id === currentId);
  // Keyed by conversation so the remount drops a manual toggle per thread.
  return <LinkedResourcesPanel key={currentId ?? "new"} links={current?.links ?? NO_LINKS} />;
}
