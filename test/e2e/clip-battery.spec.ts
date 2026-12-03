// The clip battery: real ffmpeg-rendered video, decoded by real Chrome,
// analyzed by the real built extension. SPEC.md §9.2-§9.3.
//
// Prerequisites: `npm run clips` (ffmpeg) to write test/clips/*.mp4, and
// `npm run build`. Clips that haven't been generated are skipped, not failed.
//
// Each clip plays once, unlooped, at exactly 640x480 CSS px. A hazard passes
// if FlashGuard's filter is applied before the clip ends; a safe clip passes
// if it never is. Results are written to test/results/clip-battery.json and
// test/results/clip-battery.md (the results table SPEC.md §9.3 asks for).
//
// Latency (SPEC.md §9.3/§9.4): measured on the video's own clock, from the
// frame at which the hazard condition is first satisfied (the Nth alternating
// transition, N = the preset's hazardTransitionsPerSec, i.e. 7 on Low) to the
// moment the filter lands on the <video>. For the square-wave clips that
// frame is exact (transitions every half period, the first one half a period
// in); for the ramped/soft clips (H7, H8) it is the same nominal estimate.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext } from "@playwright/test";
import { SENSITIVITY_PRESETS } from "../../src/detection/config";
import type { Sensitivity } from "../../src/detection/types";
import { test, expect } from "./fixtures";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CLIPS_DIR = path.join(ROOT, "test/clips");
const RESULTS_DIR = path.join(ROOT, "test/results");
// One JSON file per run, so results survive Playwright restarting its worker
// after a failed test; afterAll builds the table from every file here.
const ROWS_DIR = path.join(RESULTS_DIR, "clip-battery");
const BASE_URL = "http://localhost:8743";
const INTERVENTION_FILTER = "brightness(0.08)"; // every mode applies it (intervention.ts FILTERS)

type Expected = "hazard" | "safe";
interface ManifestClip {
  id: string;
  file: string;
  description: string;
  expected: Expected | Partial<Record<Sensitivity, Expected>>;
}

/** Flash frequency per clip (Hz), for the latency reference point. From tools/generate-clips.sh. */
const HZ: Record<string, number> = {
  H1: 5, H2: 6, H3: 16, H4: 20, H5: 24, H6: 5, H7: 4, H8: 5, H9: 10,
  S1: 1, S2: 2, S3: 3, S4: 0.25, S6: 5, S7: 5, S8: 5, S9: 5,
};

interface Row {
  id: string;
  sensitivity: Sensitivity;
  description: string;
  expected: Expected;
  actual: Expected;
  latencyMs: number | null;
  pass: boolean;
}

const manifest = JSON.parse(readFileSync(path.join(CLIPS_DIR, "manifest.json"), "utf8")) as { clips: ManifestClip[] };

// One run per (clip, sensitivity) that the manifest gives an expectation for.
// Plain "hazard"/"safe" is the Low (WCAG) column, SPEC.md §9.2.
const runs: Array<{ clip: ManifestClip; sensitivity: Sensitivity; expected: Expected }> = [];
for (const clip of manifest.clips) {
  if (typeof clip.expected === "string") {
    runs.push({ clip, sensitivity: "low", expected: clip.expected });
  } else {
    for (const [sensitivity, expected] of Object.entries(clip.expected)) {
      runs.push({ clip, sensitivity: sensitivity as Sensitivity, expected: expected as Expected });
    }
  }
}

async function setSensitivity(context: BrowserContext, sensitivity: Sensitivity): Promise<void> {
  let [worker] = context.serviceWorkers();
  if (!worker) worker = await context.waitForEvent("serviceworker");
  await worker.evaluate(async (s) => {
    const stored = (await chrome.storage.local.get("settings"))["settings"] ?? {};
    await chrome.storage.local.set({ settings: { ...stored, version: 1, enabled: true, sensitivity: s, allowedHosts: [] } });
  }, sensitivity);
}

