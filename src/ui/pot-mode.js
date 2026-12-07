/**
 * "Editor" tab: load a clipped plant and a clipped pot, move and resize them
 * on a canvas, then download a transparent square PNG with the leaf shadow
 * (Base_SILO.png), plus a DIM image if asked (Base_DIM.jpg, a second download).
 * The drawing and sizing rules live in outputs/potted.js.
 *
 * On the canvas:
 *   click        select the plant or the pot
 *   drag         move it
 *   drag corner  resize it (the opposite corner stays put)
 *   drag edge    resize it evenly (the middle of the opposite edge stays put)
 *   scroll       resize it around the mouse
 *   arrow keys   nudge it (hold Shift for bigger steps); + / - resize it
 */

import { SETTINGS } from "../settings.js";
import { ALL_SUFFIXES } from "../outputs/index.js";
import { dimOutput } from "../outputs/dim.js";
import { POTTED_EXPORT, drawPotted, pottedLayout, pottedSource } from "../outputs/potted.js";
import {
  arrange,
  guessPlantAndPot,
  hitTest,
  layerBox,
  makeLayer,
  replaceLayer,
  scaleLayerAround,
} from "../core/scene.js";
import { canvasToBlob } from "../core/canvas.js";
import { enableFileDrop, loadImageFile } from "./files.js";
import { confirmAction } from "./confirm.js";
import { downloadBlob } from "../download.js";
import { baseName } from "../naming.js";
import { createLabelFields } from "./label-fields.js";
import { createPreview, debounce } from "./preview.js";

const EDITOR_SIZE = 1000; // editor canvas pixels (it's scaled to fit on screen)
const EDITOR_MARGIN = 0.16; // room around the arrangement when it's reset
const HANDLE = 16; // resize handle size, editor pixels

