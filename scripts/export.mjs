import { state } from "./core.mjs";
import { autotileQuarters } from "./map-data.mjs";
import { loadImage, getFilePicker } from "./textures.mjs";

const MAX_SIDE = 16384;
const MAX_PIXELS = 268435456;

/** The tile size used most on the map, a good default resolution for pixel art. */
export function defaultCellSize() {
  const map = state.renderer?.map;
  if (!map) return canvas.grid?.size ?? 48;
  const counts = new Map();
  for (const layer of map.layers) {
    for (const cell of Object.values(layer.cells)) {
      const ts = map.sheets[cell[0]]?.ts;
      if (ts) counts.set(ts, (counts.get(ts) ?? 0) + 1);
    }
  }
  let best = null, n = 0;
  for (const [ts, c] of counts) if (c > n) { best = ts; n = c; }
  return Math.round(best ?? canvas.grid?.size ?? 48);
}

const safeName = s => String(s || "map").replace(/[\\/:*?"<>|]+/g, "_").trim() || "map";

/**
 * Draw the map to canvases.
 * mode: "merged" (all visible layers in one image), "active" (active layer only) or "each" (one image per layer).
 * Returns [{ name, canvas }]. Throws an error with .tooBig = [w, h] when the image would be too large.
 */
export async function buildImages({ mode, cellSize, crop }) {
  const r = state.renderer, map = r?.map, ed = state.editor;
  if (!map) return [];
  const used = l => Object.keys(l.cells).length > 0;
  let layers;
  if (mode === "active") layers = [ed.activeLayer].filter(l => l && used(l));
  else if (mode === "each") layers = map.layers.filter(used);
  else layers = map.layers.filter(l => l.visible && used(l));
  if (!layers.length) return [];

  let x0 = 0, y0 = 0, x1 = r.cols - 1, y1 = r.rows - 1;
  if (crop) {
    x0 = y0 = Infinity;
    x1 = y1 = -Infinity;
    for (const l of layers) {
      for (const key of Object.keys(l.cells)) {
        const [x, y] = key.split(",").map(Number);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
    }
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(r.cols - 1, x1); y1 = Math.min(r.rows - 1, y1);
    if (x1 < x0 || y1 < y0) return [];
  }
  const cs = Math.max(1, Math.round(cellSize) || 1);
  const W = (x1 - x0 + 1) * cs, H = (y1 - y0 + 1) * cs;
  if (W > MAX_SIDE || H > MAX_SIDE || W * H > MAX_PIXELS) {
    const err = new Error("Image too large");
    err.tooBig = [W, H];
    throw err;
  }

  // Load every spritesheet used by the layers being exported.
  const imgs = new Map();
  const needed = new Set();
  for (const l of layers) for (const cell of Object.values(l.cells)) needed.add(cell[0]);
  await Promise.all([...needed].map(async i => {
    const sheet = map.sheets[i];
    if (!sheet) return;
    try { imgs.set(i, await loadImage(sheet.src)); } catch (err) { console.warn("tile-map-maker | Missing spritesheet", sheet.src); }
  }));

  const base = safeName(canvas.scene?.name);
  const make = () => {
    const c = document.createElement("canvas");
    c.width = W; c.height = H;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    return { c, ctx };
  };
  const draw = (ctx, layer, alpha) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const [key, cell] of Object.entries(layer.cells)) {
      const [x, y] = key.split(",").map(Number);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const sheet = map.sheets[cell[0]], img = imgs.get(cell[0]);
      if (!sheet || !img) continue;
      const px = (x - x0) * cs, py = (y - y0) * cs, ts = sheet.ts, k = cs / ts;
      if (cell[6]) {
        const half = ts / 2;
        autotileQuarters(cell[6], r._neighbors(layer, cell, x, y)).forEach(([qx, qy], i) => {
          const sx = (cell[1] * 2 + qx) * half, sy = (cell[2] * 2 + qy) * half;
          const sw = Math.min(half, img.width - sx), sh = Math.min(half, img.height - sy);
          if (sw <= 0 || sh <= 0) return;
          ctx.drawImage(img, sx, sy, sw, sh, px + (i % 2) * cs / 2, py + Math.floor(i / 2) * cs / 2, sw * k, sh * k);
        });
      } else {
        const sx = cell[1] * ts, sy = cell[2] * ts;
        const sw = Math.min(ts, img.width - sx), sh = Math.min(ts, img.height - sy);
        if (sw <= 0 || sh <= 0) continue;
        ctx.save();
        ctx.translate(px + cs / 2, py + cs / 2);
        ctx.rotate((cell[3] || 0) * Math.PI / 2);
        ctx.scale(cell[4] ? -1 : 1, cell[5] ? -1 : 1);
        ctx.drawImage(img, sx, sy, sw, sh, -cs / 2, -cs / 2, sw * k, sh * k);
        ctx.restore();
      }
    }
    ctx.restore();
  };

  if (mode === "merged") {
    const { c, ctx } = make();
    for (const l of layers) draw(ctx, l, l.opacity);
    return [{ name: `${base}.png`, canvas: c }];
  }
  return layers.map(l => {
    const { c, ctx } = make();
    draw(ctx, l, 1);
    return { name: `${base}_${safeName(l.name)}.png`, canvas: c };
  });
}

function toBlob(canvasEl) {
  return new Promise((resolve, reject) => canvasEl.toBlob(b => b ? resolve(b) : reject(new Error("Could not encode PNG")), "image/png"));
}

export async function downloadCanvas(canvasEl, name) {
  const blob = await toBlob(canvasEl);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function uploadCanvas(canvasEl, name, source, dir) {
  const blob = await toBlob(canvasEl);
  const file = new File([blob], name, { type: "image/png" });
  return getFilePicker().upload(source || "data", dir, file, {}, { notify: false });
}
