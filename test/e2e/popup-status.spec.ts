// The popup's merged status line and "Show everything on this page"
// (SPEC.md §6.2). The popup is opened as a page; the page under test is
// brought to the front first so it is the popup's "active tab".

import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";

const BASE_URL = "http://localhost:8743";

async function openPopupFor(context: BrowserContext, extensionId: string, target: Page): Promise<Page> {
  const popup = await context.newPage();
  await target.bringToFront();
  await popup.goto(`chrome-extension://${extensionId}/popup/popup.html`);
  return popup;
}

test("one status line reports the hidden video, and 'Show everything on this page' reveals it", async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/flashing-video.html?hz=5`);
  await expect(page.locator('[data-flashguard-state="intervening"]')).toBeVisible({ timeout: 5000 });

  const popup = await openPopupFor(context, extensionId, page);
  await expect(popup.locator(".status-line")).toHaveText(/Protected\s*1 video hidden/);
  await expect(popup.getByText("STATUS", { exact: true })).toHaveCount(0); // the old second indicator is gone

  await popup.getByRole("button", { name: "Show everything on this page" }).click();
  await expect.poll(() => page.locator("video").evaluate((el: HTMLVideoElement) => el.style.filter)).toBe("");
  await expect(page.locator('[data-flashguard-state="intervening"]')).toHaveCount(0);
  await expect(popup.locator(".status-line")).toHaveText(/1 video shown anyway until reload/);
});
