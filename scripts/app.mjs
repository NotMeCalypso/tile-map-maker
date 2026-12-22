import { MODULE_ID, state, t } from "./core.mjs";
import { loadImage, scanFolder, getFilePicker } from "./textures.mjs";
import { SHEET_TYPES, detectSheetType, autotileBlockFor, normalizeSheetLayers } from "./map-data.mjs";
import { buildImages, downloadCanvas, uploadCanvas, defaultCellSize } from "./export.mjs";

const { ApplicationV2 } = foundry.applications.api;

/** Tiny DOM builder. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const icon = cls => h("i", { class: cls });

const TOOL_DEFS = [
  { id: "brush", icon: "fa-solid fa-paintbrush", key: "B" },
  { id: "rect", icon: "fa-regular fa-square", key: "U" },
  { id: "slice", icon: "fa-solid fa-table-cells-large", key: "S" },
  { id: "auto", icon: "fa-solid fa-wand-magic-sparkles", key: "A" },
  { id: "fill", icon: "fa-solid fa-fill-drip", key: "G" },
  { id: "erase", icon: "fa-solid fa-eraser", key: "E" },
  { id: "pick", icon: "fa-solid fa-eye-dropper", key: "I" }
];

/** All the UI of the module. The controls live in the right sidebar, the spritesheet in a floating window. */
export class TileMapMakerUI {
  #ready = false;
  controlsRoot = null;
  sheetRoot = null;
  _cellEdited = false;
  $ = {};
  sheets = [];          // discovered spritesheets
  sheet = null;         // currently shown sheet entry
  sheetImg = null;
  zoom = 2;
  filter = "";
  dragSel = null;

  get editor() { return state.editor; }
  get folders() { return game.settings.get(MODULE_ID, "folders") ?? []; }
  /** Per-spritesheet tile size overrides, src -> px. Kept in memory and mirrored to a world setting. */
  get sizeMap() {
    this._sizes ??= new Map((game.settings.get(MODULE_ID, "sheetSizes") ?? [])
      .filter(e => e?.src && Number(e.size) > 0).map(e => [e.src, Number(e.size)]));
    return this._sizes;
  }

  /** Per-spritesheet RPG Maker type overrides, src -> "A2" etc. ("" = none). */
  get typeMap() {
    this._types ??= new Map((game.settings.get(MODULE_ID, "sheetTypes") ?? [])
      .filter(e => e?.src && typeof e.type === "string").map(e => [e.src, e.type]));
    return this._types;
  }

  get autoLayer() { return game.settings.get(MODULE_ID, "autoLayer"); }

  sheetType(sheet) {
    if (!sheet) return "";
    return this.typeMap.has(sheet.src) ? this.typeMap.get(sheet.src) : (detectSheetType(sheet.src) ?? "");
  }

  tileSizeFor(sheet) {
    if (!sheet) return 32;
    const o = this.sizeMap.get(sheet.src);
    if (o) return o;
    return this.folders.find(f => f.id === sheet.folderId)?.tileSize ?? 32;
  }

