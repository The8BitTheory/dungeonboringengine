# dbew editor

One editor for a whole `dbew` game (the wireframe engine, `wire/`): spec `docs/specs/E1-dbew-editor.md`. State: phase
**E1** (map tab, tiles tab, walkable 3D view, problems and budget). Plain DOM, no framework, no build step; it imports
the core modules of `tools/js/core` directly and runs offline from the repository.

## Open

```sh
python3 -m http.server --bind 127.0.0.1   # repository root; only this machine (without --bind: all interfaces)
```

Open `http://localhost:8000/tools/dbew-editor/` in Chrome or Edge (File System Access API), click **Open project
folder** and choose the repository folder (or any folder that holds a game project). The editor lists the TOML files
with `format = "dbewgame"` (a selector appears when there are several) and opens the first, e.g.
`demo-vector/game.toml`. The browser remembers the folder; next time **Reopen …** asks once for permission. Other
browsers can read a folder only: saving offers the file as a download.

Quick look without the folder picker (read only, saving downloads the file):
`http://localhost:8000/tools/dbew-editor/?http=/&open=demo-vector/game.toml`. More URL parameters (tests,
screenshots): `tab=tiles`, `sel=X0,Y0,X1,Y1` (select a rectangle), `amap=1` (automap overlay), `spr=1` (sprite on the
selected cell), `test=edit` (the scripted interaction of `smoke.sh`).

Building the disk stays a command line step: `node tools/js/cli/dbew-build.js demo-vector/game.toml --blitz`.

## Keys

| Key | Effect |
|---|---|
| Ctrl+S | save (the project TOML through `project.js` `toToml`: comments are kept) |
| Ctrl+Z, Ctrl+Y (Ctrl+Shift+Z) | undo, redo over the whole project |
| click, drag | select a cell, a rectangle |
| Ctrl+click, Ctrl+drag | add / remove a cell, a rectangle (a drag that starts on a selected cell removes) |
| Shift+click | rectangle from the last clicked cell |
| Ctrl+A, Esc | select all cells, none |
| Ctrl+C, Ctrl+V | copy the selected cells (tiles, items, events, automap bits), paste at the last clicked cell |
| 1 … 9 | quick tile: the first nine tiles of the map's tile set (index order) for the selection |
| W S A D Q E | walk (with **walk** on): forward, back, strafe left / right, turn left / right, as MOVE (solid tiles block) |
| M | automap overlay on / off |

Keys other than Ctrl+S do nothing while a form field has the focus.

## Panels

- **Map tab**: the map list (select; **Add**, **Rename** (updates `game.start_map`), **Delete** (asks, lists the users));
  the grid: tile colours, item number (yellow), level link number (blue), other events (red dot), automap marker
  (cross), start arrow (green), party of the 3D view (cyan frame and arrow), selection (yellow).
  With **walk** off, a click in the grid also puts the camera on that cell (direction kept).
- **3D view**: the normative JS model of the lib (`wire.js` render, the project's `[view]` baked as the build bakes
  it) as the VDC page the game shows (bitmap + attributes, lines doubled, the frame of `demo.bas` line 120; status line
  with faces, sprites and the CRC of the page). **automap** draws `amap.js` over the view as the game's popup (seen
  cells only; **all cells**: mode 0); walking marks the seen cells as the game does. **sprite on the selected cell**
  draws the first sprite set there (monsters and items with their sprites come with E3 / E4).
- **Inspector**: one form for the whole selection, *(mixed)* where the cells differ: tile (**edit tile …** opens it in
  the Tiles tab), item on the floor (0 … 63), events as a raw type / param list (type 128 = level link), start cell and
  direction, automap marker. Below it the map properties: name, disk file, tile set, outside tile, size (**Resize** cuts
  at the right / bottom or fills with the chosen tile).
- **Tiles tab**: the tile sets, their tiles as a table (with the number of references) and the form of the selected
  tile: name (renaming updates every reference), index, wall style per face N E S W or the same on all faces, floor,
  ceiling, flags, automap glyph; **Add tile**, **Delete tile** (asks, lists the users). Preview: the tile alone in the
  3D view from its four sides.
- **Problems** (bottom; the header badge counts them): `project.js` validate, then the builder-level checks of
  `dbewlayout.js` (start map first, sprite sets, level links, map warnings, lib limits, bank 1 / VRAM overflow); a
  click on a problem with a place jumps to the map cell or the tile.
- **Budget**: the bank 1 data area as `dbew-build.js` packs it (one implementation: `tools/js/core/dbewlayout.js`):
  dbew.x, dbew.am (read from `build/wire/dbew.am` when the opened folder has it, else the estimate of the lib build
  f38ea93), DWG, DMP slot, sprite sets, free bytes to `$8000`; the VRAM level slots (`$9000-$9FFF`); the lib limits.

Unsaved changes are marked in the window title and per tab (•).

## Files

| File | Content |
|---|---|
| `index.html`, `app.css` | page and style |
| `js/app.js` | shell: open, tabs, keys, save, undo / redo, URL parameters, test hook |
| `js/state.js` | the one `Project` (`tools/js/core/project.js`) and the data derived from it (cells, Map, DWG, sprite sets, layout, problems), change notification |
| `js/grid.js` | map list and grid |
| `js/inspector.js` | inspector and map properties |
| `js/view.js` | 3D view, walk, automap |
| `js/tiles.js` | Tiles tab |
| `js/problems.js` | problems and budget |
| `js/ui.js` | DOM helpers |
| `smoke.sh` | headless test (Chrome): `tools/dbew-editor/smoke.sh [SHOTDIR]` |

Core logic (no DOM, node tests in `tools/js/test/dbew-editor.test.js`): `tools/js/core/gridsel.js` (selection),
`mapcells.js` (cells of a map, copy / paste / resize), `dbewlayout.js` (bank 1 layout, links, checks; also used by
the builder), `wpage.js` (VDC page of the view, automap overlay, checksum). The folder access is `tools/web/js/fs.js`.
