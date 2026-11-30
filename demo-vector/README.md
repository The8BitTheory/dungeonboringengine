# Vector demo (game)

Demo game on top of the wireframe view `dbew` (`wire/`, spec [docs/specs/W1-wireframe.md](../docs/specs/W1-wireframe.md)).
Starting point: tag `dbew-0.1`; the files here started on 2026-11-29 as a copy of [demo/wire/](../demo/wire/) (the wireframe
demo stays as the engine's reference demo). Game and engine are developed in parallel: engine changes go into `wire/` and
the model `tools/js/core/wire.js` (sim65 parity, see [AGENTS.md](../AGENTS.md)), the game into this folder.

| File | Content |
|---|---|
| `build.js` | builds (disk also holds `dbew.x`, since 2026-11-30) `build/demo-vector/vector-demo[-blitz]-NNN.d81` (`--blitz`, `--nosprites`, `--nostyles`, `--nocolor`, `--keys S`); NNN = build index, counter in `.build-index` (not in git), also in the disk name |
| `demo.bas` | the game program (BASIC 7 + VDC-BASIC v3, calls the lib with `sys 3331,f,x,y`; `@S:` lines only with sprites) |
| `map.toml` | the map (copy of `demo/demo.toml` with the abyss as walkable floor) |
| `view.toml` | wireframe view: viewport, depth 4, camera_back 0.45, wall height 1.0, animation, wall styles, grey depth colours, thick edges, floor dots (`[floor]`, 4 dots per cell up to 3 cells ahead), `tile_seams` off |
| `goblin.toml` | goblin sprite set (image from `demo/build.js` `makeGoblinPng`) |

Build: `node demo-vector/build.js --blitz` (every build from the command line gets the next index; always hand over a
runnable d81 with the index in its name). Test: `node wire/test/vice_demo.js --game demo-vector --blitz --sprites --styles`
(key tour, both VRAM pages compared with the model, ms per animated key; `--z64k --shots DIR --at 0,11,22` for screenshots).
The test's goblin model reads the routes from `demo.bas` (DATA lines 620–630); game logic that changes the goblins or the
map at run time needs the test model extended along with it.

Position line (2026-11-30, user request: feedback aid): below the view "X xx  Y yy  D" (cell and view direction), VDC
character set packed to 8 rows at VRAM 40960 (VCS/VMP), only changed fields rewritten on both pages: +14 ms per key
(the whole line every key cost 73 ms). vice_demo skips rows 166-199 of both pages (text not modelled).

Known constraints so far: at most 2 monsters; the look of the demo view (grey depth colours, thick near edges, depth 4,
camera 0.45 cells behind the cell centre, wall height 1.0); Blitz! compiled BASIC.

## State (2026-11-30, build 007)

- View: camera_back 0.45, wall height 1.0, floor dots on, tile seams off; turns in 3 steps (2 intermediate frames, fast
  turns with one 60° frame while keys wait, decided by the lib); all faces flat (gratings, windows, arches: no
  perspective inside a face); panels (window, grating) without reveal faces. VICE tour 286 ms per animated key
  (with the position line).
- Abyss: simplified look "C" (rim + short strokes at the far corners, `[abyss] stroke = 0.3`; spec "Abyss"), lib code
  in dbew.x at bank 1 $3800 (demo.bas ends the BASIC variables at $3800). Views at the pit ~210 000-230 000 cycles
  per frame (normal ~120 000). Open: colours of floor-area cells follow the wall behind (rims and dots near the viewer
  turn grey); proposal: colour by the floor distance of the row.
- Open: floor seen through openings gets no dots; gratings still cost ≈ 31 000 cycles per frame (pixel work); the user
  is judging the floor dots and the new turns in play.
- All numbers and decisions: spec sections "Tile seams", "Floor dots", "Opening frame columns", "Camera 0.45, wall height
  1.0", "Turns in 3 steps", "Grating cost", "Flat faces" in [docs/specs/W1-wireframe.md](../docs/specs/W1-wireframe.md).
