/**
 * E2E: a proxy cutting a slow attachment upload (a 502 on POST /agui) shows a banner
 * that names the upload, rather than a bare "Try again" that would fail the same way.
 */

import { test, expect } from "./fixtures.js";

test("a 502 on a send with a file says the upload was cut off", async ({ chat, page }) => {
  await chat.open();
  await page.route("**/agui", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 502, body: "Bad Gateway" }) : route.continue(),
  );

  const chooser = page.waitForEvent("filechooser");
  await page.getByLabel("Add Attachment").click();
  await (await chooser).setFiles({ name: "profile.json", mimeType: "application/json", buffer: Buffer.from("{}") });

  const input = page.getByRole("textbox", { name: "Message input" });
  await input.click();
  await input.fill("Here's the profile");
  await page.getByRole("button", { name: /send message/i }).click();

  await expect(page.getByTestId("send-error-message")).toHaveText(
    "Your attachments didn't finish uploading before the connection was cut (HTTP 502), so the message wasn't delivered. Try a smaller or compressed file.",
    { timeout: 20_000 },
  );
});
