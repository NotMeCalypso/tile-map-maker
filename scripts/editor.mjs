import { MODULE_ID, FLAG_KEY, state, t } from "./core.mjs";
import {
  defaultMap, newLayer, cellKey, cellsEqual, tileToCell, cellToTile, buildStamp,
  rotateStamp, flipStamp, patternTile, lineCells, sliceStamp, registerSheet, ISOLATED, AUTOTILE, normalizeSheetLayers
} from "./map-data.mjs";

const TOOLS = ["brush", "rect", "slice", "auto", "fill", "erase", "pick"];

function drawRect(g, x, y, w, h, color, fillAlpha = 0.15) {
  g.clear();
  if (typeof g.rect === "function") { // PixiJS 8 style
    g.rect(x, y, w, h).fill({ color, alpha: fillAlpha });
    g.rect(x, y, w, h).stroke({ width: 2, color, alpha: 0.9 });
  } else { // PixiJS 7 style
    g.lineStyle(2, color, 0.9);
    g.beginFill(color, fillAlpha);
    g.drawRect(x, y, w, h);
    g.endFill();
  }
}

export class MapEditor {
  constructor() {
    this.enabled = false;
    this.tool = "brush";
    this.selection = null;     // tiles picked on a spritesheet
    this.stamp = null;         // selection after rotate/flip
    this.eraserSize = 1;
    this.autoKind = AUTOTILE.FLOOR;
    this.activeLayerId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.changes = null;
    this.drag = null;
    this.hover = null;
    this.ghost = null;
    this.ghostDirty = true;
    this._saveTimer = null;
    this._down = this._onDown.bind(this);
    this._move = this._onMove.bind(this);
    this._up = this._onUp.bind(this);
    this._leave = this._onLeave.bind(this);
    this._key = this._onKey.bind(this);
  }

  get renderer() { return state.renderer; }
  get map() { return state.renderer?.map ?? null; }
  get activeLayer() { return this.map?.layers.find(l => l.id === this.activeLayerId) ?? null; }
  get canUndo() { return this.undoStack.length > 0; }
  get canRedo() { return this.redoStack.length > 0; }

  sync(kind = "all") { state.app?.syncFromEditor?.(kind); }

  /* ----------------------------------------------------------- lifecycle */
  ensureMap() {
    if (!this.renderer) return null;
    if (!this.renderer.map) {
      this.renderer.map = defaultMap();
      this.renderer.rebuild();
    }
    normalizeSheetLayers(this.renderer.map);
    if (!this.activeLayer) this.activeLayerId = this.renderer.map.layers[0]?.id ?? null;
    return this.renderer.map;
  }

  enable() {
    if (this.enabled || !game.user.isGM || !canvas.ready || !state.renderer) return;
    this.ensureMap();
    this._view = canvas.app.canvas ?? canvas.app.view;
    this._view.addEventListener("pointerdown", this._down, true);
    this._view.addEventListener("pointermove", this._move, true);
    this._view.addEventListener("pointerleave", this._leave);
    window.addEventListener("pointerup", this._up, true);
    window.addEventListener("keydown", this._key, true);
    this._buildGhost();
    this.enabled = true;
    this.sync();
  }

  disable() {
    if (!this.enabled) return;
    this._view?.removeEventListener("pointerdown", this._down, true);
    this._view?.removeEventListener("pointermove", this._move, true);
    this._view?.removeEventListener("pointerleave", this._leave);
    window.removeEventListener("pointerup", this._up, true);
    window.removeEventListener("keydown", this._key, true);
    this._destroyGhost();
    this.drag = null;
    this.enabled = false;
    this.flush();
    this.sync();
  }

  /** Called when a different scene was drawn. */
  sceneChanged() {
    const wasEnabled = this.enabled;
    this.enabled = false;           // listeners are bound to the old canvas
    this._destroyGhost();
    this.undoStack = [];
    this.redoStack = [];
    this.drag = null;
    this.activeLayerId = null;
    this.enabled = false;
    if (wasEnabled) this.enable();
    else this.sync();
  }

