/**
 * The soft shadow the leaves cast onto the pot, like the Photoshop action
 * "SHADOW MAKER":
 *
 *   1. a copy of the plant's outline, filled with black
 *   2. Gaussian blur
 *   3. Multiply, at about 47% opacity
 *
 * plus what Photoshop users do by hand: the shadow is kept only on the pot's
 * solid body, below the plant (see shadowArea), so it never darkens the
 * transparent background, or the hook, chains and wires of a hanging basket.
 *
 * The blur is done on a small copy and scaled back up. A big blur looks the
 * same that way, it's much faster, and it works in every browser (Safari
 * doesn't support canvas blur filters everywhere).
 */

import { boxWidth } from "./box.js";
import { drawScene, layerBox } from "./scene.js";

/** Blur done at this radius (px) on the small copy. */
const SMALL_BLUR = 4;

/**
 * Draws the shadow of `plant` onto `pot`, on a canvas of `width`×`height`.
 * @param {CanvasRenderingContext2D} ctx  where to draw (the pot is already drawn)
 * @param {object} view    scene → canvas transform, as in drawScene()
 * @param {object} params  { color, opacity, blurPx, offsetPx, minThickness }
 */
export function drawLeafShadow(ctx, plant, pot, view, { color, opacity, blurPx, offsetPx = 0, minThickness = 0 }) {
  const { width, height } = ctx.canvas;
  if (opacity <= 0) return;

  // 1–2. The plant's outline, blurred.
  const shrink = Math.max(1, blurPx / SMALL_BLUR);
  const small = document.createElement("canvas");
  small.width = Math.max(1, Math.ceil(width / shrink));
  small.height = Math.max(1, Math.ceil(height / shrink));
  const smallCtx = small.getContext("2d", { willReadFrequently: true });
  drawScene(smallCtx, [plant], {
    scale: view.scale / shrink,
    x: view.x / shrink,
    y: (view.y + offsetPx) / shrink,
  });
  const pixels = smallCtx.getImageData(0, 0, small.width, small.height);
  blurAlpha(pixels, blurPx / shrink);
  smallCtx.putImageData(pixels, 0, 0);
  smallCtx.globalCompositeOperation = "source-in";
  smallCtx.fillStyle = color;
  smallCtx.fillRect(0, 0, small.width, small.height);

  // Back to full size, kept only on the pot's body below the plant…
  const shadow = document.createElement("canvas");
  shadow.width = width;
  shadow.height = height;
  const shadowCtx = shadow.getContext("2d");
  shadowCtx.imageSmoothingQuality = "high";
  shadowCtx.drawImage(small, 0, 0, small.width * shrink, small.height * shrink);
  shadowCtx.globalCompositeOperation = "destination-in";
  const area = shadowArea(plant, pot, view, {
    thicknessPx: minThickness * boxWidth(layerBox(pot)) * view.scale,
    spreadPx: blurPx * 2,
  });
  const { left, top, right, bottom } = area.box;
  shadowCtx.drawImage(area.canvas, left, top, right - left, bottom - top);
  // …with the pot's own crisp edges.
  drawScene(shadowCtx, [pot], view);

  // 3. Darken the pot. For a black shadow, Multiply and normal drawing give
  //    the same colors; "source-atop" also leaves the pot's soft edges
  //    exactly as transparent as they were.
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  ctx.globalAlpha = opacity;
  ctx.drawImage(shadow, 0, 0);
  ctx.restore();
}

/** The shadow area is worked out at about this many pixels across the pot. */
const AREA_DETAIL = 800;

/**
 * Where the shadow may fall: a canvas that is opaque where it's allowed,
 * covering the pot's box. Returns { canvas, box } (box in output pixels).
 *
 *   - only the pot's SOLID parts: anything thinner than `thicknessPx` (a
 *     hanging basket's wires and chains) is left out, by shrinking the pot's
 *     outline and growing it back, which erases thin parts;
 *   - only BELOW THE PLANT: in each column, nothing above the top of the
 *     leaves (so a basket's hook gets no shadow). Columns near the plant use
 *     its top too, so the shadow can still spread a little past the leaves.
 */
