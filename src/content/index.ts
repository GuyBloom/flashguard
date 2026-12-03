// Entry point: finds videos, wires everything. SPEC.md §3.
//
// A FlashGuard failure must never break the host page (SPEC.md §8), so the
// whole entry point is wrapped in try/catch.

import { emptyStatusCounts, isFlashGuardMessage, type ReportStatusMessage, type StatusResponse } from "../shared/messages";
import { allowHost, getSettings, onSettingsChanged, siteHostname } from "../shared/settings";
import { VideoRegistry } from "./video-registry";

async function main(): Promise<void> {
  const settings = await getSettings();

  const registry = new VideoRegistry(settings, {
    onStateChange: () => scheduleReport(),
    onAllowSiteRequested: () => {
      // The top-level site, not this frame's host: from inside an embedded
      // player or about:blank iframe, location.hostname is the wrong site (or "").
      void allowHost(siteHostname()); // setSettings() picks this up live via onSettingsChanged
    },
  });

  // Every frame reports its own counts to the service worker, which sums
  // them per tab for the popup's status line and the toolbar badge
  // (SPEC.md §6.2). Before this, the popup asked the tab directly and took
  // whichever frame answered first -- often an iframe with no videos, so the
  // status line always read "No flashing detected".
  const sendReport = (videosByState: StatusResponse["videosByState"]): void => {
    const message: ReportStatusMessage = { type: "flashguard:report-status", videosByState };
    chrome.runtime.sendMessage(message).catch(() => undefined); // worker asleep/reloading: next change re-reports
  };
  let reportScheduled = false;
  function scheduleReport(): void {
    if (reportScheduled) return;
    reportScheduled = true;
    queueMicrotask(() => {
      reportScheduled = false;
      sendReport(registry.getStatusCounts());
    });
  }
  // A frame that goes away (navigation, iframe removed, bfcache) clears its counts.
  window.addEventListener("pagehide", () => sendReport(emptyStatusCounts()));
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) scheduleReport();
  });

  if (settings.enabled) registry.start();
  scheduleReport();

  onSettingsChanged((next) => {
    if (next.enabled && !settings.enabled) registry.start();
    if (!next.enabled && settings.enabled) registry.stop();
    settings.enabled = next.enabled;
    registry.updateSettings(next);
    scheduleReport();
  });

  // The popup has no `tabs` permission, so it asks the content script for
  // the hostname and status instead (SPEC.md §3, §6.2).
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!isFlashGuardMessage(message)) return;
    if (message.type === "flashguard:get-status") {
      const response: StatusResponse = { hostname: siteHostname(), videosByState: registry.getStatusCounts() };
      sendResponse(response);
    } else if (message.type === "flashguard:show-all") {
      registry.showAll(); // state changes re-report counts via onStateChange
      sendResponse({ ok: true });
    }
  });
}

main().catch((error: unknown) => {
  console.error("[FlashGuard] content script failed to initialize", error);
});
