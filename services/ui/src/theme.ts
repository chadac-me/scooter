/** Paints the chosen theme on <html>; index.html mirrors it pre-paint. */
import { useSyncExternalStore } from "react";

export type ThemeMode = "light" | "dark" | "system";
export type Appearance = "light" | "dark";

export interface ThemeVariant {
  appearance: Appearance;
  /** Token name without `--` to color; unset ones use globals.css. */
  tokens: Record<string, string>;
}

export interface Theme {
  id: string;
  name: string;
  variants: ThemeVariant[];
}

/** The account-wide choice, as GET/PATCH /user-theme carry it. */
export interface ThemeChoice {
  /** Absent follows the deployment's default. */
  themeId?: string;
  mode: ThemeMode;
}

/** globals.css's own tokens, so no overrides. */
export const BUILTIN_THEME: Theme = {
  id: "scooter",
  name: "Scooter",
  variants: [
    { appearance: "light", tokens: {} },
    { appearance: "dark", tokens: {} },
  ],
};

/** Warm Paper's dark twin: stone surfaces, every text token AA on every surface. */
export const WARM_PAPER_DARK: Theme = {
  id: "warm-paper-dark",
  name: "Warm Paper Dark",
  variants: [
    {
      appearance: "dark",
      // Sets every token `.dark` does, so no Solarized value shows through.
      tokens: {
        background: "#1c1917",
        foreground: "#ece8df",
        card: "#292524",
        "card-foreground": "#ece8df",
        popover: "#292524",
        "popover-foreground": "#ece8df",
        primary: "#ece8df",
        "primary-foreground": "#1c1917",
        secondary: "#2c2825",
        "secondary-foreground": "#ece8df",
        muted: "#2c2825",
        "muted-foreground": "#aaa49c",
        accent: "#3d3834",
        "accent-foreground": "#ece8df",
        destructive: "#f2827a",
        success: "#a3c25a",
        warning: "#e0b04a",
        // Dividers stay quiet; control outlines need 3:1.
        border: "#3d3834",
        input: "#7d766f",
        ring: "#6cb4ee",
        brand: "#6cb4ee",
        "brand-foreground": "#1c1917",
        "status-active": "#6cb4ee",
        "status-question": "#f27db5",
        header: "#171412",
        chat: "#201d1a",
        "chart-1": "#6cb4ee",
        "chart-2": "#5fc4b8",
        "chart-3": "#a3c25a",
        "chart-4": "#e0b04a",
        "chart-5": "#f0946a",
        sidebar: "#171412",
        "sidebar-foreground": "#ece8df",
        "sidebar-primary": "#ece8df",
        "sidebar-primary-foreground": "#171412",
        "sidebar-accent": "#3d3834",
        "sidebar-accent-foreground": "#ece8df",
        "sidebar-border": "#3d3834",
        "sidebar-ring": "#6cb4ee",
        "terminal-black": "#3d3834",
        "terminal-red": "#f2827a",
        "terminal-green": "#a3c25a",
        "terminal-yellow": "#e0b04a",
        "terminal-blue": "#6cb4ee",
        "terminal-magenta": "#f27db5",
        "terminal-cyan": "#5fc4b8",
        "terminal-white": "#ece8df",
        "terminal-bright-black": "#7d766f",
        "terminal-bright-red": "#f7a29b",
        "terminal-bright-green": "#bad67a",
        "terminal-bright-yellow": "#ecc56e",
        "terminal-bright-blue": "#94caf4",
        "terminal-bright-magenta": "#f79fca",
        "terminal-bright-cyan": "#86d6cc",
        "terminal-bright-white": "#ffffff",
      },
    },
  ],
};

/**
 * GitHub's Primer palette, light and dark. The text tokens are Primer's "fg" colors, or a
 * step darker/lighter where Primer's clear 4.5:1 on white only and this UI also sets them on
 * its hover fills; the ANSI set is Primer's.
 */
