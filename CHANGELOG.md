# Changelog

All notable changes to Tile Map Maker are listed here, newest first.

## [0.6.0] - 2026-12-18

### Added
- **Export to PNG.** A new Export section offers:
  - all visible layers in one image, the active layer only, or each layer as its own image;
  - a choice of pixels per cell (the tile size used most on the map is suggested, so pixel art stays crisp);
  - an option to crop to the painted area;
  - **Download** to your computer, or **Save to folder…** to upload the images into a Foundry data folder.
  - Images are transparent, and autotiles, rotation, flips and layer opacity are included. Very large images are refused with a clear message.

### Changed
- **New layout.** The controls (tools, layers, sheet types, folders, export) now live in a Tile Map Maker tab in the right sidebar. The spritesheet list and tile palette are in a separate floating window, so the map stays visible and the window can be placed anywhere or closed when not choosing tiles.
- Layer rows are more compact so they fit the sidebar width.
- If the sidebar tab cannot be added in a particular setup, the controls open in their own window instead.

## [0.5.0] - 2026-12-16

### Added
- **Sheet types.** Every spritesheet can be given an RPG Maker type: A1, A2, A3, A4, A5, B, C, D or E. The type is detected from the file name (for example `forest48_A2.png`) and can be changed with the Type dropdown above the spritesheet. The choice is remembered, and a badge shows the type in the spritesheet list.
- **Automatic layers.** A new "Sheet types → layers" section assigns each type to a layer. Choosing tiles from a sheet switches to the layer assigned to its type. By default the A sheets go to the lowest layer and B to E to the second layer. Each scene keeps its own assignments, and the automatic switching can be turned off.
- **Autotile blocks snap by type.** With the Autotile tool, clicking any tile of an A1, A2, A3 or A4 sheet selects the whole block it belongs to and sets floor or wall automatically, following RPG Maker's layouts (A4 alternates 3 rows of wall tops and 2 rows of wall sides). Sheets without a type still start the block at the clicked tile with the block type chosen in the toolbar.

## [0.4.0] - 2026-12-16

### Added
- **Autotile** tool (key A), working like RPG Maker. Paint with an autotile block and every cell picks the right piece from its neighbours: corners, edges, inner corners and the repeating centre, and the pieces update live when you add or erase neighbouring cells.
  - Floor blocks (2×3 tiles, as in RPG Maker A2, A1 and A4 tops) with inner corners.
  - Wall blocks (2×2 tiles, as in A3 and A4 sides).
  - Click the top-left tile of a block in the spritesheet to select it; a block-type switch appears in the toolbar while the tool is active.
  - Drag to paint freehand, Shift-drag to fill a rectangle, use the eraser to remove.
  - Autotiles connect to the same block only, and the edge of the map counts as connected.
  - The Pick tool picks a whole autotile block from the map.
  - Works with 24 px half-tiles at 48 px tile size, or whatever half of your tile size is.

## [0.3.1] - 2026-12-16

### Fixed
- Changing the tile size of a spritesheet (for example 48 px instead of 32 px) did not stick and fell back to 32, which misaligned the grid. The size is now applied immediately, saved per spritesheet, and remembered between sessions.

## [0.3.0] - 2026-12-15

### Added
- **Smart rectangle** tool (key S). Select a block of tiles, for example a house, wall frame or path piece, then drag an area. The corner tiles go in the corners, the edge tiles run along the sides and the middle tiles repeat inside, so the whole structure is placed in one drag.
  - Edge and middle rows or columns repeat as needed when the area is larger than the selection.
  - A one-tile-wide or one-tile-tall drag uses the middle piece, which gives straight walls, paths and fences.
  - A plain click places the selection at its natural size.
  - A live preview shows the stretched result while dragging. Hold Shift to erase the area.
  - Rotate and flip apply before stretching, so mirrored or turned versions stretch correctly.

## [0.2.0] - 2026-12-15

### Changed
- New two-column window: all controls stay in one column, and the spritesheet has its own column on the right with the tile size and zoom controls above it.
- The spritesheet list now fills the free height of the controls column.
- Palette zoom now goes up to 8×.

### Fixed
- The open button was missing. The tool can now be opened from its own scene controls group, from a button in the Tiles group, from a button in the Scenes tab header, and from an optional hotkey (unbound by default; set it under Configure Controls).

## [0.1.0] - 2026-12-15

First release. The most basic version of the tile painter.

### Added
- Paint top-down tile maps straight onto the scene canvas with the left mouse button.
- Spritesheet palette: pick a single tile or drag to select a block of tiles, shown with a grid at an adjustable zoom.
- Tile folders chosen with Foundry's file picker. Subfolders are scanned automatically, and every image found becomes a spritesheet.
- Tile size per folder, with an override per spritesheet.
- Tools: Brush, Rectangle (Shift erases), Fill, Eraser (1×1 up to 9×9) and Pick tile from map.
- Rotate (90° either way) and flip (horizontal / vertical) the selected tiles, with a live preview.
- Layers: add, delete, rename, reorder, show / hide, opacity and a "draw above tokens" option. A new map starts with Ground, Objects and Above layers.
- Undo and redo for strokes.
- Hover preview of the tiles about to be placed.
- The map is stored in the scene and shown to all players. Changes sync live.
- Keyboard shortcuts while drawing: B, U, G, E, I (tools), R / Shift+R (rotate), H / V (flip), Ctrl+Z / Ctrl+Y.
- Opened from the Tiles scene controls (GM only), or with `game.modules.get("tile-map-maker").api.open()`.
- Foundry v14 only.
