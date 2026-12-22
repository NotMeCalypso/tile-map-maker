export const MODULE_ID = "tile-map-maker";
export const FLAG_KEY = "map";

/** Shared runtime state (one renderer per canvas, one editor, one app window). */
export const state = {
  renderer: null,
  editor: null,
  app: null
};

export function t(key, data) {
  const full = `TMM.${key}`;
  return data ? game.i18n.format(full, data) : game.i18n.localize(full);
}
