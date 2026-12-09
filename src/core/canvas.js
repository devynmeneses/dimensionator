/**
 * Loading images and creating/saving canvases.
 */

/** Decodes an image File into something a canvas can draw. */
export async function loadImage(file) {
  return createImageBitmap(file);
}

/** Creates a canvas filled with a solid background color. */
export function createCanvas(width, height, background) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);

  const ctx = canvas.getContext("2d");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  return canvas;
}

/** Reads every pixel of an image as RGBA bytes. */
export function readPixels(image) {
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);

  return ctx.getImageData(0, 0, image.width, image.height);
}

/**
 * Applies a cutout alpha (one byte per pixel, 0–255) on top of the image's
 * own: 0 makes a pixel transparent, 255 leaves it as it was.
 * Changes `imageData` in place and returns it as an ImageBitmap, ready to draw.
 */
export async function cutOut(imageData, alpha) {
  const { data } = imageData;
  for (let p = 0, i = 3; p < alpha.length; p++, i += 4) {
    if (alpha[p] < data[i]) data[i] = alpha[p];
  }
  return createImageBitmap(imageData);
}

/** Encodes a canvas as an image file (JPEG by default). */
export function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode image"))),
      mimeType,
      quality,
    );
  });
}
