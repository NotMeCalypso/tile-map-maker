/* Spritesheet loading and per-tile sub-textures. Written to tolerate both PixiJS 7 and 8 APIs. */

const sheetCache = new Map();
const frameCache = new Map();

function makeNearest(tex) {
  try {
    if (tex.source) tex.source.scaleMode = "nearest";
    else if (tex.baseTexture) tex.baseTexture.scaleMode = PIXI.SCALE_MODES.NEAREST;
  } catch (err) { /* cosmetic only */ }
}

export function loadSheet(src) {
  if (!sheetCache.has(src)) {
    const p = (async () => {
      const loader = foundry.canvas?.loadTexture ?? globalThis.loadTexture;
      const tex = await loader(src);
      if (!tex) throw new Error(`Could not load ${src}`);
      makeNearest(tex);
      return tex;
    })();
    p.catch(() => sheetCache.delete(src));
    sheetCache.set(src, p);
  }
  return sheetCache.get(src);
}

export function getTileTexture(src, ts, c, r) {
  const key = `${src}|${ts}|${c}|${r}`;
  if (!frameCache.has(key)) {
    const p = (async () => {
      const sheet = await loadSheet(src);
      const x = c * ts, y = r * ts;
      const w = Math.min(ts, sheet.width - x);
      const h = Math.min(ts, sheet.height - y);
      if (w <= 0 || h <= 0) return PIXI.Texture.EMPTY;
      const frame = new PIXI.Rectangle(x, y, w, h);
      if (sheet.source) return new PIXI.Texture({ source: sheet.source, frame });
      return new PIXI.Texture(sheet.baseTexture, frame);
    })();
    p.catch(() => frameCache.delete(key));
    frameCache.set(key, p);
  }
  return frameCache.get(key);
}

/** Half-tile sized piece, (qx, qy) counted in half tiles from the sheet origin. Used by autotiles. */
export function getQuarterTexture(src, ts, qx, qy) {
  const key = `${src}|${ts}|q|${qx}|${qy}`;
  if (!frameCache.has(key)) {
    const p = (async () => {
      const sheet = await loadSheet(src);
      const hs = ts / 2;
      const x = qx * hs, y = qy * hs;
      const w = Math.min(hs, sheet.width - x);
      const h = Math.min(hs, sheet.height - y);
      if (w <= 0 || h <= 0) return PIXI.Texture.EMPTY;
      const frame = new PIXI.Rectangle(x, y, w, h);
      if (sheet.source) return new PIXI.Texture({ source: sheet.source, frame });
      return new PIXI.Texture(sheet.baseTexture, frame);
    })();
    p.catch(() => frameCache.delete(key));
    frameCache.set(key, p);
  }
  return frameCache.get(key);
}

export function clearTextureCache() {
  sheetCache.clear();
  frameCache.clear();
}

/* ---------------------------------------------------------- HTML images */
const imageCache = new Map();

export function safeUrl(src) {
  if (/^(https?:|data:|blob:)/i.test(src)) return src;
  try { return encodeURI(decodeURI(src)); } catch (err) { return encodeURI(src); }
}

export function loadImage(src) {
  if (!imageCache.has(src)) {
    const p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => { imageCache.delete(src); reject(new Error(`Could not load ${src}`)); };
      img.src = safeUrl(src);
    });
    imageCache.set(src, p);
  }
  return imageCache.get(src);
}

/* ------------------------------------------------------------ File picker */
export function getFilePicker() {
  return foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
}

const EXTENSIONS = [".png", ".webp", ".jpg", ".jpeg", ".gif", ".avif"];

/** Recursively list the images of a folder entry { id, source, bucket, path }. */
export async function scanFolder(folder) {
  const FP = getFilePicker();
  const found = [];
  const walk = async (dir, depth) => {
    let res;
    try {
      const opts = { extensions: EXTENSIONS };
      if (folder.bucket) opts.bucket = folder.bucket;
      res = await FP.browse(folder.source || "data", dir, opts);
    } catch (err) {
      console.warn("tile-map-maker | Could not browse", dir, err);
      return;
    }
    for (const file of res.files ?? []) {
      const lower = file.toLowerCase();
      if (!EXTENSIONS.some(e => lower.endsWith(e))) continue;
      let rel = file.startsWith(folder.path) ? file.slice(folder.path.length) : file;
      rel = rel.replace(/^\/+/, "");
      try { rel = decodeURIComponent(rel); } catch (err) { /* keep encoded */ }
      found.push({ src: file, rel, dir: rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "", folderId: folder.id });
    }
    if (depth < 10) for (const d of res.dirs ?? []) await walk(d, depth + 1);
  };
  await walk(folder.path, 0);
  found.sort((a, b) => a.rel.localeCompare(b.rel, undefined, { numeric: true }));
  return found;
}
