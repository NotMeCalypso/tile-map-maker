import { MODULE_ID, FLAG_KEY } from "./core.mjs";

export const DATA_VERSION = 1;

export const uid = () => foundry.utils.randomID(8);
export const cellKey = (x, y) => `${x},${y}`;
export const mod = (n, m) => ((n % m) + m) % m;

/**
 * Map data layout (stored as a JSON string in a scene flag):
 * {
 *   v: 1,
 *   sheets: [{ src, ts }],                    // spritesheet + tile size (px)
 *   layers: [{ id, name, visible, opacity, above, cells: { "x,y": [sheetIdx, col, row, rot, flipX, flipY] } }]
 * }
 * rot is in quarter turns (clockwise), applied after the flips.
 */
export function newLayer(name, above = false) {
  return { id: uid(), name, visible: true, opacity: 1, above, cells: {} };
}

export function defaultMap() {
  return {
    v: DATA_VERSION,
    sheets: [],
    layers: [newLayer("Ground"), newLayer("Objects"), newLayer("Above", true)]
  };
}

export function sanitizeMap(raw) {
  if (!raw || typeof raw !== "object") return null;
  const map = {
    v: DATA_VERSION,
    sheets: Array.isArray(raw.sheets) ? raw.sheets : [],
    sheetLayers: raw.sheetLayers && typeof raw.sheetLayers === "object" ? { ...raw.sheetLayers } : {},
    layers: []
  };
  for (const l of Array.isArray(raw.layers) ? raw.layers : []) {
    map.layers.push({
      id: l.id || uid(),
      name: String(l.name ?? "Layer"),
      visible: l.visible !== false,
      opacity: Number.isFinite(l.opacity) ? Math.min(1, Math.max(0, l.opacity)) : 1,
      above: !!l.above,
      cells: l.cells && typeof l.cells === "object" ? l.cells : {}
    });
  }
  if (!map.layers.length) map.layers.push(newLayer("Ground"));
  return map;
}

export function loadMap(scene) {
  const raw = scene?.getFlag(MODULE_ID, FLAG_KEY);
  if (!raw) return null;
  try {
    return sanitizeMap(typeof raw === "string" ? JSON.parse(raw) : raw);
  } catch (err) {
    console.error(`${MODULE_ID} | Could not read map data`, err);
    return null;
  }
}

export function registerSheet(map, src, ts) {
  let i = map.sheets.findIndex(s => s.src === src && s.ts === ts);
  if (i < 0) i = map.sheets.push({ src, ts }) - 1;
  return i;
}

export function tileToCell(map, tile) {
  return [registerSheet(map, tile.src, tile.ts), tile.c, tile.r, tile.rot, tile.fx, tile.fy];
}

export function cellToTile(map, cell) {
  const sheet = map.sheets[cell[0]];
  if (!sheet) return null;
  return { src: sheet.src, ts: sheet.ts, c: cell[1], r: cell[2], rot: cell[3] || 0, fx: cell[4] || 0, fy: cell[5] || 0 };
}

export function cellsEqual(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/* ---------------------------------------------------------------- Stamps */
/** A stamp is a block of tiles: { tiles: [{ dx, dy, src, ts, c, r, rot, fx, fy }], w, h } */

export function buildStamp(sel) {
  const tiles = [];
  for (let r = sel.r0; r <= sel.r1; r++) {
    for (let c = sel.c0; c <= sel.c1; c++) {
      tiles.push({ dx: c - sel.c0, dy: r - sel.r0, src: sel.src, ts: sel.ts, c, r, rot: 0, fx: 0, fy: 0 });
    }
  }
  return { tiles, w: sel.c1 - sel.c0 + 1, h: sel.r1 - sel.r0 + 1 };
}

function normalizeStamp(tiles) {
  const minX = Math.min(...tiles.map(t => t.dx));
  const minY = Math.min(...tiles.map(t => t.dy));
  for (const t of tiles) { t.dx -= minX; t.dy -= minY; }
  return {
    tiles,
    w: Math.max(...tiles.map(t => t.dx)) + 1,
    h: Math.max(...tiles.map(t => t.dy)) + 1
  };
}

/** dir = 1 clockwise, -1 counter-clockwise (screen space). */
export function rotateStamp(stamp, dir) {
  const tiles = stamp.tiles.map(t => {
    const n = { ...t };
    if (dir > 0) { n.dx = -t.dy; n.dy = t.dx; n.rot = mod(t.rot + 1, 4); }
    else { n.dx = t.dy; n.dy = -t.dx; n.rot = mod(t.rot - 1, 4); }
    return n;
  });
  return normalizeStamp(tiles);
}

/** axis "h" mirrors left/right, "v" mirrors top/bottom (screen space). */
export function flipStamp(stamp, axis) {
  const tiles = stamp.tiles.map(t => {
    const n = { ...t };
    if (axis === "h") { n.dx = -t.dx; n.fx = t.fx ? 0 : 1; }
    else { n.dy = -t.dy; n.fy = t.fy ? 0 : 1; }
    n.rot = mod(4 - t.rot, 4);
    return n;
  });
  return normalizeStamp(tiles);
}

/** Tile of the stamp that repeats at (x, y) when the pattern starts at (ox, oy). */
export function patternTile(stamp, ox, oy, x, y) {
  const dx = mod(x - ox, stamp.w);
  const dy = mod(y - oy, stamp.h);
  return stamp.tiles.find(t => t.dx === dx && t.dy === dy) ?? null;
}

/** Cells on a line between two cells (Bresenham). */
export function lineCells(a, b) {
  const out = [];
  let x = a.x, y = a.y;
  const dx = Math.abs(b.x - a.x), dy = -Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1, sy = a.y < b.y ? 1 : -1;
  let err = dx + dy;
  for (let i = 0; i < 10000; i++) {
    out.push({ x, y });
    if (x === b.x && y === b.y) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x += sx; }
    if (e2 <= dx) { err += dx; y += sy; }
  }
  return out;
}

