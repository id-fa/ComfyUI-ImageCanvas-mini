import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";
import { openPaintEditor } from "./paint_editor.js";

// Collage editor shown directly on the "Image Collage" node.
// The arrangement is stored as JSON in the (hidden) `canvas_state` widget and
// composited again on the Python side (collage.py) when the graph runs.
// Item coordinates are output pixels; a 1x1 grid is the free layout where any
// number of images can be placed on the whole canvas.

const NODE_ID = "ImageCanvasMini_ImageCollage";
const STATE_WIDGET = "canvas_state";
const NAMES_WIDGET = "images";             // hidden, JS-only: loaded file names
const UPLOAD_SUBFOLDER = "imagecanvas_mini";

const DEFAULT_SIZE = 1024;
const MIN_SIZE = 16;       // must match collage.py
const MAX_SIZE = 8192;
const MAX_VIEW_PX = 2048;  // the editing canvas is drawn at most this large
const V1_CELL = 512;       // cell size of the first state format
const HANDLE_PX = 10;      // resize handle size in screen pixels
const ROT_HANDLE_PX = 26;  // distance of the rotation handle from the top edge, in screen pixels
const ROT_SNAP = 15;       // degrees, while Shift is held
const MIN_IMG = 20;
const MIN_HEIGHT = 360;
const FREE_ADD_FRACTION = 0.6;
const MARGIN_RATIO = 0.2;  // work area around the output frame, relative to its longer side
const GHOST_ALPHA = 0.3;   // opacity of image parts outside the output (not saved)
const BLUR_RATIO = 1 / 24;  // "Blur edge" background: blur sigma relative to the cell's shorter side (must match collage.py)
const BLUR_WORK_SIGMA = 8;  // that background is built at a reduced scale where the sigma is this many pixels
const MASK_COLOR = "#ff3030";
const BRUSH_MIN = 2, BRUSH_MAX = 512, BRUSH_DEFAULT = 64;  // output pixels
const MASK_UNDO_MAX = 100;
const GRIDS = [
  { cols: 1, rows: 1, label: "1×1" },
  { cols: 2, rows: 1, label: "1×2" },
  { cols: 1, rows: 2, label: "2×1" },
  { cols: 2, rows: 2, label: "2×2" },
  { cols: 1, rows: 4, label: "4×1" },
  { cols: 4, rows: 1, label: "1×4" },
];
const ASPECTS = ["1:1", "4:3", "3:2", "16:9", "21:9", "3:4", "2:3", "9:16"];
// Output size presets shown by the "Preset" button, grouped by column.
const SIZE_PRESETS = [
  { name: "Square", sizes: [[512, 512], [768, 768], [1024, 1024], [1536, 1536], [2048, 2048]] },
  { name: "SD 1.5", sizes: [[512, 768], [768, 512], [576, 1024], [1024, 576]] },
  { name: "SDXL", sizes: [[1152, 896], [896, 1152], [1216, 832], [832, 1216], [1344, 768], [768, 1344], [1536, 640], [640, 1536]] },
  { name: "Qwen / Flux", sizes: [[1328, 1328], [1664, 928], [928, 1664], [1472, 1104], [1104, 1472], [1584, 1056], [1056, 1584]] },
  { name: "Video / Screen", sizes: [[1280, 720], [720, 1280], [1920, 1080], [1080, 1920], [832, 480], [480, 832], [3840, 2160]] },
];
const RATIO_LABELS = ["1:1", "5:4", "4:3", "3:2", "16:9", "21:9", "4:5", "3:4", "2:3", "9:16", "7:4", "4:7"];

const STYLE_ID = "icm-collage-style";
const STYLE = `
.icm-root { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; box-sizing: border-box; font-family: sans-serif; }
.icm-toolbar { display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center; padding: 4px; background: #1a1a24; border: 1px solid #2a2a3a; border-radius: 4px 4px 0 0; }
.icm-group { display: flex; gap: 3px; align-items: center; }
.icm-group[hidden] { display: none; }
.icm-label { font-size: 11px; color: #c4b5fd; white-space: nowrap; }
.icm-sep { width: 1px; height: 18px; background: #3a3a4a; }
.icm-btn { padding: 2px 7px; font-size: 11px; line-height: 1.4; background: #2a2a3a; border: 1px solid #4a4a5a; border-radius: 4px; color: #d1d5db; cursor: pointer; white-space: nowrap; }
.icm-btn:hover { background: #3a3a4a; }
.icm-btn.active { background: #7c3aed; border-color: #7c3aed; color: #fff; }
.icm-btn.primary { background: #065f46; border-color: #10b981; color: #d1fae5; }
.icm-btn.primary:hover { background: #047857; }
.icm-btn.mask.active { background: #b91c1c; border-color: #ef4444; }
.icm-btn:disabled { opacity: 0.45; cursor: default; }
.icm-btn[hidden], .icm-input[hidden] { display: none; }
.icm-input { box-sizing: border-box; height: 20px; padding: 0 4px; font-size: 11px; background: #12121a; border: 1px solid #4a4a5a; border-radius: 4px; color: #e5e7eb; }
.icm-input.num { width: 52px; }
.icm-input.hex { width: 62px; }
.icm-input.ratio { width: 52px; }
.icm-input.angle { width: 44px; }
.icm-input.invalid { border-color: #ef4444; }
.icm-input:disabled { opacity: 0.45; }
.icm-range { width: 90px; height: 16px; margin: 0; accent-color: #ef4444; }
.icm-color { width: 24px; height: 20px; padding: 0; background: none; border: 1px solid #4a4a5a; border-radius: 4px; cursor: pointer; }
.icm-check { font-size: 11px; color: #c4b5fd; cursor: pointer; display: flex; align-items: center; gap: 3px; white-space: nowrap; }
.icm-check input { margin: 0; }
.icm-check.disabled { opacity: 0.45; cursor: default; }
.icm-area { flex: 1 1 auto; min-height: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #12121a; border: 1px solid #2a2a3a; border-top: none; }
.icm-area.dragover { outline: 2px dashed #a78bfa; outline-offset: -2px; }
.icm-canvas { display: block; touch-action: none; cursor: default; outline: none; }
.icm-status { flex: 0 0 auto; padding: 2px 4px; font-size: 10px; color: #9ca3af; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: #1a1a24; border: 1px solid #2a2a3a; border-top: none; border-radius: 0 0 4px 4px; }
.icm-status.error { color: #fca5a5; }
.icm-popup { position: fixed; z-index: 10000; display: flex; flex-wrap: wrap; gap: 6px; max-width: calc(100vw - 8px); max-height: calc(100vh - 8px); overflow: auto; box-sizing: border-box; padding: 4px; background: #1a1a24; border: 1px solid #4a4a5a; border-radius: 4px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5); font-family: sans-serif; }
.icm-popup-col { display: flex; flex-direction: column; gap: 1px; min-width: 120px; }
.icm-popup-head { padding: 2px 6px 3px; margin-bottom: 2px; font-size: 10px; color: #c4b5fd; border-bottom: 1px solid #3a3a4a; white-space: nowrap; }
.icm-popup-item { display: flex; justify-content: space-between; gap: 10px; padding: 2px 6px; font-size: 11px; line-height: 1.4; color: #e5e7eb; background: none; border: none; border-radius: 3px; cursor: pointer; text-align: left; white-space: nowrap; }
.icm-popup-item:hover { background: #3a3a4a; }
.icm-popup-item.active { background: #7c3aed; color: #fff; }
.icm-popup-item .ratio { font-size: 10px; color: #9ca3af; }
.icm-popup-item.active .ratio { color: #e9d5ff; }
`;
const HINT = "Drop / paste (Ctrl+V) images · Drag: move · Corners: resize · Top handle: rotate (Shift: 15°) · Del: remove · Ctrl+drag: frame (1×1)";
const HINT_MASK = "Mask: drag to paint the inpaint area · Ctrl+Z: undo · turn Mask off to edit images";

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLE;
  document.head.appendChild(style);
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text != null) e.textContent = text;
  return e;
}

function button(label, onClick, className) {
  const btn = el("button", "icm-btn" + (className ? " " + className : ""), label);
  btn.type = "button";
  btn.addEventListener("click", onClick);
  return btn;
}

function hasFiles(e) {
  return Array.from(e?.dataTransfer?.types || []).includes("Files");
}

function imageFiles(fileList) {
  return Array.from(fileList || []).filter(f => f.type.startsWith("image/"));
}

// Image files from a paste event. Clipboard bitmaps come in as "image.png";
// give them a recognizable name (the server appends a counter on collisions).
function clipboardImageFiles(e) {
  const files = [];
  for (const item of Array.from(e?.clipboardData?.items || [])) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
    const f = item.getAsFile();
    if (!f) continue;
    const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "");
    files.push(new File([f], `clipboard.${ext}`, { type: f.type }));
  }
  return files;
}

