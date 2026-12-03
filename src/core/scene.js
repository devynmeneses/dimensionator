/**
 * A "scene": a few image layers (a plant and a pot) arranged on top of each
 * other, used by the Editor tab. No UI here.
 *
 * Positions are in "scene units", which are the pot photo's own pixels.
 *
 *   layer = {
 *     id,       // "plant" or "pot"
 *     image,    // cleaned cutout (transparent background), from prepareSource()
 *     crop,     // Box: the part of the image that has pixels (analysis.bounds)
 *     x, y,     // where the crop's top-left corner sits
 *     scale,    // scene units per image pixel
 *   }
 *
 * Layers are listed bottom first, so the last one is drawn on top.
 */

import { boxCenter, boxHeight, boxWidth } from "./box.js";

/** Makes a layer from a prepared source (see render.js prepareSource). */
export function makeLayer(id, source) {
  return { id, image: source.image, crop: source.analysis.bounds, x: 0, y: 0, scale: 1 };
}

/** Where a layer is in the scene (Box). */
export function layerBox(layer) {
  return {
    left: layer.x,
    top: layer.y,
    right: layer.x + boxWidth(layer.crop) * layer.scale,
    bottom: layer.y + boxHeight(layer.crop) * layer.scale,
  };
}

/** The box around every layer. */
export function sceneBounds(layers) {
  const boxes = layers.map(layerBox);
  return {
    left: Math.min(...boxes.map((b) => b.left)),
    top: Math.min(...boxes.map((b) => b.top)),
    right: Math.max(...boxes.map((b) => b.right)),
    bottom: Math.max(...boxes.map((b) => b.bottom)),
  };
}

/** The pot's center line (a pot is symmetric, so the middle of its pixels). */
export function potCenterX(pot) {
  return boxCenter(layerBox(pot)).x;
}

/**
 * The starting arrangement: the pot where it is, and the plant centered on
 * it, sized and sunk into it as settings.potting says.
 */
export function arrange(plant, pot, settings) {
  pot.x = 0;
  pot.y = 0;
  pot.scale = 1;

  const potBox = layerBox(pot);
  plant.scale = (boxWidth(potBox) * settings.plantWidthToPot) / boxWidth(plant.crop);
  const plantWidth = boxWidth(plant.crop) * plant.scale;
  const plantHeight = boxHeight(plant.crop) * plant.scale;
  plant.x = potCenterX(pot) - plantWidth / 2;
  plant.y = potBox.top + boxHeight(potBox) * settings.plantOverlap - plantHeight;
}

/**
 * A new layer for `source` in an old layer's spot: same width, same
 * bottom-center point, so swapping one photo keeps the arrangement.
 */
export function replaceLayer(old, source) {
  const layer = makeLayer(old.id, source);
  const box = layerBox(old);
  layer.scale = boxWidth(box) / boxWidth(layer.crop);
  layer.x = (box.left + box.right) / 2 - (boxWidth(layer.crop) * layer.scale) / 2;
  layer.y = box.bottom - boxHeight(layer.crop) * layer.scale;
  return layer;
}

/**
 * Given two loaded images, guesses which is the plant and which is the pot.
 * A file name with "pot", "planter" or "container" in it decides. Otherwise
 * the greener image (leaves) is the plant.
 */
export function guessPlantAndPot(a, b) {
  const potName = /pot|planter|container|vase|basket/i;
  const aNamed = potName.test(a.name);
  const bNamed = potName.test(b.name);
  if (aNamed !== bNamed) return aNamed ? { plant: b, pot: a } : { plant: a, pot: b };
  return greenShare(a) >= greenShare(b) ? { plant: a, pot: b } : { plant: b, pot: a };
}

/** Share (0–1) of an image's visible pixels that are clearly green. */
export function greenShare(source) {
  const { image, analysis } = source;
  const crop = analysis.bounds;
  const scale = Math.min(1, 200 / Math.max(boxWidth(crop), boxHeight(crop)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(boxWidth(crop) * scale));
  canvas.height = Math.max(1, Math.round(boxHeight(crop) * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, crop.left, crop.top, boxWidth(crop), boxHeight(crop), 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);

  let visible = 0;
  let green = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    visible++;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    if (g > r + 12 && g > b + 12) green++;
  }
  return visible ? green / visible : 0;
}

/** Resizes a layer by `factor`, keeping the scene point (cx, cy) where it is. */
export function scaleLayerAround(layer, factor, cx, cy) {
  layer.x = cx - (cx - layer.x) * factor;
  layer.y = cy - (cy - layer.y) * factor;
  layer.scale *= factor;
}

/**
 * The topmost layer with a visible pixel at scene point {x, y}, or null.
 * Transparent parts don't count, so clicking around the leaves can still grab the pot.
 */
export function hitTest(layers, point) {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    const box = layerBox(layer);
    if (point.x < box.left || point.x >= box.right || point.y < box.top || point.y >= box.bottom) continue;

    const sx = layer.crop.left + (point.x - layer.x) / layer.scale;
    const sy = layer.crop.top + (point.y - layer.y) / layer.scale;
    if (alphaAt(layer.image, sx, sy) > 0) return layer;
  }
  return null;
}

const probe = document.createElement("canvas");
probe.width = probe.height = 1;
const probeCtx = probe.getContext("2d", { willReadFrequently: true });

function alphaAt(image, x, y) {
  probeCtx.clearRect(0, 0, 1, 1);
  probeCtx.drawImage(image, Math.floor(x), Math.floor(y), 1, 1, 0, 0, 1, 1);
  return probeCtx.getImageData(0, 0, 1, 1).data[3];
}

/**
 * Draws every layer, bottom first, through `view` (scene → canvas:
 * canvasX = sceneX * view.scale + view.x). Between the pot and a plant on
 * top of it, `beforeLayer` can draw extra things such as the shadow.
 */
export function drawScene(ctx, layers, view, beforeLayer) {
  ctx.imageSmoothingQuality = "high";
  for (const layer of layers) {
    beforeLayer?.(layer);
    const box = layerBox(layer);
    ctx.drawImage(
      layer.image,
      layer.crop.left, layer.crop.top, boxWidth(layer.crop), boxHeight(layer.crop),
      box.left * view.scale + view.x,
      box.top * view.scale + view.y,
      boxWidth(box) * view.scale,
      boxHeight(box) * view.scale,
    );
  }
}
