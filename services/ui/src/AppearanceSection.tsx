/** Settings → Appearance: theme cards with live previews, plus mode. */
import type { CSSProperties } from "react";
import { Check } from "lucide-react";

import { BoxTitle } from "@/components/ui/box";
import { cn } from "@/lib/utils";
import { activeTheme, fixedAppearance, themeStore, useThemeState, type Theme, type ThemeMode, type ThemeVariant } from "./theme.js";

const MODES: { id: ThemeMode; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

function Swatch({ variant }: { variant: ThemeVariant }) {
  const vars = Object.fromEntries(Object.entries(variant.tokens).map(([k, v]) => [`--${k}`, v])) as CSSProperties;
  // The appearance class reselects globals.css's tokens for unset ones.
  return (
    <div
      data-testid="theme-swatch"
      data-appearance={variant.appearance}
      className={cn(variant.appearance, "flex min-w-0 flex-1 items-center gap-2 rounded-md border bg-background px-2 py-1.5")}
      style={vars}
    >
      <span className="text-sm font-medium text-foreground">Aa</span>
      <span className="text-xs text-muted-foreground">text</span>
      <span className="ml-auto flex gap-1" aria-hidden>
        {["bg-brand", "bg-chart-2", "bg-chart-3", "bg-chart-4", "bg-chart-5"].map((c) => (
          <span key={c} className={cn("size-2.5 rounded-full", c)} />
        ))}
      </span>
    </div>
  );
}

function ThemeCard({ theme, selected, isDefault }: { theme: Theme; selected: boolean; isDefault: boolean }) {
  const fixed = fixedAppearance(theme);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      data-testid={`theme-option-${theme.id}`}
      onClick={() => themeStore.setTheme(theme.id)}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-md border bg-card text-left text-card-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-brand ring-1 ring-brand" : "hover:border-muted-foreground/40",
      )}
    >
      <span className="flex min-w-0 items-center gap-2 border-b bg-muted px-3 py-2 text-sm">
        <span className="truncate font-semibold">{theme.name}</span>
        {isDefault && (
          <span data-testid="theme-default-badge" className="shrink-0 rounded-full border px-2 text-xs leading-5 font-medium text-muted-foreground">
            Default
          </span>
        )}
        <span className="ml-auto shrink-0 text-xs text-muted-foreground">{fixed ? `${fixed} only` : "light + dark"}</span>
        {selected && <Check className="size-4 shrink-0 text-brand" aria-hidden />}
      </span>
      <span className="flex flex-col gap-2 p-3 sm:flex-row">
        {theme.variants.map((v) => (
          <Swatch key={v.appearance} variant={v} />
        ))}
      </span>
    </button>
  );
}

export function AppearanceSection() {
  const state = useThemeState();
  const active = activeTheme(state);
  const fixed = fixedAppearance(active);
  return (
    <section data-testid="appearance-section" className="flex flex-col gap-8">
      <div className="flex flex-col">
        <BoxTitle description="Your choice is saved to your account and follows you to other devices.">Theme</BoxTitle>
        <div role="radiogroup" aria-label="Theme" className="mt-2 grid gap-4 sm:grid-cols-2">
          {state.themes.map((t) => (
            <ThemeCard key={t.id} theme={t} selected={t.id === active.id} isDefault={t.id === state.defaultId} />
          ))}
        </div>
      </div>
      <div className="flex flex-col">
        <BoxTitle
          description={
            fixed
              ? `${active.name} has only a ${fixed} variant.`
              : "System follows your device. The sun/moon button in the header switches this too."
          }
        >
          Mode
        </BoxTitle>
        <div role="radiogroup" aria-label="Mode" className="mt-2 inline-flex self-start rounded-md border bg-muted p-0.5">
          {MODES.map((m) => {
            const on = state.mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={on}
                data-testid={`theme-mode-${m.id}`}
                disabled={fixed !== undefined}
                onClick={() => themeStore.setMode(m.id)}
                className={cn(
                  "h-7 rounded-[5px] px-4 text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
                  on ? "bg-card font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
