// Popup UI. SPEC.md §6.2. Visual language borrowed from figma-project
// (../shared/theme.css + ../shared/icons.ts) so this looks like the
// intended design, not a bare functional placeholder.

import type { Sensitivity } from "../detection/types";
import { icon } from "../shared/icons";
import type { GetStatusRequest, GetTabStatusRequest, ShowAllRequest, StatusResponse, TabStatusResponse } from "../shared/messages";
import { pageStatus, type PageStatus } from "./page-status";
import { isHostAllowed, type InterventionMode, type Settings, getSettings, onSettingsChanged, setSettings } from "../shared/settings";

const MODES: { value: InterventionMode; label: string }[] = [
  { value: "blur", label: "Blur" },
  { value: "dim", label: "Dim" },
  { value: "freeze", label: "Freeze" },
];
const SENSITIVITIES: Sensitivity[] = ["low", "balanced", "high"];

async function queryActiveTabStatus(): Promise<StatusResponse | null> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return null;
    // Hostname from the top frame only (frameId 0): without it, whichever
    // frame answered first won, and an about:blank iframe gave hostname ""
    // ("Protection is off for ."). Video counts come from the service
    // worker, which sums every frame's report -- videos often live in iframes.
    const request: GetStatusRequest = { type: "flashguard:get-status" };
    const tabRequest: GetTabStatusRequest = { type: "flashguard:get-tab-status", tabId: tab.id };
    const [top, tabStatus] = await Promise.all([
      chrome.tabs.sendMessage(tab.id, request, { frameId: 0 }) as Promise<StatusResponse | undefined>,
      (chrome.runtime.sendMessage(tabRequest) as Promise<TabStatusResponse | undefined>).catch(() => undefined),
    ]);
    if (!top) return null;
    return { hostname: top.hostname, videosByState: tabStatus?.videosByState ?? top.videosByState };
  } catch {
    return null; // no content script on this page (chrome://, not yet loaded, etc.)
  }
}

/** Asks every frame of the active tab to reveal every video FlashGuard is hiding. */
async function showEverythingOnActiveTab(): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    const request: ShowAllRequest = { type: "flashguard:show-all" };
    await chrome.tabs.sendMessage(tab.id, request); // no frameId: delivered to every frame
    await new Promise((resolve) => setTimeout(resolve, 150)); // let frames re-report their counts
  } catch {
    // no content script on this page
  }
}

function toggle(checked: boolean, label: string, onChange: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.role = "switch";
  button.className = `toggle${checked ? " toggle--on" : ""}`;
  button.setAttribute("aria-checked", String(checked));
  button.setAttribute("aria-label", label);
  button.appendChild(document.createElement("span"));
  button.addEventListener("click", onChange);
  return button;
}

function statusBadge(type: PageStatus["tone"], text: string): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = `status status--${type}`;
  span.textContent = text;
  return span;
}

