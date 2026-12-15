/**
 * Browser tests. Open tests/index.html through a web server.
 * Covers the logic (naming, CSV, detection, placement) and renders every
 * output for a few synthetic plants so you can eyeball them.
 */

import { SETTINGS } from "../src/settings.js";
import { OUTPUT_TYPES, ALL_SUFFIXES } from "../src/outputs/index.js";
import { baseName, outputFileName } from "../src/naming.js";
import { parseCsv, csvValue, csvHasColumn } from "../src/batch/csv.js";
import { analyzePlant } from "../src/core/analyze-plant.js";
import { placePlant } from "../src/core/place-plant.js";
import { boxWidth, boxHeight, fullBox, insetBox } from "../src/core/box.js";
import { adjustLabel, parseAdjustment, parseReference, resolveCell, resolveLabel, updateAfterRowRemoved } from "../src/references.js";
import { PACK_SIZES, multipackOutput, slotPositions } from "../src/outputs/multipack.js";
import { prepareSource } from "../src/render.js";

const resultsBox = document.getElementById("results");

/**
 * Real photos used as test cases. They're kept out of the public repo (see
 * .gitignore), so a missing photo returns null and its tests are skipped.
 */
async function loadFixture(name) {
  const response = await fetch(new URL(`fixtures/${name}`, import.meta.url));
  return response.ok ? createImageBitmap(await response.blob()) : null;
}
const potWithFeet = await loadFixture("pot-with-feet.webp");
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    report(`✓ ${name}`, "pass");
  } catch (error) {
    failed++;
    report(`✗ ${name}\n    ${error.message}`, "fail");
  }
}

function report(text, cls) {
  const line = document.createElement("div");
  line.className = cls;
  line.textContent = text;
  resultsBox.append(line);
}

