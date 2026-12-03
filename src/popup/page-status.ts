// The popup's single status line for the current page. Pure (no DOM, no
// chrome.*), so it is unit-tested directly. SPEC.md §6.2.

import type { StatusResponse } from "../shared/messages";
import { isHostAllowed, type Settings } from "../shared/settings";

/**
 * One status line for the current page (Weekly 4 / peer review 3: the old
 * popup made users read two places, a site badge and a separate STATUS row).
 * `tone` picks the pill colour; `label` is the short state, `detail` the rest.
 */
export interface PageStatus {
  tone: "active" | "alert" | "warning" | "off";
  label: string;
  detail: string;
}

export function pageStatus(settings: Settings, status: StatusResponse | null): PageStatus {
  if (!settings.enabled) return { tone: "off", label: "Off", detail: "Protection is off. Flashing content will not be filtered." };
  if (!status) return { tone: "off", label: "Unavailable", detail: "FlashGuard can't run on this page (browser and extension pages)." };
  if (isHostAllowed(settings, status.hostname)) {
    return { tone: "off", label: "Excluded", detail: "You trusted this site, so FlashGuard isn't checking its videos." };
  }
  const { intervening, unanalyzable, allowed } = status.videosByState;
  const plural = (n: number) => `${n} video${n === 1 ? "" : "s"}`;
  if (intervening > 0) {
    const extra = unanalyzable > 0 ? `, ${plural(unanalyzable)} can't be checked` : "";
    return { tone: "alert", label: "Protected", detail: `${plural(intervening)} hidden${extra}` };
  }
  if (unanalyzable > 0) return { tone: "warning", label: "Protected", detail: `${plural(unanalyzable)} can't be checked` };
  if (allowed > 0) return { tone: "active", label: "Protected", detail: `${plural(allowed)} shown anyway until reload` };
  return { tone: "active", label: "Protected", detail: "No flashing detected" };
}

