/**
 * EDITOR output: the arranged plant and pot on a transparent square,
 * with the leaf shadow, saved as a PNG.
 *
 *   - The pot is centered left-to-right; the whole arrangement is centered
 *     top-to-bottom (the same placePlant() rules every other output uses).
 *   - settings.potting.margin of space on the tightest side.
 *   - Big enough that neither photo is shrunk below its own resolution
 *     (up to settings.potting.maxSizePx).
 */

import { SETTINGS } from "../settings.js";
import { boxCenter, boxHeight, boxWidth, fullBox, insetBox, transformBox } from "../core/box.js";
import { placePlant } from "../core/place-plant.js";
import { drawScene, potCenterX, sceneBounds } from "../core/scene.js";
import { drawLeafShadow } from "../core/shadow.js";

const settings = SETTINGS.potting;

export const POTTED_EXPORT = { mimeType: "image/png", extension: ".png" };

/**
 * The square's size (px) and where the scene goes on it.
 * @returns {{ size: number, view: { scale, x, y } }}
 */
export function pottedLayout(layers, { margin = settings.margin, maxSizePx = settings.maxSizePx } = {}) {
  const bounds = sceneBounds(layers);
  const centerX = potCenterX(layers.find((l) => l.id === "pot"));

  // Scale that keeps the most-shrunk photo at its own resolution.
  const nativeScale = 1 / Math.min(...layers.map((l) => l.scale));

  // Room needed with the pot exactly centered: twice the larger side.
  const halfWidth = Math.max(centerX - bounds.left, bounds.right - centerX);
  const needed = Math.max(2 * halfWidth, boxHeight(bounds)) * nativeScale;
  const size = Math.min(maxSizePx, Math.ceil(needed / (1 - 2 * margin)));

  const placement = placePlant({
    analysis: { bounds, potCenterX: centerX, width: boxWidth(bounds), height: boxHeight(bounds) },
    frame: insetBox(fullBox(size, size), size * margin),
    anchor: boxCenter(fullBox(size, size)),
    centerOn: "pot",
    maxShrinkToCenterPot: 1, // the size above always leaves room to center the pot
  });

  return { size, view: { scale: placement.scale, x: placement.x, y: placement.y } };
}

/**
 * Draws the scene with the shadow. Used for both the editor and the PNG.
 * @param {CanvasRenderingContext2D} ctx
 * @param {object[]} layers   bottom first (see core/scene.js)
 * @param {object}   view     scene → canvas transform
 * @param {object}   options  { shadow: true/false, shadowScale: canvas size the blur is relative to }
 */
export function drawPotted(ctx, layers, view, { shadow = true, shadowScale = ctx.canvas.width } = {}) {
  const plant = layers.find((l) => l.id === "plant");
  const pot = layers.find((l) => l.id === "pot");
  const plantOnTop = layers.indexOf(plant) > layers.indexOf(pot);

  drawScene(ctx, layers, view, (layer) => {
    if (shadow && plantOnTop && layer === plant) {
      drawLeafShadow(ctx, plant, pot, view, {
        color: settings.shadow.color,
        opacity: settings.shadow.opacity,
        blurPx: settings.shadow.blur * shadowScale,
        offsetPx: settings.shadow.offsetY * shadowScale,
        minThickness: settings.shadow.minThickness,
      });
    }
  });
}

/** The finished square PNG canvas (transparent background). */
export function renderPotted(layers, options) {
  const { size, view } = pottedLayout(layers, options);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  drawPotted(canvas.getContext("2d"), layers, view, { shadow: options?.shadow ?? true });
  return canvas;
}

/**
 * The finished arrangement as an ordinary source ({ name, image, analysis },
 * like prepareSource() returns), so other outputs such as DIM can use it.
 * The pot's center is known exactly, so DIM centers on the real pot.
 */
export function pottedSource(layers, { name = "", shadow = true } = {}) {
  const { size, view } = pottedLayout(layers);
  const image = renderPotted(layers, { shadow });
  return {
    name,
    image,
    analysis: {
      width: size,
      height: size,
      bounds: transformBox(sceneBounds(layers), view.scale, view.x, view.y),
      potCenterX: potCenterX(layers.find((l) => l.id === "pot")) * view.scale + view.x,
    },
  };
}
