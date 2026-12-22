# Tile Map Maker – Features

Version 0.6.0 · Foundry VTT v14 · Author: NotMe

## Interface
- **Right sidebar tab:** tools, stamp preview and transforms, layers, sheet types → layers, tile folders and export. Click the Tile Map Maker tab (or use the scene controls, the Scenes tab button, the optional hotkey or a macro) to open it.
- **Floating spritesheet window:** the spritesheet list with filter and rescan, the sheet type and tile size for the chosen sheet, zoom (1×–8×) and the tile palette. It opens together with the tab and can be moved, resized or closed.
- A "Draw on canvas" switch turns painting off so tokens can be selected and moved normally.

## Export to PNG
- Export all visible layers as one image, the active layer only, or every layer as its own image.
- Choose pixels per cell; the default is the tile size used most on the map.
- Optionally crop to the painted area.
- Download the images, or save them to a Foundry data folder.
- Transparent background; autotiles, rotation, flips and layer opacity (merged export) are included. Maximum 16384 pixels per side.

## Painting
- Draw directly on the scene canvas with the left mouse button; right-drag and the wheel still pan and zoom.
- Tiles snap to the scene's square grid. Each tile is scaled to one grid cell, with crisp pixel-art scaling.
- Hover preview shows the tiles that will be placed (blue), the eraser area (red) or the picked cell (yellow).
- A "Draw on canvas" switch turns painting off so tokens can be selected and moved normally.

## Tools
| Tool | Key | Notes |
|------|-----|-------|
| Brush | B | Stamps the selected tiles, interpolated along the drag. |
| Rectangle | U | Fills a dragged area with the selection, repeating it as a pattern. Hold Shift to erase the area. |
| Smart rectangle | S | Select a block such as a house, then drag an area: corners go in the corners, edges along the sides, and the middle repeats inside. A click places the block as is. Hold Shift to erase the area. |
| Autotile | A | RPG Maker style: each cell picks its corner, edge, inner-corner or centre piece from its neighbours and updates live. Drag paints, Shift-drag fills a rectangle, the eraser removes. |
| Fill | G | Flood-fills the connected cells that match the clicked cell, using the selection as a repeating pattern. |
| Eraser | E | Erases 1×1 up to 9×9 cells. |
| Pick | I | Picks the tile under the cursor (active layer first) as the new selection. |

## Transforming tiles
- Rotate 90° clockwise (R) or counter-clockwise (Shift+R).
- Flip horizontally (H) or vertically (V).
- Works on single tiles and on multi-tile selections (the whole block turns or mirrors together).
- Transforms are stored per placed tile, so each tile keeps its own orientation.

## Spritesheets and folders
- Add one or more folders with Foundry's file picker; subfolders are included.
- Supported images: png, webp, jpg, jpeg, gif, avif.
- Each image is treated as a spritesheet cut into square tiles.
- Tile size is set per folder (default 32 px) and can be overridden per spritesheet; the palette grid updates immediately and the choice is remembered.
- Select a single tile with a click, or a block of tiles by dragging.
- Palette zoom 1×–4×, grid overlay, and a filter box for the spritesheet list.
- Single-tile images work too (a spritesheet with one tile).

## Autotiles
- Two block types, chosen in the toolbar while the Autotile tool is active:
  - **Floor, 2×3 tiles** (RPG Maker A2, A1, A4 tops): top-left tile plain, top-right tile inner corners, lower 2×2 tiles the frame of corners, edges and centre.
  - **Wall, 2×2 tiles** (A3, A4 sides): the same frame without inner corners.
- Click the top-left tile of a block in the spritesheet. Select blocks at their real position in the sheet; the tile size must match the sheet (for example 48 for the A sheets).
- Cells connect only to cells of the same block on the same layer; the map edge counts as connected.
- Autotile rotation and flip are not used. Animated water frames are not animated; the first frame is used.
- The Pick tool selects a whole autotile block from the map.

## Sheet types and automatic layers
- Give each spritesheet an RPG Maker type (A1–A5, B, C, D, E). It is detected from the file name (`_A2`, `_B`, …) and can be changed per file with the Type dropdown; the choice is remembered.
- Assign each type to a layer under "Sheet types → layers". Choosing tiles from a sheet switches to that layer automatically (can be switched off). Defaults: A sheets to the lowest layer, B–E to the second.
- Assignments are saved with each scene's map and survive layer reordering and deletion (a deleted layer falls back to the defaults).
- With the Autotile tool, typed A1/A2/A3/A4 sheets snap to the correct block and block type on any click: A1/A2 floor 2×3, A3 wall 2×2, A4 alternating wall tops (floor 2×3) and wall sides (wall 2×2).

## Layers
- Add, delete, rename and reorder layers; choose the active layer to paint on.
- Show / hide each layer and set its opacity.
- "Draw above tokens" puts a layer in front of tokens (roofs, treetops); other layers sit behind tokens.
- New maps start with Ground, Objects and Above.

## History and saving
- Undo / redo (Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z), up to 100 strokes.
- The map is saved on the scene automatically and shown to all connected clients.

## Access
- GM only for editing; players see the finished map.
- Open from the Tile Map Maker tab in the right sidebar, the Tile Map Maker group in the scene controls, the button inside the Tiles group, the button in the Scenes tab header, an optional hotkey (Configure Controls → Tile Map Maker), or a macro: `game.modules.get("tile-map-maker").api.open()`.

## Limitations in this version
- One tile per cell per layer.
- Autotiles are limited to the RPG Maker floor (2×3) and wall (2×2) block layouts.
- Square tiles only; the tile size must divide the spritesheet evenly for clean cuts.
- No spacing or margin settings for spritesheets yet.
- Square-grid scenes only.

## Smart rectangle details
- Selection layout: the first and last column and row of the selection are the edges, and anything between them is the repeating middle. A 3×3 selection is the classic corners / edges / centre set.
- A selection that is only two tiles wide or tall has no middle, so its first line repeats between the two edges.
- A drag one tile wide or tall uses the middle piece, for straight walls and paths.
- Rotating or flipping the selection first gives mirrored or turned versions of the structure.
