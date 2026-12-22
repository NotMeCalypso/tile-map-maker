import { MODULE_ID, FLAG_KEY, state, t } from "./core.mjs";
import { MapRenderer } from "./renderer.mjs";
import { MapEditor } from "./editor.mjs";
import { TileMapMakerUI, openSheetWindow, openControlsWindow } from "./app.mjs";
import { activateSidebarTab, restoreSidebarTab, sidebarHooks } from "./sidebar.mjs";

state.editor = new MapEditor();
state.app = new TileMapMakerUI();

function openApp() {
  if (!game.user.isGM) return;
  state.app.ensureBuilt();
  // Controls in the right sidebar (or their own window if the sidebar cannot take a tab).
  if (!activateSidebarTab()) openControlsWindow();
  if (!canvas.ready) return ui.notifications.warn(t("NoCanvas"));
  if (canvas.grid.type !== CONST.GRID_TYPES.SQUARE) ui.notifications.warn(t("SquareGridOnly"));
  openSheetWindow();
  state.editor.enable();
}

sidebarHooks.onOpen = openApp;

function drawScene() {
  state.renderer?.destroy();
  state.renderer = new MapRenderer(canvas.scene);
  state.renderer.load();
  state.editor.sceneChanged();
}

Hooks.once("init", () => {
  game.keybindings.register(MODULE_ID, "open", {
    name: "TMM.OpenKey",
    editable: [],
    restricted: true,
    onDown: () => { openApp(); return true; }
  });
  game.settings.register(MODULE_ID, "folders", {
    scope: "world", config: false,
    type: new foundry.data.fields.ArrayField(new foundry.data.fields.ObjectField()),
    default: []
  });
  game.settings.register(MODULE_ID, "sheetTypes", {
    scope: "world", config: false,
    type: new foundry.data.fields.ArrayField(new foundry.data.fields.ObjectField()),
    default: []
  });
  game.settings.register(MODULE_ID, "autoLayer", {
    scope: "client", config: false,
    type: new foundry.data.fields.BooleanField(),
    default: true
  });
  // Stored as a list, because file paths contain dots and slashes that settings would split into nested keys.
  game.settings.register(MODULE_ID, "sheetSizes", {
    scope: "world", config: false,
    type: new foundry.data.fields.ArrayField(new foundry.data.fields.ObjectField()),
    default: []
  });
});

Hooks.once("ready", () => {
  const mod = game.modules.get(MODULE_ID);
  mod.api = { open: openApp, get editor() { return state.editor; }, get renderer() { return state.renderer; } };
  if (canvas.ready && !state.renderer) drawScene();
  restoreSidebarTab();
});

Hooks.on("getSceneControlButtons", controls => {
  if (!game.user.isGM) return;
  try {
    const open = { name: "open", title: "TMM.Title", icon: "fa-solid fa-border-all", order: 0, button: true, visible: true, onChange: () => openApp() };
    // Its own group in the left toolbar.
    controls[MODULE_ID] = {
      name: MODULE_ID,
      title: "TMM.Title",
      icon: "fa-solid fa-border-all",
      order: Object.keys(controls).length,
      visible: true,
      activeTool: "open",
      onChange: (event, active) => { if (active) openApp(); },
      tools: { open }
    };
    // And as a button inside the Tiles group.
    const tiles = controls.tiles;
    if (tiles?.tools) tiles.tools[MODULE_ID] = { ...open, name: MODULE_ID, order: Object.keys(tiles.tools).length };
  } catch (err) {
    console.error(`${MODULE_ID} | Could not add scene control`, err);
  }
});

// Button in the Scenes directory tab.
Hooks.on("renderSceneDirectory", (app, html) => {
  if (!game.user.isGM) return;
  const el = html instanceof HTMLElement ? html : html?.[0];
  if (!el || el.querySelector(".tmm-open")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "tmm-open";
  btn.innerHTML = `<i class="fa-solid fa-border-all"></i> ${t("Title")}`;
  btn.addEventListener("click", () => openApp());
  (el.querySelector(".header-actions") ?? el.querySelector(".directory-header") ?? el).append(btn);
});

Hooks.on("canvasReady", drawScene);
Hooks.on("renderSidebar", () => restoreSidebarTab());

Hooks.on("canvasTearDown", () => {
  state.editor.flush();
  state.editor.enabled = false;
  state.editor._destroyGhost();
  state.renderer?.destroy();
  state.renderer = null;
});

Hooks.on("updateScene", (scene, changes, options, userId) => {
  if (scene.id !== canvas.scene?.id || userId === game.user.id) return;
  if (foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${FLAG_KEY}`)) state.editor.reload();
  // Grid or dimension changes need the map positioned again.
  else if (changes.grid || changes.width || changes.height || changes.padding) state.renderer?.rebuild();
});
