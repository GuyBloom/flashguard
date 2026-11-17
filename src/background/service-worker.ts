// Per-tab status aggregation + action badge. SPEC.md §3, §6.2.
//
// Non-persistent service worker: keeps no state that cannot be rebuilt
// (SPEC.md §3). Settings live in chrome.storage.local, not in worker memory;
// per-frame video counts live in chrome.storage.session (cleared when the
// browser closes) so they survive the worker being shut down between events.
//
// Each content script (one per frame, manifest `all_frames`) reports its own
// counts; the popup asks for the per-tab sum. One storage key per frame means
// concurrent reports from different frames never overwrite each other.

import type { VideoState } from "../content/video-registry";
import { isFlashGuardMessage, sumStatusCounts, type TabStatusResponse } from "../shared/messages";
import { DEFAULT_SETTINGS, getSettings, setSettings } from "../shared/settings";

const KEY_PREFIX = "fg-status:";
const BADGE_COLOR = "#F59E0B"; // amber. SPEC.md §6.2

type Counts = Record<VideoState, number>;

const frameKey = (tabId: number, frameId: number): string => `${KEY_PREFIX}${tabId}:${frameId}`;
const tabPrefix = (tabId: number): string => `${KEY_PREFIX}${tabId}:`;

async function frameEntriesForTab(tabId: number): Promise<Array<[string, Counts]>> {
  const all = await chrome.storage.session.get(null);
  return Object.entries(all).filter(([key]) => key.startsWith(tabPrefix(tabId))) as Array<[string, Counts]>;
}

async function tabCounts(tabId: number): Promise<Counts> {
  return sumStatusCounts((await frameEntriesForTab(tabId)).map(([, counts]) => counts));
}

async function updateBadge(tabId: number): Promise<void> {
  const { intervening } = await tabCounts(tabId);
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
    await chrome.action.setBadgeText({ tabId, text: intervening > 0 ? "!" : "" });
  } catch {
    // tab closed between the report and now
  }
}

async function recordFrame(tabId: number, frameId: number, counts: Counts): Promise<void> {
  const key = frameKey(tabId, frameId);
  const empty = Object.values(counts).every((n) => n === 0);
  if (empty) await chrome.storage.session.remove(key);
  else await chrome.storage.session.set({ [key]: counts });
  await updateBadge(tabId);
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!isFlashGuardMessage(message)) return;

  if (message.type === "flashguard:report-status") {
    const tabId = sender.tab?.id;
    if (tabId === undefined) return;
    void recordFrame(tabId, sender.frameId ?? 0, message.videosByState);
    return;
  }

  if (message.type === "flashguard:get-tab-status") {
    void tabCounts(message.tabId).then((videosByState) => {
      const response: TabStatusResponse = { videosByState };
      sendResponse(response);
    });
    return true; // async sendResponse
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void frameEntriesForTab(tabId).then((entries) => chrome.storage.session.remove(entries.map(([key]) => key)));
});

chrome.runtime.onInstalled.addListener(() => {
  void (async () => {
    const existing = await getSettings();
    if (existing.version !== DEFAULT_SETTINGS.version) {
      await setSettings(DEFAULT_SETTINGS);
    }
  })();
});
