/** The account menu's trigger: an avatar that names the signed-in user, or a plain one when anonymous. */

import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { UserMenu } from "./UserMenu.js";
import { sessionStore } from "./sessions.js";

const render = () => renderToStaticMarkup(createElement(UserMenu, { version: "1.2.3" }));

describe("UserMenu", () => {
  it("is the user badge for a signed-in user, with their initial and name", () => {
    sessionStore.setCurrentUser({ id: "u-42", email: "alice@example.com", anonymous: false });
    const html = render();
    expect(html).toContain('data-testid="user-badge"');
    expect(html).toMatch(/>A<\/?/);
    expect(html).toContain("alice@example.com");
    expect(html).not.toContain('data-testid="user-menu"');
  });

  it("falls back to the id when there's no email", () => {
    sessionStore.setCurrentUser({ id: "svc-account", email: null, anonymous: false });
    const html = render();
    expect(html).toContain('data-testid="user-badge"');
    expect(html).toContain("svc-account");
    expect(html).toMatch(/>S</);
  });

  it("is not the user badge when the caller is anonymous", () => {
    sessionStore.setCurrentUser({ id: "anonymous", email: null, anonymous: true });
    const html = render();
    expect(html).toContain('data-testid="user-menu"');
    expect(html).not.toContain("user-badge");
    expect(html).toContain("<svg");
  });
});
