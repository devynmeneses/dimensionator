/**
 * "Multi-packs" tab: pick one plant image and a pack size, see the
 * arrangement, download it as a 2200×2200 JPEG.
 * The arranging itself lives in outputs/multipack.js.
 */

import { SETTINGS } from "../settings.js";
import { PACK_SIZES, multipackOutput } from "../outputs/multipack.js";
import { downloadBlob } from "../download.js";
import { renderToFile } from "../render.js";
import { enableFileDrop, loadImageFile } from "./files.js";
import { createPreview } from "./preview.js";
import { createAdvancedSettings, createCenterSwitch } from "./advanced-settings.js";

export function setupMultipackMode() {
  const fileButton = document.getElementById("multipack-file-button");
  const fileInput = document.getElementById("multipack-file-input");
  const fileName = document.getElementById("multipack-file-name");
  const countPills = document.getElementById("multipack-counts");
  const downloadButton = document.getElementById("multipack-download");
  const preview = createPreview(
    document.getElementById("multipack-preview"),
    document.getElementById("multipack-preview-caption"),
  );

  /** The loaded + analyzed image, or null. */
  let source = null;
  let count = PACK_SIZES.includes(SETTINGS.multipack.defaultCount)
    ? SETTINGS.multipack.defaultCount
    : PACK_SIZES[0];

  // One button per pack size.
  const countButtons = PACK_SIZES.map((size) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = size;
    button.setAttribute("role", "radio");
    button.setAttribute("aria-label", `${size}-pack`);
    button.addEventListener("click", () => {
      count = size;
      refresh();
    });
    countPills.append(button);
    return button;
  });

  const advanced = createAdvancedSettings(document.getElementById("multipack-advanced"));
  const centering = createCenterSwitch(advanced.body, () => {
    advanced.setSummary(centering.isOn() ? "centered by plant" : "");
    refresh();
  });
  const renderOptions = () => (centering.isOn() ? { centerOn: centering.centerOn() } : {});

  fileButton.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    fileInput.value = ""; // so choosing the same file again still fires "change"
    if (file) await loadFile(file);
  });
  enableFileDrop(document.getElementById("multipack"), "Drop a plant image", (files) => loadFile(files[0]));

  async function loadFile(file) {
    source?.image.close();
    source = null;
    fileName.textContent = `Loading ${file.name}…`;
    fileName.classList.remove("error-text");
    refresh();

    try {
      source = await loadImageFile(file);
      fileName.textContent = file.name;
    } catch (error) {
      fileName.textContent = `${error.message}.`;
      fileName.classList.add("error-text");
    }
    refresh();
  }

  downloadButton.addEventListener("click", async () => {
    // The button stays clickable, so say what's missing instead of doing nothing.
    if (!source) {
      fileName.textContent = "Choose a plant image first, or drop one on this tab.";
      fileName.classList.add("error-text");
      fileButton.focus();
      return;
    }
    downloadButton.disabled = true;
    try {
      const file = await renderToFile(multipackOutput(count), source, {}, renderOptions());
      downloadBlob(file.blob, file.name);
    } finally {
      downloadButton.disabled = false;
    }
  });

  function refresh() {
    countButtons.forEach((button, i) => button.setAttribute("aria-checked", String(PACK_SIZES[i] === count)));

    if (source) {
      preview.show(multipackOutput(count), source, {}, renderOptions());
    } else {
      preview.clear();
    }
  }

  refresh();
}