  get ready() { return this.#ready; }

  /** Build the interface once; the two roots are then attached wherever they are shown. */
  ensureBuilt() {
    if (this.#ready) return;
    this._sizes = null;
    this._types = null;
    this.#build();
    this.#ready = true;
    this.syncFromEditor("all");
    this.rescanAll();
  }

  /* ------------------------------------------------------------ building */
  #build() {
    const $ = this.$;

    $.toolButtons = TOOL_DEFS.map(d => h("button", {
      type: "button", class: "tmm-tool", title: `${t("Tool." + d.id)} (${d.key})`,
      onClick: () => this.editor.setTool(d.id)
    }, icon(d.icon)));

    $.eraser = h("select", { title: t("EraserSize"), onChange: ev => this.editor.setEraserSize(ev.target.value) },
      [1, 2, 3, 4, 5, 7, 9].map(n => h("option", { value: n }, `${n}×${n}`)));

    $.autoKind = h("select", { title: t("AutoKind"), onChange: ev => this.editor.setAutoKind(ev.target.value) },
      h("option", { value: 1 }, t("AutoFloor")), h("option", { value: 2 }, t("AutoWall")));

    $.undo = h("button", { type: "button", title: `${t("Undo")} (Ctrl+Z)`, onClick: () => this.editor.undo() }, icon("fa-solid fa-rotate-left"));
    $.redo = h("button", { type: "button", title: `${t("Redo")} (Ctrl+Y)`, onClick: () => this.editor.redo() }, icon("fa-solid fa-rotate-right"));

    $.stampCanvas = h("canvas", { class: "tmm-stamp", width: 64, height: 64 });
    const xform = [
      ["fa-solid fa-rotate-left", t("RotateCCW") + " (Shift+R)", () => this.editor.rotate(-1)],
      ["fa-solid fa-rotate-right", t("RotateCW") + " (R)", () => this.editor.rotate(1)],
      ["fa-solid fa-left-right", t("FlipH") + " (H)", () => this.editor.flip("h")],
      ["fa-solid fa-up-down", t("FlipV") + " (V)", () => this.editor.flip("v")]
    ].map(([ic, title, fn]) => h("button", { type: "button", title, onClick: fn }, icon(ic)));

    $.drawToggle = h("input", { type: "checkbox", checked: true, onChange: ev => ev.target.checked ? this.editor.enable() : this.editor.disable() });

    $.layerList = h("ul", { class: "tmm-layers" });
    $.folderList = h("ul", { class: "tmm-folders" });
    $.sheetList = h("ul", { class: "tmm-sheets" });
    $.filter = h("input", {
      type: "search", placeholder: t("FilterSheets"),
      onInput: ev => { this.filter = ev.target.value.toLowerCase(); this.refreshSheets(); }
    });

    $.sheetName = h("span", { class: "tmm-sheet-name" }, t("NoSheet"));
    $.tileSize = h("input", { type: "number", min: 4, max: 512, step: 1, value: 32, title: t("TileSize"), onChange: ev => this.#setSheetTileSize(Number(ev.target.value)) });
    $.zoom = h("select", { title: t("Zoom"), onChange: ev => { this.zoom = Number(ev.target.value); this.drawPalette(); } },
      [1, 2, 3, 4, 6, 8].map(z => h("option", { value: z, selected: z === this.zoom }, `${z}×`)));
    $.sheetType = h("select", { title: t("SheetType"), onChange: ev => this.#setSheetType(ev.target.value) },
      h("option", { value: "" }, t("SheetTypeNone")), SHEET_TYPES.map(x => h("option", { value: x }, x)));
    $.autoLayer = h("input", { type: "checkbox", checked: this.autoLayer, onChange: ev => game.settings.set(MODULE_ID, "autoLayer", ev.target.checked) });
    $.typeLayers = h("div", { class: "tmm-typegrid" });
    $.palette = h("canvas", { class: "tmm-palette" });
    this.#bindPalette($.palette);

    $.status = h("div", { class: "tmm-status" });

    $.exportMode = h("select", { title: t("ExportLayers") },
      h("option", { value: "merged" }, t("ExportMerged")),
      h("option", { value: "active" }, t("ExportActive")),
      h("option", { value: "each" }, t("ExportEach")));
    $.exportCell = h("input", { type: "number", min: 1, max: 512, step: 1, value: 48, title: t("ExportCell"), onInput: () => { this._cellEdited = true; } });
    $.exportCrop = h("input", { type: "checkbox" });
    $.rescan = h("button", { type: "button", title: t("Rescan"), onClick: () => this.rescanAll() }, icon("fa-solid fa-arrows-rotate"));

    this.controlsRoot = h("div", { class: "tmm-root tmm-controls" },
      h("div", { class: "tmm-bar" },
        h("div", { class: "tmm-group" }, $.toolButtons),
        h("div", { class: "tmm-group" }, $.eraser, $.autoKind),
        h("div", { class: "tmm-group" }, $.undo, $.redo)),
      h("div", { class: "tmm-bar" },
        $.stampCanvas,
        h("div", { class: "tmm-group" }, xform),
        h("label", { class: "tmm-check", title: t("DrawingHint") }, $.drawToggle, t("Drawing"))),
      $.status,
      h("details", { open: true, class: "tmm-section" },
        h("summary", {}, t("Layers")),
        $.layerList,
        h("button", { type: "button", class: "tmm-wide", onClick: () => this.editor.addLayer() }, icon("fa-solid fa-plus"), " ", t("AddLayer"))),
      h("details", { class: "tmm-section" },
        h("summary", {}, t("TypeLayers")),
        h("label", { class: "tmm-check tmm-left" }, $.autoLayer, t("AutoLayer")),
        $.typeLayers),
      h("details", { class: "tmm-section" },
        h("summary", {}, t("Folders")),
        $.folderList,
        h("button", { type: "button", class: "tmm-wide", onClick: () => this.#addFolder() }, icon("fa-solid fa-folder-plus"), " ", t("AddFolder"))),
      h("details", {
        class: "tmm-section",
        onToggle: ev => { if (ev.target.open && !this._cellEdited) $.exportCell.value = defaultCellSize(); }
      },
        h("summary", {}, t("Export")),
        h("div", { class: "tmm-export" },
          $.exportMode,
          h("label", {}, t("ExportCell"), " ", $.exportCell),
          h("label", { class: "tmm-check tmm-left" }, $.exportCrop, t("ExportCrop")),
          h("div", { class: "tmm-group" },
            h("button", { type: "button", onClick: () => this.exportImages(false) }, icon("fa-solid fa-download"), " ", t("ExportDownload")),
            h("button", { type: "button", onClick: () => this.exportImages(true) }, icon("fa-solid fa-floppy-disk"), " ", t("ExportSave"))))));

    this.sheetRoot = h("div", { class: "tmm-root tmm-sheetwin" },
      h("div", { class: "tmm-col tmm-col-list" },
        h("div", { class: "tmm-subhead" }, $.filter, $.rescan),
        $.sheetList),
      h("div", { class: "tmm-col tmm-col-sheet" },
        h("div", { class: "tmm-subhead" }, $.sheetName,
          h("label", {}, t("SheetTypeShort"), " ", $.sheetType),
          h("label", {}, t("TileSizeShort"), " ", $.tileSize), $.zoom),
        h("div", { class: "tmm-palette-scroll" }, $.palette)));
  }

  /* ---------------------------------------------------------- state sync */
  syncFromEditor(kind = "all") {
    if (!this.#ready) return;
    const ed = this.editor, $ = this.$;
    $.toolButtons.forEach((b, i) => b.classList.toggle("active", TOOL_DEFS[i].id === ed.tool));
    $.eraser.value = String(ed.eraserSize);
    $.eraser.style.display = ed.tool === "erase" ? "" : "none";
    $.autoKind.style.display = ed.tool === "auto" ? "" : "none";
    $.autoKind.value = String(ed.autoKind);
    $.undo.disabled = !ed.canUndo;
    $.redo.disabled = !ed.canRedo;
    $.drawToggle.checked = ed.enabled;
    if (kind === "all" || kind === "layers") this.refreshLayers();
    if (kind === "all" || kind === "stamp") { this.drawStamp(); this.drawPalette(); }
    $.status.textContent = ed.tool === "auto" ? t("AutoHint")
      : !ed.stamp ? t("SelectTilesFirst")
      : ed.tool === "slice" ? t("SliceHint", { w: ed.stamp.w, h: ed.stamp.h })
      : t("StampInfo", { w: ed.stamp.w, h: ed.stamp.h });
  }

  refreshLayers() {
    const ed = this.editor, map = ed.map, list = this.$.layerList;
    list.replaceChildren();
    if (!map) return;
    // Topmost layer is listed first.
    [...map.layers].reverse().forEach(layer => {
      const row = h("li", { class: "tmm-layer" + (layer.id === ed.activeLayerId ? " active" : "") },
        h("div", { class: "tmm-layer-main" },
          h("input", { type: "radio", name: "tmm-active", checked: layer.id === ed.activeLayerId, title: t("ActiveLayer"), onChange: () => ed.setActiveLayer(layer.id) }),
          h("button", { type: "button", class: layer.visible ? "" : "off", title: t("Visible"), onClick: () => { ed.setLayerProp(layer.id, "visible", !layer.visible); this.refreshLayers(); } },
            icon(layer.visible ? "fa-solid fa-eye" : "fa-solid fa-eye-slash")),
          h("input", { type: "text", class: "tmm-layer-name", value: layer.name, onChange: ev => ed.setLayerProp(layer.id, "name", ev.target.value || layer.name) }),
          h("button", { type: "button", title: t("DeleteLayer"), disabled: map.layers.length <= 1, onClick: () => this.#deleteLayer(layer) }, icon("fa-solid fa-trash"))),
        h("div", { class: "tmm-layer-extra" },
          h("input", { type: "range", min: 0, max: 1, step: 0.05, value: layer.opacity, title: t("Opacity"), onInput: ev => ed.setLayerProp(layer.id, "opacity", Number(ev.target.value)) }),
          h("button", { type: "button", class: layer.above ? "on" : "", title: t("AboveTokens"), onClick: () => { ed.setLayerProp(layer.id, "above", !layer.above); this.refreshLayers(); } }, icon("fa-solid fa-arrow-up-from-bracket")),
          h("button", { type: "button", title: t("MoveUp"), onClick: () => ed.moveLayer(layer.id, 1) }, icon("fa-solid fa-chevron-up")),
          h("button", { type: "button", title: t("MoveDown"), onClick: () => ed.moveLayer(layer.id, -1) }, icon("fa-solid fa-chevron-down"))));
      list.append(row);
    });
    this.refreshTypeLayers();
  }

  refreshTypeLayers() {
    const ed = this.editor, map = ed.map, box = this.$.typeLayers;
    box.replaceChildren();
    if (!map) return;
    normalizeSheetLayers(map);
    for (const type of SHEET_TYPES) {
      const sel = h("select", { onChange: ev => ed.setSheetLayer(type, ev.target.value) },
        [...map.layers].reverse().map(l => h("option", { value: l.id, selected: map.sheetLayers[type] === l.id }, l.name)));
      box.append(h("span", { class: "tmm-type-label" }, `${type} · ${t("Type." + type)}`), sel);
    }
  }

  async #deleteLayer(layer) {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: t("DeleteLayer") },
      content: `<p>${t("DeleteLayerConfirm", { name: foundry.utils.escapeHTML(layer.name) })}</p>`
    });
    if (ok) this.editor.removeLayer(layer.id);
  }

  /* ------------------------------------------------------------- folders */
  async #addFolder() {
    const FP = getFilePicker();
    const picker = new FP({
      type: "folder",
      current: this.folders.at(-1)?.path ?? "",
      callback: async (path, fp) => {
        const source = fp?.activeSource ?? "data";
        const bucket = source === "s3" ? (fp?.sources?.s3?.bucket ?? null) : null;
        const folders = foundry.utils.deepClone(this.folders);
        if (folders.some(f => f.path === path && f.source === source)) return;
        folders.push({ id: foundry.utils.randomID(6), source, bucket, path, tileSize: 32 });
        await game.settings.set(MODULE_ID, "folders", folders);
        this.refreshFolders();
        this.rescanAll();
      }
    });
    picker.render(true);
  }

  refreshFolders() {
    const list = this.$.folderList;
    list.replaceChildren();
    if (!this.folders.length) list.append(h("li", { class: "tmm-hint" }, t("NoFolders")));
    for (const f of this.folders) {
      list.append(h("li", { class: "tmm-folder" },
        h("span", { class: "tmm-folder-path", title: f.path }, f.path || "/"),
        h("label", { title: t("FolderTileSize") }, h("input", {
          type: "number", min: 4, max: 512, value: f.tileSize ?? 32,
          onChange: async ev => {
            const folders = foundry.utils.deepClone(this.folders);
            const e = folders.find(x => x.id === f.id);
            if (e) e.tileSize = Math.max(4, Number(ev.target.value) || 32);
            await game.settings.set(MODULE_ID, "folders", folders);
            this.#applySheetSize();
          }
        }), "px"),
        h("button", { type: "button", title: t("Rescan"), onClick: () => this.rescanAll() }, icon("fa-solid fa-arrows-rotate")),
        h("button", { type: "button", title: t("RemoveFolder"), onClick: async () => {
          await game.settings.set(MODULE_ID, "folders", this.folders.filter(x => x.id !== f.id));
          this.refreshFolders();
          this.rescanAll();
        } }, icon("fa-solid fa-xmark"))));
    }
  }

  async rescanAll() {
    this.refreshFolders();
    this.$.status.textContent = t("Scanning");
    const all = [];
    for (const f of this.folders) all.push(...await scanFolder(f));
    this.sheets = all;
    if (this.sheet && !all.some(s => s.src === this.sheet.src)) this.sheet = null;
    this.refreshSheets();
    this.syncFromEditor("stamp");
  }

  refreshSheets() {
    const list = this.$.sheetList;
    list.replaceChildren();
    const shown = this.sheets.filter(s => !this.filter || s.rel.toLowerCase().includes(this.filter));
    if (!shown.length) list.append(h("li", { class: "tmm-hint" }, this.sheets.length ? t("NoMatches") : t("NoSheets")));
    let lastDir = null;
    for (const s of shown) {
      if (s.dir !== lastDir) {
        lastDir = s.dir;
        list.append(h("li", { class: "tmm-dir" }, icon("fa-regular fa-folder-open"), " ", s.dir || "/"));
      }
      const name = s.rel.slice(s.rel.lastIndexOf("/") + 1);
      list.append(h("li", { class: "tmm-sheet" + (this.sheet?.src === s.src ? " active" : ""), title: s.rel, onClick: () => this.openSheet(s) },
        h("span", { class: "tmm-sheet-file" }, name),
        this.sheetType(s) ? h("span", { class: "tmm-badge" }, this.sheetType(s)) : null));
    }
  }

  /* ------------------------------------------------------------- palette */
  async openSheet(sheet) {
    this.sheet = sheet;
    this.sheetImg = null;
    this.$.sheetName.textContent = sheet.rel;
    this.$.tileSize.value = this.tileSizeFor(sheet);
    this.$.sheetType.value = this.sheetType(sheet);
    this.refreshSheets();
    try {
      this.sheetImg = await loadImage(sheet.src);
    } catch (err) {
      ui.notifications.warn(t("LoadFailed", { name: sheet.rel }));
    }
    this.drawPalette();
  }

  async #setSheetTileSize(v) {
    if (!this.sheet) return;
    if (!Number.isFinite(v) || v <= 0) { this.$.tileSize.value = this.tileSizeFor(this.sheet); return; }
    v = Math.min(512, Math.max(4, Math.round(v)));
    this.sizeMap.set(this.sheet.src, v);
    this.#applySheetSize();
    try {
      await game.settings.set(MODULE_ID, "sheetSizes", [...this.sizeMap].map(([src, size]) => ({ src, size })));
    } catch (err) {
      console.error(`${MODULE_ID} | Could not save tile size`, err);
    }
  }

  async #setSheetType(type) {
    if (!this.sheet) return;
    this.typeMap.set(this.sheet.src, type);
    this.refreshSheets();
    try {
      await game.settings.set(MODULE_ID, "sheetTypes", [...this.typeMap].map(([src, type]) => ({ src, type })));
    } catch (err) {
      console.error(`${MODULE_ID} | Could not save sheet type`, err);
    }
  }

  #applySheetSize() {
    if (!this.sheet) return;
    this.$.tileSize.value = this.tileSizeFor(this.sheet);
    const sel = this.editor.selection;
    if (sel?.src === this.sheet.src && sel.ts !== this.tileSizeFor(this.sheet)) this.editor.setSelection(null);
    this.drawPalette();
  }

  #bindPalette(canvasEl) {
    const cellAt = ev => {
      const r = canvasEl.getBoundingClientRect();
      const ts = this.tileSizeFor(this.sheet) * this.zoom;
      const x = (ev.clientX - r.left) * (canvasEl.width / r.width);
      const y = (ev.clientY - r.top) * (canvasEl.height / r.height);
      const cols = Math.max(1, Math.floor(this.sheetImg.width / this.tileSizeFor(this.sheet)));
      const rows = Math.max(1, Math.floor(this.sheetImg.height / this.tileSizeFor(this.sheet)));
      return { c: Math.min(cols - 1, Math.max(0, Math.floor(x / ts))), r: Math.min(rows - 1, Math.max(0, Math.floor(y / ts))) };
    };
    canvasEl.addEventListener("pointerdown", ev => {
      if (ev.button !== 0 || !this.sheetImg) return;
      canvasEl.setPointerCapture(ev.pointerId);
      const p = cellAt(ev);
      this.dragSel = { a: p, b: p };
      this.drawPalette();
    });
    canvasEl.addEventListener("pointermove", ev => {
      if (!this.dragSel) return;
      this.dragSel.b = cellAt(ev);
      this.drawPalette();
    });
    const end = ev => {
      if (!this.dragSel) return;
      const { a, b } = this.dragSel;
      this.dragSel = null;
      const src = this.sheet.src, ts = this.tileSizeFor(this.sheet), type = this.sheetType(this.sheet);
      const c0 = Math.min(a.c, b.c), r0 = Math.min(a.r, b.r);
      if (this.editor.tool === "auto") {
        // Sheets with an RPG Maker type snap to their autotile blocks; others start at the clicked tile.
        const blk = autotileBlockFor(type, c0, r0);
        if (blk) this.editor.setAutoBlock(src, ts, blk.c, blk.r, blk.kind);
        else this.editor.setAutoBlock(src, ts, c0, r0);
      } else {
        this.editor.setSelection({ src, ts, c0, c1: Math.max(a.c, b.c), r0, r1: Math.max(a.r, b.r) });
      }
      if (type && this.autoLayer) this.editor.assignLayerForType(type);
    };
    canvasEl.addEventListener("pointerup", end);
    canvasEl.addEventListener("pointercancel", () => { this.dragSel = null; this.drawPalette(); });
  }

  drawPalette() {
    const c = this.$.palette, img = this.sheetImg;
    if (!this.#ready) return;
    if (!img) { c.width = c.height = 0; return; }
    const z = this.zoom, ts = this.tileSizeFor(this.sheet), cell = ts * z;
    c.width = img.width * z;
    c.height = img.height * z;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    ctx.strokeStyle = "rgba(255,255,255,0.28)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = cell; x < c.width; x += cell) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, c.height); }
    for (let y = cell; y < c.height; y += cell) { ctx.moveTo(0, y + 0.5); ctx.lineTo(c.width, y + 0.5); }
    ctx.stroke();

    let sel = null;
    if (this.dragSel) {
      const { a, b } = this.dragSel;
      sel = { c0: Math.min(a.c, b.c), c1: Math.max(a.c, b.c), r0: Math.min(a.r, b.r), r1: Math.max(a.r, b.r) };
    } else if (this.editor.selection?.src === this.sheet.src && this.editor.selection.ts === ts) {
      sel = this.editor.selection;
    }
    if (sel) {
      const x = sel.c0 * cell, y = sel.r0 * cell, w = (sel.c1 - sel.c0 + 1) * cell, hh = (sel.r1 - sel.r0 + 1) * cell;
      ctx.fillStyle = "rgba(80,200,255,0.25)";
      ctx.fillRect(x, y, w, hh);
      ctx.strokeStyle = "#50c8ff";
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, w - 2, hh - 2);
    }
  }

  /** Small preview of the stamp, including rotation and flips. */
  async drawStamp() {
    const c = this.$.stampCanvas, ctx = c.getContext("2d"), stamp = this.editor.stamp;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!stamp) return;
    const cell = Math.floor(Math.min(c.width / stamp.w, c.height / stamp.h));
    const ox = (c.width - cell * stamp.w) / 2, oy = (c.height - cell * stamp.h) / 2;
    ctx.imageSmoothingEnabled = false;
    for (const tile of stamp.tiles) {
      let img;
      try { img = await loadImage(tile.src); } catch (err) { continue; }
      if (this.editor.stamp !== stamp) return; // superseded while loading
      ctx.save();
      ctx.translate(ox + (tile.dx + 0.5) * cell, oy + (tile.dy + 0.5) * cell);
      ctx.rotate(tile.rot * Math.PI / 2);
      ctx.scale(tile.fx ? -1 : 1, tile.fy ? -1 : 1);
      ctx.drawImage(img, tile.c * tile.ts, tile.r * tile.ts, tile.ts, tile.ts, -cell / 2, -cell / 2, cell, cell);
      ctx.restore();
    }
  }
}

/* ------------------------------------------------------------------ Export */
TileMapMakerUI.prototype.exportImages = async function (save) {
  const $ = this.$;
  const opts = { mode: $.exportMode.value, cellSize: Number($.exportCell.value) || 48, crop: $.exportCrop.checked };
  let images;
  try {
    images = await buildImages(opts);
  } catch (err) {
    if (err.tooBig) ui.notifications.warn(t("ExportTooBig", { w: err.tooBig[0], h: err.tooBig[1] }));
    else { console.error(err); ui.notifications.error(t("ExportFailed")); }
    return;
  }
  if (!images.length) return ui.notifications.info(t("ExportEmpty"));
  try {
    if (!save) {
      for (const im of images) await downloadCanvas(im.canvas, im.name);
      return;
    }
    const FP = getFilePicker();
    new FP({
      type: "folder",
      current: "",
      callback: async (path, fp) => {
        let n = 0;
        for (const im of images) {
          try { await uploadCanvas(im.canvas, im.name, fp?.activeSource ?? "data", path); n++; }
          catch (err) { console.error(err); ui.notifications.error(t("ExportFailed")); }
        }
        if (n) ui.notifications.info(t("ExportSaved", { n, path }));
      }
    }).render(true);
  } catch (err) {
    console.error(err);
    ui.notifications.error(t("ExportFailed"));
  }
};

/* ------------------------------------------------------------------ Windows */
class RootWindow extends ApplicationV2 {
  async _renderHTML() {
    state.app.ensureBuilt();
    return state.app[this.constructor.ROOT];
  }

  _replaceHTML(result, content) {
    if (result.parentElement !== content) content.replaceChildren(result);
  }
}

/** Floating window with the spritesheet list and the tile palette. */
export class SheetWindow extends RootWindow {
  static ROOT = "sheetRoot";
  static DEFAULT_OPTIONS = {
    id: "tile-map-maker-sheet",
    classes: ["tile-map-maker"],
    tag: "div",
    window: { title: "TMM.SheetWindow", icon: "fa-solid fa-border-all", resizable: true },
    position: { width: 760, height: 560 }
  };

  _onRender() { state.app?.drawPalette(); }
}

/** Fallback when the sidebar tab cannot be added: the controls in their own window. */
export class ControlsWindow extends RootWindow {
  static ROOT = "controlsRoot";
  static DEFAULT_OPTIONS = {
    id: "tile-map-maker-controls",
    classes: ["tile-map-maker"],
    tag: "div",
    window: { title: "TMM.ControlsWindow", icon: "fa-solid fa-border-all", resizable: true },
    position: { width: 340, height: 760 }
  };
}

function open(Cls) {
  const w = foundry.applications.instances.get(Cls.DEFAULT_OPTIONS.id) ?? new Cls();
  w.render({ force: true });
  return w;
}
export const openSheetWindow = () => open(SheetWindow);
export const openControlsWindow = () => open(ControlsWindow);