  /** Called when another client changed the map. */
  reload() {
    state.renderer?.load();
    this.undoStack = [];
    this.redoStack = [];
    if (!this.activeLayer) this.activeLayerId = this.map?.layers[0]?.id ?? null;
    this.sync("layers");
  }

  /* ------------------------------------------------------------ settings */
  setTool(tool) {
    if (!TOOLS.includes(tool)) return;
    this.tool = tool;
    this.ghostDirty = true;
    if (tool === "auto" && this.selection) this._shapeAutoBlock();
    this._updateGhost();
    this.sync(tool === "auto" ? "stamp" : "tool");
  }

  /* ------------------------------------------------------------ autotiles */
  /** Reshape the selection into one autotile block starting at its top-left tile. */
  _shapeAutoBlock() {
    const s = this.selection;
    if (!s) return;
    this.selection = { src: s.src, ts: s.ts, c0: s.c0, r0: s.r0, c1: s.c0 + 1, r1: s.r0 + (this.autoKind === AUTOTILE.FLOOR ? 2 : 1) };
    this.stamp = buildStamp(this.selection);
  }

  setAutoKind(kind) {
    this.autoKind = Number(kind) === AUTOTILE.WALL ? AUTOTILE.WALL : AUTOTILE.FLOOR;
    this._shapeAutoBlock();
    this.ghostDirty = true;
    this._updateGhost();
    this.sync("stamp");
  }

  setAutoBlock(src, ts, c0, r0, kind = null) {
    if (kind) this.autoKind = kind === AUTOTILE.WALL ? AUTOTILE.WALL : AUTOTILE.FLOOR;
    this.selection = { src, ts, c0, r0, c1: c0, r1: r0 };
    this._shapeAutoBlock();
    this.ghostDirty = true;
    this._updateGhost();
    this.sync("stamp");
  }

  _autoBlock() {
    const s = this.selection;
    return s ? { src: s.src, ts: s.ts, c: s.c0, r: s.r0, kind: this.autoKind } : null;
  }

  _autoPaint(layer, c) {
    const b = this._autoBlock();
    if (!b) {
      if (!this.drag?.warned) ui.notifications.info(t("SelectTilesFirst"));
      if (this.drag) this.drag.warned = true;
      return;
    }
    this._set(layer, c.x, c.y, [registerSheet(this.map, b.src, b.ts), b.c, b.r, 0, 0, 0, b.kind]);
  }

  _autoRect(layer, a, b) {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this._autoPaint(layer, { x, y });
  }

  setEraserSize(n) {
    this.eraserSize = Math.min(9, Math.max(1, Number(n) || 1));
    this._updateGhost();
    this.sync("tool");
  }

  setSelection(sel) {
    this.selection = sel;
    this.stamp = sel ? buildStamp(sel) : null;
    this.ghostDirty = true;
    if (this.tool === "erase" || this.tool === "pick") this.tool = "brush";
    this._updateGhost();
    this.sync("stamp");
  }

  rotate(dir) {
    if (!this.stamp) return;
    this.stamp = rotateStamp(this.stamp, dir);
    this.ghostDirty = true;
    this._updateGhost();
    this.sync("stamp");
  }

  flip(axis) {
    if (!this.stamp) return;
    this.stamp = flipStamp(this.stamp, axis);
    this.ghostDirty = true;
    this._updateGhost();
    this.sync("stamp");
  }

  /* -------------------------------------------------------------- layers */
  setActiveLayer(id) { this.activeLayerId = id; this.sync("layers"); }

  addLayer() {
    const map = this.ensureMap();
    if (!map) return;
    const layer = newLayer(`Layer ${map.layers.length + 1}`);
    const at = this.activeLayer ? map.layers.indexOf(this.activeLayer) + 1 : map.layers.length;
    map.layers.splice(at, 0, layer);
    this.activeLayerId = layer.id;
    this.renderer.rebuild();
    this.save();
    this.sync("layers");
  }

