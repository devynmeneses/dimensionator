/**
 * DIM output: a fixed-size white square (2200×2200 by default) with the plant
 * centered, a height line on the left and a width line along the bottom.
 *
 *   ┌──────────────────────────────┐
 *   │                              │
 *   │  │         🌿🌿🌿            │
 *   │  │        🌿🌿🌿🌿           │
 *   │18"-20"      🌿🌿              │
 *   │  │          ████             │
 *   │  │          ████             │
 *   │                              │
 *   │      ──── 20"-22" ────       │
 *   └──────────────────────────────┘
 *
 * The plant is centered in a frame inset `plantMargin` from every edge; the
 * lines sit in that margin and span the plant's top-to-bottom and
 * left-to-right edges.
 */

import { SETTINGS } from "../settings.js";
import { boxCenter, fullBox, insetBox } from "../core/box.js";
import { createCanvas } from "../core/canvas.js";
import { drawDimensionLine, measureLabel } from "../core/dimension-line.js";
import { drawPlaced, placePlant } from "../core/place-plant.js";

const settings = SETTINGS.dim;

export const dimOutput = {
  id: "dim",
  label: "DIM",
  fileSuffix: settings.fileSuffix,
  checkedByDefault: settings.checkedByDefault,

  // Extra text inputs this output needs. In single mode these show as text
  // boxes; in batch mode they're read from these CSV columns.
  fields: [
    { id: "height", label: "Height Label", placeholder: 'e.g., 18"-20"', csvColumn: settings.heightColumn },
    { id: "width", label: "Width Label", placeholder: 'e.g., 20"-22"', csvColumn: settings.widthColumn },
  ],

  render({ image, analysis, values = {}, centerOn = settings.centerOn }) {
    const size = settings.sizePx;
    const whole = fullBox(size, size);

    const canvas = createCanvas(size, size, SETTINGS.export.background);
    const ctx = canvas.getContext("2d");

    // Text size and line weight are fixed fractions of the canvas, so they are
    // the same on every image; only the length of the lines changes.
    const style = {
      lineWidth: Math.max(1, Math.round(size * settings.lineWidth)),
      lineColor: settings.lineColor,
      font: settings.font,
      fontSize: Math.round(size * settings.fontSize),
      textColor: settings.textColor,
      labelGap: settings.labelGap,
    };

    // The height label is centered on its line. A long label moves the line
    // right so the text stays on the canvas, and the plant keeps clear of the
    // text (the side margins grow equally, so the plant stays centered).
    const heightText = (values.height ?? "").trim();
    const labelHalf = heightText ? measureLabel(ctx, heightText, style).width / 2 : 0;
    const heightLineX = Math.max(size * settings.heightLineX, labelHalf + size * settings.labelEdgeMargin);
    const sideMargin = Math.max(
      size * settings.plantMargin,
      heightLineX + labelHalf + size * settings.labelPlantMargin,
    );
    const topMargin = size * settings.plantMargin;

    // 1. Plant: centered on the canvas, as large as the margins allow.
    const placement = placePlant({
      analysis,
      frame: { left: sideMargin, top: topMargin, right: size - sideMargin, bottom: size - topMargin },
      anchor: boxCenter(whole),
      centerOn,
      maxShrinkToCenterPot: SETTINGS.layout.maxShrinkToCenterPot,
    });
    drawPlaced(ctx, image, placement);

    // 2. Dimension lines, spanning the plant's edges.
    const plant = insetBox(placement.plantBox, size * settings.lineInset);

    drawDimensionLine(
      ctx,
      {
        direction: "vertical",
        at: heightLineX,
        from: plant.top,
        to: plant.bottom,
        label: heightText,
      },
      style,
    );

    drawDimensionLine(
      ctx,
      {
        direction: "horizontal",
        at: size - size * settings.widthLineY,
        from: plant.left,
        to: plant.right,
        label: values.width,
        // Under the canvas center (= the pot or plant center the plant was
        // centered on), even if the leaves make the line itself lopsided.
        labelAt: size / 2,
      },
      style,
    );

    return canvas;
  },
};
