# Vector demo (game)

Demo game on top of the wireframe view `dbew` (`wire/`, spec [docs/specs/W1-wireframe.md](../docs/specs/W1-wireframe.md)).
Starting point: tag `dbew-0.1`; the files here started on 2026-11-29 as a copy of [demo/wire/](../demo/wire/) (the wireframe
demo stays as the engine's reference demo). Game and engine are developed in parallel: engine changes go into `wire/` and
the model `tools/js/core/wire.js` (sim65 parity, see [AGENTS.md](../AGENTS.md)), the game into this folder.

| File | Content |
|---|---|
| `build.js` | builds `build/demo-vector/vector-demo[-blitz]-NNN.d81` (`--blitz`, `--nosprites`, `--nostyles`, `--nocolor`, `--keys S`); NNN = build index, counter in `.build-index` (not in git), also in the disk name |
| `demo.bas` | the game program (BASIC 7 + VDC-BASIC v3, calls the lib with `sys 3331,f,x,y`; `@S:` lines only with sprites) |
| `map.toml` | the map (copy of `demo/demo.toml` with the abyss as walkable floor) |
| `view.toml` | wireframe view: viewport, depth 4, camera_back 0.45, wall height 1.0, animation, wall styles, grey depth colours, thick edges, floor dots (`[floor]`, 4 dots per cell up to 3 cells ahead), `tile_seams` off |
| `goblin.toml` | goblin sprite set (image from `demo/build.js` `makeGoblinPng`) |

Build: `node demo-vector/build.js --blitz` (every build from the command line gets the next index; always hand over a
runnable d81 with the index in its name). Test: `node wire/test/vice_demo.js --game demo-vector --blitz --sprites --styles`
(key tour, both VRAM pages compared with the model, ms per animated key; `--z64k --shots DIR --at 0,11,22` for screenshots).
The test's goblin model reads the routes from `demo.bas` (DATA lines 620–630); game logic that changes the goblins or the
map at run time needs the test model extended along with it.

Known constraints so far: at most 2 monsters; the look of the demo view (grey depth colours, thick near edges, depth 4,
camera 0.45 cells behind the cell centre, wall height 1.0); Blitz! compiled BASIC.

## State (2026-11-29, build 003)

- View: camera_back 0.45, wall height 1.0 (user pick from 4 rendered variants), floor dots on (4 per cell, up to 3 cells
  ahead, two mirrored variants), tile seams off, window frame columns fixed. VICE tour 259 ms per animated key.
- Open: floor seen through openings (arch / window) gets no dots; a vertical line between a wall tile and a window tile
  (seen in a screenshot, pre-existing, not investigated); the user is still judging the floor dots in play.
- All numbers and decisions: spec sections "Tile seams", "Floor dots", "Opening frame columns", "Camera 0.45, wall height
  1.0" in [docs/specs/W1-wireframe.md](../docs/specs/W1-wireframe.md).
