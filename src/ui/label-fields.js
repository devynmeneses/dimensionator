/**
 * Builds text inputs for outputs that need labels (e.g. DIM's Height and
 * Width). Each output's inputs are only shown while that output is checked.
 * Typing "+X" / "-X" adjusts the neighbouring label (see references.js).
 */

import { OUTPUT_TYPES } from "../outputs/index.js";
import { parseAdjustment, parseReference, resolveLabel } from "../references.js";

/**
 * @param {HTMLElement} container  where the inputs go
 * @param {function} onInput       called as the user types
 * @returns {{ showFor(outputs), valuesFor(output) }}
 */
export function createLabelFields(container, onInput) {
  const inputsByOutput = new Map();

  for (const output of OUTPUT_TYPES) {
    const inputs = {};
    for (const field of output.fields) {
      const label = document.createElement("label");
      label.className = "field";
      label.hidden = true;
      label.innerHTML = `<span class="field-label"></span><span class="label-cell"><input type="text" /><span class="reference-result"></span></span>`;
      label.querySelector(".field-label").textContent = field.label;

      const input = label.querySelector("input");
      input.placeholder = field.placeholder ?? "";
      input.addEventListener("input", () => {
        markAll(); // the other box may be "+X" / "-X" of this one
        onInput();
      });

      container.append(label);
      inputs[field.id] = input;
    }
    inputsByOutput.set(output, inputs);
  }

  /** Resolved values for one output (with "+X" / "-X" worked out), each { value, error? }. */
  function resolve(output) {
    const inputs = inputsByOutput.get(output) ?? {};
    const ids = output.fields.map((f) => f.id);
    const typed = (_, id) => inputs[id]?.value.trim() ?? "";
    return Object.fromEntries(ids.map((id) => [id, resolveLabel(typed, 1, 0, id, ids)]));
  }

  function markAll() {
    for (const [output, inputs] of inputsByOutput) {
      const results = resolve(output);
      for (const [id, input] of Object.entries(inputs)) markShortcut(input, results[id]);
    }
  }

  return {
    /** Shows only the inputs belonging to the given (checked) outputs. */
    showFor(outputs) {
      for (const [output, inputs] of inputsByOutput) {
        const visible = outputs.includes(output);
        Object.values(inputs).forEach((input) => (input.closest("label").hidden = !visible));
      }
    },

    /** The values for one output, e.g. { height: '18"-20"', width: '20"-22"' } ("-2" etc. worked out) */
    valuesFor(output) {
      const values = {};
      for (const [id, result] of Object.entries(resolve(output))) values[id] = result.value;
      return values;
    },
  };
}
/**
 * Shows what a label shortcut works out to next to its box ("→ 18"-20""), or
 * "!" with the reason as a tooltip when it can't be worked out.
 * Plain labels get nothing.
 */
export function markShortcut(input, { value, error }) {
  const text = input.value.trim();
  const reference = parseReference(text);
  const isShortcut = reference !== null || parseAdjustment(text) !== null;
  const result = input.nextElementSibling;

  // A reference that can't be worked out is only flagged once you leave the box,
  // and the flag clears as soon as you come back to fix it.
  const showError = Boolean(error) && document.activeElement !== input;
  if (!input._marksOnBlur) {
    input._marksOnBlur = true;
    input.addEventListener("blur", () => markShortcut(input, input._lastResult));
    input.addEventListener("focus", () => markShortcut(input, input._lastResult));
  }
  input._lastResult = { value, error };

  input.classList.toggle("is-reference", isShortcut && !error);
  input.classList.toggle("is-broken", showError);
  input.setAttribute("aria-invalid", String(showError));
  result.textContent = !isShortcut || (error && !showError) ? "" : error ? "!" : `→ ${value || "(empty)"}`;
  input.title =
    error ??
    (!isShortcut ? "" : reference !== null ? `Copies row ${reference}: ${value || "(empty)"}` : `Works out to ${value}`);
}
