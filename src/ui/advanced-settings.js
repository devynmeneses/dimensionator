/**
 * The collapsed "Advanced settings" section, shared by the Dimensions,
 * Multi-packs and CSV / Batch tabs.
 *
 * It can hold the output checkboxes (see output-picker.js) and the
 * "center by plant" switch. When anything differs from the
 * defaults, the closed section says so, so it's never a hidden surprise.
 */

/**
 * @param {HTMLElement} container  where the section goes
 * @returns {{ section: HTMLDetailsElement, body: HTMLElement, setSummary(text: string): void }}
 */
export function createAdvancedSettings(container) {
  const section = document.createElement("details");
  section.className = "advanced-settings";
  section.innerHTML = `<summary>Advanced settings <span class="advanced-summary"></span></summary><div class="advanced-body"></div>`;
  container.append(section);

  const note = section.querySelector(".advanced-summary");
  return {
    section,
    body: section.querySelector(".advanced-body"),
    /** e.g. "Silo JPG, DIM" → "· Silo JPG, DIM"; "" clears it. */
    setSummary(text) {
      note.textContent = text ? `· ${text}` : "";
    },
  };
}

/**
 * A switch that centers the plant left-to-right on all its pixels (leaves +
 * pot) instead of on the pot. Helps when the pot is photographed at an
 * angle, so its bottom isn't under the middle of the plant.
 *
 * @param {HTMLElement} container  where the switch goes
 * @param {function} onChange      called when it's flipped
 * @returns {{ centerOn: () => ("plant"|undefined), isOn: () => boolean }}
 *   centerOn() is "plant" when on, undefined (each output's own setting) when off.
 */
export function createCenterSwitch(container, onChange) {
  const label = document.createElement("label");
  label.className = "switch";
  label.innerHTML = `
    <input type="checkbox" role="switch" />
    <span class="switch-track" aria-hidden="true"></span>
    <span>Center by plant</span>`;
  const input = label.querySelector("input");
  input.addEventListener("change", onChange);
  container.append(label);

  return {
    isOn: () => input.checked,
    centerOn: () => (input.checked ? "plant" : undefined),
  };
}