export const GITHUB: Theme = {
  id: "github",
  name: "GitHub",
  variants: [
    {
      appearance: "light",
      tokens: {
        background: "#f6f8fa",
        foreground: "#1f2328",
        card: "#ffffff",
        "card-foreground": "#1f2328",
        popover: "#ffffff",
        "popover-foreground": "#1f2328",
        primary: "#1f2328",
        "primary-foreground": "#ffffff",
        secondary: "#eff2f5",
        "secondary-foreground": "#1f2328",
        muted: "#eff2f5",
        "muted-foreground": "#59636e",
        accent: "#e6eaef",
        "accent-foreground": "#1f2328",
        destructive: "#bf1f2b",
        success: "#116329",
        warning: "#7d4e00",
        border: "#d0d7de",
        input: "#848d97",
        ring: "#0969da",
        brand: "#0550ae",
        "brand-foreground": "#ffffff",
        "status-active": "#0969da",
        "status-question": "#ad2f7a",
        header: "#f6f8fa",
        chat: "#ffffff",
        "chart-1": "#0550ae",
        "chart-2": "#0f6168",
        "chart-3": "#116329",
        "chart-4": "#7d4e00",
        "chart-5": "#a04100",
        sidebar: "#f6f8fa",
        "sidebar-foreground": "#1f2328",
        "sidebar-primary": "#1f2328",
        "sidebar-primary-foreground": "#ffffff",
        "sidebar-accent": "#e6eaef",
        "sidebar-accent-foreground": "#1f2328",
        "sidebar-border": "#d0d7de",
        "sidebar-ring": "#0969da",
        "terminal-black": "#24292f",
        "terminal-red": "#cf222e",
        "terminal-green": "#116329",
        "terminal-yellow": "#4d2d00",
        "terminal-blue": "#0969da",
        "terminal-magenta": "#8250df",
        "terminal-cyan": "#1b7c83",
        "terminal-white": "#6e7781",
        "terminal-bright-black": "#57606a",
        "terminal-bright-red": "#a40e26",
        "terminal-bright-green": "#1a7f37",
        "terminal-bright-yellow": "#633c01",
        "terminal-bright-blue": "#218bff",
        "terminal-bright-magenta": "#a475f9",
        "terminal-bright-cyan": "#3192aa",
        "terminal-bright-white": "#8c959f",
      },
    },
    {
      appearance: "dark",
      tokens: {
        background: "#0d1117",
        foreground: "#e6edf3",
        card: "#161b22",
        "card-foreground": "#e6edf3",
        popover: "#161b22",
        "popover-foreground": "#e6edf3",
        primary: "#e6edf3",
        "primary-foreground": "#0d1117",
        secondary: "#21262d",
        "secondary-foreground": "#e6edf3",
        muted: "#161b22",
        "muted-foreground": "#9198a1",
        accent: "#21262d",
        "accent-foreground": "#e6edf3",
        destructive: "#ff7b72",
        success: "#3fb950",
        warning: "#d29922",
        border: "#30363d",
        input: "#6e7681",
        ring: "#58a6ff",
        brand: "#58a6ff",
        "brand-foreground": "#0d1117",
        "status-active": "#58a6ff",
        "status-question": "#e281b5",
        header: "#010409",
        chat: "#0d1117",
        "chart-1": "#58a6ff",
        "chart-2": "#39c5cf",
        "chart-3": "#3fb950",
        "chart-4": "#d29922",
        "chart-5": "#f0883e",
        sidebar: "#010409",
        "sidebar-foreground": "#e6edf3",
        "sidebar-primary": "#e6edf3",
        "sidebar-primary-foreground": "#0d1117",
        "sidebar-accent": "#21262d",
        "sidebar-accent-foreground": "#e6edf3",
        "sidebar-border": "#30363d",
        "sidebar-ring": "#58a6ff",
        "terminal-black": "#484f58",
        "terminal-red": "#ff7b72",
        "terminal-green": "#3fb950",
        "terminal-yellow": "#d29922",
        "terminal-blue": "#58a6ff",
        "terminal-magenta": "#bc8cff",
        "terminal-cyan": "#39c5cf",
        "terminal-white": "#b1bac4",
        "terminal-bright-black": "#6e7681",
        "terminal-bright-red": "#ffa198",
        "terminal-bright-green": "#56d364",
        "terminal-bright-yellow": "#e3b341",
        "terminal-bright-blue": "#79c0ff",
        "terminal-bright-magenta": "#d2a8ff",
        "terminal-bright-cyan": "#56d4dd",
        "terminal-bright-white": "#f0f6fc",
      },
    },
  ],
};

/** Shipped with the UI, listed before the deployment's; agent-host reserves their ids. */
export const BUILTIN_THEMES: readonly Theme[] = [BUILTIN_THEME, WARM_PAPER_DARK, GITHUB];

function isBuiltin(id: string | undefined): boolean {
  return BUILTIN_THEMES.some((t) => t.id === id);
}

const MODE_KEY = "scooter-theme";
const THEME_KEY = "scooter-theme-id";
const CSS_KEY = "scooter-theme-css";
const STYLE_ID = "scooter-theme";

/** What index.html reads before first paint. */
interface PaintCache {
  /** The appearance a single-variant theme pins. */
  fixed?: Appearance;
  light?: string;
  dark?: string;
}

export interface ThemeState {
  mode: ThemeMode;
  /** The user's pick; undefined follows `defaultId`. */
  themeId?: string;
  /** scooter.ui.defaultTheme. */
  defaultId: string;
  /** The built-ins first, then the deployment's. */
  themes: readonly Theme[];
  /** Whether the deployment's themes have been fetched yet. */
  loaded: boolean;
}

function read(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    // localStorage can throw (private mode / disabled).
    return null;
  }
}

function write(key: string, value: string) {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Best-effort; the in-memory state still drives the UI.
  }
}

function remove(key: string) {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Best-effort, as in write().
  }
}

function isMode(v: unknown): v is ThemeMode {
  return v === "light" || v === "dark" || v === "system";
}