  removeLayer(id) {
    const map = this.map;
    if (!map || map.layers.length <= 1) return;
    const i = map.layers.findIndex(l => l.id === id);
    if (i < 0) return;
    map.layers.splice(i, 1);
    if (this.activeLayerId === id) this.activeLayerId = map.layers[Math.max(0, i - 1)].id;
    normalizeSheetLayers(map);
    this.undoStack = [];
    this.redoStack = [];
    this.renderer.rebuild();
    this.save();
    this.sync("layers");
  }

  moveLayer(id, dir) {
    const map = this.map;
    if (!map) return;
    const i = map.layers.findIndex(l => l.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= map.layers.length) return;
    [map.layers[i], map.layers[j]] = [map.layers[j], map.layers[i]];
    this.renderer.applyAllLayerProps();
    this.save();
    this.sync("layers");
  }

  /** Which layer tiles from sheets of this RPG Maker type are drawn on. */
  setSheetLayer(type, layerId) {
    const map = this.map;
    if (!map || !map.layers.some(l => l.id === layerId)) return;
    map.sheetLayers[type] = layerId;
    this.save();
  }

  /** Switch the active layer to the one assigned to this sheet type. */
  assignLayerForType(type) {
    const map = this.map;
    if (!map || !type) return;
    normalizeSheetLayers(map);
    const id = map.sheetLayers[type];
    if (id && id !== this.activeLayerId) this.setActiveLayer(id);
  }

  setLayerProp(id, prop, value) {
    const layer = this.map?.layers.find(l => l.id === id);
    if (!layer) return;
    layer[prop] = value;
    this.renderer.applyLayerProps(layer);
    this.save();
  }

  /* --------------------------------------------------------------- input */
  _canvasPoint(ev) {
    const p = { x: ev.clientX, y: ev.clientY };
    if (typeof canvas.canvasCoordinates === "function") return canvas.canvasCoordinates(p);
    const r = this._view.getBoundingClientRect();
    return canvas.stage.worldTransform.applyInverse(new PIXI.Point(p.x - r.left, p.y - r.top));
  }

  cellAt(ev) {
    const pt = this._canvasPoint(ev);
    const o = this.renderer.origin, s = this.renderer.size;
    return { x: Math.floor((pt.x - o.x) / s), y: Math.floor((pt.y - o.y) / s) };
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.renderer.cols && y < this.renderer.rows;
  }

  _onDown(ev) {
    if (ev.button !== 0 || !this.enabled) return;
    const layer = this.activeLayer;
    if (!layer) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const cell = this.cellAt(ev);
    this.changes = new Map();
    this.drag = { tool: this.tool, start: cell, last: cell, erase: ev.shiftKey, rect: ev.shiftKey };
    switch (this.tool) {
      case "brush": this._paint(layer, cell); break;
      case "erase": this._erase(layer, cell); break;
      case "fill": this._fill(layer, cell); this._finish(); break;
      case "pick": this._pick(cell); this._finish(); break;
      case "rect":
      case "slice": this._updateGhost(); break;
      case "auto": if (ev.shiftKey) this._updateGhost(); else this._autoPaint(layer, cell); break;
    }
  }

  _onMove(ev) {
    if (!this.enabled) return;
    const cell = this.cellAt(ev);
    this.hover = cell;
    const d = this.drag;
    if (d) {
      if (!(ev.buttons & 1)) { this._finish(); return; }
      ev.preventDefault();
      const layer = this.activeLayer;
      if (layer && (cell.x !== d.last.x || cell.y !== d.last.y)) {
        if (d.tool === "brush" || d.tool === "erase" || (d.tool === "auto" && !d.rect)) {
          for (const c of lineCells(d.last, cell).slice(1)) {
            if (d.tool === "erase") this._erase(layer, c);
            else if (d.tool === "auto") this._autoPaint(layer, c);
            else this._paint(layer, c);
          }
        }
        d.last = cell;
      }
    }
    this._updateGhost();
  }

