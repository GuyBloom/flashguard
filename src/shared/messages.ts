// Typed messages between content scripts, the popup, and the service
// worker. No `tabs`/`webRequest` permission, so the popup asks the content
// script for the hostname by message instead. SPEC.md §3, §6.2.

import type { VideoState } from "../content/video-registry";

export interface GetStatusRequest {
  type: "flashguard:get-status";
}

export interface StatusResponse {
  hostname: string;
  videosByState: Record<VideoState, number>;
}

/** Content script (any frame) -> service worker: this frame's per-state video counts. */
export interface ReportStatusMessage {
  type: "flashguard:report-status";
  videosByState: Record<VideoState, number>;
}

/** Popup -> service worker: summed counts across every frame of a tab. */
export interface GetTabStatusRequest {
  type: "flashguard:get-tab-status";
  tabId: number;
}

export interface TabStatusResponse {
  videosByState: Record<VideoState, number>;
}

/**
 * Popup -> every frame of a tab: reveal every video FlashGuard is hiding
 * ("Show everything on this page", SPEC.md §6.2). Like "Show anyway", it lasts
 * until the page reloads.
 */
export interface ShowAllRequest {
  type: "flashguard:show-all";
}

export type FlashGuardMessage = GetStatusRequest | ReportStatusMessage | GetTabStatusRequest | ShowAllRequest;

export function emptyStatusCounts(): Record<VideoState, number> {
  return { idle: 0, analyzing: 0, intervening: 0, unanalyzable: 0, allowed: 0 };
}

/** Sums per-frame counts into one per-tab total (SPEC.md §6.2: status covers all frames). */
export function sumStatusCounts(frames: Iterable<Partial<Record<VideoState, number>>>): Record<VideoState, number> {
  const total = emptyStatusCounts();
  for (const frame of frames) {
    for (const key of Object.keys(total) as VideoState[]) total[key] += frame[key] ?? 0;
  }
  return total;
}

export function isFlashGuardMessage(value: unknown): value is FlashGuardMessage {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    typeof (value as { type: unknown }).type === "string" &&
    (value as { type: string }).type.startsWith("flashguard:")
  );
}