/* ------------------------------------------------------ Smart rectangle */
/**
 * Which source row/column of an n-sized stamp axis lands on cell i of an m-cell wide area.
 * First and last stamp lines stay at the edges, the lines between them repeat in the middle.
 */
export function sliceIndex(i, m, n) {
  if (n === 1) return 0;
  if (m === 1) return Math.floor((n - 1) / 2);   // a one-cell strip uses the middle piece
  if (i === 0) return 0;
  if (i === m - 1) return n - 1;
  if (n === 2) return 0;                         // no middle piece: repeat the first line
  return 1 + ((i - 1) % (n - 2));
}

/** Tiles (with dx, dy) that fill a W x H area from the stamp, corners and edges kept in place. */
export function sliceStamp(stamp, W, H) {
  const out = [];
  for (let y = 0; y < H; y++) {
    const sy = sliceIndex(y, H, stamp.h);
    for (let x = 0; x < W; x++) {
      const sx = sliceIndex(x, W, stamp.w);
      const tile = stamp.tiles.find(t => t.dx === sx && t.dy === sy);
      if (tile) out.push({ ...tile, dx: x, dy: y });
    }
  }
  return out;
}

/* -------------------------------------------------------------- Autotiles */
/**
 * RPG Maker style autotiles. An autotile cell is [sheetIdx, col, row, 0, 0, 0, kind] where (col, row) is the
 * top-left tile of the block on the spritesheet and kind is AUTOTILE.FLOOR or AUTOTILE.WALL.
 *
 * FLOOR blocks are 2 x 3 tiles (RPG Maker A2, A1 and the tops of A4), made of 24px quarter tiles:
 *   top-left tile: plain tile; top-right tile: inner (concave) corners;
 *   lower 2 x 2 tiles: a 4 x 4 quarter frame with outer corners, edges and the repeating centre.
 * WALL blocks are 2 x 2 tiles (A3 and the sides of A4): the same frame, without inner corners.
 */
export const AUTOTILE = { FLOOR: 1, WALL: 2 };

/** Quarter tiles [qx, qy] (in half-tile units, relative to the block) for the TL, TR, BL, BR quarters of a cell. */
export function autotileQuarters(kind, n) {
  const wall = kind === AUTOTILE.WALL;
  const { u, d, l, r } = n;
  const ul = wall || n.ul, ur = wall || n.ur, dl = wall || n.dl, dr = wall || n.dr;
  const q = [
    u && l ? (ul ? [2, 4] : [2, 0]) : u ? [0, 4] : l ? [2, 2] : [0, 2],
    u && r ? (ur ? [1, 4] : [3, 0]) : u ? [3, 4] : r ? [1, 2] : [3, 2],
    d && l ? (dl ? [2, 3] : [2, 1]) : d ? [0, 3] : l ? [2, 5] : [0, 5],
    d && r ? (dr ? [1, 3] : [3, 1]) : d ? [3, 3] : r ? [1, 5] : [3, 5]
  ];
  return wall ? q.map(([x, y]) => [x, y - 2]) : q;
}

export const ISOLATED = { u: false, d: false, l: false, r: false, ul: false, ur: false, dl: false, dr: false };

/* ----------------------------------------------- RPG Maker sheet types */
export const SHEET_TYPES = ["A1", "A2", "A3", "A4", "A5", "B", "C", "D", "E"];

/** Guess the sheet type from names like "forest48_A2.png" or "Outside_B.png". */
export function detectSheetType(path) {
  const file = decodeSafe(String(path).split("/").pop() ?? "").replace(/\.[^.]+$/, "");
  const m = file.match(/(?:^|[_\-\s])(A[1-5]|[B-E])$/i);
  return m ? m[1].toUpperCase() : null;
}

function decodeSafe(v) {
  try { return decodeURIComponent(v); } catch (err) { return v; }
}

/**
 * Autotile block (top-left tile and kind) that contains tile (c, r) on a sheet of the given type,
 * following the RPG Maker layouts. Returns null for sheets without autotile blocks.
 */
export function autotileBlockFor(type, c, r) {
  const c0 = c - (c % 2);
  switch (type) {
    case "A1":
    case "A2": return { c: c0, r: r - (r % 3), kind: AUTOTILE.FLOOR };
    case "A3": return { c: c0, r: r - (r % 2), kind: AUTOTILE.WALL };
    case "A4": {
      const g = Math.floor(r / 5), o = r % 5;      // 3 rows of wall tops, then 2 rows of wall sides
      return o < 3 ? { c: c0, r: g * 5, kind: AUTOTILE.FLOOR } : { c: c0, r: g * 5 + 3, kind: AUTOTILE.WALL };
    }
    default: return null;
  }
}

/** Make sure every sheet type points at an existing layer (A sheets to the lowest, B-E to the second). */
export function normalizeSheetLayers(map) {
  map.sheetLayers ??= {};
  const ids = new Set(map.layers.map(l => l.id));
  for (const type of SHEET_TYPES) {
    if (ids.has(map.sheetLayers[type])) continue;
    const target = type.startsWith("A") ? map.layers[0] : (map.layers[1] ?? map.layers[0]);
    map.sheetLayers[type] = target.id;
  }
}
