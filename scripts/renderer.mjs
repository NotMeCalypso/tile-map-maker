import { loadMap } from "./map-data.mjs";
import { getTileTexture, getQuarterTexture } from "./textures.mjs";
import { autotileQuarters } from "./map-data.mjs";

/** Draws the tile map of a scene into the primary canvas group, one container per layer. */
export class MapRenderer {
  constructor(scene) {
    this.scene = scene;
    this.map = null;
    this.nodes = new Map(); // layerId -> { node, sprites: Map<key, Sprite> }
  }

  get size() { return canvas.grid.size; }
  get origin() { return canvas.dimensions.sceneRect; }
  get cols() { return Math.ceil(this.origin.width / this.size); }
  get rows() { return Math.ceil(this.origin.height / this.size); }

  load(map) {
    this.map = map ?? loadMap(this.scene);
    this.rebuild();
  }

  clear() {
    for (const { node } of this.nodes.values()) {
      node.parent?.removeChild(node);
      node.destroy({ children: true });
    }
    this.nodes.clear();
  }

  destroy() {
    this.clear();
    this.map = null;
  }

  rebuild() {
    this.clear();
    if (!this.map) return;
    this.map.layers.forEach((layer, index) => {
      const node = new PIXI.Container();
      node.eventMode = "none";
      const entry = { node, sprites: new Map(), layer };
      this.nodes.set(layer.id, entry);
      this.applyLayerProps(layer, index);
      canvas.primary.addChild(node);
      for (const [key, cell] of Object.entries(layer.cells)) this.setCell(layer.id, key, cell, false);
    });
    canvas.primary.sortDirty = true;
  }

  applyLayerProps(layer, index = this.map.layers.indexOf(layer)) {
    const entry = this.nodes.get(layer.id);
    if (!entry) return;
    const n = entry.node;
    n.visible = layer.visible;
    n.alpha = layer.opacity;
    // Sort against the primary canvas group: tokens sit on sort layer 700.
    n.elevation = 0;
    n.sortLayer = layer.above ? 800 : 100;
    n.sort = index;
    n.zIndex = 0;
    canvas.primary.sortDirty = true;
  }

  /** Re-apply stacking after layers were added, removed or reordered. */
  applyAllLayerProps() {
    this.map.layers.forEach((layer, i) => this.applyLayerProps(layer, i));
  }

  setCell(layerId, key, cell, cascade = true) {
    const entry = this.nodes.get(layerId);
    if (!entry) return;
    const old = entry.sprites.get(key);
    if (old) {
      old.parent?.removeChild(old);
      old.destroy({ children: true });
      entry.sprites.delete(key);
    }
    const [x, y] = key.split(",").map(Number);
    const sheet = cell ? this.map.sheets[cell[0]] : null;
    if (cell && sheet) {
      const px = this.origin.x + x * this.size, py = this.origin.y + y * this.size;
      const sprite = cell[6]
        ? this.makeAutoSprite({ src: sheet.src, ts: sheet.ts, c: cell[1], r: cell[2], kind: cell[6] }, this._neighbors(entry.layer, cell, x, y), px, py)
        : this.makeTileSprite({ src: sheet.src, ts: sheet.ts, c: cell[1], r: cell[2], rot: cell[3] || 0, fx: cell[4] || 0, fy: cell[5] || 0 }, px, py);
      entry.node.addChild(sprite);
      entry.sprites.set(key, sprite);
    }
    // Neighbouring autotiles change shape when this cell changes.
    if (cascade && entry.layer) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const nk = `${x + dx},${y + dy}`;
          const nc = entry.layer.cells[nk];
          if (nc?.[6]) this.setCell(layerId, nk, nc, false);
        }
      }
    }
  }

  /** Which of the 8 neighbours belong to the same autotile. Outside the map counts as connected. */
  _neighbors(layer, cell, x, y) {
    const cols = this.cols, rows = this.rows;
    const same = (nx, ny) => {
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) return true;
      const c = layer?.cells[`${nx},${ny}`];
      return !!c && c[6] === cell[6] && c[0] === cell[0] && c[1] === cell[1] && c[2] === cell[2];
    };
    return {
      u: same(x, y - 1), d: same(x, y + 1), l: same(x - 1, y), r: same(x + 1, y),
      ul: same(x - 1, y - 1), ur: same(x + 1, y - 1), dl: same(x - 1, y + 1), dr: same(x + 1, y + 1)
    };
  }

  /** Autotile cell made of four quarter tiles; (px, py) is the cell's top-left corner in world pixels. */
  makeAutoSprite(tile, nb, px, py) {
    const size = this.size, half = size / 2, k = size / tile.ts;
    const box = new PIXI.Container();
    box.eventMode = "none";
    autotileQuarters(tile.kind, nb).forEach(([qx, qy], i) => {
      const s = new PIXI.Sprite(PIXI.Texture.EMPTY);
      s.scale.set(k);
      s.position.set(px + (i % 2) * half, py + Math.floor(i / 2) * half);
      getQuarterTexture(tile.src, tile.ts, tile.c * 2 + qx, tile.r * 2 + qy)
        .then(tex => { if (!s.destroyed) s.texture = tex; })
        .catch(err => console.warn("tile-map-maker | Autotile texture failed", tile.src, err));
      box.addChild(s);
    });
    return box;
  }

  /** Build a sprite for one tile; (px, py) is the top-left corner of its cell in world pixels. */
  makeTileSprite(tile, px, py) {
    const size = this.size;
    const sprite = new PIXI.Sprite(PIXI.Texture.EMPTY);
    const k = size / tile.ts;
    sprite.anchor.set(0.5);
    sprite.scale.set(k * (tile.fx ? -1 : 1), k * (tile.fy ? -1 : 1));
    sprite.rotation = (tile.rot || 0) * Math.PI / 2;
    sprite.position.set(px + size / 2, py + size / 2);
    getTileTexture(tile.src, tile.ts, tile.c, tile.r)
      .then(tex => { if (!sprite.destroyed) sprite.texture = tex; })
      .catch(err => console.warn("tile-map-maker | Tile texture failed", tile.src, err));
    return sprite;
  }
}
