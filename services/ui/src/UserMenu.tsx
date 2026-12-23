/**
 * The header's account menu, GitHub style: an avatar with the user's initial that opens
 * who is signed in, Settings and Appearance, the source link and the release.
 */

import { DropdownMenu } from "radix-ui";
import { ExternalLink, Palette, Settings, User } from "lucide-react";

import { useCurrentUser } from "./sessions.js";
import { viewStore } from "./view.js";
import { cn } from "@/lib/utils";

const menuItem =
  "flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-accent [&_svg]:size-4 [&_svg]:text-muted-foreground";

export function UserMenu({ version = import.meta.env.VITE_SCOOTER_VERSION ?? "dev" }: { version?: string }) {
  const user = useCurrentUser();
  // Anonymous callers get the menu without an identity; e2e tells the two apart by test id.
  const label = user.anonymous || (!user.email && !user.id) ? undefined : user.email || user.id;
  const initial = label?.replace(/^[^a-z0-9]+/i, "")[0]?.toUpperCase();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-testid={label ? "user-badge" : "user-menu"}
          aria-label={label ? `Account: ${label}` : "Account"}
          title={label ? (user.email ? `${user.email} (${user.id})` : user.id) : "Account"}
          className={cn(
            "flex size-7 shrink-0 items-center justify-center rounded-full border bg-card text-xs font-semibold text-foreground",
            "hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent",
          )}
        >
          {initial ?? <User className="size-4 text-muted-foreground" aria-hidden />}
          {label && <span className="sr-only">{label}</span>}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          data-testid="user-menu-panel"
          className="z-50 min-w-56 rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md"
        >
          {label && (
            <>
              <div className="px-2 py-1.5">
                <div className="text-xs text-muted-foreground">Signed in as</div>
                <div data-testid="user-menu-identity" className="truncate font-semibold" title={label}>
                  {label}
                </div>
              </div>
              <DropdownMenu.Separator className="my-1 h-px bg-border" />
            </>
          )}
          <DropdownMenu.Item data-testid="user-menu-settings" onSelect={() => viewStore.set("settings")} className={menuItem}>
            <Settings />
            Settings
          </DropdownMenu.Item>
          <DropdownMenu.Item data-testid="user-menu-appearance" onSelect={() => viewStore.setTab("appearance")} className={menuItem}>
            <Palette />
            Appearance
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item asChild className={menuItem}>
            <a data-testid="user-menu-repo" href="https://github.com/chadac-me/scooter" target="_blank" rel="noreferrer">
              <ExternalLink />
              Source on GitHub
            </a>
          </DropdownMenu.Item>
          <div className="px-2 py-1 text-xs text-muted-foreground">
            Scooter <span data-testid="user-menu-version" className="font-mono">v{version}</span>
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