  _onUp(ev) {
    if (!this.drag || ev.button !== 0) return;
    const d = this.drag;
    if (d.tool === "rect") {
      const layer = this.activeLayer;
      if (layer) this._rect(layer, d.start, this.cellAt(ev), d.erase || ev.shiftKey);
    } else if (d.tool === "auto" && d.rect) {
      const layer = this.activeLayer;
      if (layer) this._autoRect(layer, d.start, this.cellAt(ev));
    } else if (d.tool === "slice") {
      const layer = this.activeLayer;
      if (layer) this._slice(layer, d.start, this.cellAt(ev), d.erase || ev.shiftKey);
    }
    this._finish();
  }

  _onLeave() {
    this.hover = null;
    this._updateGhost();
  }

  _onKey(ev) {
    if (!this.enabled) return;
    if (ev.target?.closest?.("input, textarea, select, [contenteditable]:not([contenteditable='false'])")) return;
    const k = ev.key.toLowerCase();
    const mod = ev.ctrlKey || ev.metaKey;
    let handled = true;
    if (mod && k === "z") ev.shiftKey ? this.redo() : this.undo();
    else if (mod && k === "y") this.redo();
    else if (mod || ev.altKey) handled = false;
    else switch (k) {
      case "r": this.rotate(ev.shiftKey ? -1 : 1); break;
      case "h": this.flip("h"); break;
      case "v": this.flip("v"); break;
      case "b": this.setTool("brush"); break;
      case "u": this.setTool("rect"); break;
      case "s": this.setTool("slice"); break;
      case "a": this.setTool("auto"); break;
      case "g": this.setTool("fill"); break;
      case "e": this.setTool("erase"); break;
      case "i": this.setTool("pick"); break;
      default: handled = false;
    }
    if (handled) {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
    }
  }

  /* -------------------------------------------------------------- editing */
  _needStamp() {
    if (this.stamp) return true;
    if (!this.drag?.warned) ui.notifications.info(t("SelectTilesFirst"));
    if (this.drag) this.drag.warned = true;
    return false;
  }

  _set(layer, x, y, cell) {
    if (!this.inBounds(x, y)) return;
    const key = cellKey(x, y);
    const before = layer.cells[key] ?? null;
    if (cellsEqual(before, cell)) return;
    const ck = `${layer.id}|${key}`;
    const rec = this.changes.get(ck);
    if (rec) rec.after = cell;
    else this.changes.set(ck, { layerId: layer.id, key, before, after: cell });
    if (cell) layer.cells[key] = cell; else delete layer.cells[key];
    this.renderer.setCell(layer.id, key, cell);
  }

  _paint(layer, c) {
    if (!this._needStamp()) return;
    for (const tile of this.stamp.tiles) {
      this._set(layer, c.x + tile.dx, c.y + tile.dy, tileToCell(this.map, tile));
    }
  }

