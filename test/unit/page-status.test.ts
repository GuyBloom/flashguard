import { describe, expect, it } from "vitest";
import { pageStatus } from "../../src/popup/page-status";
import { emptyStatusCounts } from "../../src/shared/messages";
import { DEFAULT_SETTINGS } from "../../src/shared/settings";

// The popup's single status line (merged from the old site badge + STATUS row
// after peer review 3 found users had to read two places). SPEC.md §6.2.
const status = (counts: Partial<ReturnType<typeof emptyStatusCounts>>, hostname = "example.test") => ({
  hostname,
  videosByState: { ...emptyStatusCounts(), ...counts },
});

describe("pageStatus", () => {
  it("says protection is off when FlashGuard is disabled, whatever the page holds", () => {
    expect(pageStatus({ ...DEFAULT_SETTINGS, enabled: false }, status({ intervening: 2 }))).toMatchObject({ tone: "off", label: "Off" });
  });

  it("never implies a page is safe when the content script can't run there", () => {
    expect(pageStatus(DEFAULT_SETTINGS, null)).toMatchObject({ tone: "off", label: "Unavailable" });
  });

  it("says the site is excluded when it is on the whitelist", () => {
    expect(pageStatus({ ...DEFAULT_SETTINGS, allowedHosts: ["example.test"] }, status({ intervening: 1 }))).toMatchObject({
      tone: "off",
      label: "Excluded",
    });
  });

  it("puts protection state and the hidden count on one line", () => {
    expect(pageStatus(DEFAULT_SETTINGS, status({ intervening: 1 }))).toEqual({ tone: "alert", label: "Protected", detail: "1 video hidden" });
    expect(pageStatus(DEFAULT_SETTINGS, status({ intervening: 2, unanalyzable: 1 })).detail).toBe("2 videos hidden, 1 video can't be checked");
  });

  it("reports videos it can't check instead of calling the page safe", () => {
    expect(pageStatus(DEFAULT_SETTINGS, status({ unanalyzable: 3, analyzing: 1 }))).toEqual({
      tone: "warning",
      label: "Protected",
      detail: "3 videos can't be checked",
    });
  });

  it("acknowledges videos the user chose to show anyway", () => {
    expect(pageStatus(DEFAULT_SETTINGS, status({ allowed: 1 })).detail).toBe("1 video shown anyway until reload");
  });

  it("says no flashing detected only when nothing is hidden, unchecked or overridden", () => {
    expect(pageStatus(DEFAULT_SETTINGS, status({ analyzing: 2 }))).toEqual({ tone: "active", label: "Protected", detail: "No flashing detected" });
  });
});
