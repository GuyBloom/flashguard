// Videos FlashGuard can't check. SPEC.md §5.7: say so, never imply the video
// is safe, offer a manual Hide, and an optional "Hide videos FlashGuard can't
// check" setting. fixtures/unanalyzable.html plays a cross-origin video with
// no CORS headers, which taints the canvas the same way DRM does.

import type { BrowserContext, Worker } from "@playwright/test";
import { test, expect } from "./fixtures";

const BASE_URL = "http://localhost:8743";
const HIDE_FILTER = "brightness(0.08)";

async function serviceWorker(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
}

async function patchSettings(context: BrowserContext, patch: Record<string, unknown>): Promise<void> {
  const worker = await serviceWorker(context);
  await worker.evaluate(async (p) => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...(settings ?? {}), version: 1, enabled: true, ...p } });
  }, patch);
}

test("shows 'Can't check this video' with a working Hide button, and doesn't hide by default", async ({ context }) => {
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/unanalyzable.html`);
  const badge = page.locator('[data-flashguard-state="unanalyzable"]');
  await expect(badge).toBeVisible({ timeout: 5000 });
  await expect(badge.getByText("Can't check this video")).toBeVisible();

  const filter = () => page.locator("#v").evaluate((el: HTMLVideoElement) => el.style.filter);
  expect(await filter()).not.toContain(HIDE_FILTER); // setting is off by default

  await badge.getByRole("button", { name: "Hide" }).click();
  expect(await filter()).toContain(HIDE_FILTER);
  await badge.getByRole("button", { name: "Show" }).click();
  expect(await filter()).toBe("");
});

test("'Hide videos FlashGuard can't check' hides it automatically, and applies live when toggled", async ({ context }) => {
  await patchSettings(context, { hideUnanalyzable: true });
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/unanalyzable.html`);
  const badge = page.locator('[data-flashguard-state="unanalyzable"]');
  await expect(badge).toBeVisible({ timeout: 5000 });

  const filter = () => page.locator("#v").evaluate((el: HTMLVideoElement) => el.style.filter);
  expect(await filter()).toContain(HIDE_FILTER);
  await expect(badge.getByRole("button", { name: "Show" })).toBeVisible();

  // Turning the setting off reveals it without a reload (SPEC.md §7).
  await patchSettings(context, { hideUnanalyzable: false });
  await expect.poll(filter).toBe("");
});