export function setupPotMode() {
  const $ = (id) => document.getElementById(id);
  const canvas = $("pot-editor");
  const ctx = canvas.getContext("2d");
  const frame = canvas.closest(".preview-frame");
  const caption = $("pot-caption");
  const downloadButton = $("pot-download");
  const resetButton = $("pot-reset");
  const shadowToggle = $("pot-shadow");
  const nameInput = $("pot-base-name");
  const dimToggle = $("pot-dim");
  const viewPills = $("pot-view");
  const dimFrame = $("pot-dim-preview").closest(".preview-frame");
  const dimPreview = createPreview($("pot-dim-preview"));
  const dimFields = createLabelFields($("pot-dim-fields"), debounce(() => refreshDimPreview(), 200));

  canvas.width = canvas.height = EDITOR_SIZE;

  /** True once the user types their own base name (it's then left alone). */
  let nameTyped = false;
  /** Which picture the right-hand card shows: "arrange" or "dim". */
  let shownView = "arrange";

  /** Loaded inputs: { name, image, analysis } from prepareSource(). */
  const sources = { plant: null, pot: null };
  /** Bottom first. Empty until both images are loaded. */
  let layers = [];
  let selected = null;
  /** Scene → editor canvas. Fixed while editing so things don't jump around. */
  let view = { scale: 1, x: 0, y: 0 };
  let drag = null;

  // Both images at once: which is the plant and which the pot is worked out
  // automatically (see guessPlantAndPot), and can be flipped with "switch".
  const bothInput = $("pot-both-input");
  $("pot-both-button").addEventListener("click", () => bothInput.click());
  $("pot-replace-all").addEventListener("click", () => bothInput.click()); // same picker, shown once both are chosen
  bothInput.addEventListener("change", async () => {
    const files = [...bothInput.files];
    bothInput.value = "";
    await loadBoth(files);
  });
  enableFileDrop($("potting"), "Drop the plant and pot images", loadBoth);

  async function loadBoth(chosen) {
    const files = chosen.slice(0, 2);
    if (files.length === 0) return;
    say(files.length === 2 ? `Loading ${files[0].name} and ${files[1].name}…` : `Loading ${files[0].name}…`);

    const problems = [];
    const loaded = (await Promise.all(files.map((file) => load(file, problems)))).filter(Boolean);
    if (loaded.length === 2) {
      const { plant, pot } = guessPlantAndPot(loaded[0], loaded[1]);
      setSources({ plant, pot }, { fresh: true });
    } else if (loaded.length === 1) {
      // One image: fill whichever spot is empty (or replace the plant).
      setSources({ [sources.plant && !sources.pot ? "pot" : "plant"]: loaded[0] });
    }
    if (chosen.length > 2) problems.push(`Only the first two of ${chosen.length} files were used`);
    say(problems.length ? `${problems.join(". ")}.` : "", { error: true });
  }

  // Each image on its own: replaces just that one, keeping the arrangement.
  for (const role of ["plant", "pot"]) {
    const input = $(`pot-${role}-input`);
    $(`pot-${role}-button`).addEventListener("click", () => input.click());
    input.addEventListener("change", async () => {
      const file = input.files[0];
      input.value = "";
      if (!file) return;
      say(`Loading ${file.name}…`);
      const problems = [];
      const source = await load(file, problems);
      if (source) setSources({ [role]: source });
      say(problems.length ? `${problems[0]}.` : "", { error: true });
    });
  }

  $("pot-switch").addEventListener("click", () => {
    say("");
    setSources({ plant: sources.pot, pot: sources.plant }, { fresh: true });
  });

  /** Loads and cleans one file, or returns null and adds the reason to `problems`. */
  async function load(file, problems) {
    try {
      return await loadImageFile(file);
    } catch (error) {
      problems.push(error.message);
      return null;
    }
  }

  /** The status line under the picker: loading progress, or what went wrong. */
  function say(message, { error = false } = {}) {
    const line = $("pot-load-error");
    line.textContent = message;
    line.classList.toggle("error-text", error);
  }

  /**
   * Puts new images in place. A replaced image takes the old one's spot and
   * width, so the arrangement stays as it was; `fresh` starts over instead.
   */
  function setSources(changes, { fresh = false } = {}) {
    for (const [role, source] of Object.entries(changes)) {
      if (sources[role] && !Object.values(changes).includes(sources[role])) sources[role].image.close();
      sources[role] = source;
    }
    if (changes.plant && !nameTyped) nameInput.value = baseName(changes.plant.name, ALL_SUFFIXES);
    for (const role of ["plant", "pot"]) {
      $(`pot-${role}-field`).hidden = !sources.plant && !sources.pot;
      $(`pot-${role}-name`).textContent = sources[role]?.name ?? "no file selected";
      $(`pot-${role}-button`).textContent = sources[role] ? "Replace" : "Choose file";
    }
    $("pot-switch-row").hidden = !sources.plant && !sources.pot;
    // Both chosen: the big picker goes away and "Replace all" takes its place in the footer.
    const both = !!(sources.plant && sources.pot);
    $("pot-both-field").hidden = both;
    $("pot-replace-all").hidden = !both;
    $("pot-switch").disabled = !(sources.plant && sources.pot);

    if (!sources.plant || !sources.pot) {
      layers = [];
      selected = null;
      redraw();
      updateControls();
      return;
    }

    if (fresh || layers.length === 0) {
      layers = [makeLayer("pot", sources.pot), makeLayer("plant", sources.plant)];
      selected = layers[1];
      reset();
      return;
    }

    layers = layers.map((layer) => {
      if (!(layer.id in changes)) return layer;
      const replacement = replaceLayer(layer, sources[layer.id]);
      if (selected === layer) selected = replacement;
      return replacement;
    });
    redraw();
  }

  /** Back to the starting arrangement, and fit it in the editor. */
  function reset() {
    const [pot, plant] = ["pot", "plant"].map((id) => layers.find((l) => l.id === id));
    arrange(plant, pot, SETTINGS.potting);
    layers = [pot, plant];
    // Lay it out like the PNG (with a bit more room), scaled to the editor's size.
    const fitted = pottedLayout(layers, { margin: EDITOR_MARGIN, maxSizePx: Infinity });
    const k = EDITOR_SIZE / fitted.size;
    view = { scale: fitted.view.scale * k, x: fitted.view.x * k, y: fitted.view.y * k };
    redraw();
  }

  // ---------------------------------------------------------------- drawing

  let frameRequested = false;
  function redraw() {
    updateControls();
    if (frameRequested) return;
    frameRequested = true;
    requestAnimationFrame(() => {
      frameRequested = false;
      draw();
    });
  }

  function draw() {
    const ready = layers.length > 0;
    frame.classList.toggle("empty", !ready);
    updateControls();
    if (shownView === "dim") refreshDimPreview();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!ready) {
      caption.textContent = "";
      return;
    }

    drawCheckerboard();

    // What the PNG will contain, so the shadow blur matches it.
    const output = pottedLayout(layers);
    const shadowScale = (output.size * view.scale) / output.view.scale;
    drawPotted(ctx, layers, view, { shadow: shadowToggle.checked, shadowScale });

    drawExportFrame(output);
    if (selected) drawSelection(selected);
    caption.textContent = `– ${shownView === "dim" ? `${SETTINGS.dim.sizePx}×${SETTINGS.dim.sizePx} JPEG` : `${output.size}×${output.size} PNG`}`;
  }

  function drawCheckerboard() {
    const cell = 20;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#ececec";
    for (let y = 0; y < canvas.height; y += cell) {
      for (let x = (y / cell) % 2 ? cell : 0; x < canvas.width; x += cell * 2) {
        ctx.fillRect(x, y, cell, cell);
      }
    }
  }

  /** Dashed square: the part of the scene the downloaded PNG will show. */
  function drawExportFrame(output) {
    const k = view.scale / output.view.scale;
    const left = (0 - output.view.x) * k + view.x;
    const top = (0 - output.view.y) * k + view.y;
    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = "rgba(0, 0, 0, 0.35)";
    ctx.strokeRect(left, top, output.size * k, output.size * k);
    ctx.restore();
  }

  function drawSelection(layer) {
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--main").trim() || "#7ed957";
    const box = toEditorBox(layerBox(layer));
    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = accent;
    ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    ctx.fillStyle = "#ffffff";
    for (const handle of handles(box)) {
      ctx.fillRect(handle.x - HANDLE / 2, handle.y - HANDLE / 2, HANDLE, HANDLE);
      ctx.strokeRect(handle.x - HANDLE / 2, handle.y - HANDLE / 2, HANDLE, HANDLE);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ interaction

  function toEditorBox(box) {
    return {
      left: box.left * view.scale + view.x,
      top: box.top * view.scale + view.y,
      right: box.right * view.scale + view.x,
      bottom: box.bottom * view.scale + view.y,
    };
  }

  /**
   * Resize handles of a box: the corners and the middle of each edge. Each has
   * an anchor (ox, oy) that stays put while resizing, and the axis the drag is
   * measured along. Every handle scales evenly; an edge handle just reads only
   * the distance across from its opposite edge.
   */
  function handles(box) {
    const { left: l, top: t, right: r, bottom: b } = box;
    const cx = (l + r) / 2;
    const cy = (t + b) / 2;
    return [
      { x: l, y: t, ox: r, oy: b, axis: "xy", cursor: "nwse-resize" },
      { x: r, y: t, ox: l, oy: b, axis: "xy", cursor: "nesw-resize" },
      { x: l, y: b, ox: r, oy: t, axis: "xy", cursor: "nesw-resize" },
      { x: r, y: b, ox: l, oy: t, axis: "xy", cursor: "nwse-resize" },
      { x: cx, y: t, ox: cx, oy: b, axis: "y", cursor: "ns-resize" },
      { x: cx, y: b, ox: cx, oy: t, axis: "y", cursor: "ns-resize" },
      { x: l, y: cy, ox: r, oy: cy, axis: "x", cursor: "ew-resize" },
      { x: r, y: cy, ox: l, oy: cy, axis: "x", cursor: "ew-resize" },
    ];
  }

  /** How far `p` is from a handle's anchor, along the handle's axis. */
  function reach(handle, p) {
    if (handle.axis === "x") return Math.abs(p.x - handle.ox);
    if (handle.axis === "y") return Math.abs(p.y - handle.oy);
    return Math.hypot(p.x - handle.ox, p.y - handle.oy);
  }

  /** Pointer position in editor canvas pixels. */
  function editorPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) * canvas.width) / rect.width,
      y: ((event.clientY - rect.top) * canvas.height) / rect.height,
    };
  }

  const toScene = (p) => ({ x: (p.x - view.x) / view.scale, y: (p.y - view.y) / view.scale });

  function handleAt(point) {
    if (!selected) return null;
    return handles(toEditorBox(layerBox(selected))).find(
      (c) => Math.abs(point.x - c.x) <= HANDLE && Math.abs(point.y - c.y) <= HANDLE,
    );
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (!layers.length) return;
    canvas.focus();
    const point = editorPoint(event);
    const start = { point, layer: null, x: 0, y: 0, scale: 1 };

    const handle = handleAt(point);
    if (handle) {
      start.handle = handle;
    } else {
      selected = hitTest(layers, toScene(point));
      if (!selected) {
        redraw();
        return;
      }
    }
    Object.assign(start, { layer: selected, x: selected.x, y: selected.y, scale: selected.scale });
    drag = start;
    canvas.setPointerCapture(event.pointerId);
    redraw();
  });

  canvas.addEventListener("pointermove", (event) => {
    const point = editorPoint(event);
    if (!drag) {
      updateCursor(point);
      return;
    }
    const layer = drag.layer;
    Object.assign(layer, { x: drag.x, y: drag.y, scale: drag.scale });

    if (drag.handle) {
      const { ox, oy } = drag.handle;
      const factor = Math.max(0.02, reach(drag.handle, point) / reach(drag.handle, drag.point));
      const anchor = toScene({ x: ox, y: oy });
      scaleLayerAround(layer, factor, anchor.x, anchor.y);
    } else {
      layer.x += (point.x - drag.point.x) / view.scale;
      layer.y += (point.y - drag.point.y) / view.scale;
    }
    redraw();
  });

  const endDrag = () => (drag = null);
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  function updateCursor(point) {
    if (!layers.length) return (canvas.style.cursor = "");
    const handle = handleAt(point);
    canvas.style.cursor = handle ? handle.cursor : hitTest(layers, toScene(point)) ? "move" : "default";
  }

  canvas.addEventListener(
    "wheel",
    (event) => {
      if (!layers.length) return;
      const point = editorPoint(event);
      const layer = selected ?? hitTest(layers, toScene(point));
      if (!layer) return;
      event.preventDefault();
      const scenePoint = toScene(point);
      scaleLayerAround(layer, Math.exp(-event.deltaY * 0.0015), scenePoint.x, scenePoint.y);
      redraw();
    },
    { passive: false },
  );

  canvas.addEventListener("keydown", (event) => {
    if (!selected) return;
    const step = (event.shiftKey ? 10 : 1) / view.scale;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const box = layerBox(selected);
    const middle = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };

    if (moves[event.key]) {
      selected.x += moves[event.key][0];
      selected.y += moves[event.key][1];
    } else if (event.key === "+" || event.key === "=") {
      scaleLayerAround(selected, event.shiftKey ? 1.05 : 1.01, middle.x, middle.y);
    } else if (event.key === "-" || event.key === "_") {
      scaleLayerAround(selected, event.shiftKey ? 1 / 1.05 : 1 / 1.01, middle.x, middle.y);
    } else {
      return;
    }
    event.preventDefault();
    redraw();
  });

  // ---------------------------------------------------------------- buttons

  resetButton.addEventListener("click", async () => {
    const confirmed = await confirmAction({
      title: "Reset the arrangement?",
      body: "The plant and pot go back to their starting size and position. Your moves and resizing will be lost.",
      confirmLabel: "Reset arrangement",
    });
    if (confirmed) reset();
  });
  shadowToggle.addEventListener("change", redraw);

  // ------------------------------------------------- name, DIM and download

  nameInput.addEventListener("input", () => {
    nameTyped = nameInput.value.trim() !== "";
    if (!nameTyped && sources.plant) nameInput.value = baseName(sources.plant.name, ALL_SUFFIXES);
    updateControls();
  });

  dimToggle.addEventListener("change", () => {
    if (!dimToggle.checked) shownView = "arrange";
    updateControls();
    refreshDimPreview();
  });

  for (const button of viewPills.querySelectorAll("button")) {
    button.addEventListener("click", () => {
      shownView = button.dataset.view;
      redraw(); // also updates the title, caption and DIM preview
    });
  }

  /** Base name with characters that aren't allowed in file names removed. */
  function cleanBaseName() {
    return nameInput.value.replace(/[\\/:*?"<>|]/g, "").trim();
  }

  function updateControls() {
    const ready = layers.length > 0;
    resetButton.disabled = !ready;
    downloadButton.textContent = dimToggle.checked ? "Download PNG + DIM" : "Download PNG";
    dimFields.showFor(dimToggle.checked ? [dimOutput] : []);

    viewPills.hidden = !dimToggle.checked;
    for (const button of viewPills.querySelectorAll("button")) {
      button.setAttribute("aria-checked", String(button.dataset.view === shownView));
    }
    $("pot-title").textContent = shownView === "dim" ? "DIM" : "Arrange";
    frame.hidden = shownView !== "arrange";
    dimFrame.hidden = shownView !== "dim";
  }

  /** Redraws the DIM preview (only while it's the picture being shown). */
  function refreshDimPreview() {
    if (shownView !== "dim") return;
    if (!layers.length) return dimPreview.clear();
    const source = pottedSource(layers, { shadow: shadowToggle.checked });
    dimPreview.show(dimOutput, source, dimFields.valuesFor(dimOutput));
  }

  downloadButton.addEventListener("click", async () => {
    const base = cleanBaseName();
    // The button stays clickable, so say what's missing instead of doing nothing.
    if (!layers.length) {
      say("Choose a plant image and a pot image first, or drop both on this tab.", { error: true });
      $("pot-both-button").focus();
      return;
    }
    if (!base) {
      say("Type a base file name to download, e.g. Alstroemeria.", { error: true });
      nameInput.focus();
      return;
    }
    downloadButton.disabled = true;
    try {
      const source = pottedSource(layers, { shadow: shadowToggle.checked });
      const png = {
        name: `${base}${SETTINGS.potting.fileSuffix}${POTTED_EXPORT.extension}`,
        blob: await canvasToBlob(source.image, POTTED_EXPORT.mimeType),
      };
      downloadBlob(png.blob, png.name);
      if (!dimToggle.checked) return;

      // The DIM image is saved as a second, separate file (no ZIP).
      const { mimeType, quality, extension } = SETTINGS.export;
      const dimCanvas = dimOutput.render({ ...source, values: dimFields.valuesFor(dimOutput) });
      const dimBlob = await canvasToBlob(dimCanvas, mimeType, quality);
      downloadBlob(dimBlob, `${base}${dimOutput.fileSuffix}${extension}`);
    } finally {
      downloadButton.disabled = false;
      updateControls();
    }
  });

  updateControls();
  redraw();
}