function equal(actual, expected, label = "") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function near(actual, expected, tolerance, label = "") {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label} expected ≈${expected} (±${tolerance}), got ${actual}`);
  }
}

// ---------------------------------------------------------------------------
//  Synthetic plants
// ---------------------------------------------------------------------------

/**
 * Draws a pot with leaves. `lean` pushes the leaves sideways so the plant's
 * bounding box is off-center from the pot.
 */
function makePlant({ width = 1200, height = 1500, potX = 600, lean = 0, whiteBackground = false }) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  if (whiteBackground) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
  }

  // Leaves
  ctx.fillStyle = "#2f7d32";
  for (let i = 0; i < 9; i++) {
    const angle = (i / 8) * Math.PI;
    ctx.beginPath();
    ctx.ellipse(
      potX + Math.cos(angle) * 260 + lean,
      700 - Math.sin(angle) * 360,
      150, 60, angle, 0, Math.PI * 2,
    );
    ctx.fill();
  }

  // Pot (solid color, from y=800 to y=1300, 400px wide at the top, 300 at the base)
  ctx.fillStyle = "#b5651d";
  ctx.beginPath();
  ctx.moveTo(potX - 200, 800);
  ctx.lineTo(potX + 200, 800);
  ctx.lineTo(potX + 150, 1300);
  ctx.lineTo(potX - 150, 1300);
  ctx.closePath();
  ctx.fill();

  return canvas;
}

// ---------------------------------------------------------------------------
//  Logic tests
// ---------------------------------------------------------------------------

test("naming: strips known suffixes and extension", () => {
  equal(baseName("Fern.png", ALL_SUFFIXES), "Fern");
  equal(baseName("Fern_SILO.png", ALL_SUFFIXES), "Fern");
  equal(baseName("Fern_SILO-2200x2200.png", ALL_SUFFIXES), "Fern");
  equal(baseName("Fern_DIM.jpg", ALL_SUFFIXES), "Fern");
  equal(baseName("Big.Fern_SILO.png", ALL_SUFFIXES), "Big.Fern");
});

test("naming: multi-pack names end in _MULTIPACK, replacing other suffixes", () => {
  for (const input of ["Fern.png", "Fern_SILO.png", "Fern_DIM.jpg", "Fern_SILO_DIM.jpg", "Fern_SILO-2200x2200.jpg", "Fern_4PACK.jpg", "Fern_MULTIPACK.jpg"]) {
    for (const count of [2, 8]) {
      equal(outputFileName(input, multipackOutput(count).fileSuffix, ALL_SUFFIXES, ".jpg"), "Fern_MULTIPACK.jpg", `${input}, ${count}-pack`);
    }
  }
  equal(baseName("Fern_MULTIPACK.png", ALL_SUFFIXES), "Fern");
});

test("naming: builds output file names", () => {
  equal(outputFileName("Fern_SILO.png", "_DIM", ALL_SUFFIXES, ".jpg"), "Fern_DIM.jpg");
  equal(outputFileName("Fern.png", "_SILO", ALL_SUFFIXES, ".jpg"), "Fern_SILO.jpg");
  equal(outputFileName("Fern_DIM.png", "_SILO-2200x2200", ALL_SUFFIXES, ".jpg"), "Fern_SILO-2200x2200.jpg");
});

test("csv: quotes, CRLF, Excel BOM, header case", () => {
  const text = '﻿File Name, Plant Height ,PLANT WIDTH\r\n' +
    'Fern.png,"18"" - 20""","20"", wide"\r\n' +
    '\r\n' +
    'Palm.png,30",12"';
  const rows = parseCsv(text);
  equal(rows.length, 2, "row count");
  equal(csvValue(rows[0], "FILE NAME"), "Fern.png");
  equal(csvValue(rows[0], "PLANT HEIGHT"), '18" - 20"');
  equal(csvValue(rows[0], "plant width"), '20", wide');
  equal(csvValue(rows[1], "PLANT WIDTH"), '12"');
  equal(csvHasColumn(rows, "PLANT HEIGHT"), true);
  equal(csvHasColumn(rows, "NOPE"), false);
});

test("references: parsing =N", () => {
  equal(parseReference("=1"), 1);
  equal(parseReference(" = 12 "), 12);
  equal(parseReference('14"'), null);
  equal(parseReference("=x"), null);
  equal(parseReference("1=1"), null);
  equal(parseReference(""), null);
});

test("references: resolving values, chains, and broken references", () => {
  const column = ['14"', "=1", "=2", "=9", "=6", "=5", "", "=7"];
  const resolve = (i) => resolveCell((r) => column[r], column.length, i);
  equal(resolve(0), { value: '14"', row: 0 });
  equal(resolve(1), { value: '14"', row: 0 }, "=1");
  equal(resolve(2), { value: '14"', row: 0 }, "chain =2 → =1");
  equal(resolve(3).value, "", "missing row");
  equal(Boolean(resolve(3).error), true, "missing row error");
  equal(Boolean(resolve(4).error), true, "loop error");
  equal(resolve(7), { value: "", row: 6 }, "reference to an empty row is just empty");
  equal(Boolean(resolveCell(() => "=1", 1, 0).error), true, "row refers to itself");
});

test("adjustments: -X / +X change every number in the neighbouring label", () => {
  equal(parseAdjustment("-2"), -2);
  equal(parseAdjustment('+ 1.5"'), 1.5);
  equal(parseAdjustment('20"-22"'), null);
  equal(parseAdjustment("2"), null, "plain numbers aren't adjustments");
  equal(adjustLabel('20"-22"', -2), { value: '18"-20"' });
  equal(adjustLabel('20"-22"', 2), { value: '22"-24"' });
  equal(adjustLabel('14"', 0.5), { value: '14.5"' });
  equal(Boolean(adjustLabel('1"', -2).error), true, "below zero");
  equal(Boolean(adjustLabel('10 1/2"', 1).error), true, "fractions");
});

test("adjustments: width -2 uses the height, height +2 uses the width, with =N rows", () => {
  const ids = ["height", "width"];
  // rows: 0 = 20"-22" / -2,   1 = =1 / =1,   2 = +2 / 14",   3 = -1 / -1 (broken)
  const table = [
    { height: '20"-22"', width: "-2" },
    { height: "=1", width: "=1" },
    { height: "+2", width: '14"' },
    { height: "-1", width: "-1" },
  ];
  const get = (row, id) => table[row][id];
  const resolve = (row, id) => resolveLabel(get, table.length, row, id, ids);
  equal(resolve(0, "width"), { value: '18"-20"' }, "width = height - 2");
  equal(resolve(0, "height"), { value: '20"-22"' });
  equal(resolve(1, "width"), { value: '18"-20"' }, "=1 copies row 1's worked-out width");
  equal(resolve(2, "height"), { value: '16"' }, "height = width + 2");
  equal(Boolean(resolve(3, "width").error), true, "both columns adjustments");
  equal(resolveLabel((_, id) => ({ height: '20"', width: "-2" })[id], 1, 0, "width", ids), { value: '18"' }, "no table");
});

test("references: removing a row keeps references on the same images", () => {
  // Remove row 2 (index 1), whose value is 20"
  equal(updateAfterRowRemoved("=1", 1, '20"'), "=1", "earlier row unchanged");
  equal(updateAfterRowRemoved("=2", 1, '20"'), '20"', "removed row → its value");
  equal(updateAfterRowRemoved("=5", 1, '20"'), "=4", "later rows shift up");
  equal(updateAfterRowRemoved('14"', 1, '20"'), '14"', "plain text unchanged");
});

test("detection: finds bounds and pot center on a transparent PNG", () => {
  const plant = makePlant({ potX: 600, lean: 0 });
  const { bounds, potCenterX } = analyzePlant(plant, SETTINGS.detection);
  near(potCenterX, 600, 2, "potCenterX");
  near(bounds.bottom, 1300, 2, "bottom");
});

test("detection: pot center ignores lopsided leaves", () => {
  const plant = makePlant({ potX: 500, lean: 250 });
  const { bounds, potCenterX } = analyzePlant(plant, SETTINGS.detection);
  near(potCenterX, 500, 2, "potCenterX");
  // Leaves push the box's center well right of the pot
  if ((bounds.left + bounds.right) / 2 < 600) throw new Error("test plant isn't lopsided enough");
});

test("detection: works on a white background (no transparency)", () => {
  const plant = makePlant({ potX: 700, lean: -150, whiteBackground: true });
  const { potCenterX, bounds } = analyzePlant(plant, SETTINGS.detection);
  near(potCenterX, 700, 2, "potCenterX");
  near(bounds.bottom, 1300, 2, "bottom");
});

if (potWithFeet) {
  test("detection: pot with feet and a notched base (real photo)", () => {
    // tests/fixtures/pot-with-feet.webp: an empty pot shot slightly from above.
    // Its base has feet and a center notch, which used to pull the center ~150px left.
    const { bounds, potCenterX } = analyzePlant(potWithFeet, SETTINGS.detection);
    near(potCenterX, (bounds.left + bounds.right) / 2, boxWidth(bounds) * 0.01, "potCenterX");
  });
} else {
  report("– skipped real-photo tests (tests/fixtures/pot-with-feet.webp isn't on this computer)", "muted");
}

test("placement (plant mode): centers the plant's pixels, ignoring empty margins", () => {
  // Plant sits in the top-left of its image, with a lopsided pot
  const analysis = { width: 1000, height: 1000, bounds: { left: 100, top: 50, right: 500, bottom: 650 }, potCenterX: 150 };
  const frame = { left: 200, top: 200, right: 1800, bottom: 1800 };
  const p = placePlant({ analysis, frame, anchor: { x: 1000, y: 1000 }, centerOn: "plant", maxShrinkToCenterPot: 0.4 });
  near((p.plantBox.left + p.plantBox.right) / 2, 1000, 1, "plant x");
  near((p.plantBox.top + p.plantBox.bottom) / 2, 1000, 1, "plant y");
  near(p.plantBox.top, 200, 1, "fills frame height");
});

test("placement (pot mode): centers the pot on the anchor when it can", () => {
  const analysis = { width: 1000, height: 1000, bounds: { left: 100, top: 100, right: 900, bottom: 900 }, potCenterX: 500 };
  const frame = { left: 0, top: 0, right: 2000, bottom: 2000 };
  const p = placePlant({ analysis, frame, anchor: { x: 1000, y: 1000 }, centerOn: "pot", maxShrinkToCenterPot: 0.4 });
  near(p.potCenterX, 1000, 1, "pot x");
  near(p.plantBox.left, 0, 1, "fills frame");
  near(p.plantBox.right, 2000, 1, "fills frame");
});

test("placement (pot mode): off-center pot shrinks plant but keeps it centered and in frame", () => {
  const analysis = { width: 1000, height: 1000, bounds: { left: 0, top: 0, right: 1000, bottom: 1000 }, potCenterX: 300 };
  const frame = { left: 0, top: 0, right: 2000, bottom: 2000 };
  const p = placePlant({ analysis, frame, anchor: { x: 1000, y: 1000 }, centerOn: "pot", maxShrinkToCenterPot: 0.4 });
  near(p.potCenterX, 1000, 1, "pot x");
  if (p.plantBox.left < -0.5 || p.plantBox.right > 2000.5) throw new Error("plant leaves frame");
});

test("placement (pot mode): very off-center pot is nudged instead of shrunk too far", () => {
  const analysis = { width: 1000, height: 1000, bounds: { left: 0, top: 0, right: 1000, bottom: 1000 }, potCenterX: 50 };
  const frame = { left: 0, top: 0, right: 2000, bottom: 2000 };
  const p = placePlant({ analysis, frame, anchor: { x: 1000, y: 1000 }, centerOn: "pot", maxShrinkToCenterPot: 0.4 });
  near(p.scale, 2 * 0.6, 0.001, "scale");
  if (p.plantBox.left < -0.5 || p.plantBox.right > 2000.5) throw new Error("plant leaves frame");
});

/** Dark-pixel extent (left/right x, top/bottom y) inside a canvas region. */
function darkExtent(canvas, region, isDark) {
  const { left, top, right, bottom } = region;
  const data = canvas.getContext("2d").getImageData(left, top, right - left, bottom - top).data;
  const w = right - left;
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (let i = 0; i < data.length; i += 4) {
    if (!isDark(data[i], data[i + 1], data[i + 2])) continue;
    const x = left + ((i / 4) % w);
    const y = top + Math.floor(i / 4 / w);
    box.left = Math.min(box.left, x); box.right = Math.max(box.right, x);
    box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y);
  }
  return box;
}

function solidPlant(width, height) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#2f7d32";
  ctx.fillRect(0, 0, width, height);
  return { image: c, analysis: analyzePlant(c, SETTINGS.detection) };
}

const isBlackText = (r, g, b) => r < 60 && g < 60 && b < 60;
const isGreen = (r, g, b) => g > 90 && r < 90;

test("DIM: height label stays clear of a wide plant", () => {
  const { image, analysis } = solidPlant(2000, 800);
  const canvas = OUTPUT_TYPES.find((o) => o.id === "dim").render({
    image, analysis, values: { height: '100"-120"' },
  });

  // Along the label's row: the label must stay on the canvas and end before the plant starts.
  const y = Math.round(canvas.height / 2);
  const row = { left: 0, top: y - 20, right: canvas.width, bottom: y + 20 };
  const text = darkExtent(canvas, row, isBlackText);
  const plant = darkExtent(canvas, row, isGreen);
  if (text.left < 1) throw new Error(`label runs off the left edge (x=${text.left})`);
  if (text.right >= plant.left - 10) throw new Error(`label reaches x=${text.right}, plant starts at ${plant.left}`);
});

test("DIM: label text and line weight are the same for any plant shape", () => {
  const dim = OUTPUT_TYPES.find((o) => o.id === "dim");
  const values = { height: '22"-24"', width: '16"-18"' };
  const sizes = [[2000, 800], [800, 2000], [1000, 1000], [3000, 600]].map(([w, h]) => {
    const canvas = dim.render({ ...solidPlant(w, h), values });
    const s = canvas.width;
    // Width label: in the bottom strip, under the canvas center.
    const widthText = darkExtent(canvas, { left: s / 2 - 300, top: s - 200, right: s / 2 + 300, bottom: s }, isBlackText);
    // Height label: in the left strip, below the line's top.
    const heightText = darkExtent(canvas, { left: 0, top: 0, right: s * 0.3, bottom: s }, isBlackText);
    return [widthText.bottom - widthText.top, heightText.right - heightText.left];
  });
  for (const [textHeight, heightLabelWidth] of sizes) {
    near(textHeight, sizes[0][0], 1.5, "width label height");
    near(heightLabelWidth, sizes[0][1], 1.5, "height label width");
  }
});

// ---------------------------------------------------------------------------
//  Borders: off-white backgrounds, specks, frame lines
// ---------------------------------------------------------------------------

/** Puts a (transparent) plant on a big, unevenly bordered canvas of `color`. */
function onBorder(plant, color, { width = 2600, height = 3200, x = 250, y = 1400 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(plant, x, y);
  return canvas;
}

/** The plant's box and pot center, shifted back by the border offset. */
function analyzeShifted(image, dx = 250, dy = 1400) {
  const { bounds, potCenterX } = analyzePlant(image, SETTINGS.detection);
  return {
    bounds: { left: bounds.left - dx, top: bounds.top - dy, right: bounds.right - dx, bottom: bounds.bottom - dy },
    potCenterX: potCenterX - dx,
  };
}

function sameBox(actual, expected, tolerance = 2) {
  for (const side of ["left", "top", "right", "bottom"]) near(actual[side], expected[side], tolerance, side);
}

const borderPlant = makePlant({ potX: 600, lean: 120 }); // transparent, slightly lopsided
const clean = analyzePlant(borderPlant, SETTINGS.detection);

test("borders: off-white border is ignored", () => {
  const found = analyzeShifted(onBorder(borderPlant, "#f0f0f0"));
  sameBox(found.bounds, clean.bounds);
  near(found.potCenterX, clean.potCenterX, 2, "potCenterX");
});

test("borders: light grey border is ignored", () => {
  const found = analyzeShifted(onBorder(borderPlant, "#dcdcdc"));
  sameBox(found.bounds, clean.bounds);
});

test("borders: a speck of dust far from the plant is ignored", () => {
  const image = onBorder(borderPlant, "#ffffff");
  const ctx = image.getContext("2d");
  ctx.fillStyle = "#777";
  ctx.fillRect(2500, 60, 8, 8);
  ctx.fillRect(40, 3100, 5, 5);
  sameBox(analyzeShifted(image).bounds, clean.bounds);
});

test("borders: a thin frame line around the photo is ignored", () => {
  const image = onBorder(borderPlant, "#f4f4f4");
  const ctx = image.getContext("2d");
  ctx.strokeStyle = "#555";
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 20, image.width - 40, image.height - 40);
  sameBox(analyzeShifted(image).bounds, clean.bounds);
});

test("borders: pale flowers still count as plant on an off-white border", () => {
  const plant = makePlant({ potX: 600 });
  const ctx = plant.getContext("2d");
  ctx.fillStyle = "#f5c6d6"; // pale pink
  ctx.beginPath();
  ctx.arc(600, 200, 80, 0, Math.PI * 2); // a flower above the leaves
  ctx.fill();
  const found = analyzeShifted(onBorder(plant, "#ececec"));
  near(found.bounds.top, 120, 3, "top includes the flower");
});

test("borders: a white-background photo on an off-white border", () => {
  const photo = makePlant({ potX: 600, lean: 120, whiteBackground: true });
  sameBox(analyzeShifted(onBorder(photo, "#f0f0f0")).bounds, clean.bounds);
});

test("borders: dark backdrops fall back to the near-white rule (unchanged)", () => {
  const image = onBorder(borderPlant, "#202020", { width: 1600, height: 1800, x: 200, y: 150 });
  const { bounds } = analyzePlant(image, SETTINGS.detection);
  sameBox(bounds, { left: 0, top: 0, right: image.width, bottom: image.height }, 0);
});

// Through prepareSource, so the cleaned cutout is used like in the app.
const greyFile = new File(
  [await new Promise((resolve) => onBorder(borderPlant, "#f0f0f0").toBlob(resolve, "image/png"))],
  "Grey_border.png",
  { type: "image/png" },
);
const greySource = await prepareSource(greyFile);

test("borders: outputs show no grey box from an off-white border", () => {
  for (const output of OUTPUT_TYPES) {
    const canvas = output.render({ image: greySource.image, analysis: greySource.analysis, values: {} });
    const data = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    let grey = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (Math.abs(data[i] - 240) <= 3 && Math.abs(data[i + 1] - 240) <= 3 && Math.abs(data[i + 2] - 240) <= 3) grey++;
    }
    const share = grey / (canvas.width * canvas.height);
    if (share > 0.001) throw new Error(`${output.label}: ${(share * 100).toFixed(2)}% of pixels are border grey`);
  }
});

// A soft shadow under the pot, fading into a light grey backdrop (no transparency).
async function shadowSource(backdrop) {
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 1800;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(800, 1300);
  ctx.scale(1, 0.25);
  const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 360);
  shadow.addColorStop(0, "rgba(0,0,0,0.35)");
  shadow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shadow;
  ctx.fillRect(-400, -400, 800, 800);
  ctx.restore();
  ctx.drawImage(makePlant({ potX: 600 }), 200, 0);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return prepareSource(new File([blob], "Shadow.png", { type: "image/png" }));
}

/** The biggest brightness jump between neighbouring pixels along a line of output pixels. */
function biggestStep(canvas, points) {
  const ctx = canvas.getContext("2d");
  let previous = null;
  let biggest = 0;
  for (const [x, y] of points) {
    const value = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data[0];
    if (previous !== null) biggest = Math.max(biggest, Math.abs(value - previous));
    previous = value;
  }
  return biggest;
}

for (const backdrop of ["#ffffff", "#ebebeb"]) {
  const source = await shadowSource(backdrop);
  test(`shadows: the shadow under the pot fades out smoothly on ${backdrop}`, () => {
    const dim = OUTPUT_TYPES.find((o) => o.id === "dim");
    const canvas = dim.render({ image: source.image, analysis: source.analysis, values: {} });
    const size = SETTINGS.dim.sizePx;
    const { scale, x, y } = placePlant({
      analysis: source.analysis,
      frame: insetBox(fullBox(size, size), size * SETTINGS.dim.plantMargin),
      anchor: { x: size / 2, y: size / 2 },
      centerOn: SETTINGS.dim.centerOn,
      maxShrinkToCenterPot: SETTINGS.layout.maxShrinkToCenterPot,
    });
    // In the source, the pot's base ends at x = 950 and y = 1300, and the
    // shadow reaches 360px sideways and 90px down from (800, 1300).
    const out = (sx, sy) => [x + sx * scale, y + sy * scale];
    const sideways = [];
    for (let sx = 960; sx <= 1200; sx += 0.5 / scale) sideways.push(out(sx, 1300));
    const down = [];
    for (let sy = 1301; sy <= 1420; sy += 0.5 / scale) down.push(out(800, sy));

    for (const [name, points] of [["sideways", sideways], ["downward", down]]) {
      const step = biggestStep(canvas, points);
      if (step > 6) throw new Error(`${name}: brightness jumps by ${step} between neighbouring pixels`);
    }
  });
}

// ---------------------------------------------------------------------------
//  Multi-packs
// ---------------------------------------------------------------------------

for (const count of PACK_SIZES) {
  test(`multi-pack ${count}: right number of plants, centered on the canvas`, () => {
    const layout = SETTINGS.multipack.layouts[count];
    const size = SETTINGS.multipack.sizePx;
    const slots = slotPositions(layout, size);
    equal(slots.length, count, "plants");
    near(slots.reduce((sum, s) => sum + s.x, 0) / count, size / 2, 0.5, "average x");
    const ys = slots.map((s) => s.y);
    near((Math.min(...ys) + Math.max(...ys)) / 2, size / 2, 0.5, "rows centered");
  });
}

test("multi-pack: each pot sits on its spot, even with lopsided leaves", () => {
  const plant = makePlant({ potX: 500, lean: 250 }); // leaves lean right of the pot
  const analysis = analyzePlant(plant, SETTINGS.detection);
  const canvas = multipackOutput(2).render({ image: plant, analysis });
  const slots = slotPositions(SETTINGS.multipack.layouts[2], canvas.width);

  for (const slot of slots) {
    // Look at just this plant's half of the canvas.
    const half = document.createElement("canvas");
    half.width = canvas.width / 2;
    half.height = canvas.height;
    const left = slot.x < canvas.width / 2 ? 0 : canvas.width / 2;
    half.getContext("2d").drawImage(canvas, -left, 0);
    const found = analyzePlant(half, { ...SETTINGS.detection, backgroundMode: "white" });
    near(left + found.potCenterX, slot.x, 3, "pot x");
  }
});

// ---------------------------------------------------------------------------
//  Editor (plant + pot)
// ---------------------------------------------------------------------------

const sceneModule = await import("../src/core/scene.js");
const { makeLayer, arrange, hitTest, layerBox, sceneBounds } = sceneModule;
const { pottedLayout, pottedSource, renderPotted } = await import("../src/outputs/potted.js");

/** A transparent canvas with one shape drawn by `draw(ctx)`. */
function shape(width, height, draw) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d"));
  return { name: "test.png", image: canvas, analysis: analyzePlant(canvas, SETTINGS.detection) };
}
const potSource = shape(900, 800, (ctx) => {
  ctx.fillStyle = "#9a948e";
  ctx.beginPath();
  ctx.moveTo(100, 100); ctx.lineTo(800, 100); ctx.lineTo(650, 700); ctx.lineTo(250, 700);
  ctx.fill();
});
const plantSource = shape(1100, 1000, (ctx) => {
  ctx.fillStyle = "#3d7a3a";
  ctx.beginPath();
  ctx.ellipse(550, 500, 500, 450, 0, 0, Math.PI * 2);
  ctx.fill();
});

function pottedScene() {
  const pot = makeLayer("pot", potSource);
  const plant = makeLayer("plant", plantSource);
  arrange(plant, pot, SETTINGS.potting);
  return [pot, plant];
}

/** Box around the visible (alpha > 0) pixels of a canvas. */
function visibleBox(canvas) {
  const { data, width, height } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  const box = { left: width, top: height, right: 0, bottom: 0 };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 0) {
        box.left = Math.min(box.left, x); box.right = Math.max(box.right, x + 1);
        box.top = Math.min(box.top, y); box.bottom = Math.max(box.bottom, y + 1);
      }
    }
  }
  return box;
}

test("editor: starting arrangement centers the plant on the pot and sinks it in", () => {
  const [pot, plant] = pottedScene();
  const potBox = layerBox(pot);
  const plantBox = layerBox(plant);
  near((plantBox.left + plantBox.right) / 2, (potBox.left + potBox.right) / 2, 0.5, "x");
  near(boxWidth(plantBox), boxWidth(potBox) * SETTINGS.potting.plantWidthToPot, 0.5, "width");
  near(plantBox.bottom, potBox.top + boxHeight(potBox) * SETTINGS.potting.plantOverlap, 0.5, "overlap");
});

test("editor: square, transparent, pot centered, 10% margin, equal top and bottom", () => {
  const layers = pottedScene();
  layers[1].x += 120; // plant pushed right of the pot: the pot must still be centered
  const canvas = renderPotted(layers, { shadow: false });
  const { size, view } = pottedLayout(layers);
  equal([canvas.width, canvas.height], [size, size], "size");
  equal(canvas.getContext("2d").getImageData(0, 0, 1, 1).data[3], 0, "corner alpha");

  const potBox = layerBox(layers[0]);
  near(((potBox.left + potBox.right) / 2) * view.scale + view.x, size / 2, 1, "pot center");

  const box = visibleBox(canvas);
  const margins = [box.left, size - box.right, box.top, size - box.bottom];
  near(Math.min(...margins), size * SETTINGS.potting.margin, 2, "tightest margin");
  near(box.top, size - box.bottom, 2, "top vs bottom");
});

test("editor: shadow darkens only the pot, and only when the plant is on top", () => {
  const layers = pottedScene();
  const plain = renderPotted(layers, { shadow: false });
  const shaded = renderPotted(layers, { shadow: true });
  const a = plain.getContext("2d").getImageData(0, 0, plain.width, plain.height).data;
  const b = shaded.getContext("2d").getImageData(0, 0, plain.width, plain.height).data;

  // Where the pot is in the output, from a pot-only render with the same framing.
  const { view } = pottedLayout(layers);
  const potOnly = document.createElement("canvas");
  potOnly.width = potOnly.height = plain.width;
  const potCtx = potOnly.getContext("2d");
  potCtx.drawImage(potSource.image,
    potSource.analysis.bounds.left, potSource.analysis.bounds.top,
    boxWidth(potSource.analysis.bounds), boxHeight(potSource.analysis.bounds),
    layerBox(layers[0]).left * view.scale + view.x, layerBox(layers[0]).top * view.scale + view.y,
    boxWidth(layerBox(layers[0])) * view.scale, boxHeight(layerBox(layers[0])) * view.scale);
  const pot = potCtx.getImageData(0, 0, plain.width, plain.height).data;

  let darkened = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] !== b[i + 3]) throw new Error("the shadow changed transparency");
    if (b[i] < a[i] - 2) {
      darkened++;
      if (pot[i + 3] === 0) throw new Error("the shadow darkened something that isn't the pot");
    }
  }
  if (darkened < 1000) throw new Error(`expected a visible shadow, ${darkened} pixels darkened`);

  layers.reverse(); // pot on top: no shadow
  const potOnTop = renderPotted(layers, { shadow: true }).getContext("2d").getImageData(0, 0, plain.width, plain.height).data;
  const noShadow = renderPotted(layers, { shadow: false }).getContext("2d").getImageData(0, 0, plain.width, plain.height).data;
  equal(potOnTop.every((v, i) => v === noShadow[i]), true, "pot on top is unshaded");
});

test("editor: clicking a transparent corner of the plant selects the pot under it", () => {
  const [pot, plant] = pottedScene();
  const layers = [pot, plant];
  const plantBox = layerBox(plant);
  const potBox = layerBox(pot);
  equal(hitTest(layers, { x: (plantBox.left + plantBox.right) / 2, y: (plantBox.top + plantBox.bottom) / 2 })?.id, "plant");
  // Bottom-left corner of the plant's box is outside the ellipse but over the pot.
  const corner = { x: plantBox.left + 5, y: plantBox.bottom - 5 };
  equal(corner.y > potBox.top, true, "corner overlaps the pot's box");
  equal(hitTest(layers, corner)?.id ?? null, hitTest([pot], corner)?.id ?? null, "falls through to the pot");
  equal(hitTest(layers, { x: potBox.left - 50, y: potBox.bottom + 50 }), null, "empty space");
});

test("editor: guesses which image is the plant (greener) and which the pot", () => {
  const { guessPlantAndPot } = sceneModule;
  equal(guessPlantAndPot(potSource, plantSource).plant, plantSource, "greener is the plant");
  equal(guessPlantAndPot(plantSource, potSource).pot, potSource, "either order");
  const named = { ...plantSource, name: "Blue Pot.png" }; // a green pot, named as one
  equal(guessPlantAndPot(named, { ...potSource, name: "Fern.png" }).pot, named, "file name wins");
});

test("editor: replacing an image keeps its spot and width", () => {
  const [pot, plant] = pottedScene();
  plant.x += 77;
  const before = layerBox(plant);
  const after = layerBox(sceneModule.replaceLayer(plant, potSource));
  near(boxWidth(after), boxWidth(before), 0.5, "width");
  near((after.left + after.right) / 2, (before.left + before.right) / 2, 0.5, "center");
  near(after.bottom, before.bottom, 0.5, "bottom");
});

test("editor: hanging basket – no shadow on the hook or wires, only the basket below the leaves", () => {
  // A bowl (rim at y=520) hung from a hook by three thin wires.
  const basket = shape(900, 900, (ctx) => {
    ctx.fillStyle = "#6b5a48";
    ctx.beginPath();
    ctx.ellipse(450, 520, 380, 300, 0, 0, Math.PI);
    ctx.fill();
    ctx.strokeStyle = "#333333";
    ctx.lineWidth = 3;
    for (const x of [90, 450, 810]) {
      ctx.beginPath(); ctx.moveTo(450, 90); ctx.lineTo(x, 520); ctx.stroke();
    }
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(450, 55, 35, 0, Math.PI * 2); ctx.stroke(); // hook
  });
  const pot = makeLayer("pot", basket);
  const plant = makeLayer("plant", plantSource);
  // Leaves sit in the bowl: about as wide as it, bottom 120px below the rim, top below the hook.
  const bowlWidth = 760;
  plant.scale = bowlWidth / boxWidth(plant.crop);
  plant.x = 450 - basket.analysis.bounds.left - bowlWidth / 2;
  plant.y = 640 - basket.analysis.bounds.top - boxHeight(plant.crop) * plant.scale;
  const layers = [pot, plant];

  const plain = renderPotted(layers, { shadow: false });
  const shaded = renderPotted(layers, { shadow: true });
  const a = plain.getContext("2d").getImageData(0, 0, plain.width, plain.height).data;
  const b = shaded.getContext("2d").getImageData(0, 0, plain.width, plain.height).data;
  const { view } = pottedLayout(layers);

  let onHanger = 0;
  let onBowl = 0;
  for (let y = 0; y < plain.height; y++) {
    for (let x = 0; x < plain.width; x++) {
      const i = (y * plain.width + x) * 4;
      if (b[i] >= a[i] - 2) continue; // not darkened
      // Back to the basket photo's own pixels.
      const sy = ((y - view.y) / view.scale - pot.y) / pot.scale + pot.crop.top;
      if (sy < 500) onHanger++;
      else onBowl++;
    }
  }
  equal(onHanger, 0, "darkened hook/wire pixels");
  if (onBowl < 200) throw new Error(`expected the bowl to be shaded, ${onBowl} pixels darkened`);
});

test("editor: DIM image from the arrangement is centered on the pot", () => {
  const layers = pottedScene();
  layers[1].x += 150; // leaves pushed right of the pot
  const source = pottedSource(layers, { shadow: false });
  const canvas = OUTPUT_TYPES.find((o) => o.id === "dim").render({ ...source, values: {} });
  equal([canvas.width, canvas.height], [2200, 2200], "size");
  const inset = Math.round(canvas.width * (SETTINGS.dim.plantMargin - 0.01));
  const area = document.createElement("canvas");
  area.width = area.height = canvas.width - 2 * inset;
  area.getContext("2d").drawImage(canvas, -inset, -inset);
  const found = analyzePlant(area, { ...SETTINGS.detection, backgroundMode: "white" });
  near(inset + found.potCenterX, canvas.width / 2, canvas.width * 0.01, "pot x");
});

test("editor: file names use the base name with _SILO / _DIM", () => {
  equal(`Fern${SETTINGS.potting.fileSuffix}.png`, "Fern_SILO.png");
  equal(baseName("Fern_SILO.png", ALL_SUFFIXES), "Fern", "re-loading an editor PNG gives the plain name");
});

test("editor: PNG keeps full resolution, up to the size limit", () => {
  const layers = pottedScene();
  const atScale = pottedLayout(layers).size;
  layers[1].scale /= 2; // plant drawn half size → PNG must double so it isn't shrunk
  const plant = layers[1];
  plant.x += boxWidth(layerBox(plant)) / 2; // keep it roughly centered
  const doubled = pottedLayout(layers).size;
  if (doubled < atScale * 1.5) throw new Error(`expected a bigger PNG, got ${atScale} → ${doubled}`);
  equal(pottedLayout(layers, { maxSizePx: 1500 }).size, 1500, "capped");
  equal(Number.isFinite(sceneBounds(layers).left), true);
});

// ---------------------------------------------------------------------------
//  Theme contrast (reads the real colors from styles/themes.css)
// ---------------------------------------------------------------------------

const { THEMES } = await import("../src/ui/theme-picker.js");

/** WCAG contrast ratio between two CSS colors like "rgb(0, 43, 54)". */
function contrast(a, b) {
  const luminance = (color) => {
    const [r, g, b] = color.match(/\d+/g).slice(0, 3).map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** A theme's colors as computed rgb() strings. */
function themeColors(id) {
  const probe = document.createElement("div");
  probe.dataset.theme = id;
  document.body.append(probe);
  const colors = {};
  for (const name of ["bg", "sub-alt", "border", "sub", "text", "main", "accent", "accent-2", "on-main"]) {
    probe.style.color = `var(--${name})`;
    colors[name] = getComputedStyle(probe).color;
  }
  probe.remove();
  return colors;
}

for (const theme of THEMES) {
  test(`theme "${theme.name}": colors have enough contrast`, () => {
    const c = themeColors(theme.id);
    const checks = [
      ["sub", "bg", 4.5], ["sub", "sub-alt", 4.5],
      ["text", "bg", 7], ["text", "sub-alt", 7],
      ["on-main", "main", 4.5], ["accent", "bg", 4.5], ["accent", "sub-alt", 4.5], ["accent-2", "bg", 4.5], ["accent-2", "sub-alt", 4.5],
      ["border", "bg", 3],
    ];
    for (const [fg, bg, minimum] of checks) {
      const ratio = contrast(c[fg], c[bg]);
      if (ratio < minimum) throw new Error(`--${fg} on --${bg} is ${ratio.toFixed(2)}:1, needs ${minimum}:1`);
    }
  });
}

// ---------------------------------------------------------------------------
//  Output tests + sample renders
// ---------------------------------------------------------------------------

await document.fonts.load(`64px "${SETTINGS.dim.font}"`);

const samples = [
  { name: "centered", plant: makePlant({}) },
  { name: "lopsided leaves", plant: makePlant({ potX: 500, lean: 250 }) },
  { name: "white background", plant: makePlant({ potX: 700, lean: -150, whiteBackground: true }) },
  { name: "pot with feet (photo)", plant: potWithFeet },
].filter((sample) => sample.plant); // skips photos that aren't available
const values = { height: '18"-20"', width: '20"-22"' };

for (const sample of samples) {
  const analysis = analyzePlant(sample.plant, SETTINGS.detection);

  for (const output of OUTPUT_TYPES) {
    const canvas = output.render({ image: sample.plant, analysis, values });

    test(`${output.label} / ${sample.name}: correct size`, () => {
      if (output.id === "silo") {
        near(canvas.width / canvas.height, 5 / 7, 0.002, "aspect");
      } else {
        equal([canvas.width, canvas.height], [2200, 2200]);
      }
    });

    test(`${output.label} / ${sample.name}: centered (${SETTINGS[output.id].centerOn} mode)`, () => {
      // Render without labels, and for DIM look only inside the margin, so the
      // dimension lines and labels don't count as "plant".
      const unlabeled = output.render({ image: sample.plant, analysis });
      const inset = output.id === "dim" ? Math.round(canvas.width * (SETTINGS.dim.plantMargin - 0.01)) : 0;
      const area = document.createElement("canvas");
      area.width = canvas.width - 2 * inset;
      area.height = canvas.height - 2 * inset;
      area.getContext("2d").drawImage(unlabeled, -inset, -inset);

      const found = analyzePlant(area, { ...SETTINGS.detection, backgroundMode: "white" });
      const x = inset + (SETTINGS[output.id].centerOn === "pot"
        ? found.potCenterX
        : (found.bounds.left + found.bounds.right) / 2);
      const y = inset + (found.bounds.top + found.bounds.bottom) / 2;
      near(x, canvas.width / 2, canvas.width * 0.01, "x");
      near(y, canvas.height / 2, canvas.height * 0.01, "y");
    });

    const figure = document.createElement("figure");
    canvas.style.background = "#fff";
    figure.append(canvas);
    figure.insertAdjacentHTML("beforeend", `<figcaption>${output.label} – ${sample.name} (${canvas.width}×${canvas.height})</figcaption>`);
    document.getElementById("samples").append(figure);
  }
}

report(`\n${passed} passed, ${failed} failed`, failed ? "fail" : "pass");
window.testSummary = { passed, failed };
