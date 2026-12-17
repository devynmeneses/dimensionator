/**
 * "Dimensions" tab (panel id "images"): add one image or many.
 *
 *   - ONE image: a simple layout. Its labels are ordinary text boxes, and the
 *     download is the file itself (or Name_EXPORT.zip for several outputs).
 *   - SEVERAL images: a table with one row per image, previews you can flip
 *     through, and one timestamped ZIP. No CSV needed.
 *
 * Both layouts show the same list of images, so adding a second image keeps
 * what was typed for the first, and removing back down to one switches back.
 *
 * The table has one row per image. Its label columns come from the checked
 * outputs' `fields` (e.g. DIM → Height Label, Width Label), so they appear
 * and disappear as outputs are ticked.
 *
 * Typing "=3" in a label box copies row 3's label in the same column (see
 * references.js). Values are stored exactly as typed and resolved whenever
 * they're used, so editing row 3 updates every row that refers to it.
 */

import { ALL_SUFFIXES, OUTPUT_TYPES } from "../outputs/index.js";
import { baseName, exportZipName, timestamp } from "../naming.js";
import { downloadBlob, makeZip } from "../download.js";
import { renderToFile } from "../render.js";
import { IMAGE_FORMATS, enableFileDrop, loadImageFile } from "./files.js";
import { resolveLabel, updateAfterRowRemoved } from "../references.js";
import { markShortcut } from "./label-fields.js";
import { confirmAction } from "./confirm.js";
import { icon } from "./icons.js";
import { createOutputPicker } from "./output-picker.js";
import { createPreview, debounce, previewOutput } from "./preview.js";