export function shadowArea(plant, pot, view, { thicknessPx, spreadPx }) {
  const potBox = layerBox(pot);
  const box = {
    left: Math.floor(potBox.left * view.scale + view.x),
    top: Math.floor(potBox.top * view.scale + view.y),
    right: Math.ceil(potBox.right * view.scale + view.x),
    bottom: Math.ceil(potBox.bottom * view.scale + view.y),
  };
  const k = Math.min(1, AREA_DETAIL / Math.max(1, box.right - box.left));
  const w = Math.max(1, Math.ceil((box.right - box.left) * k));
  const h = Math.max(1, Math.ceil((box.bottom - box.top) * k));
  // Same as `view`, but drawing the pot's box into a w×h canvas.
  const areaView = { scale: view.scale * k, x: (view.x - box.left) * k, y: (view.y - box.top) * k };

  const potMask = alphaMask(pot, areaView, w, h);
  const radius = Math.round((thicknessPx * k) / 2);
  if (radius >= 1) {
    const eroded = rankFilter(potMask, w, h, radius, Math.min);
    potMask.set(rankFilter(eroded, w, h, radius, Math.max));
  }

  // Top of the leaves in each column, spread sideways. Leaves above the
  // pot's box count as the top row; no leaves at all means no shadow there.
  const plantTop = plantTopRows(plant, areaView, w, h);
  const spread = Math.round(spreadPx * k);
  const reach = new Float64Array(w);
  for (let x = 0; x < w; x++) {
    let best = Infinity;
    for (let i = Math.max(0, x - spread); i <= Math.min(w - 1, x + spread); i++) best = Math.min(best, plantTop[i]);
    reach[x] = best;
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (potMask[p] && y >= reach[x]) image.data[p * 4 + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return { canvas, box };
}

/**
 * For each column of the area, the row where the leaves start (can be
 * negative when they start above the area), or Infinity if there are none.
 */
function plantTopRows(plant, areaView, w, h) {
  const plantBox = layerBox(plant);
  const top = Math.floor(Math.min(0, plantBox.top * areaView.scale + areaView.y));
  const tall = h - top;
  const mask = alphaMask(plant, { ...areaView, y: areaView.y - top }, w, Math.max(1, tall));
  const rows = new Float64Array(w).fill(Infinity);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < tall; y++) {
      if (mask[y * w + x]) {
        rows[x] = y + top;
        break;
      }
    }
  }
  return rows;
}

/** 1 where a layer is mostly opaque, 0 elsewhere. */
function alphaMask(layer, view, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  drawScene(ctx, [layer], view);
  const { data } = ctx.getImageData(0, 0, w, h);
  const mask = new Uint8Array(w * h);
  for (let p = 0; p < mask.length; p++) mask[p] = data[p * 4 + 3] >= 128 ? 1 : 0;
  return mask;
}

/**
 * Square min (shrink) or max (grow) filter of a 0/1 mask, done as a row
 * pass then a column pass.
 */
function rankFilter(mask, w, h, radius, pick) {
  const rows = new Uint8Array(mask.length);
  const out = new Uint8Array(mask.length);
  const empty = 0; // outside the canvas counts as empty
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = pick === Math.min ? 1 : 0;
      for (let i = x - radius; i <= x + radius; i++) v = pick(v, i < 0 || i >= w ? empty : mask[y * w + i]);
      rows[y * w + x] = v;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let v = pick === Math.min ? 1 : 0;
      for (let i = y - radius; i <= y + radius; i++) v = pick(v, i < 0 || i >= h ? empty : rows[i * w + x]);
      out[y * w + x] = v;
    }
  }
  return out;
}

/**
 * Gaussian-like blur of the alpha channel: three box blurs in a row, which
 * is what Photoshop-style blurs are usually approximated with.
 */
function blurAlpha(imageData, radius) {
  const { width, height, data } = imageData;
  let alpha = new Float32Array(width * height);
  for (let p = 0; p < alpha.length; p++) alpha[p] = data[p * 4 + 3];

  // Box size giving the same spread as a Gaussian with sigma = radius.
  const box = Math.max(1, Math.round(Math.sqrt(4 * radius * radius + 1)));
  const half = Math.floor(box / 2);
  let temp = new Float32Array(alpha.length);
  for (let pass = 0; pass < 3; pass++) {
    boxBlur(alpha, temp, width, height, half, 1, width); // rows
    boxBlur(temp, alpha, height, width, half, width, 1); // columns
  }

  for (let p = 0; p < alpha.length; p++) {
    data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = 0;
    data[p * 4 + 3] = alpha[p];
  }
}

/**
 * One box-blur pass along lines. `step` moves along a line, `lineStep` to
 * the next line, so the same code does rows and columns.
 */
function boxBlur(from, to, length, lines, half, step, lineStep) {
  const size = half * 2 + 1;
  for (let line = 0; line < lines; line++) {
    const start = line * lineStep;
    let sum = 0;
    for (let i = -half; i <= half; i++) sum += i >= 0 && i < length ? from[start + i * step] : 0;
    for (let i = 0; i < length; i++) {
      to[start + i * step] = sum / size;
      const add = i + half + 1;
      const drop = i - half;
      if (add < length) sum += from[start + add * step];
      if (drop >= 0) sum -= from[start + drop * step];
    }
  }
}
