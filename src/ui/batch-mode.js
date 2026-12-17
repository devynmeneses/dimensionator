/**
 * "CSV / Batch" tab: pick a folder, run every image through the checked
 * outputs, download a ZIP. The actual processing lives in batch/run-batch.js.
 */

import { SETTINGS } from "../settings.js";
import { OUTPUT_TYPES } from "../outputs/index.js";
import { downloadBlob } from "../download.js";
import { isCsvFile, runBatch } from "../batch/run-batch.js";
import { createOutputPicker } from "./output-picker.js";

export function setupBatchMode() {
  const folderButton = document.getElementById("batch-folder-button");
  const folderInput = document.getElementById("batch-folder-input");
  const folderName = document.getElementById("batch-folder-name");
  const runButton = document.getElementById("batch-run");
  const logBox = document.getElementById("batch-log");

  /** Every file in the chosen folder. */
  let files = [];
  let running = false;

  const picker = createOutputPicker(document.getElementById("batch-outputs"), updateRunButton);
  showCsvColumns();

  folderButton.addEventListener("click", () => folderInput.click());

  folderInput.addEventListener("change", () => {
    files = Array.from(folderInput.files);
    logBox.textContent = "";

    if (files.length > 0) {
      const folder = files[0].webkitRelativePath.split("/")[0] || "Folder";
      folderName.textContent = `${folder} (${files.length} files)`;
    } else {
      folderName.textContent = "no folder selected";
    }
    updateRunButton();
  });

  runButton.addEventListener("click", async () => {
    // The button stays clickable, so say what's missing instead of doing nothing.
    const missing = missingForRun();
    if (missing) {
      logBox.textContent = missing;
      if (!files.length) folderButton.focus();
      return;
    }
    running = true;
    updateRunButton();
    logBox.textContent = "";

    try {
      const result = await runBatch({ files, outputs: picker.selected(), log });
      downloadBlob(result.zipBlob, result.zipName);
      log(`Downloaded ${result.zipName}`);
    } catch (error) {
      console.error(error);
      log(`The batch stopped: ${error.message ?? error}. Nothing was downloaded; check that file and run again.`);
    } finally {
      running = false;
      updateRunButton();
    }
  });

  function log(message) {
    logBox.textContent += message + "\n";
    logBox.scrollTop = logBox.scrollHeight;
  }

  /** Disabled only while running; an early click explains what's missing (see missingForRun). */
  function updateRunButton() {
    runButton.disabled = running;
  }

  /** What still has to be chosen before a run, as a sentence, or "" when ready. */
  function missingForRun() {
    const outputs = picker.selected();
    const needsCsv = outputs.some((output) => output.fields.length > 0);
    if (!files.length) return "Choose a folder of images to run the batch.";
    if (!outputs.length) return "Tick at least one output under advanced settings to run the batch.";
    if (needsCsv && !files.some(isCsvFile)) {
      return "Add a CSV to the folder for the DIM labels, or untick DIM to run without one.";
    }
    return "";
  }

  /** Fills in the required CSV column names in the help text. */
  function showCsvColumns() {
    const columns = [
      SETTINGS.batch.fileNameColumn,
      ...OUTPUT_TYPES.flatMap((output) => output.fields.map((field) => field.csvColumn)),
    ];
    document.getElementById("batch-csv-columns").textContent = columns.join(", ");
  }
}
