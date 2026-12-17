/**
 * Builds the output checkboxes (Silo JPG / Web JPG / DIM) from OUTPUT_TYPES,
 * so new output types show up automatically.
 *
 * The checkboxes live inside the collapsed "Advanced settings" section (see
 * advanced-settings.js), since the usual job is DIM only (set by
 * `checkedByDefault` in settings.js). With `centerSwitch: true` the section
 * also holds the "center by plant" switch. When anything differs
 * from the defaults, the closed section says what's chosen.
 */

import { OUTPUT_TYPES } from "../outputs/index.js";
import { createAdvancedSettings, createCenterSwitch } from "./advanced-settings.js";

/**
 * @param {HTMLElement} container  where the section goes
 * @param {function} onChange      called whenever a box is ticked/unticked or the switch flips
 * @param {object} [options]
 * @param {boolean} [options.centerSwitch]  add the "center by plant" switch
 * @returns {{ selected: () => object[], renderOptions: () => object }}
 *   selected() lists the checked output types; renderOptions() is passed to
 *   renderToFile() / preview.show(), e.g. { centerOn: "plant" }.
 */
export function createOutputPicker(container, onChange, { centerSwitch = false } = {}) {
  const advanced = createAdvancedSettings(container);
  const checksRow = document.createElement("div");
  checksRow.className = "checks";
  advanced.body.append(checksRow);

  const checkboxes = OUTPUT_TYPES.map((output) => {
    const label = document.createElement("label");
    label.className = "check";
    label.innerHTML = `<input type="checkbox" /><span></span>`;

    const checkbox = label.querySelector("input");
    checkbox.checked = output.checkedByDefault;
    checkbox.addEventListener("change", changed);
    label.querySelector("span").textContent = output.label;

    checksRow.append(label);
    return { output, checkbox };
  });

  const centering = centerSwitch ? createCenterSwitch(advanced.body, changed) : null;
  updateSummary();

  function changed() {
    updateSummary();
    onChange();
  }

  function selected() {
    return checkboxes.filter((c) => c.checkbox.checked).map((c) => c.output);
  }

  function renderOptions() {
    const centerOn = centering?.centerOn();
    return centerOn ? { centerOn } : {};
  }

  /** e.g. "· Silo JPG, DIM · centered by plant" when not the default, nothing otherwise. */
  function updateSummary() {
    const isDefault = checkboxes.every((c) => c.checkbox.checked === c.output.checkedByDefault);
    const names = selected().map((output) => output.label);
    const parts = [];
    if (!isDefault) parts.push(names.length ? names.join(", ") : "nothing selected");
    if (centering?.isOn()) parts.push("centered by plant");
    advanced.setSummary(parts.join(" · "));
  }

  return { selected, renderOptions };
}
