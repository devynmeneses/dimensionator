/**
 * Getting image files into a tab: dropping them from Finder, and turning a
 * file into a loaded source with an error message people can act on.
 */

import { SETTINGS } from "../settings.js";
import { prepareSource } from "../render.js";
import { isImageFile } from "../batch/run-batch.js";

/** "PNG, JPG or WebP", from settings.batch.imageExtensions. */
export const IMAGE_FORMATS = (() => {
  const names = [...new Set(SETTINGS.batch.imageExtensions.map((ext) => {
    const name = ext.replace(".", "").toUpperCase();
    return name === "JPEG" ? "JPG" : name === "WEBP" ? "WebP" : name;
  }))];
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names[0];
})();

/**
 * Loads and cleans one image file. Throws an Error whose message says what
 * went wrong and what to do, e.g. "notes.txt isn't an image — use PNG, JPG or WebP".
 */
export async function loadImageFile(file) {
  if (!isImageFile(file)) throw new Error(`${file.name} isn't an image — use ${IMAGE_FORMATS}`);
  try {
    return await prepareSource(file);
  } catch (error) {
    console.error(error);
    throw new Error(`${file.name} couldn't be opened — it may be damaged. Try re-saving it as ${IMAGE_FORMATS}`);
  }
}

/**
 * Lets files be dropped anywhere on `area` (a whole tab). While files are
 * dragged over it, the area gets the "drag-over" class and shows `label`.
 * `onFiles(files)` gets the dropped files.
 */
export function enableFileDrop(area, label, onFiles) {
  area.dataset.dropLabel = label;
  let depth = 0; // dragenter/dragleave fire for every child, so count them

  const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes("Files");
  const setOver = (over) => area.classList.toggle("drag-over", over);

  area.addEventListener("dragenter", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth++;
    setOver(true);
  });
  area.addEventListener("dragover", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  });
  area.addEventListener("dragleave", () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) setOver(false);
  });
  area.addEventListener("drop", (event) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    depth = 0;
    setOver(false);
    const files = [...event.dataTransfer.files];
    if (files.length) onFiles(files);
  });
}

/**
 * A file dropped where nothing accepts it would make the browser open it and
 * leave the app (losing any work), so those drops are ignored.
 */
export function blockStrayDrops() {
  for (const type of ["dragover", "drop"]) {
    window.addEventListener(type, (event) => {
      if (!event.defaultPrevented) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
      }
    });
  }
}
