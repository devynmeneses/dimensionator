# The Dimensionator 🌱

Takes a cut-out photo of a potted plant and produces:

| Output       | What it is                                                                  | File name                  |
| ------------ | --------------------------------------------------------------------------- | -------------------------- |
| **Silo JPG** | Plant at original resolution on a white 5:7 canvas, centered                | `Name_SILO.jpg`            |
| **Web JPG**  | Plant scaled to fill a 2200×2200 white square, centered                     | `Name_SILO-2200x2200.jpg`  |
| **DIM**      | Plant centered on a 2200×2200 square with height and width dimension lines  | `Name_DIM.jpg`             |

Every tab makes **DIM** by default. Silo and Web are under the collapsed **Advanced settings**
on each tab. Which outputs start checked is set by `checkedByDefault` in `src/settings.js`.

Four tabs. On the Dimensions, Multi-packs and Editor tabs you can drag photos from Finder anywhere
onto the tab instead of using the button. Files that aren't PNG, JPG or WebP, or can't be opened,
are listed in red with the reason.

- **Centering:** each plant is centered left-to-right on its pot. If the pot is photographed at an
  angle, so its bottom sits off to one side, switch on **Center by plant** under
  Advanced settings (Dimensions and Multi-packs tabs) to center the leaves and pot together.
- **Dimensions:** add one photo or many.
  - **One photo:** label boxes and a live preview. Downloads `Name_DIM.jpg`, or
    `Name_EXPORT.zip` if several outputs are ticked.
  - **Several photos:** the same tab switches to a table, with one row per photo for its labels.
    You can flip through previews, remove or add photos, and download everything as one
    timestamped ZIP. No CSV needed. Adding a second photo keeps what you typed for the first, and
    removing down to one switches back.
  - Type `=1` in a label box to copy row 1's label from the same column. It updates if row 1
    changes, chains (`=2` → `=1` works), and is flagged in red if the row doesn't exist.
  - Removing a row keeps references pointing at the same images. A reference to the removed row
    is replaced by that row's label.
- **Size adjustments (every tab with DIM labels, and batch CSVs):** type `-2` or `+2` in one
  label to use the label next to it with every number changed by that amount. For example,
  Height `20"-22"` with Width `-2` gives Width `18"-20"`. The result shows next to the box. It's
  flagged in red if both labels are adjustments, the other one is empty, it uses fractions, or
  it would go below zero.
- **Multi-packs:** one photo, repeated in a 1, 2, 3, 4, 5, 6, 8 or 10-pack arrangement and
  saved as a 2200×2200 JPEG (`Name_MULTIPACK.jpg`, replacing any `_SILO`, `_DIM` or other suffix). Each pot is centered on its spot. The
  arrangements were measured from reference photos and live in `multipack.layouts` in
  `src/settings.js`. Add a line there for a new pack size.
