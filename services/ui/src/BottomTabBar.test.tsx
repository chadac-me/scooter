/** The phone tab bar: four tabs, the current one marked, Needs attention's count. */

import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { BottomTabBarView, tabOf } from "./BottomTabBar.js";

const render = (current: Parameters<typeof BottomTabBarView>[0]["current"], waiting = 0) =>
  renderToStaticMarkup(createElement(BottomTabBarView, { current, waiting }));

describe("BottomTabBar", () => {
  it("draws Home, Chats, Needs attention and You in order, marking the current tab", () => {
    const html = render("chats");
    const at = ["tab-home", "tab-chats", "tab-attention", "tab-you"].map((t) => html.indexOf(`data-testid="${t}"`));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(html).toMatch(/data-testid="tab-chats"[^>]*aria-current="page"/);
    expect(html).not.toMatch(/data-testid="tab-home"[^>]*aria-current/);
  });

  it("counts what is waiting on the user, capped at 99+", () => {
    expect(render("home")).not.toContain("tab-attention-count");
    expect(render("home", 3)).toMatch(/tab-attention-count[^>]*>3</);
    expect(render("home", 120)).toMatch(/tab-attention-count[^>]*>99\+</);
  });

  it("puts settings under You and a contrib view under Home", () => {
    expect(tabOf("settings")).toBe("you");
    expect(tabOf("contrib")).toBe("home");
    expect(tabOf("attention")).toBe("attention");
  });
});