for (const { clip, sensitivity, expected } of runs) {
  test(`${clip.id} (${sensitivity}): ${clip.description} -> ${expected}`, async ({ context }) => {
    test.skip(!existsSync(path.join(CLIPS_DIR, clip.file)), `${clip.file} missing — run \`npm run clips\``);
    test.setTimeout(30_000);

    await setSensitivity(context, sensitivity);
    const page = await context.newPage();
    await page.goto(`${BASE_URL}/clip.html?src=${encodeURIComponent(clip.file)}`);

    // Watch the video's inline style from inside the page, so the moment the
    // filter lands is recorded on the video's own clock, then play once.
    const outcome = await page.evaluate(async (filter) => {
      const video = document.getElementById("v") as HTMLVideoElement;
      let engagedAtMediaS: number | null = null;
      const observer = new MutationObserver(() => {
        if (engagedAtMediaS === null && video.style.filter.includes(filter)) engagedAtMediaS = video.currentTime;
      });
      observer.observe(video, { attributes: true, attributeFilter: ["style"] });
      await new Promise<void>((resolve, reject) => {
        video.addEventListener("ended", () => resolve(), { once: true });
        video.addEventListener("error", () => reject(new Error("video failed to load")), { once: true });
        video.play().catch(reject);
      });
      await new Promise((r) => setTimeout(r, 300)); // let a last-frame engagement land
      observer.disconnect();
      return { engagedAtMediaS };
    }, INTERVENTION_FILTER);

    const actual: Expected = outcome.engagedAtMediaS === null ? "safe" : "hazard";
    const hz = HZ[clip.id];
    const n = SENSITIVITY_PRESETS[sensitivity].hazardTransitionsPerSec;
    const latencyMs =
      actual === "hazard" && hz !== undefined && outcome.engagedAtMediaS !== null
        ? Math.round(outcome.engagedAtMediaS * 1000 - (n * 500) / hz)
        : null;

    const row: Row = { id: clip.id, sensitivity, description: clip.description, expected, actual, latencyMs, pass: actual === expected };
    mkdirSync(ROWS_DIR, { recursive: true });
    writeFileSync(path.join(ROWS_DIR, `${clip.id}-${sensitivity}.json`), JSON.stringify(row));
    await page.close();

    expect(actual, `${clip.id} under ${sensitivity}`).toBe(expected);
  });
}

test.afterAll(() => {
  if (!existsSync(ROWS_DIR)) return;
  const rows = readdirSync(ROWS_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(path.join(ROWS_DIR, f), "utf8")) as Row);
  if (rows.length === 0) return;
  rows.sort((a, b) => a.id.localeCompare(b.id) || a.sensitivity.localeCompare(b.sensitivity));
  writeFileSync(path.join(RESULTS_DIR, "clip-battery.json"), `${JSON.stringify(rows, null, 2)}\n`);

  const hazards = rows.filter((r) => r.expected === "hazard");
  const safes = rows.filter((r) => r.expected === "safe");
  const latencies = hazards.map((r) => r.latencyMs).filter((l): l is number => l !== null);
  const md = [
    "| Clip | Sensitivity | Description | Expected | Actual | Latency (ms) | Result |",
    "|---|---|---|---|---|---|---|",
    ...rows.map(
      (r) =>
        `| ${r.id} | ${r.sensitivity} | ${r.description} | ${r.expected} | ${r.actual} | ${r.latencyMs ?? "—"} | ${r.pass ? "PASS" : "FAIL"} |`,
    ),
    "",
    `Hazards detected: ${hazards.filter((r) => r.pass).length}/${hazards.length}. ` +
      `False positives: ${safes.filter((r) => !r.pass).length}/${safes.length}. ` +
      (latencies.length ? `Latency: max ${Math.max(...latencies)} ms, median ${latencies.sort((a, b) => a - b)[Math.floor(latencies.length / 2)]} ms.` : ""),
    "",
  ].join("\n");
  writeFileSync(path.join(RESULTS_DIR, "clip-battery.md"), md);
});