export function setupImagesMode() {
  const $ = (id) => document.getElementById(id);
  const el = {
    panel: $("images"),
    addButton: $("images-add-button"),
    addMoreButton: $("images-add-more"),
    dropzone: $("images-dropzone"),
    statusDismiss: $("images-status-dismiss"),
    outputs: $("images-outputs"),
    fileInput: $("images-file-input"),
    count: $("images-count"),
    singleFields: $("images-single-fields"),
    tableWrap: $("images-table-wrap"),
    tableHead: $("images-table-head"),
    tableBody: $("images-table-body"),
    downloadButton: $("images-download"),
    clearButton: $("images-clear"),
    status: $("images-status"),
    nav: $("images-preview-nav"),
    prevButton: $("images-prev"),
    nextButton: $("images-next"),
    previewName: $("images-preview-name"),
  };

  /**
   * The images in the table, in order. Each item:
   *   { source,  // { name, image, analysis } from prepareSource()
   *     values } // labels as typed: values[outputId][fieldId] = "18\"-20\"" or "=1"
   */
  const items = [];
  let selectedIndex = -1;
  let busy = false;
  let lastMessage = ""; // the status message under the buttons
  let lastIsError = false;
  let shownLayout = "single";
  // Help text shown when there's no status message. Commented out for now; empty means the
  // status line only shows real messages (errors, "downloaded …").
  const hints = {
    empty: "", // `Add one image for a quick DIM, or several at once to type their labels in a table. ${IMAGE_FORMATS} files work, and you can drop them anywhere on this tab.`
    single: "", // "Tip: Transparent PNGs give the most accurate plant edges. Add more images to label several at once."
    multi: "", // "Add as many images as you like. Click a row to preview it. Press Enter in a label box to jump to the same box on the next image. Type =1 in a box to copy row 1's label from the same column, or -2 / +2 to use the label next to it with 2 taken off / added."
  };

  const picker = createOutputPicker(el.outputs, () => {
    renderTable();
    refreshPreview();
  }, { centerSwitch: true });
  const preview = createPreview($("images-preview"), $("images-preview-caption"));
  const refreshPreviewSoon = debounce(refreshPreview, 150);

  // ---------------------------------------------------------------------------
  //  Events
  // ---------------------------------------------------------------------------

  el.addButton.addEventListener("click", () => el.fileInput.click());
  el.addMoreButton.addEventListener("click", () => el.fileInput.click());
  el.statusDismiss.addEventListener("click", () => {
    setStatus("");
    el.downloadButton.focus(); // the dismiss button is gone; keep focus in the card
  });

  el.fileInput.addEventListener("change", async () => {
    const files = Array.from(el.fileInput.files);
    el.fileInput.value = ""; // so choosing the same file again still fires "change"
    await addFiles(files);
  });

  enableFileDrop(el.panel, "Drop images to add them", addFiles);
  el.clearButton.addEventListener("click", async () => {
    // Only ask when something would be lost beyond re-adding one image.
    if (items.length > 1 || hasTypedLabels(0)) {
      const many = items.length > 1;
      const confirmed = await confirmAction({
        title: many ? `Remove all ${items.length} images?` : `Remove ${items[0].source.name}?`,
        body: "The labels you typed will be lost. The image files on your computer aren't touched.",
        confirmLabel: many ? `Remove ${items.length} images` : "Remove image",
      });
      if (!confirmed) return;
    }
    items.forEach((item) => item.source.image.close());
    items.length = 0;
    selectedIndex = -1;
    setStatus("");
    renderTable();
    refreshPreview();
  });

  el.prevButton.addEventListener("click", () => select(selectedIndex - 1, { scroll: true }));
  el.nextButton.addEventListener("click", () => select(selectedIndex + 1, { scroll: true }));

  // ← / → flip through previews (unless you're typing in a box).
  document.addEventListener("keydown", (event) => {
    if (!el.panel.classList.contains("active") || items.length < 2 || event.target.matches?.("input, textarea")) return;
    if (event.key === "ArrowLeft") select(selectedIndex - 1, { scroll: true });
    if (event.key === "ArrowRight") select(selectedIndex + 1, { scroll: true });
  });

  el.downloadButton.addEventListener("click", downloadAll);

  renderTable();

  // ---------------------------------------------------------------------------
  //  Adding and removing images
  // ---------------------------------------------------------------------------

  async function addFiles(files) {
    const problems = [];

    for (const [index, file] of files.entries()) {
      setStatus(files.length > 1 ? `Loading ${index + 1} of ${files.length}: ${file.name}…` : `Loading ${file.name}…`);
      // Two inputs with the same base name would produce the same output file names.
      if (items.some((item) => sameBaseName(item.source.name, file.name))) {
        problems.push(`${file.name} is already added (two images can't share a name)`);
        continue;
      }
      try {
        items.push({ source: await loadImageFile(file), values: {} });
      } catch (error) {
        problems.push(error.message);
      }
    }

    if (selectedIndex < 0 && items.length > 0) selectedIndex = 0;
    renderTable();
    refreshPreview();
    const skipped = problems.length === 1 ? "Skipped 1 file" : `Skipped ${problems.length} files`;
    setStatus(problems.length ? `${skipped}: ${problems.join(". ")}.` : "", { error: problems.length > 0 });
  }

  function removeItem(index) {
    // Keep "=N" references pointing at the same images once rows shift up.
    for (const output of OUTPUT_TYPES) {
      for (const field of output.fields) {
        const removedValue = resolvedValue(index, output, field).value;
        items.forEach((item, i) => {
          if (i === index) return;
          const text = typedText(i, output, field);
          const updated = updateAfterRowRemoved(text, index, removedValue);
          if (updated !== text) item.values[output.id] = { ...item.values[output.id], [field.id]: updated };
        });
      }
    }

    items[index].source.image.close();
    items.splice(index, 1);

    if (selectedIndex > index) selectedIndex--;
    selectedIndex = Math.min(selectedIndex, items.length - 1);

    renderTable();
    refreshPreview();
  }

  // ---------------------------------------------------------------------------
  //  Table
  // ---------------------------------------------------------------------------

  /**
   * Rebuilds whichever layout fits: the single-image label boxes for one
   * image, the table for several. Called when images are added/removed or
   * outputs change.
   */
  function renderTable() {
    const columns = labelColumns();
    const single = items.length === 1;
    el.panel.classList.toggle("single-image", single);
    el.singleFields.replaceChildren(...(single ? columns.map(singleField) : []));
    el.nav.hidden = items.length < 2;
    el.clearButton.textContent = single ? "Remove" : "Remove all";

    el.tableHead.replaceChildren(
      headerCell("#"),
      headerCell("File"),
      ...columns.map(({ field }) => headerCell(field.label)),
      headerCell(""),
    );
    el.tableBody.replaceChildren(...items.map((item, index) => tableRow(item, index, columns)));

    // Several images: the table takes the drop area's place ("Add more" sits by Download),
    // with the advanced settings under it. Moving the options keeps whether they're open.
    const multi = items.length > 1;
    el.tableWrap.hidden = !multi;
    el.dropzone.hidden = multi;
    if (multi && el.outputs.previousElementSibling !== el.tableWrap) el.tableWrap.after(el.outputs);
    if (!multi && el.outputs.nextElementSibling !== el.singleFields) el.singleFields.before(el.outputs);
    el.count.textContent = single ? items[0].source.name : items.length ? `${items.length} images` : "no images yet";
    el.count.title = single ? items[0].source.name : "";
    el.addButton.textContent = items.length ? "Add more" : "Add images";
    el.downloadButton.textContent = items.length > 1 ? "Download ZIP" : "Download";
    // A message about the other layout (e.g. "Downloaded …zip") no longer applies.
    const layout = single ? "single" : "multi";
    if (layout !== shownLayout) lastMessage = "";
    shownLayout = layout;
    setStatus(lastMessage, { error: lastIsError });
    updateButtons();
    highlightSelectedRow();
    showReferenceResults();
  }

  /** One {output, field} per label column, for the checked outputs. */
  function labelColumns() {
    return picker.selected().flatMap((output) => output.fields.map((field) => ({ output, field })));
  }

  function headerCell(text) {
    const th = document.createElement("th");
    th.textContent = text;
    return th;
  }

  /** A plain text box for one label of the only image (single layout). */
  function singleField({ output, field }) {
    const label = document.createElement("label");
    label.className = "field";
    label.innerHTML = `<span class="field-label"></span><span class="label-cell"><input type="text" /><span class="reference-result"></span></span>`;
    label.querySelector(".field-label").textContent = field.label;
    const input = label.querySelector("input");
    input._column = { output, field };
    input.placeholder = field.placeholder ?? "";
    input.value = typedText(0, output, field);
    input.addEventListener("input", () => {
      items[0].values[output.id] = { ...items[0].values[output.id], [field.id]: input.value.trim() };
      showReferenceResults(); // the other box may be "+X" / "-X" of this one
      refreshPreviewSoon();
    });
    return label;
  }

  function tableRow(item, index, columns) {
    const row = document.createElement("tr");
    row.addEventListener("click", () => select(index));

    const number = document.createElement("td");
    number.className = "row-number";
    number.textContent = index + 1;

    const name = document.createElement("td");
    name.className = "row-name";
    name.textContent = item.source.name;
    name.title = item.source.name;

    const labelCells = columns.map(({ output, field }) => {
      const cell = document.createElement("td");
      cell.className = "label-cell";
      const input = document.createElement("input");
      input.type = "text";
      input.dataset.column = `${output.id}.${field.id}`;
      input.setAttribute("aria-label", `${field.label} for ${item.source.name}`);
      input.value = typedText(index, output, field);

      // Shows what an "=N" reference resolves to, e.g. "→ 14″" (filled in by showReferenceResults)
      const result = document.createElement("span");
      result.className = "reference-result";

      input.addEventListener("focus", () => select(index));
      input.addEventListener("input", () => {
        item.values[output.id] = { ...item.values[output.id], [field.id]: input.value.trim() };
        showReferenceResults(); // other rows may refer to this one
        refreshPreviewSoon();
      });
      // Enter → same box on the next row, for quick data entry.
      input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        const next = el.tableBody.rows[index + 1]?.querySelector(`[data-column="${input.dataset.column}"]`);
        next?.focus();
        next?.select();
      });

      cell.append(input, result);
      return cell;
    });

    const removeCell = document.createElement("td");
    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "remove-button";
    removeButton.innerHTML = icon("x");
    removeButton.dataset.tip = `Remove ${item.source.name}`;
    removeButton.dataset.tipSide = "left";
    removeButton.setAttribute("aria-label", `Remove ${item.source.name}`);
    removeButton.addEventListener("click", async (event) => {
      event.stopPropagation(); // don't also select the row
      if (hasTypedLabels(index)) {
        const confirmed = await confirmAction({
          title: `Remove ${item.source.name}?`,
          body: "The labels typed in its row will be lost. Rows that copy it (=N) keep its current value.",
          confirmLabel: "Remove image",
        });
        if (!confirmed) return;
      }
      removeItem(index);
    });
    removeCell.append(removeButton);

    row.append(number, name, ...labelCells, removeCell);
    return row;
  }

  // ---------------------------------------------------------------------------
  //  Selection and preview
  // ---------------------------------------------------------------------------

  function select(index, { scroll = false } = {}) {
    if (index < 0 || index >= items.length || index === selectedIndex) return;
    selectedIndex = index;
    highlightSelectedRow();
    if (scroll) el.tableBody.rows[index]?.scrollIntoView({ block: "nearest" });
    refreshPreview();
  }

  function highlightSelectedRow() {
    [...el.tableBody.rows].forEach((row, i) => row.classList.toggle("selected", i === selectedIndex));
  }

  /** Marks every "=N" / "+X" / "-X" box with what it works out to, or why it's broken. */
  function showReferenceResults() {
    const columns = labelColumns();
    [...el.tableBody.rows].forEach((row, index) => {
      columns.forEach(({ output, field }) => {
        const input = row.querySelector(`[data-column="${output.id}.${field.id}"]`);
        markShortcut(input, resolvedValue(index, output, field));
      });
    });
    // The single-image label boxes, if they're showing.
    for (const input of el.singleFields.querySelectorAll("input")) {
      const { output, field } = input._column;
      markShortcut(input, resolvedValue(0, output, field));
    }
  }

  function refreshPreview() {
    const item = items[selectedIndex];
    const output = previewOutput(picker.selected());

    el.previewName.textContent = item
      ? `${selectedIndex + 1} / ${items.length} · ${item.source.name}`
      : "no image selected";
    el.previewName.title = item?.source.name ?? "";
    el.prevButton.disabled = selectedIndex <= 0;
    el.nextButton.disabled = selectedIndex < 0 || selectedIndex >= items.length - 1;

    if (item && output) {
      preview.show(output, item.source, resolvedValues(selectedIndex, output), picker.renderOptions());
    } else {
      preview.clear();
    }
  }

  // ---------------------------------------------------------------------------
  //  Download
  // ---------------------------------------------------------------------------

  async function downloadAll() {
    const outputs = picker.selected();
    // The button stays clickable, so say what's missing instead of doing nothing.
    if (items.length === 0) {
      setStatus("Add at least one image to download. Use Add images, or drop files on this tab.", { error: true });
      el.addButton.focus();
      return;
    }
    if (outputs.length === 0) {
      setStatus("Tick at least one output under advanced settings to download.", { error: true });
      return;
    }

    busy = true;
    updateButtons();
    try {
      if (items.length === 1) {
        await downloadSingle(outputs);
        return;
      }
      const folder = timestamp();
      const zipEntries = [];

      for (const [index, item] of items.entries()) {
        setStatus(`Rendering ${index + 1} / ${items.length}: ${item.source.name}`);
        for (const output of outputs) {
          const file = await renderToFile(output, item.source, resolvedValues(index, output), picker.renderOptions());
          zipEntries.push({ path: `${folder}/${file.name}`, blob: file.blob });
        }
      }

      setStatus("Building ZIP…");
      const zipName = exportZipName(folder);
      downloadBlob(await makeZip(zipEntries), zipName);
      setStatus(`Downloaded ${zipName} (${zipEntries.length} files).${blankLabelWarning()}`);
    } catch (error) {
      console.error(error);
      setStatus(`The download couldn't be built (${error.message ?? error}). Your labels are kept, so try Download again.`, { error: true });
    } finally {
      busy = false;
      updateButtons();
    }
  }

  /** One image: the file itself, or Name_EXPORT.zip when there are several outputs. */
  async function downloadSingle(outputs) {
    const { source } = items[0];
    const files = [];
    for (const output of outputs) files.push(await renderToFile(output, source, resolvedValues(0, output), picker.renderOptions()));

    if (files.length === 1) {
      downloadBlob(files[0].blob, files[0].name);
    } else {
      const zip = await makeZip(files.map((f) => ({ path: f.name, blob: f.blob })));
      downloadBlob(zip, `${baseName(source.name, ALL_SUFFIXES)}_EXPORT.zip`);
    }
    setStatus("");
  }

  /** A note listing images with empty labels (including broken "=N" references), or "". */
  function blankLabelWarning() {
    const columns = labelColumns();
    const blank = items.filter((item, index) =>
      columns.some(({ output, field }) => !resolvedValue(index, output, field).value),
    );
    if (blank.length === 0) return "";
    return ` Note: ${blank.length} image(s) had empty labels: ${blank.map((i) => i.source.name).join(", ")}.`;
  }

  // ---------------------------------------------------------------------------
  //  Label values
  // ---------------------------------------------------------------------------

  /** True if any label box in the row has something typed in it. */
  function hasTypedLabels(index) {
    return Object.values(items[index]?.values ?? {}).some((fields) => Object.values(fields).some(Boolean));
  }

  /** What was typed in a cell (may be a reference like "=1"). */
  function typedText(index, output, field) {
    return items[index]?.values[output.id]?.[field.id] ?? "";
  }

  /** A cell's final value, with "=N" references and "+X" / "-X" adjustments applied: { value, error? } */
  function resolvedValue(index, output, field) {
    return resolveLabel(
      (i, fieldId) => typedText(i, output, { id: fieldId }),
      items.length,
      index,
      field.id,
      output.fields.map((f) => f.id),
    );
  }

  /** All of one output's label values for a row, ready to render, e.g. { height: '14"' } */
  function resolvedValues(index, output) {
    const values = {};
    for (const field of output.fields) values[field.id] = resolvedValue(index, output, field).value;
    return values;
  }

  // ---------------------------------------------------------------------------

  function updateButtons() {
    el.downloadButton.disabled = busy; // otherwise clickable: an empty click explains what's missing
    el.clearButton.disabled = busy || items.length === 0;
    el.addButton.disabled = busy;
    el.addMoreButton.disabled = busy || items.length < 2; // the drop area handles 0–1 images
  }

  /** Shows a message under the buttons, or the usage hint when there's nothing to say. */
  function setStatus(message, { error = false } = {}) {
    lastMessage = message;
    lastIsError = error && !!message;
    el.status.classList.toggle("error-text", lastIsError);
    el.statusDismiss.hidden = !lastIsError;
    el.status.textContent = message || (items.length === 1 ? hints.single : items.length ? hints.multi : hints.empty);
  }
}

function sameBaseName(a, b) {
  return baseName(a, ALL_SUFFIXES).toLowerCase() === baseName(b, ALL_SUFFIXES).toLowerCase();
}

