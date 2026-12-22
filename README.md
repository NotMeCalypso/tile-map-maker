# Tile Map Maker

A Foundry VTT (v14) module for painting top-down JRPG style maps from square-grid spritesheets, directly on the scene canvas.

## Install
Use this manifest URL in Foundry's *Install Module* dialog:

```
https://github.com/NotMeCalypso/tile-map-maker/releases/latest/download/module.json
```

## Quick start
1. Open a scene with a square grid and enable the module.
2. Click the **Tile Map Maker** tab in the right sidebar (GM only). The controls appear in the sidebar and the spritesheet opens in a floating window. The scene controls group and the Scenes tab header button open it too.
3. Under **Tile folders**, click **Add folder…** and pick a folder that contains spritesheets. Subfolders are included.
4. Set the tile size (in pixels) for the folder, then click a spritesheet and click or drag in the palette to select tiles.
5. Paint on the canvas. Use R / H / V to rotate and flip, E to erase, and the Layers section to organise the map.

See [FEATURES.md](FEATURES.md) for everything the module can do and [CHANGELOG.md](CHANGELOG.md) for version history.

## Releasing
Create a GitHub release tagged `vX.Y.Z` and attach both `module.json` and `tile-map-maker-X.Y.Z.zip` from the build.

## License
MIT, see [LICENSE](LICENSE).