function readCache(): PaintCache {
  try {
    const v = JSON.parse(read(CSS_KEY) ?? "null") as unknown;
    return typeof v === "object" && v !== null ? (v as PaintCache) : {};
  } catch {
    return {};
  }
}

const storedMode = read(MODE_KEY);
let state: ThemeState = {
  mode: isMode(storedMode) ? storedMode : "system",
  themeId: read(THEME_KEY) ?? undefined,
  defaultId: BUILTIN_THEME.id,
  themes: BUILTIN_THEMES,
  loaded: false,
};

const listeners = new Set<() => void>();
const media = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
let persist: ((choice: Partial<ThemeChoice>) => void) | undefined;

/** The user's pick, else the deployment default, else the built-in. */
export function activeTheme(s: ThemeState = state): Theme {
  const find = (id: string | undefined) => s.themes.find((t) => t.id === id);
  return find(s.themeId) ?? find(s.defaultId) ?? BUILTIN_THEME;
}

/** The appearance a single-variant theme pins, else undefined. */
export function fixedAppearance(theme: Theme): Appearance | undefined {
  return theme.variants.length === 1 ? theme.variants[0].appearance : undefined;
}

function modeAppearance(mode: ThemeMode): Appearance {
  if (mode === "system") return media?.matches ? "dark" : "light";
  return mode;
}

/** A rule overriding globals.css; `:root:root` outranks its `.dark`. */
export function variantCss(variant: ThemeVariant): string {
  const decls = Object.entries(variant.tokens).map(([k, v]) => `--${k}:${v};`);
  return decls.length ? `:root:root{${decls.join("")}}` : "";
}

function paint(appearance: Appearance, css: string | undefined) {
  const doc = globalThis.document;
  if (!doc) return;
  doc.documentElement.classList.toggle("dark", appearance === "dark");
  let el = doc.getElementById(STYLE_ID);
  if (!css) {
    el?.remove();
    return;
  }
  if (!el) {
    el = doc.createElement("style");
    el.id = STYLE_ID;
    doc.head.append(el);
  }
  if (el.textContent !== css) el.textContent = css;
}

/** Converge <html> to the state; idempotent. */
function apply() {
  // Unfetched deployment theme: keep index.html's cached paint.
  if (!state.loaded && !isBuiltin(state.themeId)) {
    const cache = readCache();
    const appearance = cache.fixed ?? modeAppearance(state.mode);
    paint(appearance, cache[appearance]);
    return;
  }
  const theme = activeTheme();
  const fixed = fixedAppearance(theme);
  const appearance = fixed ?? modeAppearance(state.mode);
  const cache: PaintCache = { ...(fixed ? { fixed } : {}) };
  for (const v of theme.variants) {
    const css = variantCss(v);
    if (css) cache[v.appearance] = css;
  }
  write(CSS_KEY, JSON.stringify(cache));
  paint(appearance, cache[appearance]);
}

function update(next: Partial<ThemeState>) {
  state = { ...state, ...next };
  apply();
  for (const cb of listeners) cb();
}

media?.addEventListener?.("change", () => {
  if (state.mode === "system") update({});
});

apply();

export const themeStore = {
  get(): ThemeState {
    return state;
  },
  /** Saved locally and to the account. */
  setMode(mode: ThemeMode) {
    if (mode === state.mode) return;
    write(MODE_KEY, mode);
    update({ mode });
    persist?.({ mode });
  },
  /** Saved locally and to the account. */
  setTheme(themeId: string) {
    if (themeId === state.themeId) return;
    write(THEME_KEY, themeId);
    update({ themeId });
    persist?.({ themeId });
  },
  /** The deployment's themes and default, from GET /themes. */
  setThemes(themes: readonly Theme[], defaultId: string = BUILTIN_THEME.id) {
    update({ themes: [...BUILTIN_THEMES, ...themes.filter((t) => !isBuiltin(t.id))], defaultId, loaded: true });
  },
  /** Take the account's saved choice without saving it back; no theme follows the default. */
  adopt(choice: Partial<ThemeChoice>) {
    const next: Partial<ThemeState> = {};
    if (choice.themeId !== state.themeId) {
      if (choice.themeId) write(THEME_KEY, choice.themeId);
      else remove(THEME_KEY);
      next.themeId = choice.themeId;
    }
    if (isMode(choice.mode) && choice.mode !== state.mode) {
      write(MODE_KEY, choice.mode);
      next.mode = choice.mode;
    }
    if (Object.keys(next).length) update(next);
  },
  /** Saves setMode/setTheme picks; unset keeps them in this browser. */
  onChange(save: ((choice: Partial<ThemeChoice>) => void) | undefined) {
    persist = save;
  },
  subscribe(cb: () => void) {
    listeners.add(cb);
    return () => listeners.delete(cb);
  },
};

export function useThemeState(): ThemeState {
  return useSyncExternalStore(themeStore.subscribe, themeStore.get, themeStore.get);
}

/** The current mode ("light" | "dark" | "system"). */
export function useTheme(): ThemeMode {
  return useThemeState().mode;
}