async function render(): Promise<void> {
  const app = document.getElementById("app");
  if (!app) return;

  const [settings, status] = await Promise.all([getSettings(), queryActiveTabStatus()]);
  const update = (patch: Partial<Settings>) => setSettings({ ...settings, ...patch }).then(render);

  app.replaceChildren();

  // --- header -----------------------------------------------------------
  const header = document.createElement("header");
  header.className = "popup-header";
  const logo = document.createElement("div");
  logo.className = "logo-box";
  logo.appendChild(icon("shield", 19));
  const brand = document.createElement("div");
  brand.className = "popup-brand";
  const brandName = document.createElement("strong");
  brandName.textContent = "FlashGuard";
  const brandSub = document.createElement("span");
  brandSub.textContent = "Flash protection for your browser.";
  brand.append(brandName, brandSub);
  header.append(logo, brand);
  app.appendChild(header);

  const body = document.createElement("div");
  body.className = "popup-body";
  app.appendChild(body);

  // --- protection card ----------------------------------------------------
  const protectionCard = document.createElement("section");
  protectionCard.className = `protection-card${settings.enabled ? "" : " protection-card--off"}`;
  const protectionHeading = document.createElement("div");
  const protectionKicker = document.createElement("span");
  protectionKicker.className = "section-kicker";
  protectionKicker.textContent = "PRIMARY CONTROL";
  const protectionTitle = document.createElement("h2");
  protectionTitle.textContent = "FlashGuard Protection";
  protectionHeading.append(protectionKicker, protectionTitle);
  const protectionToggle = toggle(settings.enabled, "Toggle FlashGuard protection", () => update({ enabled: !settings.enabled }));
  const protectionNote = document.createElement("p");
  protectionNote.appendChild(icon(settings.enabled ? "check" : "warning", 14));
  protectionNote.append(settings.enabled ? "Protection is active." : "Protection is off. Flashing content will not be filtered.");
  protectionCard.append(protectionHeading, protectionToggle, protectionNote);
  body.appendChild(protectionCard);

  // --- current page: one status line, page-level controls ------------------
  const current = pageStatus(settings, status);
  const siteCard = document.createElement("section");
  siteCard.className = "site-card";
  const siteKicker = document.createElement("span");
  siteKicker.className = "section-kicker";
  siteKicker.textContent = "CURRENT WEBSITE";
  const siteName = document.createElement("strong");
  siteName.textContent = status?.hostname || "This page";
  const statusLine = document.createElement("p");
  statusLine.className = "status-line";
  statusLine.setAttribute("role", "status");
  statusLine.append(statusBadge(current.tone, current.label), current.detail);
  siteCard.append(siteKicker, siteName, statusLine);

  // "Show everything on this page": the page-level control SPEC.md §6.2 asks
  // for, so there's a way out even when the hidden video is fullscreen and
  // its own overlay (with "Show anyway") can't render.
  const hiding =
    (status?.videosByState.intervening ?? 0) > 0 || (settings.hideUnanalyzable && (status?.videosByState.unanalyzable ?? 0) > 0);
  if (settings.enabled && status && hiding && !isHostAllowed(settings, status.hostname)) {
    const showAll = document.createElement("button");
    showAll.type = "button";
    showAll.className = "button button--primary full-width";
    showAll.textContent = "Show everything on this page";
    showAll.addEventListener("click", () => {
      void showEverythingOnActiveTab().then(render);
    });
    siteCard.appendChild(showAll);
  }

  if (status?.hostname) {
    const allowed = isHostAllowed(settings, status.hostname);
    const siteButton = document.createElement("button");
    siteButton.type = "button";
    siteButton.className = "button full-width button--secondary";
    siteButton.textContent = allowed ? "Restore protection" : "Trust this site";
    siteButton.addEventListener("click", () =>
      update({
        allowedHosts: allowed
          ? settings.allowedHosts.filter((h) => h !== status.hostname)
          : [...settings.allowedHosts, status.hostname],
      }),
    );
    siteCard.appendChild(siteButton);
  }
  body.appendChild(siteCard);

  // --- intervention mode ---------------------------------------------------
  const modeSection = document.createElement("section");
  const modeKicker = document.createElement("span");
  modeKicker.className = "section-kicker";
  modeKicker.textContent = "INTERVENTION MODE";
  const modeOptions = document.createElement("div");
  modeOptions.className = "mode-options";
  for (const { value, label } of MODES) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = settings.mode === value ? "selected" : "";
    button.textContent = label;
    button.addEventListener("click", () => update({ mode: value }));
    modeOptions.appendChild(button);
  }
  modeSection.append(modeKicker, modeOptions);
  body.appendChild(modeSection);

  // --- sensitivity -----------------------------------------------------------
  const sensSection = document.createElement("section");
  const sensKicker = document.createElement("span");
  sensKicker.className = "section-kicker";
  sensKicker.textContent = "SENSITIVITY";
  const sensInput = document.createElement("input");
  sensInput.type = "range";
  sensInput.className = "sensitivity";
  sensInput.min = "0";
  sensInput.max = "2";
  sensInput.step = "1";
  sensInput.value = String(SENSITIVITIES.indexOf(settings.sensitivity));
  sensInput.setAttribute("aria-label", "Detection sensitivity");
  sensInput.addEventListener("change", () => {
    const next = SENSITIVITIES[Number(sensInput.value)];
    if (next) update({ sensitivity: next });
  });
  const sensLabels = document.createElement("div");
  sensLabels.className = "range-labels";
  sensLabels.innerHTML = "<span>Low</span><span>Balanced</span><span>High</span>";
  sensSection.append(sensKicker, sensInput, sensLabels);
  body.appendChild(sensSection);

  // --- debug HUD -------------------------------------------------------------
  const hudRow = document.createElement("div");
  hudRow.className = "settings-toggle";
  const hudText = document.createElement("div");
  const hudStrong = document.createElement("strong");
  hudStrong.textContent = "Debug HUD";
  const hudHelper = document.createElement("p");
  hudHelper.className = "helper";
  hudHelper.textContent = "Shows live fps, grid, and flash stats on analyzed video.";
  hudText.append(hudStrong, hudHelper);
  const hudToggle = toggle(settings.debugHud, "Toggle debug HUD", () => update({ debugHud: !settings.debugHud }));
  hudRow.append(hudText, hudToggle);
  body.appendChild(hudRow);

  // --- more settings link -----------------------------------------------------
  const optionsLink = document.createElement("button");
  optionsLink.type = "button";
  optionsLink.className = "settings-link";
  optionsLink.append("More settings");
  optionsLink.appendChild(icon("chevron", 14));
  optionsLink.addEventListener("click", () => chrome.runtime.openOptionsPage());
  body.appendChild(optionsLink);

  // --- footer -----------------------------------------------------------------
  const footer = document.createElement("footer");
  footer.className = "popup-footer";
  footer.innerHTML = "<span>FlashGuard v0.1.0</span><span>WCAG 2.3.1-based</span>";
  app.appendChild(footer);
}

render().catch((error: unknown) => {
  console.error("[FlashGuard] popup failed to initialize", error);
});

onSettingsChanged(() => {
  render().catch((error: unknown) => {
    console.error("[FlashGuard] popup failed to re-render", error);
  });
});
