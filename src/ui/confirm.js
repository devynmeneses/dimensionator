/**
 * Confirmation dialog for actions that throw work away (removing images with
 * labels typed, resetting an arrangement).
 *
 *   if (await confirmAction({ title: "Remove 3 images?", body: "…", confirmLabel: "Remove images" })) …
 *
 * Uses a native <dialog>: the rest of the page can't be clicked while it's open,
 * Escape cancels, and Cancel has focus first so Enter never destroys anything
 * by accident. Focus goes back to whatever opened it.
 */

let dialog = null;

export function confirmAction({ title, body, confirmLabel }) {
  dialog ??= buildDialog();
  const opener = document.activeElement;

  dialog.querySelector(".confirm-title").textContent = title;
  dialog.querySelector(".confirm-body").textContent = body;
  dialog.querySelector(".confirm-yes").textContent = confirmLabel;

  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        opener?.focus?.();
        resolve(dialog.returnValue === "yes");
      },
      { once: true },
    );
    dialog.returnValue = "";
    dialog.showModal();
    dialog.querySelector(".confirm-no").focus();
  });
}

function buildDialog() {
  const el = document.createElement("dialog");
  el.className = "confirm-dialog";
  el.setAttribute("aria-labelledby", "confirm-title");
  el.setAttribute("aria-describedby", "confirm-body");
  el.innerHTML = `
    <form method="dialog">
      <h2 class="confirm-title" id="confirm-title"></h2>
      <p class="confirm-body" id="confirm-body"></p>
      <div class="actions">
        <button type="submit" value="no" class="confirm-no">Cancel</button>
        <button type="submit" value="yes" class="confirm-yes danger"></button>
      </div>
    </form>`;
  document.body.append(el);
  return el;
}
