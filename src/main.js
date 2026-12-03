/**
 * App entry point. Loaded by index.html.
 *
 * Folder guide:
 *   settings.js      ← all the numbers you might want to tweak
 *   outputs/         ← one file per output type (Silo, Web, DIM) + the list of them
 *   core/            ← image logic: finding the plant, placing it, drawing lines
 *   batch/           ← CSV reading and folder processing
 *   ui/              ← page wiring (buttons, previews, logs)
 *   naming.js        ← output file-name rules
 *   render.js        ← image file → output file (shared by every tab)
 *   download.js      ← saving files / building ZIPs
 */

import { SETTINGS } from "./settings.js";
import { setupImagesMode } from "./ui/images-mode.js";
import { setupMultipackMode } from "./ui/multipack-mode.js";
import { setupPotMode } from "./ui/pot-mode.js";
import { setupBatchMode } from "./ui/batch-mode.js";
import { setupThemePicker } from "./ui/theme-picker.js";
import { blockStrayDrops } from "./ui/files.js";

document.getElementById("load-warning").remove();

// The label font must be loaded before anything is drawn with it.
await document.fonts.load(`64px "${SETTINGS.dim.font}"`);

setupThemePicker();
blockStrayDrops();
setupTabs();
setupImagesMode();
setupMultipackMode();
setupPotMode();
setupBatchMode();
setupRadioGroups();

/** Tabs follow the ARIA tabs pattern: one Tab stop, ← / → (and Home / End) move between tabs. */
function setupTabs() {
  const tabs = [...document.querySelectorAll(".tab")];
  const activate = (tab) => {
    for (const other of tabs) {
      const isActive = other === tab;
      other.classList.toggle("active", isActive);
      other.setAttribute("aria-selected", String(isActive));
      other.tabIndex = isActive ? 0 : -1;
      document.getElementById(other.dataset.panel).classList.toggle("active", isActive);
    }
  };
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener("click", () => activate(tab));
    tab.addEventListener("keydown", (event) => {
      const target = {
        ArrowRight: tabs[(index + 1) % tabs.length],
        ArrowLeft: tabs[(index - 1 + tabs.length) % tabs.length],
        Home: tabs[0],
        End: tabs.at(-1),
      }[event.key];
      if (!target) return;
      event.preventDefault();
      activate(target);
      target.focus();
    });
  }
}

/** Button rows with role="radiogroup" (pack sizes, arrange / dim preview): ← / → pick the neighbour. */
function setupRadioGroups() {
  document.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const radio = event.target.closest?.('[role="radiogroup"] [role="radio"]');
    if (!radio) return;
    const radios = [...radio.parentElement.querySelectorAll('[role="radio"]')];
    const step = event.key === "ArrowRight" ? 1 : -1;
    const next = radios[(radios.indexOf(radio) + step + radios.length) % radios.length];
    event.preventDefault();
    event.stopPropagation();
    next.click();
    next.focus();
  }, true);
}
