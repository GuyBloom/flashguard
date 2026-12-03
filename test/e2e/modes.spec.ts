// Switching intervention mode while a video is hidden applies live
// (SPEC.md §6.1, §7), including Freeze's pause, and never strands a video
// paused after leaving Freeze.

import type { BrowserContext } from "@playwright/test";
import { test, expect } from "./fixtures";

async function setMode(context: BrowserContext, mode: string): Promise<void> {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  await worker.evaluate(async (m) => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...(settings ?? {}), version: 1, enabled: true, mode: m } });
  }, mode);
}

test("changing Blur/Dim/Freeze while a video is hidden applies live, and leaving Freeze resumes playback", async ({ context }) => {
  await setMode(context, "blur");
  const page = await context.newPage();
  await page.goto("http://localhost:8743/flashing-video.html?hz=5");
  await expect(page.locator('[data-flashguard-state="intervening"]')).toBeVisible({ timeout: 5000 });
  const video = () => page.locator("video").evaluate((v: HTMLVideoElement) => ({ filter: v.style.filter, paused: v.paused }));

  await setMode(context, "dim");
  await expect.poll(video).toEqual({ filter: "brightness(0.08)", paused: false });

  await setMode(context, "freeze"); // bug: used to keep playing until the next engagement
  await expect.poll(video).toEqual({ filter: "brightness(0.08) blur(8px)", paused: true });

  await setMode(context, "blur"); // bug: video used to stay paused for good
  await expect.poll(video).toEqual({ filter: "brightness(0.08) blur(8px)", paused: false });
});
