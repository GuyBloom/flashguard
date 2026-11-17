// Regression tests for the bugs from peer review 3 (Group 28).

import { test, expect } from "./fixtures";
import type { BrowserContext, Worker } from "@playwright/test";

const BASE_URL = "http://localhost:8743";

async function serviceWorker(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
}

test("status and badge count a hidden video inside an iframe (bug: STATUS always 'No flashing detected')", async ({ context }) => {
  const worker = await serviceWorker(context);
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/iframe-embed.html`);
  const embed = page.frameLocator('iframe[title="embedded player"]');
  await expect(embed.locator('[data-flashguard-state="intervening"]')).toBeVisible({ timeout: 5000 });

  // The service worker's per-tab total includes the iframe's hidden video,
  // and the toolbar badge shows the amber "!".
  await expect
    .poll(async () =>
      worker.evaluate(async () => {
        const all = (await chrome.storage.session.get(null)) as Record<string, { intervening: number }>;
        const entry = Object.entries(all).find(([, c]) => c.intervening > 0);
        if (!entry) return { intervening: 0, badge: "" };
        const tabId = Number(entry[0].split(":")[1]);
        return { intervening: entry[1].intervening, badge: await chrome.action.getBadgeText({ tabId }) };
      }),
    )
    .toEqual({ intervening: 1, badge: "!" });
});

test("debug HUD stays visible while a frozen video is paused (bug: HUD vanished on freeze)", async ({ context }) => {
  const worker = await serviceWorker(context);
  await worker.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...(settings ?? {}), version: 1, enabled: true, mode: "freeze", debugHud: true } });
  });

  const page = await context.newPage();
  await page.goto(`${BASE_URL}/flashing-video.html?hz=5`);
  await expect(page.locator('[data-flashguard-state="intervening"]')).toBeVisible({ timeout: 5000 });
  await expect.poll(() => page.evaluate(() => document.querySelector("video")?.paused)).toBe(true);

  await page.waitForTimeout(500); // let the pause propagate through the registry
  const hud = page.locator("[data-flashguard-hud]");
  await expect(hud).toHaveCount(1);
  const text = await hud.evaluate((el) => el.shadowRoot?.textContent ?? "");
  expect(text).toContain("state: intervening");
  expect(text).toContain("sampling paused");
});
