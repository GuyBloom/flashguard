import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings, siteHostname } from "../../src/shared/settings";

describe("parseSettings", () => {
  it("falls back to defaults for undefined/corrupt data (SPEC.md §7)", () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings("garbage")).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(42)).toEqual(DEFAULT_SETTINGS);
  });

  it("falls back per-field for an invalid enum value instead of discarding everything", () => {
    const result = parseSettings({ mode: "cover", sensitivity: "standard", allowedHosts: ["example.test"] });
    expect(result.mode).toBe(DEFAULT_SETTINGS.mode);
    expect(result.sensitivity).toBe(DEFAULT_SETTINGS.sensitivity);
    expect(result.allowedHosts).toEqual(["example.test"]);
  });

  it("passes through valid data unchanged", () => {
    const valid = { version: 1, enabled: false, sensitivity: "high", mode: "freeze", allowedHosts: ["a.test"], debugHud: true, hideUnanalyzable: true };
    expect(parseSettings(valid)).toEqual(valid);
  });

  it("defaults 'Hide videos FlashGuard can't check' to off, and keeps it on older saved settings (SPEC.md §5.7)", () => {
    expect(DEFAULT_SETTINGS.hideUnanalyzable).toBe(false);
    // Settings saved before this field existed migrate without losing anything else.
    const older = { version: 1, enabled: true, sensitivity: "high", mode: "dim", allowedHosts: ["a.test"], debugHud: false };
    expect(parseSettings(older)).toEqual({ ...older, hideUnanalyzable: false });
    expect(parseSettings({ hideUnanalyzable: "yes" }).hideUnanalyzable).toBe(false);
  });

  it("drops empty hostnames from the whitelist (bug: \"Protection is off for .\")", () => {
    expect(parseSettings({ allowedHosts: ["", "a.test", ""] }).allowedHosts).toEqual(["a.test"]);
  });
});

describe("siteHostname", () => {
  const origins = (...list: string[]) => Object.assign([...list], { contains: (o: string) => list.includes(o), item: (i: number) => list[i] ?? null }) as unknown as DOMStringList;

  it("uses the frame's own hostname in the top frame", () => {
    expect(siteHostname({ hostname: "www.youtube.com", ancestorOrigins: origins() })).toBe("www.youtube.com");
  });

  it("uses the top-level site from inside an embedded player iframe", () => {
    expect(siteHostname({ hostname: "player.vimeo.com", ancestorOrigins: origins("https://blog.test", "https://news.test") })).toBe("news.test");
  });

  it("never returns \"\" for an about:blank iframe under a real page", () => {
    expect(siteHostname({ hostname: "", ancestorOrigins: origins("https://www.youtube.com") })).toBe("www.youtube.com");
  });

  it("falls back to its own hostname when the top origin is opaque", () => {
    expect(siteHostname({ hostname: "a.test", ancestorOrigins: origins("null") })).toBe("a.test");
  });
});