// Nearest common aspect label for a size ("16:9", "≈16:9" when off by up to 3%), or "".
function ratioLabel(w, h) {
  const r = w / h;
  let best = null, bestErr = 0.03;
  for (const label of RATIO_LABELS) {
    const err = Math.abs(r / parseAspect(label) - 1);
    if (err < bestErr) { best = label; bestErr = err; }
  }
  return best ? (bestErr > 0.005 ? "≈" + best : best) : "";
}

function clampSize(value, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, n));
}

// "16:9", "16/9", "16x9" or "1.78" -> width/height ratio, or null.
function parseAspect(text) {
  const m = /^\s*(\d+(?:\.\d+)?)\s*(?:[:\/x×]\s*(\d+(?:\.\d+)?))?\s*$/i.exec(String(text ?? ""));
  if (!m) return null;
  const ratio = m[2] === undefined ? Number(m[1]) : Number(m[1]) / Number(m[2]);
  return Number.isFinite(ratio) && ratio >= 0.05 && ratio <= 20 ? ratio : null;
}

// "#abc" / "aabbcc" -> "#aabbcc", or null.
function parseColor(text) {
  const m = /^\s*#?([0-9a-f]{3}|[0-9a-f]{6})\s*$/i.exec(String(text ?? ""));
  if (!m) return null;
  const hex = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  return "#" + hex.toLowerCase();
}

function isDark(color) {
  const n = parseInt(color.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 128;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

// Any angle in degrees -> (-180, 180], one decimal.
function normAngle(deg) {
  let a = ((Number(deg) % 360) + 360) % 360;
  if (a > 180) a -= 360;
  return Math.round(a * 10) / 10 || 0;
}

function viewUrl(name) {
  const slash = name.lastIndexOf("/");
  const params = new URLSearchParams({
    filename: slash >= 0 ? name.slice(slash + 1) : name,
    subfolder: slash >= 0 ? name.slice(0, slash) : "",
    type: "input",
  });
  return api.apiURL(`/view?${params}`);
}

async function uploadImage(file) {
  const body = new FormData();
  body.append("image", file);
  body.append("subfolder", UPLOAD_SUBFOLDER);
  body.append("type", "input");
  const resp = await api.fetchApi("/upload/image", { method: "POST", body });
  if (resp.status !== 200) throw new Error(`${resp.status} ${resp.statusText}`);
  const data = await resp.json();
  return data.subfolder ? `${data.subfolder}/${data.name}` : data.name;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = src;
  });
}