  _erase(layer, c) {
    const n = this.eraserSize, off = Math.floor((n - 1) / 2);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) this._set(layer, c.x - off + x, c.y - off + y, null);
  }

  _rect(layer, a, b, erase) {
    if (!erase && !this._needStamp()) return;
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (erase) { this._set(layer, x, y, null); continue; }
        const tile = patternTile(this.stamp, x0, y0, x, y);
        if (tile) this._set(layer, x, y, tileToCell(this.map, tile));
      }
    }
  }

  /** Smart rectangle: corners, edges and middle of the stamp are placed to fit the dragged area. */
  _slice(layer, a, b, erase) {
    if (erase) return this._rect(layer, a, b, true);
    if (!this._needStamp()) return;
    if (a.x === b.x && a.y === b.y) return this._paint(layer, a); // a click places it at natural size
    const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
    const W = Math.abs(a.x - b.x) + 1, H = Math.abs(a.y - b.y) + 1;
    for (const tile of sliceStamp(this.stamp, W, H)) {
      this._set(layer, x0 + tile.dx, y0 + tile.dy, tileToCell(this.map, tile));
    }
  }

  _fill(layer, start) {
    if (!this._needStamp() || !this.inBounds(start.x, start.y)) return;
    const target = layer.cells[cellKey(start.x, start.y)] ?? null;
    const seen = new Set([cellKey(start.x, start.y)]);
    const queue = [start];
    let guard = 0;
    while (queue.length && guard++ < 40000) {
      const { x, y } = queue.pop();
      if (!cellsEqual(layer.cells[cellKey(x, y)] ?? null, target)) continue;
      const tile = patternTile(this.stamp, start.x, start.y, x, y);
      if (tile) this._set(layer, x, y, tileToCell(this.map, tile));
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const k = cellKey(nx, ny);
        if (seen.has(k) || !this.inBounds(nx, ny)) continue;
        seen.add(k);
        queue.push({ x: nx, y: ny });
      }
    }
  }

  _pick(c) {
    const layers = [this.activeLayer, ...[...this.map.layers].reverse()].filter(Boolean);
    for (const layer of layers) {
      const cell = layer.cells[cellKey(c.x, c.y)];
      const sheet = cell?.[6] ? this.map.sheets[cell[0]] : null;
      if (sheet) { // an autotile: pick its whole block
        this.autoKind = cell[6];
        this.selection = { src: sheet.src, ts: sheet.ts, c0: cell[1], r0: cell[2], c1: cell[1] + 1, r1: cell[2] + (cell[6] === AUTOTILE.FLOOR ? 2 : 1) };
        this.stamp = buildStamp(this.selection);
        this.tool = "auto";
        this.ghostDirty = true;
        this.sync("stamp");
        return;
      }
      const tile = cell ? cellToTile(this.map, cell) : null;
      if (!tile) continue;
      this.selection = { src: tile.src, ts: tile.ts, c0: tile.c, r0: tile.r, c1: tile.c, r1: tile.r };
      this.stamp = { tiles: [{ ...tile, dx: 0, dy: 0 }], w: 1, h: 1 };
      this.tool = "brush";
      this.ghostDirty = true;
      this.sync("stamp");
      return;
    }
  }

  _finish() {
    const d = this.drag;
    this.drag = null;
    if (this.changes?.size) {
      this.undoStack.push([...this.changes.values()]);
      if (this.undoStack.length > 100) this.undoStack.shift();
      this.redoStack = [];
      this.save();
    }
    this.changes = null;
    if (d) { this._updateGhost(); this.sync("history"); }
  }

  _applyChanges(list, useBefore) {
    for (const c of list) {
      const layer = this.map.layers.find(l => l.id === c.layerId);
      if (!layer) continue;
      const cell = useBefore ? c.before : c.after;
      if (cell) layer.cells[c.key] = cell; else delete layer.cells[c.key];
      this.renderer.setCell(c.layerId, c.key, cell);
    }
    this.save();
    this.sync("history");
  }

  undo() {
    const rec = this.undoStack.pop();
    if (!rec) return;
    this.redoStack.push(rec);
    this._applyChanges(rec, true);
  }

  redo() {
    const rec = this.redoStack.pop();
    if (!rec) return;
    this.undoStack.push(rec);
    this._applyChanges(rec, false);
  }

  /* --------------------------------------------------------------- saving */
  save() {
    const scene = canvas.scene, map = this.map;
    if (!scene || !map) return;
    this._pending = { scene, map };
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush(), 400);
  }

  async flush() {
    clearTimeout(this._saveTimer);
    const p = this._pending;
    this._pending = null;
    if (!p) return;
    try {
      await p.scene.update({ [`flags.${MODULE_ID}.${FLAG_KEY}`]: JSON.stringify(p.map) });
    } catch (err) {
      console.error(`${MODULE_ID} | Saving the map failed`, err);
      ui.notifications.error(t("SaveFailed"));
    }
  }

  /* ---------------------------------------------------------------- ghost */
  _buildGhost() {
    this._destroyGhost();
    const g = new PIXI.Container();
    g.eventMode = "none";
    this.ghostTiles = new PIXI.Container();
    this.ghostTiles.alpha = 0.65;
    this.ghostBox = new PIXI.Graphics();
    g.addChild(this.ghostTiles, this.ghostBox);
    canvas.interface.addChild(g);
    this.ghost = g;
    this.ghostDirty = true;
  }

  _destroyGhost() {
    if (this.ghost) {
      try {
        this.ghost.parent?.removeChild(this.ghost);
        if (!this.ghost.destroyed) this.ghost.destroy({ children: true });
      } catch (err) { /* already torn down with the canvas */ }
    }
    this.ghost = this.ghostTiles = this.ghostBox = null;
  }

  _updateGhost() {
    if (!this.ghost || !this.enabled) return;
    const h = this.hover, r = this.renderer;
    this.ghostBox.clear();
    this.ghostTiles.visible = false;
    if (!h || !r) return;
    const o = r.origin, s = r.size;
    const wx = x => o.x + x * s, wy = y => o.y + y * s;

    if (this.drag?.tool === "rect" || (this.drag?.tool === "auto" && this.drag.rect)) {
      const a = this.drag.start;
      const x0 = Math.min(a.x, h.x), x1 = Math.max(a.x, h.x), y0 = Math.min(a.y, h.y), y1 = Math.max(a.y, h.y);
      drawRect(this.ghostBox, wx(x0), wy(y0), (x1 - x0 + 1) * s, (y1 - y0 + 1) * s, this.drag.tool === "auto" ? 0x50ff90 : this.drag.erase ? 0xff5050 : 0x50c8ff);
      return;
    }
    if (this.drag?.tool === "slice" && !this.drag.erase && this.stamp) {
      const a = this.drag.start;
      const x0 = Math.min(a.x, h.x), y0 = Math.min(a.y, h.y);
      const W = Math.abs(a.x - h.x) + 1, H = Math.abs(a.y - h.y) + 1;
      if (W > 1 || H > 1) {
        const sig = `s${W}x${H}`;
        if (this.ghostDirty || this._ghostSig !== sig) {
          this.ghostTiles.removeChildren().forEach(c => c.destroy());
          for (const tile of sliceStamp(this.stamp, W, H)) this.ghostTiles.addChild(r.makeTileSprite(tile, tile.dx * s, tile.dy * s));
          this._ghostSig = sig;
          this.ghostDirty = false;
        }
        this.ghostTiles.visible = true;
        this.ghostTiles.position.set(wx(x0), wy(y0));
        drawRect(this.ghostBox, wx(x0), wy(y0), W * s, H * s, 0x50ff90, 0.05);
        return;
      }
    }
    if (this.tool === "erase") {
      const n = this.eraserSize, off = Math.floor((n - 1) / 2);
      drawRect(this.ghostBox, wx(h.x - off), wy(h.y - off), n * s, n * s, 0xff5050);
      return;
    }
    if (this.tool === "pick") {
      drawRect(this.ghostBox, wx(h.x), wy(h.y), s, s, 0xffd23c);
      return;
    }
    if (this.tool === "auto") {
      const b = this._autoBlock();
      if (b) {
        const sig = `a|${b.src}|${b.c}|${b.r}|${b.kind}`;
        if (this.ghostDirty || this._ghostSig !== sig) {
          this.ghostTiles.removeChildren().forEach(c => c.destroy({ children: true }));
          this.ghostTiles.addChild(r.makeAutoSprite(b, ISOLATED, 0, 0));
          this._ghostSig = sig;
          this.ghostDirty = false;
        }
        this.ghostTiles.visible = true;
        this.ghostTiles.position.set(wx(h.x), wy(h.y));
      }
      drawRect(this.ghostBox, wx(h.x), wy(h.y), s, s, 0x50ff90, 0.05);
      return;
    }
    if (!this.stamp) {
      drawRect(this.ghostBox, wx(h.x), wy(h.y), s, s, 0xffffff, 0.08);
      return;
    }
    if (this.ghostDirty || this._ghostSig !== "n") {
      this.ghostTiles.removeChildren().forEach(c => c.destroy({ children: true }));
      for (const tile of this.stamp.tiles) this.ghostTiles.addChild(r.makeTileSprite(tile, tile.dx * s, tile.dy * s));
      this._ghostSig = "n";
      this.ghostDirty = false;
    }
    this.ghostTiles.visible = true;
    this.ghostTiles.position.set(wx(h.x), wy(h.y));
    drawRect(this.ghostBox, wx(h.x), wy(h.y), this.stamp.w * s, this.stamp.h * s, 0x50c8ff, 0.03);
  }
}
