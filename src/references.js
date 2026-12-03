/**
 * Shortcuts you can type in a label box (DIM's Height / Width):
 *
 *   =3   "use whatever row 3 has in this same column", like a spreadsheet.
 *        References can chain (row 5 = row 3 = row 1). Only in the Images
 *        tab's table, where there are rows.
 *   -2   "the label next to this one, minus 2": with 20"-22" as the height,
 *   +2   typing -2 as the width gives 18"-20" (and +2 gives 22"-24"). Every
 *        number in that label is adjusted. Works everywhere labels are typed
 *        (and in a batch CSV).
 *
 * This file only works with plain strings and row numbers, so it has no UI
 * code and is easy to test.
 */

/** "=3" → 3,  " = 12 " → 12,  anything else → null. Row numbers start at 1. */
export function parseReference(text) {
  const match = /^=\s*(\d+)$/.exec((text ?? "").trim());
  return match ? Number(match[1]) : null;
}

/** "-2" → -2,  "+1.5" → 1.5,  '- 2"' → -2,  anything else → null. */
export function parseAdjustment(text) {
  const match = /^([+-])\s*(\d+(?:\.\d+)?)\s*(?:"|”|″|in)?$/i.exec((text ?? "").trim());
  return match ? Number(match[2]) * (match[1] === "-" ? -1 : 1) : null;
}

/**
 * Adds `amount` to every number in a label: ('20"-22"', -2) → '18"-20"'.
 * @returns {{ value: string, error?: string }}
 */
export function adjustLabel(label, amount) {
  if (!/\d/.test(label)) return { value: "", error: "The label next to this one has no number to adjust" };
  if (/\d\s*\/\s*\d/.test(label)) return { value: "", error: "Fractions like 1/2 can't be adjusted; type the label instead" };

  let negative = false;
  const value = label.replace(/\d+(?:\.\d+)?/g, (number) => {
    const result = Math.round((Number(number) + amount) * 100) / 100;
    if (result < 0) negative = true;
    return String(result);
  });
  return negative ? { value: "", error: "That would make a size below zero" } : { value };
}

/**
 * The final value of one label box, with both shortcuts applied: "=N" row
 * references, then "+X" / "-X" adjustments of the neighbouring column.
 *
 * @param {(rowIndex: number, fieldId: string) => string} getText  typed text of a cell (rows 0-based)
 * @param {number}   rowCount   1 when there's no table
 * @param {number}   rowIndex
 * @param {string}   fieldId    e.g. "width"
 * @param {string[]} fieldIds   the columns in order, e.g. ["height", "width"]; the
 *                              neighbour is the one before (or after, for the first)
 * @returns {{ value: string, error?: string }}
 */
export function resolveLabel(getText, rowCount, rowIndex, fieldId, fieldIds) {
  const cell = resolveCell((i) => getText(i, fieldId), rowCount, rowIndex);
  if (cell.error) return cell;

  const amount = parseAdjustment(cell.value);
  if (amount === null) return { value: cell.value };

  // Adjust the neighbouring column, in the row the text came from.
  const position = fieldIds.indexOf(fieldId);
  const neighbour = fieldIds[position - 1] ?? fieldIds[position + 1];
  if (!neighbour || neighbour === fieldId) return { value: "", error: "There's no other label to adjust" };

  const base = resolveCell((i) => getText(i, neighbour), rowCount, cell.row);
  if (base.error) return base;
  if (parseAdjustment(base.value) !== null) {
    return { value: "", error: "Both labels are + / - adjustments; type a size in one of them" };
  }
  if (!base.value) return { value: "", error: "The label next to this one is empty" };
  return adjustLabel(base.value, amount);
}

/**
 * Works out the final value of one cell, following references.
 *
 * @param {(rowIndex: number) => string} getText  the typed text of a row's cell in this column (0-based)
 * @param {number} rowCount
 * @param {number} rowIndex                       the cell to resolve (0-based)
 * @returns {{ value: string, row?: number, error?: string }}
 *   value: the text found; row: the row it came from; error explains a broken reference (value is then "")
 */
export function resolveCell(getText, rowCount, rowIndex) {
  const visited = new Set();
  let index = rowIndex;

  for (;;) {
    visited.add(index);
    const text = getText(index) ?? "";
    const rowNumber = parseReference(text);
    if (rowNumber === null) return { value: text, row: index };

    const target = rowNumber - 1;
    if (target < 0 || target >= rowCount) return { value: "", error: `There's no row ${rowNumber}` };
    if (visited.has(target)) return { value: "", error: "These rows refer to each other in a loop" };
    index = target;
  }
}

/**
 * Keeps a cell's reference pointing at the same image after a row is removed.
 *   - references to rows below the removed one shift up by one ("=5" → "=4")
 *   - a reference to the removed row is replaced by that row's value, so the
 *     label isn't lost
 *
 * @param {string} text              the cell's typed text
 * @param {number} removedIndex      the removed row (0-based)
 * @param {string} removedRowValue   the removed row's resolved value in this column
 */
export function updateAfterRowRemoved(text, removedIndex, removedRowValue) {
  const rowNumber = parseReference(text);
  if (rowNumber === null) return text;

  const target = rowNumber - 1;
  if (target === removedIndex) return removedRowValue;
  if (target > removedIndex) return `=${rowNumber - 1}`;
  return text;
}