function createEditor(node, stateWidget) {
  let W = DEFAULT_SIZE, H = DEFAULT_SIZE;   // output size = logical canvas size
  let aspect = "free";                      // "free" or a ratio string like "16:9"
  let cols = 2, rows = 2;
  let bgColor = "#000000";
  let bgBlur = false;     // fill the padding with the stretched, blurred image edges
  let border = true;
  // item: { image, img, cell, ix, iy, iw, ih, rot, aspect, missing }  (img is null while loading / missing)
  // ix/iy/iw/ih is the unrotated box; `rot` (degrees, clockwise) turns it around its center.
  // Drawn in array order, so the last item is on top.
  let items = [];
  let active = null;      // selected item
  let activeCell = -1;    // selected cell (grid layouts)
  let dragging = null;
  let resizing = null;
  let rotating = null;
  let loadToken = 0;
  // Output frame editing (free layout only): the frame is moved / resized over
  // the images, which keep their place. While dragging, the view is frozen and
  // the frame sits at (originX, originY) inside it; on release it re-centers.
  let frameMode = false;  // "Adjust frame" toggle
  let ctrlHover = false;  // Ctrl held while hovering: same as the toggle
  let frameDrag = null;
  let frozen = null;      // { m, vw, vh } of the view while a frame drag is running
  let originX = 0, originY = 0;
  // Inpaint mask: brush strokes in output pixels, replayed in order.
  // stroke: { s: brush diameter, e: 1 for eraser, p: [x0, y0, x1, y1, ...] }
  let strokes = [];
  let maskUndo = [];      // earlier `strokes` arrays (not saved with the workflow)
  let maskMode = false;
  let eraser = false;
  let brushSize = BRUSH_DEFAULT;
  let stroke = null;      // stroke being painted
  let hoverPos = null;    // brush cursor position in mask mode
  let painting = false;   // the paint editor is open
  // Drawing layer over the whole output ("Paint all"): a transparent PNG in the
  // input folder, stretched to W×H and composited last (before the mask).
  let overlay = null;     // { image, img }
  const maskCanvas = document.createElement("canvas");
  const blurSrc = document.createElement("canvas");   // scratch canvases of drawBlurFill
  const blurExt = document.createElement("canvas");

  const isFree = () => cols * rows === 1;
  // The editing view is the output frame plus a margin on every side, so that
  // images (and their handles) reaching outside the frame stay workable.
  const margin = () => frozen ? frozen.m : Math.round(Math.max(W, H) * MARGIN_RATIO);
  const viewW = () => frozen ? frozen.vw : W + margin() * 2;
  const viewH = () => frozen ? frozen.vh : H + margin() * 2;

  // --- DOM ---
  const root = el("div", "icm-root");
  const toolbar = el("div", "icm-toolbar");
  const area = el("div", "icm-area");
  const canvas = el("canvas", "icm-canvas");
  canvas.tabIndex = 0;
  const status = el("div", "icm-status", HINT);
  const fileInput = el("input");
  fileInput.type = "file";
  fileInput.accept = "image/*";
  fileInput.multiple = true;
  fileInput.style.display = "none";
  fileInput.addEventListener("change", () => {
    addFiles(fileInput.files, null);
    fileInput.value = "";
  });

  function group(...children) {
    const g = el("div", "icm-group");
    g.append(...children);
    return g;
  }

  function textInput(className, title) {
    const input = el("input", "icm-input " + className);
    input.type = "text";
    input.spellcheck = false;
    if (title) input.title = title;
    // Keep ComfyUI's canvas shortcuts away from typing.
    input.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Enter") input.blur();
    });
    return input;
  }

  function checkbox(label, checked) {
    const wrap = el("label", "icm-check");
    const input = el("input");
    input.type = "checkbox";
    input.checked = checked;
    wrap.append(input, label);
    return { wrap, input };
  }

  const gridButtons = GRIDS.map(g => button(g.label, () => setGrid(g.cols, g.rows)));
  gridButtons[0].title = "No grid: place any number of images freely";

  const widthInput = textInput("num", "Output width");
  const heightInput = textInput("num", "Output height");
  widthInput.inputMode = heightInput.inputMode = "numeric";
  widthInput.addEventListener("change", () => onSizeInput(true));
  heightInput.addEventListener("change", () => onSizeInput(false));

  const presetBtn = button("Preset ▾", togglePresetMenu);
  presetBtn.title = "Pick an output size from a list (releases the aspect lock)";
  let presetMenu = null;  // the open list, kept under document.body so the node cannot clip it

  const aspectSelect = el("select", "icm-input");
  aspectSelect.title = "Canvas aspect ratio";
  [["free", "Free"], ...ASPECTS.map(a => [a, a]), ["custom", "Custom"]].forEach(([value, label]) => {
    const opt = el("option", null, label);
    opt.value = value;
    aspectSelect.appendChild(opt);
  });
  const aspectInput = textInput("ratio", "Custom aspect ratio, e.g. 5:4 or 1.85");
  aspectInput.placeholder = "W:H";
  aspectSelect.addEventListener("change", onAspectSelect);
  aspectInput.addEventListener("change", onAspectCustom);

  const bgButtons = [["#000000", "Black"], ["#ffffff", "White"]].map(([color, label]) => {
    const btn = button(label, () => setBg(color));
    btn.dataset.bg = color;
    return btn;
  });
  const colorPicker = el("input", "icm-color");
  colorPicker.type = "color";
  colorPicker.title = "Pick background color";
  colorPicker.addEventListener("input", () => setBg(colorPicker.value));
  const colorInput = textInput("hex", "Background color code, e.g. #808080");
  colorInput.addEventListener("change", () => {
    const color = parseColor(colorInput.value);
    colorInput.classList.toggle("invalid", !color);
    if (color) setBg(color);
  });
  const blurBtn = button("Blur edge", () => {
    bgBlur = !bgBlur;
    syncToolbar();
    commit();
  });
  blurBtn.title = "Fill the padding around the images by stretching their edges outward and blurring them (the color shows only in cells without an image)";

  const keepRatio = checkbox("Lock image ratio", true);
  const borderCheck = checkbox("Border", true);
  keepRatio.input.addEventListener("change", saveState);
  borderCheck.input.addEventListener("change", () => {
    border = borderCheck.input.checked;
    commit();
  });

  const angleInput = textInput("angle", "Rotation of the selected image in degrees (clockwise)");
  angleInput.inputMode = "decimal";
  angleInput.addEventListener("change", () => {
    const value = Number(angleInput.value);
    if (!active || !Number.isFinite(value)) return render();
    active.rot = normAngle(value);
    commit();
  });
  const resetRotBtn = button("0°", () => {
    if (!active) return;
    active.rot = 0;
    commit();
  });
  resetRotBtn.title = "Reset the rotation of the selected image";

  const paintBtn = button("Paint", paintActive);
  paintBtn.title = "Draw on the selected image, start a blank sketch in the selected cell, or (nothing selected) draw over the whole output";
  const paintAllBtn = button("Paint all", paintAll);
  paintAllBtn.title = "Draw over the whole output as a layer on top of the collage (the images stay editable)";
  const frameBtn = button("Adjust frame", () => setMode(frameMode ? null : "frame"));
  frameBtn.title = "Move / resize the output frame over the images with the mouse (1×1 only). Holding Ctrl does the same.";
  const frontBtn = button("Front", () => reorder(true));
  const backBtn = button("Back", () => reorder(false));

  const maskBtn = button("Mask", () => setMode(maskMode ? null : "mask"), "mask");
  maskBtn.title = "Paint the inpaint mask over the whole output (mask output)";
  const brushBtn = button("Brush", () => { eraser = false; syncToolbar(); });
  const eraserBtn = button("Eraser", () => { eraser = true; syncToolbar(); });
  const brushRange = el("input", "icm-range");
  brushRange.type = "range";
  brushRange.min = BRUSH_MIN;
  brushRange.max = BRUSH_MAX;
  brushRange.title = "Brush size in output pixels";
  const brushLabel = el("span", "icm-label");
  brushRange.addEventListener("input", () => {
    brushSize = Math.max(BRUSH_MIN, Math.min(BRUSH_MAX, Number(brushRange.value) || BRUSH_DEFAULT));
    brushLabel.textContent = brushSize + "px";
    render();
  });
  const undoBtn = button("Undo", undoMask);
  undoBtn.title = "Undo the last mask stroke (Ctrl+Z)";
  const clearMaskBtn = button("Clear mask", clearMask);
  const maskTools = group(
    brushBtn, eraserBtn, el("span", "icm-label", "Size:"), brushRange, brushLabel, undoBtn, clearMaskBtn,
  );

  toolbar.append(
    group(el("span", "icm-label", "Grid:"), ...gridButtons),
    el("div", "icm-sep"),
    group(el("span", "icm-label", "Size:"), widthInput, el("span", "icm-label", "×"), heightInput, presetBtn),
    group(el("span", "icm-label", "Aspect:"), aspectSelect, aspectInput),
    el("div", "icm-sep"),
    group(el("span", "icm-label", "BG:"), ...bgButtons, colorPicker, colorInput, blurBtn),
    el("div", "icm-sep"),
    keepRatio.wrap, borderCheck.wrap,
    el("div", "icm-sep"),
    group(
      button("Load image", () => fileInput.click(), "primary"),
      paintBtn, paintAllBtn,
      button("Remove", removeActive),
      button("Clear all", clearAll),
      frontBtn, backBtn, frameBtn,
    ),
    group(el("span", "icm-label", "Rotate:"), angleInput, resetRotBtn),
    el("div", "icm-sep"),
    group(maskBtn), maskTools,
  );
  area.appendChild(canvas);
  root.append(toolbar, area, status, fileInput);

  function setStatus(text, isError) {
    status.textContent = text || (maskMode ? HINT_MASK : HINT);
    status.classList.toggle("error", !!isError);
  }

  // The editor is in one mode at a time: images (null), "frame" or "mask".
  function setMode(mode) {
    frameMode = mode === "frame" && isFree();
    maskMode = mode === "mask";
    stroke = null;
    hoverPos = null;
    canvas.style.cursor = maskMode ? "crosshair" : "default";
    syncToolbar();
    setStatus("");
    render();
  }

  function syncToolbar() {
    GRIDS.forEach((g, i) => gridButtons[i].classList.toggle("active", g.cols === cols && g.rows === rows));
    widthInput.value = W;
    heightInput.value = H;
    const preset = aspect === "free" || ASPECTS.includes(aspect);
    aspectSelect.value = preset ? aspect : "custom";
    aspectInput.hidden = preset;
    if (!preset) aspectInput.value = aspect;
    aspectInput.classList.remove("invalid");
    bgButtons.forEach(b => b.classList.toggle("active", b.dataset.bg === bgColor));
    colorPicker.value = bgColor;
    colorInput.value = bgColor;
    colorInput.classList.remove("invalid");
    blurBtn.classList.toggle("active", bgBlur);
    borderCheck.input.checked = border;
    borderCheck.input.disabled = isFree();
    borderCheck.wrap.classList.toggle("disabled", isFree());
    frontBtn.hidden = backBtn.hidden = frameBtn.hidden = !isFree();
    if (!isFree()) frameMode = false;
    frameBtn.classList.toggle("active", frameMode);
    maskBtn.classList.toggle("active", maskMode);
    paintBtn.disabled = paintAllBtn.disabled = maskMode || painting;
    paintAllBtn.classList.toggle("active", !!overlay);
    maskTools.hidden = !maskMode;
    brushBtn.classList.toggle("active", !eraser);
    eraserBtn.classList.toggle("active", eraser);
    brushRange.value = brushSize;
    brushLabel.textContent = brushSize + "px";
    undoBtn.disabled = !maskUndo.length;
    clearMaskBtn.disabled = !strokes.length;
  }

  // --- state <-> widget ---
  function saveState() {
    const state = {
      v: 2, width: W, height: H, aspect, cols, rows, bg: bgColor, border,
      keepRatio: keepRatio.input.checked,
      items: items.filter(it => it.image).map(it => {
        const saved = {
          image: it.image, cell: it.cell,
          x: round2(it.ix), y: round2(it.iy), w: round2(it.iw), h: round2(it.ih),
        };
        if (it.rot) saved.rot = it.rot;
        return saved;
      }),
    };
    if (bgBlur) state.bgBlur = true;
    if (strokes.length) state.mask =strokes.map(st => ({ s: st.s, e: st.e, p: st.p }));
    if (overlay) state.overlay = overlay.image;
    stateWidget.value = JSON.stringify(state);
    syncNameWidgets();
    node.setDirtyCanvas?.(true, true);
  }

  // --- file names, exposed as widgets ---
  // Other nodes read widget values by name (SaveImage's `%Node.widget%`,
  // PromptPalette-F's Node Value Template), so the loaded file names are
  // mirrored into hidden widgets: `images` (all, comma separated) and
  // `image_1`, `image_2`, ... (grid: one per cell, "" when empty; free
  // placement: one per image, back to front). They are derived from the
  // state, so they are neither saved with the workflow nor sent to the server.
  const nameWidgets = [];   // [images, image_1, image_2, ...]

  function addNameWidget(name) {
    const size = [node.size[0], node.size[1]];
    const w = node.addWidget("text", name, "", () => {}, { serialize: false });
    w.serialize = false;
    w.hidden = true;
    w.computeSize = () => [0, -4];
    // addWidget may refit the node; the hidden widget must not change its size.
    if (node.size[0] !== size[0] || node.size[1] !== size[1]) node.setSize(size);
    return w;
  }

  function syncNameWidgets() {
    if (typeof node.addWidget !== "function") return;
    const fileName = path => String(path).split("/").pop();
    let names;
    if (isFree()) {
      names = items.filter(it => it.image).map(it => fileName(it.image));
    } else {
      names = new Array(cols * rows).fill("");
      for (const it of items) if (it.image) names[it.cell] = fileName(it.image);
    }
    const values = [names.filter(Boolean).join(", "), ...names];
    while (nameWidgets.length < values.length) {
      nameWidgets.push(addNameWidget(nameWidgets.length ? `image_${nameWidgets.length}` : NAMES_WIDGET));
    }
    while (nameWidgets.length > values.length) {
      const w = nameWidgets.pop();
      if (typeof node.removeWidget === "function") node.removeWidget(w);
      else {
        const i = node.widgets.indexOf(w);
        if (i >= 0) node.widgets.splice(i, 1);
      }
    }
    values.forEach((v, i) => { nameWidgets[i].value = v; });
  }

  function commit() {
    saveState();
    render();
  }

  function loadState(raw) {
    let state = {};
    try { state = raw ? JSON.parse(raw) : {}; } catch (_) { state = {}; }
    if (!state || typeof state !== "object") state = {};
    cols = Math.max(1, Math.min(8, parseInt(state.cols, 10) || 2));
    rows = Math.max(1, Math.min(8, parseInt(state.rows, 10) || 2));

    // First format: one image per cell, coordinates relative to 512px cells.
    const v1 = !Array.isArray(state.items) && Array.isArray(state.cells);
    let saved = Array.isArray(state.items) ? state.items : [];
    if (v1) {
      saved = state.cells.map((c, i) => c && { ...c, cell: i }).filter(Boolean);
      state.width = cols * V1_CELL;
      state.height = rows * V1_CELL;
    }

    W = clampSize(state.width, DEFAULT_SIZE);
    H = clampSize(state.height, DEFAULT_SIZE);
    aspect = (typeof state.aspect === "string" && parseAspect(state.aspect)) ? state.aspect : "free";
    bgColor = parseColor(state.bg) || "#000000";
    bgBlur = state.bgBlur === true;
    border =state.border !== false;
    keepRatio.input.checked = state.keepRatio !== false;
    active = null;
    activeCell = -1;
    dragging = resizing = rotating = null;
    stroke = null;
    maskUndo = [];
    strokes = (Array.isArray(state.mask) ? state.mask : [])
      .filter(st => st && Array.isArray(st.p) && st.p.length >= 2 && st.p.every(Number.isFinite) && st.s > 0)
      .map(st => ({ s: +st.s, e: st.e ? 1 : 0, p: st.p.slice(0, st.p.length & ~1) }));

    const token = ++loadToken;
    overlay = typeof state.overlay === "string" && state.overlay ? { image: state.overlay, img: null } : null;
    if (overlay) {
      const ov = overlay;
      loadImage(viewUrl(ov.image)).then(img => {
        if (token !== loadToken) return;
        ov.img = img;
        render();
      }).catch(() => {});
    }
    items = saved
      .filter(s => s && s.image && Number.isInteger(s.cell) && s.cell >= 0 && s.cell < cols * rows)
      .map(s => {
        const item = {
          image: s.image, img: null, cell: s.cell,
          ix: +s.x || 0, iy: +s.y || 0, iw: +s.w || 100, ih: +s.h || 100,
          rot: normAngle(+s.rot || 0),
        };
        item.aspect = item.iw / item.ih;
        loadImage(viewUrl(s.image)).then(img => {
          if (token !== loadToken) return;
          item.img = img;
          item.aspect = img.naturalWidth / img.naturalHeight;
          render();
        }).catch(() => {
          if (token !== loadToken) return;
          item.missing = true;
          render();
        });
        return item;
      });
    resizeCanvas();
    syncToolbar();
    if (v1) saveState();
    syncNameWidgets();
    render();
  }

  // --- geometry ---
  function cellBounds(idx) {
    const cw = W / cols, ch = H / rows;
    return { cx: (idx % cols) * cw, cy: Math.floor(idx / cols) * ch, cw, ch };
  }

  const rad = item => (item.rot || 0) * Math.PI / 180;
  const centerOf = item => ({ x: item.ix + item.iw / 2, y: item.iy + item.ih / 2 });

  function rotateVec(x, y, angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return { x: x * c - y * s, y: x * s + y * c };
  }

  // Canvas point -> the item's own axes, relative to its center.
  function toLocal(item, p) {
    const c = centerOf(item);
    return rotateVec(p.x - c.x, p.y - c.y, -rad(item));
  }

  // Point in the item's own axes (relative to its center) -> canvas point.
  function toWorld(item, x, y) {
    const c = centerOf(item);
    const v = rotateVec(x, y, rad(item));
    return { x: c.x + v.x, y: c.y + v.y };
  }

  // Grid cells are filled (cover); the free layout shows the whole image (contain).
  function fitItem(item, fraction, center) {
    const b = cellBounds(item.cell);
    const nw = item.img ? item.img.naturalWidth : item.aspect;
    const nh = item.img ? item.img.naturalHeight : 1;
    const scale = isFree()
      ? Math.min(b.cw / nw, b.ch / nh) * (fraction || 1)
      : Math.max(b.cw / nw, b.ch / nh);
    item.iw = nw * scale;
    item.ih = nh * scale;
    item.ix = (center ? center.x : b.cx + b.cw / 2) - item.iw / 2;
    item.iy = (center ? center.y : b.cy + b.ch / 2) - item.ih / 2;
  }

  function resizeCanvas() {
    const vs = Math.min(1, MAX_VIEW_PX / Math.max(viewW(), viewH()));
    canvas.width = Math.max(1, Math.round(viewW() * vs));
    canvas.height = Math.max(1, Math.round(viewH() * vs));
    fitCanvas();
  }

  // Scale the canvas element to fit the widget area, keeping the view aspect.
  function fitCanvas() {
    const aw = area.clientWidth, ah = area.clientHeight;
    if (!aw || !ah) return;
    const fit = Math.min(aw / viewW(), ah / viewH());
    canvas.style.width = Math.max(1, Math.floor(viewW() * fit)) + "px";
    canvas.style.height = Math.max(1, Math.floor(viewH() * fit)) + "px";
    render();
  }

  // Logical (output) pixels per screen pixel; the canvas is shown scaled on the node.
  function pxScale() {
    const r = canvas.getBoundingClientRect();
    return r.width ? viewW() / r.width : 1;
  }

  // Width an image of aspect `ar` gets when fitted to a cell (cover in a grid, contain when free).
  function fitWidth(ar, b) {
    return isFree() ? Math.min(b.cw, b.ch * ar) : Math.max(b.cw, b.ch * ar);
  }

  // Resize the output canvas. Each item keeps its zoom relative to the fitted
  // size and its offset relative to its cell, so a fitted image stays fitted.
  function setCanvasSize(nw, nh) {
    nw = clampSize(nw, W);
    nh = clampSize(nh, H);
    if (nw !== W || nh !== H) {
      const placed = items.map(it => {
        const b = cellBounds(it.cell);
        const ar = it.iw / it.ih;
        return {
          it, ar,
          zoom: it.iw / fitWidth(ar, b),
          ox: (it.ix + it.iw / 2 - b.cx) / b.cw,
          oy: (it.iy + it.ih / 2 - b.cy) / b.ch,
        };
      });
      // The mask follows like an image filling the canvas: scaled around the center.
      const f = isFree() ? Math.min(nw / W, nh / H) : Math.max(nw / W, nh / H);
      for (const st of strokes) {
        st.s = Math.max(1, round2(st.s * f));
        st.p = st.p.map((v, i) => Math.round(i % 2 ? (v - H / 2) * f + nh / 2 : (v - W / 2) * f + nw / 2));
      }
      W = nw; H = nh;
      for (const { it, ar, zoom, ox, oy } of placed) {
        const b = cellBounds(it.cell);
        it.iw = fitWidth(ar, b) * zoom;
        it.ih = it.iw / ar;
        it.ix = b.cx + ox * b.cw - it.iw / 2;
        it.iy = b.cy + oy * b.ch - it.ih / 2;
      }
      resizeCanvas();
    }
    syncToolbar();
    commit();
  }

  function onSizeInput(widthChanged) {
    const ratio = aspect === "free" ? null : parseAspect(aspect);
    let nw = clampSize(widthInput.value, W);
    let nh = clampSize(heightInput.value, H);
    if (ratio) {
      // The edited side wins; the other follows the fixed aspect.
      if (widthChanged) nh = clampSize(nw / ratio, H);
      else nw = clampSize(nh * ratio, W);
    }
    setCanvasSize(nw, nh);
  }

  function togglePresetMenu() {
    if (presetMenu) return closePresetMenu();
    const menu = el("div", "icm-popup");
    for (const g of SIZE_PRESETS) {
      const col = el("div", "icm-popup-col");
      col.appendChild(el("div", "icm-popup-head", g.name));
      for (const [w, h] of g.sizes) {
        const item = el("button", "icm-popup-item" + (w === W && h === H ? " active" : ""));
        item.type = "button";
        item.append(el("span", "size", `${w}×${h}`), el("span", "ratio", ratioLabel(w, h)));
        item.addEventListener("click", () => {
          closePresetMenu();
          applyPreset(w, h);
        });
        col.appendChild(item);
      }
      menu.appendChild(col);
    }
    // Keep ComfyUI's shortcuts and graph zoom away from the list.
    for (const type of ["pointerdown", "pointerup", "wheel", "keydown", "contextmenu"]) {
      menu.addEventListener(type, e => e.stopPropagation());
    }
    document.body.appendChild(menu);
    presetMenu = menu;
    // Below the button, or above it when there is no room; never off-screen.
    const r = presetBtn.getBoundingClientRect();
    const left = Math.max(4, Math.min(r.left, window.innerWidth - menu.offsetWidth - 4));
    let top = r.bottom + 2;
    if (top + menu.offsetHeight > window.innerHeight - 4) top = Math.max(4, r.top - menu.offsetHeight - 2);
    menu.style.left = left + "px";
    menu.style.top = top + "px";
    presetBtn.classList.add("active");
    document.addEventListener("pointerdown", onPresetOutside, true);
    document.addEventListener("wheel", onPresetOutside, true);
    document.addEventListener("keydown", onPresetKey, true);
  }

  function closePresetMenu() {
    if (!presetMenu) return;
    presetMenu.remove();
    presetMenu = null;
    presetBtn.classList.remove("active");
    document.removeEventListener("pointerdown", onPresetOutside, true);
    document.removeEventListener("wheel", onPresetOutside, true);
    document.removeEventListener("keydown", onPresetKey, true);
  }

  // Any click or scroll outside the list (including graph panning / zooming) dismisses it.
  function onPresetOutside(e) {
    if (presetMenu && !presetMenu.contains(e.target) && e.target !== presetBtn) closePresetMenu();
  }

  function onPresetKey(e) {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    closePresetMenu();
  }

  function applyPreset(w, h) {
    aspect = "free";
    setCanvasSize(w, h);
  }

  function applyAspect(value) {
    aspect = value;
    const ratio = aspect === "free" ? null : parseAspect(aspect);
    setCanvasSize(W, ratio ? W / ratio : H);
  }

  function onAspectSelect() {
    if (aspectSelect.value !== "custom") return applyAspect(aspectSelect.value);
    // Start from the current canvas shape and let the user edit it.
    applyAspect(`${W}:${H}`);
    aspectInput.focus();
    aspectInput.select();
  }

  function onAspectCustom() {
    const ok = parseAspect(aspectInput.value) !== null;
    aspectInput.classList.toggle("invalid", !ok);
    if (ok) applyAspect(aspectInput.value.trim());
  }

  function setBg(color) {
    bgColor = color;
    syncToolbar();
    commit();
  }

  function setGrid(c, r) {
    if (c === cols && r === rows) return;
    const wasFree = isFree();
    cols = c; rows = r;
    const n = cols * rows;
    if (n === 1) {
      // To the free layout: keep every image where it is.
      items.forEach(it => { it.cell = 0; });
    } else {
      if (wasFree) {
        items = items.slice(0, n);
        items.forEach((it, i) => { it.cell = i; });
      } else {
        items = items.filter(it => it.cell < n);
      }
      items.forEach(it => fitItem(it));
    }
    if (!items.includes(active)) active = null;
    activeCell = active && !isFree() ? active.cell : -1;
    syncToolbar();
    commit();
  }

  // --- drawing ---
  // Run `draw` with the origin at the item's center and its rotation applied.
  function inItemSpace(ctx, item, draw) {
    const c = centerOf(item);
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate(rad(item));
    draw(-item.iw / 2, -item.ih / 2, item.iw, item.ih);
    ctx.restore();
  }

  function drawImageOf(ctx, item) {
    inItemSpace(ctx, item, (x, y, w, h) => ctx.drawImage(item.img, x, y, w, h));
  }

  function traceStroke(ctx, st) {
    ctx.globalCompositeOperation = st.e ? "destination-out" : "source-over";
    ctx.lineWidth = st.s;
    ctx.beginPath();
    ctx.moveTo(st.p[0], st.p[1]);
    // A single point still needs a segment for the round cap to draw a dot.
    if (st.p.length === 2) ctx.lineTo(st.p[0], st.p[1]);
    for (let i = 2; i < st.p.length; i += 2) ctx.lineTo(st.p[i], st.p[i + 1]);
    ctx.stroke();
  }

  // Replay the strokes on an offscreen canvas, then lay it over the frame.
  function drawMask(ctx, transform) {
    if (!strokes.length && !stroke) return;
    if (maskCanvas.width !== canvas.width || maskCanvas.height !== canvas.height) {
      maskCanvas.width = canvas.width;
      maskCanvas.height = canvas.height;
    }
    const mctx = maskCanvas.getContext("2d");
    mctx.setTransform(1, 0, 0, 1, 0, 0);
    mctx.globalCompositeOperation = "source-over";
    mctx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
    mctx.setTransform(...transform);
    mctx.strokeStyle = MASK_COLOR;
    mctx.lineCap = mctx.lineJoin = "round";
    for (const st of strokes) traceStroke(mctx, st);
    if (stroke) traceStroke(mctx, stroke);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);   // only the part inside the frame is output
    ctx.clip();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = maskMode ? 0.55 : 0.35;
    ctx.drawImage(maskCanvas, 0, 0);
    ctx.restore();
  }

  // "Blur edge" background of one cell: the cell's images with their outermost
  // pixels stretched out to the cell edges, blurred. Built at a reduced scale
  // (the blur hides it) with a pad around the cell so the blur has no edge
  // falloff. Must match _blur_fill in collage.py, step by step.
  function drawBlurFill(ctx, idx) {
    const cellItems = items.filter(it => it.cell === idx && it.img);
    if (!cellItems.length) return;
    const b = cellBounds(idx);

    // Bounding box of the (rotated) images, clipped to the cell.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const it of cellItems) {
      const c = centerOf(it);
      const cos = Math.abs(Math.cos(rad(it))), sin = Math.abs(Math.sin(rad(it)));
      const ex = (it.iw * cos + it.ih * sin) / 2, ey = (it.iw * sin + it.ih * cos) / 2;
      x0 = Math.min(x0, c.x - ex); x1 = Math.max(x1, c.x + ex);
      y0 = Math.min(y0, c.y - ey); y1 = Math.max(y1, c.y + ey);
    }
    x0 = Math.max(x0, b.cx); y0 = Math.max(y0, b.cy);
    x1 = Math.min(x1, b.cx + b.cw); y1 = Math.min(y1, b.cy + b.ch);

    const sigma = Math.min(b.cw, b.ch) * BLUR_RATIO;
    const k = Math.min(1, BLUR_WORK_SIGMA / sigma);   // output px -> work px
    const pad = sigma * 3;
    const sw = Math.ceil((b.cw + pad * 2) * k), sh = Math.ceil((b.ch + pad * 2) * k);
    // The box in work pixels, two pixels in from the edge so every pixel of it is fully covered.
    const jx0 = Math.ceil((x0 - b.cx + pad) * k) + 1, jy0 = Math.ceil((y0 - b.cy + pad) * k) + 1;
    const jx1 = Math.floor((x1 - b.cx + pad) * k) - 1, jy1 = Math.floor((y1 - b.cy + pad) * k) - 1;
    const jw = jx1 - jx0, jh = jy1 - jy0;
    if (jw < 1 || jh < 1) return;

    // The cell as output (color + images), scaled down.
    blurSrc.width = blurExt.width = sw;
    blurSrc.height = blurExt.height = sh;
    const sctx = blurSrc.getContext("2d");
    sctx.imageSmoothingQuality = "high";
    sctx.fillStyle = bgColor;
    sctx.fillRect(0, 0, sw, sh);
    sctx.save();
    sctx.setTransform(k, 0, 0, k, (pad - b.cx) * k, (pad - b.cy) * k);
    sctx.beginPath();
    sctx.rect(b.cx, b.cy, b.cw, b.ch);
    sctx.clip();
    for (const it of cellItems) drawImageOf(sctx, it);
    sctx.restore();

    // The box, plus its border rows / columns / corner pixels stretched to the edges.
    const ectx = blurExt.getContext("2d");
    ectx.imageSmoothingEnabled = false;
    const xs = [[jx0, 1, 0, jx0], [jx0, jw, jx0, jw], [jx1 - 1, 1, jx1, sw - jx1]];   // [src, src size, dst, dst size]
    const ys = [[jy0, 1, 0, jy0], [jy0, jh, jy0, jh], [jy1 - 1, 1, jy1, sh - jy1]];
    for (const [sx, sW, dx, dW] of xs) {
      for (const [sy, sH, dy, dH] of ys) {
        if (dW > 0 && dH > 0) ectx.drawImage(blurSrc, sx, sy, sW, sH, dx, dy, dW, dH);
      }
    }

    // Blur (reusing the first canvas), then lay it over the cell at full size.
    sctx.filter =`blur(${sigma * k}px)`;
    sctx.drawImage(blurExt, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(b.cx, b.cy, b.cw, b.ch);
    ctx.clip();
    ctx.drawImage(blurSrc, b.cx - pad, b.cy - pad, sw / k, sh / k);
    ctx.restore();
  }

  // The output image (without the overlay layer) in output coordinates. Must
  // match render_collage in collage.py.
  function drawOutput(ctx) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, W, H);
    if (bgBlur) {
      for (let i = 0; i < cols * rows; i++) drawBlurFill(ctx, i);
    }

    for (const it of items) {
      if (!it.img) continue;
      const b = cellBounds(it.cell);
      ctx.save();
      ctx.beginPath();
      ctx.rect(b.cx, b.cy, b.cw, b.ch);
      ctx.clip();
      drawImageOf(ctx, it);
      ctx.restore();
    }

    if (border && !isFree()) {
      const bw = Math.max(2, Math.round(Math.min(W, H) / 256));
      ctx.strokeStyle = isDark(bgColor) ? "#ffffff" : "#000000";
      ctx.lineWidth = bw;
      ctx.strokeRect(bw / 2, bw / 2, W - bw, H - bw);
      for (let c = 1; c < cols; c++) {
        ctx.beginPath();
        ctx.moveTo(c * W / cols, 0);
        ctx.lineTo(c * W / cols, H);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * H / rows);
        ctx.lineTo(W, r * H / rows);
        ctx.stroke();
      }
    }
  }

  function render() {
    const ctx = canvas.getContext("2d");
    const vs = canvas.width / viewW();
    const m = margin();
    const s = pxScale();
    const dark = isDark(bgColor);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Origin = top-left of the output frame; the margin lies at negative coordinates.
    const transform = [vs, 0, 0, vs, (m + originX) * vs, (m + originY) * vs];
    ctx.setTransform(...transform);

    // Whole images, faint: whatever stays visible outside the frame is not saved.
    ctx.save();
    ctx.globalAlpha = GHOST_ALPHA;
    for (const it of items) {
      if (it.img) drawImageOf(ctx, it);
    }
    ctx.restore();

    // The output frame, exactly as it will be composited.
    drawOutput(ctx);
    if (overlay?.img) ctx.drawImage(overlay.img, 0, 0, W, H);

    // Editing overlays below are not part of the image output.
    drawMask(ctx, transform);

    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.45)";
    ctx.lineWidth = Math.max(1, s);
    ctx.setLineDash([4 * s, 3 * s]);
    ctx.strokeRect(-s / 2, -s / 2, W + s, H + s);
    ctx.fillStyle = "rgba(255,255,255,0.55)";
    ctx.font = 10 * s + "px sans-serif";
    ctx.textBaseline = "bottom";
    ctx.fillText(`Output ${W}×${H}`, 0, -3 * s);
    ctx.restore();
    const hintColor = dark ? "rgba(255,255,255,0.5)" : "rgba(0,0,0,0.5)";
    function label(text, x, y, w, h) {
      ctx.save();
      ctx.fillStyle = hintColor;
      ctx.font = Math.max(10 * s, Math.min(w * 0.12, h * 0.25, 28 * s)) + "px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x + w / 2, y + h / 2);
      ctx.restore();
    }
    for (let i = 0; i < cols * rows; i++) {
      if (items.some(it => it.cell === i)) continue;
      const b = cellBounds(i);
      label("Drop image", b.cx, b.cy, b.cw, b.ch);
    }
    for (const it of items) {
      if (it.img) continue;
      ctx.strokeStyle = hintColor;
      ctx.lineWidth = Math.max(1, s);
      inItemSpace(ctx, it, (x, y, w, h) => {
        ctx.setLineDash([4 * s, 4 * s]);
        ctx.strokeRect(x, y, w, h);
        label(it.missing ? "Missing image" : "Loading…", x, y, w, h);
      });
    }

    // The angle field mirrors the selection (unless it is being typed into).
    angleInput.disabled = resetRotBtn.disabled = !active;
    if (document.activeElement !== angleInput) angleInput.value = active ? String(active.rot || 0) : "";

    if (maskMode) {
      if (hoverPos) {
        // Brush cursor.
        ctx.save();
        ctx.lineWidth = Math.max(1, s);
        ctx.strokeStyle = "#000";
        ctx.beginPath();
        ctx.arc(hoverPos.x, hoverPos.y, brushSize / 2 + s, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = "#fff";
        ctx.beginPath();
        ctx.arc(hoverPos.x, hoverPos.y, brushSize / 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    if (isFree() && (frameMode || ctrlHover || frameDrag)) {
      // Frame editing: solid outline with corner and edge handles.
      const hs = HANDLE_PX * s;
      ctx.save();
      ctx.strokeStyle = "#fbbf24";
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.strokeRect(0, 0, W, H);
      ctx.fillStyle = "#fbbf24";
      ctx.strokeStyle = "#000";
      ctx.lineWidth = Math.max(1, s);
      for (const x of [0, W / 2, W]) {
        for (const y of [0, H / 2, H]) {
          if (x === W / 2 && y === H / 2) continue;
          ctx.fillRect(x - hs / 2, y - hs / 2, hs, hs);
          ctx.strokeRect(x - hs / 2, y - hs / 2, hs, hs);
        }
      }
      ctx.restore();
      return;
    }

    if (activeCell >= 0 && !isFree()) {
      const b = cellBounds(activeCell);
      const lw = Math.max(1, 2 * s);
      ctx.save();
      ctx.strokeStyle = "#a78bfa";
      ctx.lineWidth = lw;
      ctx.setLineDash([5 * s, 3 * s]);
      ctx.strokeRect(b.cx + lw, b.cy + lw, b.cw - lw * 2, b.ch - lw * 2);
      ctx.restore();
    }
    if (active) {
      // Outline, corner handles and the rotation handle, all turned with the image.
      const hs = HANDLE_PX * s;
      ctx.save();
      ctx.lineWidth = Math.max(1, s);
      inItemSpace(ctx, active, (x, y, w, h) => {
        const ry = y - ROT_HANDLE_PX * s;
        ctx.strokeStyle = "#a78bfa";
        ctx.strokeRect(x, y, w, h);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(0, ry);
        ctx.stroke();
        ctx.fillStyle = "#a78bfa";
        ctx.strokeStyle = "#fff";
        for (const cx of [x, x + w]) {
          for (const cy of [y, y + h]) {
            ctx.fillRect(cx - hs / 2, cy - hs / 2, hs, hs);
            ctx.strokeRect(cx - hs / 2, cy - hs / 2, hs, hs);
          }
        }
        ctx.beginPath();
        ctx.arc(0, ry, hs * 0.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      });
      ctx.restore();
    }
  }

  // --- hit testing ---
  function corners(item) {
    const w = item.iw / 2, h = item.ih / 2;
    return [
      { ...toWorld(item, -w, -h), name: "tl" },
      { ...toWorld(item, w, -h), name: "tr" },
      { ...toWorld(item, -w, h), name: "bl" },
      { ...toWorld(item, w, h), name: "br" },
    ];
  }

  function rotHandle(item) {
    return toWorld(item, 0, -item.ih / 2 - ROT_HANDLE_PX * pxScale());
  }

  function getCoords(e) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (viewW() / r.width) - margin() - originX,
      y: (e.clientY - r.top) * (viewH() / r.height) - margin() - originY,
    };
  }

  // --- output frame editing ---
  // Which part of the frame is under the pointer: an edge/corner ("l", "tr", ...),
  // "move" inside the frame, or null outside.
  function hitFrame(p) {
    const tol = HANDLE_PX * pxScale() * 0.8;
    if (p.x < -tol || p.y < -tol || p.x > W + tol || p.y > H + tol) return null;
    const kind =
      (Math.abs(p.y) <= tol ? "t" : Math.abs(p.y - H) <= tol ? "b" : "") +
      (Math.abs(p.x) <= tol ? "l" : Math.abs(p.x - W) <= tol ? "r" : "");
    return kind || "move";
  }

  function frameCursor(kind) {
    if (!kind) return "default";
    if (kind === "move") return "move";
    if (kind === "tl" || kind === "br") return "nwse-resize";
    if (kind === "tr" || kind === "bl") return "nesw-resize";
    return kind === "l" || kind === "r" ? "ew-resize" : "ns-resize";
  }

  // New frame rect, in the coordinates of the frame as it was when the drag began.
  function draggedFrame(fd, p) {
    const dx = p.x - fd.start.x, dy = p.y - fd.start.y;
    const k = fd.kind;
    if (k === "move") return { x: Math.round(dx), y: Math.round(dy), w: fd.W, h: fd.H };
    const left = k.includes("l"), right = k.includes("r"), top = k.includes("t"), bottom = k.includes("b");
    let w = clampSize(fd.W + (right ? dx : left ? -dx : 0), fd.W);
    let h = clampSize(fd.H + (bottom ? dy : top ? -dy : 0), fd.H);
    const ratio = aspect === "free" ? null : parseAspect(aspect);
    if (ratio) {
      // Fixed aspect: the dragged width (or height, for top/bottom edges) leads.
      if (left || right) {
        h = clampSize(w / ratio, fd.H);
        w = clampSize(h * ratio, fd.W);
      } else {
        w = clampSize(h * ratio, fd.W);
        h = clampSize(w / ratio, fd.H);
      }
    }
    // The side opposite to the dragged one stays put; an axis that only follows
    // the aspect grows around its center.
    const x = left ? fd.W - w : right ? 0 : (fd.W - w) / 2;
    const y = top ? fd.H - h : bottom ? 0 : (fd.H - h) / 2;
    return { x: Math.round(x), y: Math.round(y), w, h };
  }

  function startFrameDrag(kind, p) {
    frozen = { m: margin(), vw: viewW(), vh: viewH() };
    frameDrag = {
      kind, start: p, W, H,
      items: items.map(it => ({ it, ix: it.ix, iy: it.iy })),
      strokes: strokes.map(st => ({ st, p: st.p.slice() })),
    };
  }

  // Images and mask keep their place; only the frame (= the coordinate origin) moves.
  function updateFrameDrag(e) {
    const c = getCoords(e);
    const r = draggedFrame(frameDrag, { x: c.x + originX, y: c.y + originY });
    W = r.w; H = r.h;
    originX = r.x; originY = r.y;
    for (const o of frameDrag.items) {
      o.it.ix = o.ix - r.x;
      o.it.iy = o.iy - r.y;
    }
    for (const o of frameDrag.strokes) {
      o.st.p = o.p.map((v, i) => v - (i % 2 ? r.y : r.x));
    }
    widthInput.value = W;
    heightInput.value = H;
    render();
  }

  function endFrameDrag() {
    frameDrag = null;
    frozen = null;
    originX = originY = 0;
    resizeCanvas();
    syncToolbar();
    commit();
  }

  function hitCell(p) {
    if (p.x < 0 || p.y < 0 || p.x >= W || p.y >= H) return -1;
    const c = Math.min(cols - 1, Math.floor(p.x / (W / cols)));
    const r = Math.min(rows - 1, Math.floor(p.y / (H / rows)));
    return r * cols + c;
  }

  function hitCorner(item, p) {
    if (!item) return null;
    const hs = HANDLE_PX * pxScale() * 0.8;
    for (const c of corners(item)) {
      if (Math.abs(p.x - c.x) <= hs && Math.abs(p.y - c.y) <= hs) return c.name;
    }
    return null;
  }

  function hitRotHandle(item, p) {
    if (!item) return false;
    const h = rotHandle(item);
    return Math.hypot(p.x - h.x, p.y - h.y) <= HANDLE_PX * pxScale();
  }

  function insideItem(item, p) {
    if (!item) return false;
    const l = toLocal(item, p);
    return Math.abs(l.x) <= item.iw / 2 && Math.abs(l.y) <= item.ih / 2;
  }

  // Topmost item under the pointer. Inside a grid only the item of the cell
  // under the pointer counts; in the margin any item reaching out there does.
  function hitItem(p) {
    const cell = hitCell(p);
    if (cell >= 0 && !isFree()) {
      const item = itemInCell(cell);
      return insideItem(item, p) ? item : null;
    }
    if (cell < 0 && insideItem(active, p)) return active;
    for (let i = items.length - 1; i >= 0; i--) {
      if (insideItem(items[i], p)) return items[i];
    }
    return null;
  }

  function itemInCell(idx) {
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].cell === idx) return items[i];
    }
    return null;
  }

  // --- adding / removing images ---
  function placeImage(img, image, cell, point, offset) {
    const item = { image, img, rot: 0, aspect: img.naturalWidth / img.naturalHeight };
    if (isFree()) {
      // First image fills the canvas (letterboxed); later ones are added smaller.
      item.cell = 0;
      const first = items.length === 0;
      const b = cellBounds(0);
      const center = point || { x: b.cw / 2, y: b.ch / 2 };
      fitItem(item, first ? 1 : FREE_ADD_FRACTION, first ? null : { x: center.x + offset, y: center.y + offset });
    } else {
      item.cell = Math.min(cell, cols * rows - 1);
      items = items.filter(it => it.cell !== item.cell);
      fitItem(item);
      activeCell = item.cell;
    }
    items.push(item);
    active = item;
    commit();
  }

  // target: { cell, point } from a drop on the canvas, or null (button / drop elsewhere).
  // In a grid the first file goes to the target cell and the rest fill empty cells.
  async function addFiles(files, target) {
    files = imageFiles(files);
    if (!files.length) return;
    const n = cols * rows;
    let cell = target ? target.cell : (activeCell >= 0 ? activeCell : -1);
    if (cell < 0 || cell >= n) {
      cell = [...Array(n).keys()].find(i => !itemInCell(i)) ?? 0;
    }
    const cellsToFill = [cell];
    for (let k = 1; k < n; k++) {
      const i = (cell + k) % n;
      if (!itemInCell(i)) cellsToFill.push(i);
    }
    const step = 24 * pxScale();
    for (let k = 0; k < files.length; k++) {
      if (!isFree() && k >= cellsToFill.length) break;
      const file = files[k];
      const url = URL.createObjectURL(file);
      try {
        setStatus(`Uploading ${file.name}…`);
        const [image, img] = await Promise.all([uploadImage(file), loadImage(url)]);
        placeImage(img, image, cellsToFill[Math.min(k, cellsToFill.length - 1)], target?.point, k * step);
        setStatus("");
      } catch (err) {
        setStatus(`Failed to add ${file.name}: ${err.message || err}`, true);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }

  // Open the paint editor on the selected image. With an empty cell (or nothing
  // selected in the free layout) it starts from a blank white canvas the size of
  // the cell. The result is uploaded as a new file and replaces the image in place.
  async function paintActive() {
    if (maskMode || painting) return;
    const item = active || (activeCell >= 0 ? itemInCell(activeCell) : null);
    if (!item && (isFree() || activeCell < 0)) return paintAll();
    if (item && !item.img) return setStatus("The image is not loaded yet", true);
    const cell = isFree() ? 0 : Math.max(0, Math.min(activeCell, cols * rows - 1));
    const b = cellBounds(cell);
    painting = true;
    syncToolbar();
    let result = null;
    try {
      result = await openPaintEditor(item
        ? { img: item.img }
        : { width: Math.round(b.cw), height: Math.round(b.ch), bg: "#ffffff" });
    } finally {
      painting = false;
      syncToolbar();
    }
    if (!result) return;
    // a.png -> a_paint.png; editing a_paint.png (or "a_paint (2).png") again keeps the name.
    const base = item
      ? item.image.split("/").pop().replace(/\.[^.]*$/, "").replace(/_paint( \(\d+\))?$/, "")
      : "sketch";
    const file = new File([result.blob], `${base}_paint.png`, { type: "image/png" });
    const url = URL.createObjectURL(file);
    try {
      setStatus(`Uploading ${file.name}…`);
      const [image, img] = await Promise.all([uploadImage(file), loadImage(url)]);
      if (item && items.includes(item)) {
        item.image = image;
        item.img = img;
        item.aspect = img.naturalWidth / img.naturalHeight;
        active = item;
        commit();
      } else {
        placeImage(img, image, cell, null, 0);
      }
      setStatus("");
    } catch (err) {
      setStatus(`Failed to save the drawing: ${err.message || err}`, true);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Draw over the whole output. The lines are kept as a separate transparent
  // layer, so the images underneath stay editable. An empty layer is removed.
  async function paintAll() {
    if (maskMode || painting) return;
    if (overlay && !overlay.img) return setStatus("The drawing layer is not loaded yet", true);
    const composite = document.createElement("canvas");
    composite.width = W;
    composite.height = H;
    drawOutput(composite.getContext("2d"));
    painting = true;
    syncToolbar();
    let result = null;
    try {
      result = await openPaintEditor({ img: composite, overlay: { img: overlay?.img || null } });
    } finally {
      painting = false;
      syncToolbar();
    }
    if (!result) return;
    if (result.empty) {
      overlay = null;
      syncToolbar();
      commit();
      return;
    }
    const file = new File([result.blob], "collage_overlay.png", { type: "image/png" });
    const url = URL.createObjectURL(file);
    try {
      setStatus(`Uploading ${file.name}…`);
      const [image, img] = await Promise.all([uploadImage(file), loadImage(url)]);
      overlay = { image, img };
      syncToolbar();
      commit();
      setStatus("");
    } catch (err) {
      setStatus(`Failed to save the drawing: ${err.message || err}`, true);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function removeActive() {
    const item = active || (activeCell >= 0 ? itemInCell(activeCell) : null);
    if (!item) return;
    items = items.filter(it => it !== item);
    active = null;
    commit();
  }

  function clearAll() {
    if (!items.length && !overlay) return;
    if (!confirm("Remove all images?")) return;
    items = [];
    overlay = null;
    active = null;
    activeCell = -1;
    syncToolbar();
    commit();
  }

  function reorder(toFront) {
    if (!active) return;
    items = items.filter(it => it !== active);
    if (toFront) items.push(active); else items.unshift(active);
    commit();
  }

  // --- mask ---
  // Every change replaces the `strokes` array, so the old one can serve as the undo step.
  function setStrokes(next) {
    maskUndo.push(strokes);
    if (maskUndo.length > MASK_UNDO_MAX) maskUndo.shift();
    strokes = next;
    syncToolbar();
    commit();
  }

  function undoMask() {
    if (!maskUndo.length) return;
    strokes = maskUndo.pop();
    syncToolbar();
    commit();
  }

  function clearMask() {
    if (strokes.length) setStrokes([]);
  }

  function extendStroke(p) {
    const n = stroke.p.length;
    // Skip points closer than ~1.5 screen pixels to keep the saved state small.
    if (Math.hypot(p.x - stroke.p[n - 2], p.y - stroke.p[n - 1]) < Math.max(1, 1.5 * pxScale())) return;
    stroke.p.push(Math.round(p.x), Math.round(p.y));
  }

  function endStroke() {
    const done = stroke;
    stroke = null;
    // Erasing an empty mask changes nothing.
    if (done.e && !strokes.length) return render();
    setStrokes([...strokes, done]);
  }

  // --- pointer events ---
  function capture(e) {
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
  }

  canvas.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    const p = getCoords(e);
    e.preventDefault();
    canvas.focus({ preventScroll: true });

    if (maskMode) {
      stroke = { s: brushSize, e: eraser ? 1 : 0, p: [Math.round(p.x), Math.round(p.y)] };
      hoverPos = p;
      capture(e);
      render();
      return;
    }

    if (isFree() && (frameMode || e.ctrlKey || e.metaKey)) {
      const kind = hitFrame(p);
      if (kind) {
        startFrameDrag(kind, p);
        capture(e);
        render();
      }
      return;
    }

    if (hitRotHandle(active, p)) {
      const c = centerOf(active);
      rotating = { start: Math.atan2(p.y - c.y, p.x - c.x), orig: active.rot || 0 };
      capture(e);
      return;
    }

    const corner = hitCorner(active, p);
    if (corner) {
      // The corner opposite to the dragged one stays where it is.
      const sx = corner.includes("r") ? 1 : -1, sy = corner.includes("b") ? 1 : -1;
      resizing = {
        start: p, sx, sy,
        origW: active.iw, origH: active.ih, aspect: active.iw / active.ih,
        anchor: toWorld(active, -sx * active.iw / 2, -sy * active.ih / 2),
      };
      capture(e);
      return;
    }

    const hit = hitItem(p);
    const cell = hitCell(p);
    if (isFree()) {
      active = hit;
      activeCell = -1;
    } else if (cell >= 0) {
      activeCell = cell;
      active = itemInCell(cell);
    } else {
      // In the margin: grab an image by the part that reaches outside the frame.
      active = hit;
      activeCell = hit ? hit.cell : -1;
    }
    if (hit) {
      dragging = { startX: p.x, startY: p.y, origX: hit.ix, origY: hit.iy };
      capture(e);
    }
    render();
  });

  canvas.addEventListener("pointermove", e => {
    if (frameDrag) {
      e.preventDefault();
      updateFrameDrag(e);
      return;
    }
    const p = getCoords(e);
    if (maskMode) {
      hoverPos = p;
      if (stroke) {
        e.preventDefault();
        extendStroke(p);
      }
      render();
      return;
    }
    const busy = dragging || resizing || rotating;
    const ctrl = isFree() && !busy && (e.ctrlKey || e.metaKey);
    if (ctrl !== ctrlHover) {
      ctrlHover = ctrl;
      render();
    }
    if (isFree() && (frameMode || ctrl) && !busy) {
      canvas.style.cursor = frameCursor(hitFrame(p));
      return;
    }
    if (dragging) {
      e.preventDefault();
      if (!active) return;
      active.ix = dragging.origX + (p.x - dragging.startX);
      active.iy = dragging.origY + (p.y - dragging.startY);
      render();
      return;
    }
    if (rotating) {
      e.preventDefault();
      if (!active) return;
      const c = centerOf(active);
      const turned = (Math.atan2(p.y - c.y, p.x - c.x) - rotating.start) * 180 / Math.PI;
      let rot = rotating.orig + turned;
      if (e.shiftKey) rot = Math.round(rot / ROT_SNAP) * ROT_SNAP;
      active.rot = normAngle(rot);
      render();
      return;
    }
    if (resizing) {
      e.preventDefault();
      if (!active) return;
      // Pointer movement along the image's own (rotated) axes.
      const d = rotateVec(p.x - resizing.start.x, p.y - resizing.start.y, -rad(active));
      const min = MIN_IMG * pxScale();
      const nw = Math.max(min, resizing.origW + resizing.sx * d.x);
      const nh = keepRatio.input.checked
        ? nw / resizing.aspect
        : Math.max(min, resizing.origH + resizing.sy * d.y);
      const half = rotateVec(resizing.sx * nw / 2, resizing.sy * nh / 2, rad(active));
      active.iw = nw;
      active.ih = nh;
      active.ix = resizing.anchor.x + half.x - nw / 2;
      active.iy = resizing.anchor.y + half.y - nh / 2;
      render();
      return;
    }

    if (hitRotHandle(active, p)) {
      canvas.style.cursor = "grab";
      return;
    }
    const corner = hitCorner(active, p);
    if (corner) {
      canvas.style.cursor = (corner === "tl" || corner === "br") ? "nwse-resize" : "nesw-resize";
    } else {
      canvas.style.cursor = hitItem(p) ? "move" : "default";
    }
  });

  function endPointer(e) {
    if (!frameDrag && !stroke && !dragging && !resizing && !rotating) return;
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
    if (frameDrag) return endFrameDrag();
    if (stroke) return endStroke();
    dragging = resizing = rotating = null;
    saveState();
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("pointerleave", () => {
    if (!hoverPos || stroke) return;
    hoverPos = null;
    render();
  });

  // These keys must not reach ComfyUI (Delete would remove the selected node,
  // Ctrl+Z would undo a graph change instead of a mask stroke).
  canvas.addEventListener("keydown", e => {
    const undo = maskMode && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z";
    const del = e.key === "Delete" || e.key === "Backspace";
    if (!undo && !del) return;
    e.preventDefault();
    e.stopPropagation();
    if (undo) undoMask();
    else if (!maskMode) removeActive();
  });

  // --- clipboard paste (canvas focused: click a cell, then Ctrl+V) ---
  // Goes to the selected cell (or the first empty one); must not reach ComfyUI,
  // which would otherwise create a Load Image node from the clipboard.
  canvas.addEventListener("paste", e => {
    const files = clipboardImageFiles(e);
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    addFiles(files, null);
  });

  // --- file drop (anywhere on the widget) ---
  root.addEventListener("dragover", e => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "copy";
    area.classList.add("dragover");
  });
  root.addEventListener("dragleave", () => area.classList.remove("dragover"));
  root.addEventListener("drop", e => {
    area.classList.remove("dragover");
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    let target = null;
    if (e.target === canvas) {
      const p = getCoords(e);
      const point = { x: Math.max(0, Math.min(W, p.x)), y: Math.max(0, Math.min(H, p.y)) };
      target = { cell: hitCell(p), point };
    }
    addFiles(e.dataTransfer.files, target);
  });

  new ResizeObserver(fitCanvas).observe(area);

  loadState(stateWidget.value);
  return { root, loadState, addFiles };
}

app.registerExtension({
  name: "ImageCanvasMini.ImageCollage",
  async beforeRegisterNodeDef(nodeType, nodeData) {
    if (nodeData.name !== NODE_ID) return;

    const onNodeCreated = nodeType.prototype.onNodeCreated;
    nodeType.prototype.onNodeCreated = function () {
      const result = onNodeCreated?.apply(this, arguments);
      const stateWidget = this.widgets?.find(w => w.name === STATE_WIDGET);
      if (!stateWidget || typeof this.addDOMWidget !== "function") return result;

      // The state lives in a plain STRING widget so it is saved with the workflow.
      stateWidget.hidden = true;
      stateWidget.computeSize = () => [0, -4];

      ensureStyle();
      const editor = createEditor(this, stateWidget);
      this._icmCollage = editor;
      const widget = this.addDOMWidget("collage_editor", "icm_collage", editor.root, {
        serialize: false,
        hideOnZoom: false,
        getMinHeight: () => MIN_HEIGHT,
      });
      widget.serialize = false;

      // Drops that land on the node outside the widget (e.g. the title bar).
      this.onDragOver = e => hasFiles(e);
      this.onDragDrop = e => {
        const files = imageFiles(e?.dataTransfer?.files);
        if (!files.length) return false;
        editor.addFiles(files, null);
        return true;
      };

      this.setSize([Math.max(this.size[0], 480), Math.max(this.size[1], 700)]);
      return result;
    };

    const onConfigure = nodeType.prototype.onConfigure;
    nodeType.prototype.onConfigure = function (info) {
      const result = onConfigure?.apply(this, arguments);
      const stateWidget = this.widgets?.find(w => w.name === STATE_WIDGET);
      if (!this._icmCollage || !stateWidget) return result;
      // Workflows saved while the node still had a `cell_size` widget in front.
      const values = info?.widgets_values;
      if (Array.isArray(values) && typeof values[0] === "number" && typeof values[1] === "string") {
        stateWidget.value = values[1];
      }
      this._icmCollage.loadState(stateWidget.value);
      return result;
    };
  },
});