- **Editor:** puts a clipped plant photo into a clipped pot photo.
  - **Loading:** choose both photos at once (the greener one is taken as the plant; "⇅ switch plant and
    pot" fixes a wrong guess), then replace either one on its own without losing the arrangement.
  - **Arranging:** drag to move, and drag a corner or scroll to resize. The plant is always drawn over the pot.
  - **Saving:** a transparent square PNG named from the **Base File Name** box, which is
    prefilled from the plant photo: `Name_SILO.png`.
    - The pot is centered left-to-right and the arrangement top-to-bottom, with 10% space on the
      tightest side.
    - It's as large as needed to keep both photos at full resolution, up to `potting.maxSizePx`.
  - **Dimension image:** tick it to also make `Name_DIM.jpg` from the arrangement. It downloads
    as a second file next to the PNG.
  - **Leaf shadow:** copied from the Photoshop "SHADOW MAKER" action: black, Gaussian blur
    38.8px at 2000px, Multiply 47%.
    - It falls only on the pot's solid body, below the top of the leaves.
    - So a hanging basket's hook, chains and wires never get shadow. Parts thinner than
      `potting.shadow.minThickness` count as wires.
    - Tweak it under `potting.shadow` in `src/settings.js`.
- **CSV / Batch:** a whole folder. DIM labels come from a CSV with the columns
  `FILE NAME, PLANT HEIGHT, PLANT WIDTH`.

## Old version

The previous version (v0.3.1) is still live at `/legacy/` (linked as "old version" in the
footer). Its code is in [`legacy/`](legacy) and in git history under the `v0.3.1` tag.

## Running it

It's a static web page with no build step. Because it uses JavaScript modules, it must be
served from a web server rather than opened by double-clicking `index.html`:

- **GitHub Pages:** push this folder to a repo and turn on Pages (Settings → Pages → Deploy from branch).
- **Locally:** from this folder, run the command below and then open http://localhost:8000.

  ```bash
  python3 serve.py
  ```

  Use `serve.py` rather than `python3 -m http.server`. It tells the browser not to cache, so
  after an edit the browser can't mix old and new files (which stops the app from starting).

## Changing how the images look

**Everything adjustable is in [`src/settings.js`](src/settings.js).** Each value has a comment
explaining what it does. This includes padding, canvas sizes, line thickness/color, font size,
label spacing, file suffixes, CSV column names, and how the plant is detected.
Edit, save, and refresh.

## Themes

Pick a color theme from the footer (bottom right). The choice is remembered in your browser.
Themes live in [`styles/themes.css`](styles/themes.css), one small block of colors each. To add
one, copy a block, change the colors, and add its name to the list in `src/ui/theme-picker.js`.

The stylesheet from before the themes were added is kept at `styles/archive/app-before-themes.css`.

## How the code is organized

```
index.html              page layout
styles/app.css          page styling (+ loads the DIN label font)
styles/themes.css       color themes
assets/                 font and icon
src/
  settings.js           ← all tweakable numbers
  main.js               starts the app
  outputs/              one file per output type
    index.js            the list of output types (UI is built from this)
    silo.js  web.js  dim.js
    multipack.js        multi-pack arrangements (Multi-packs tab)
    potted.js           editor PNG: framing and drawing, + as a source for DIM (Editor tab)
  core/                 image logic, no UI
    analyze-plant.js    finds the plant's edges and the pot's center
    place-plant.js      decides how big to draw the plant and where
    dimension-line.js   draws a line with a label in the middle
    scene.js            plant + pot layers: positions, resizing, clicking
    shadow.js           the leaf shadow on the pot
    canvas.js  box.js   small helpers
  batch/
    run-batch.js        processes a folder into a ZIP
    csv.js              reads the CSV
  ui/                   connects buttons, previews and logs to the logic above
    images-mode.js  multipack-mode.js  pot-mode.js (editor)  batch-mode.js   one file per tab
    output-picker.js  label-fields.js  preview.js  shared pieces
    files.js            drag-and-drop onto a tab, and loading a file with a clear error
  naming.js             output file-name rules
  references.js         "=N" row references in the Dimensions tab's table
  render.js             image file → output file (shared by every tab)
  download.js           saving files / ZIPs
tests/                  open /tests/ in the browser to run them
legacy/                 the previous version (v0.3.1), served at /legacy/
```

### How an image is processed

1. **Analyze** (`analyze-plant.js`). Once per image, at full resolution:
   - Find which pixels are plant: anything not transparent. If the image has no transparency,
     it's anything that's neither near-white nor the background color read from the image's
     edges, so off-white or light grey borders are ignored too.
   - Throw away specks, dust and frame lines that aren't part of the plant.
   - Find the box around the remaining pixels. Empty borders of any size don't matter.
   - Make the background transparent, so no output ever shows a grey box or a stray speck.
   - Find the pot's center by scanning up from the bottom for wide, evenly colored rows. Small
     gaps (like notches between a pot's feet) are bridged, and the middle value across a band of
     rows is used, so one odd row can't skew it.
2. **Place** (`place-plant.js`). Each output gives a *frame* (the area the plant must stay
   inside) and an *anchor* (the point to center on). The plant is drawn as large as possible with:
   - **left-to-right:** the pot's center on the anchor, so lopsided leaves don't shift it.
     Setting an output's `centerOn` to `"plant"` centers the whole plant instead.
   - **top-to-bottom:** the whole plant centered on the anchor, with equal space above and below.

   Empty margins in the input image never matter, since only the plant's actual pixels count.
   If centering the pot would shrink a lopsided plant more than `layout.maxShrinkToCenterPot`,
   it's nudged off-center instead.
3. **Draw** (`outputs/*.js`). Each output draws the placed plant, plus dimension lines for DIM.

## Adding a new output type

1. Copy `src/outputs/web.js` to e.g. `src/outputs/thumbnail.js`, then change its `id`, `label`,
   `fileSuffix` and `render()`.
2. Add it to the list in `src/outputs/index.js`.

The checkbox, preview, file naming, ZIP and batch processing all pick it up automatically.
If it needs text inputs like DIM's labels, list them in `fields` (see `dim.js`). They'll
appear as text boxes for one image and as table columns for several in the Dimensions tab, and be read from the
CSV in batch mode.

## Tests

With the server running, open http://127.0.0.1:8000/tests/. It checks naming, CSV parsing,
plant detection and placement, and renders every output for a few synthetic plants so you can
inspect them. Real photos that once caused problems live in `tests/fixtures/` as test cases;
add new ones there when you find an image that misbehaves.
