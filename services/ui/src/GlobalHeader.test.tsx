/** The global header: the breadcrumb or page title, and the actions every page carries. */

import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { GlobalHeader } from "./GlobalHeader.js";

const render = (props: Parameters<typeof GlobalHeader>[0] = {}) => renderToStaticMarkup(createElement(GlobalHeader, props));

describe("GlobalHeader", () => {
  it("carries the drawer toggle, the brand, search, New, Needs attention, the theme toggle and the account menu", () => {
    const html = render();
    for (const id of ["app-header", "mobile-nav-open", "about-trigger", "header-search", "header-new", "header-attention"]) {
      expect(html, id).toContain(`data-testid="${id}"`);
    }
    expect(html).toMatch(/aria-label="Theme: /);
    expect(html).toMatch(/data-testid="user-(menu|badge)"/);
  });

  it("names a page in place of the breadcrumb", () => {
    const html = render({ label: "Settings" });
    expect(html).toMatch(/data-testid="page-title"[^>]*>Settings</);
    expect(html).not.toContain('data-testid="breadcrumb-root"');
  });

  it("shows the Conversations breadcrumb on the chat view and draws the phone extras", () => {
    const html = render({ phoneExtras: createElement("i", { "data-testid": "extra" }) });
    expect(html).toContain('data-testid="breadcrumb-root"');
    expect(html).toContain('data-testid="extra"');
    expect(html).not.toContain('data-testid="page-title"');
  });

  it("draws no attention count at zero", () => {
    expect(render()).not.toContain("header-attention-count");
  });
});
