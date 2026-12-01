# Vector demo (game)

Demo game on top of the wireframe view `dbew` (`wire/`, spec [docs/specs/W1-wireframe.md](../docs/specs/W1-wireframe.md)).
Starting point: tag `dbew-0.1`; the files here started on 2026-11-29 as a copy of [demo/wire/](../demo/wire/) (the wireframe
demo stays as the engine's reference demo). Game and engine are developed in parallel: engine changes go into `wire/` and
the model `tools/js/core/wire.js` (sim65 parity, see [AGENTS.md](../AGENTS.md)), the game into this folder.

| File | Content |
|---|---|
| `game.toml` | **all game data in one file** (since 2026-12-01, phase E0 of [docs/specs/E1-dbew-editor.md](../docs/specs/E1-dbew-editor.md), schema 2.1): `[game]` (title, start map, program, disk name), `[view]` (viewport, depth 4, camera_back 0.45, wall height 1.0, animation, wall styles, grey depth colours, thick edges, floor dots, ladders, abyss, `tile_seams` off), tile set `[tilesets.dungeon]` (shared by all maps), the levels `[maps.main]` (copy of `demo/demo.toml` with the abyss as walkable floor; stairs and ladders since 2026-11-30), `[maps.up]` and `[maps.down]` (the small levels above and below: two rooms each, each leads back to the main level), the goblin sprite set `[sprites.goblin]`. Read and written by `tools/js/core/project.js` (comments are kept); converted on 2026-12-01 from the former `map.toml`, `map-up.toml`, `map-down.toml`, `view.toml`, `goblin.toml` (`tools/js/cli/dbew-convert.js`, command in its header) |
| `art/goblin.png` | goblin picture (made by `demo/build.js` `makeGoblinPng`), referenced by `[sprites.goblin]` |
| `demo.bas` | the game program (BASIC 7 + VDC-BASIC v3, calls the lib with `sys 3331,f,x,y`; `@S:` lines only with sprites) |
| `build.js` | thin wrapper around the generic builder `tools/js/cli/dbew-build.js` with `game.toml`: builds `build/demo-vector/vector-demo[-blitz]-NNN.d81` (`--blitz`, `--nosprites`, `--nostyles`, `--nocolor`, `--keys S`, `--out DIR`, `--no-index`); NNN = build index, counter in `.build-index` (not in git), also in the disk name; `--no-index` builds without consuming an index (comparison builds) |

Build: `node demo-vector/build.js --blitz` (same as `node tools/js/cli/dbew-build.js demo-vector/game.toml --blitz`; every build from the command line gets the next index; always hand over a
runnable d81 with the index in its name). Test: `node wire/test/vice_demo.js --game demo-vector --blitz --sprites --styles`
(key tour, both VRAM pages compared with the model, ms per animated key; `--z64k --shots DIR --at 0,11,22` for screenshots).
The test's goblin model reads the routes from `demo.bas` (DATA lines 620–630); game logic that changes the goblins or the
map at run time needs the test model extended along with it. RUN/STOP does not break and types ESC (27) (2026-12-01): DBE keyboard helper `dbe0.2.keys` (on the disk),
line 21 `sys 3984,3`, line 8995 `sys 3984,0`; tests `vice_demo.js ... --stop` (RUN/STOP held) and `--esc` (one press
-> ESC in the keyboard buffer). Keys are read only in lines 2000 and 6950 (`gosub 6950`
elsewhere): the key-hook build for Z64K replaces exactly these two `getkey`s, and `build.js` refuses any other. `--tour levels`: a tour through all level links (ladder down
and back, stairs down and back, stairs up and back, ladder up and back); the test model changes the level as demo.bas does.

Levels (2026-11-30): stairs are wall tiles (styles 5 down / 6 up, `[view.styles.5]` / `[view.styles.6]` of `game.toml`, user decision "A": a doorway; down: two
slanted lines (light grey) to the top half of a passage (dark grey), up: steps (light grey) to the lower half of a passage
(dark grey); the nearer line wins a shared colour cell); walking into them changes the level at once. Ladders are cells without walls
with floor style 2 (ladder down, hatch in the floor) or ceiling style 2 (ladder up, hatch in the ceiling) (`[ladder]`,
user decision "B": with rungs; spec "Ladders"); stepping onto one changes the level after the step. A link is an event of
type 128 with the link number as parameter, once in each of two maps; the builder pairs them (`links` in `dbew-build.js`) and writes the table
into demo.bas (DATA 650 ...): the target of stairs is their one walkable neighbour, facing away from them; the target of a
ladder is the ladder cell itself, the direction stays. demo.bas 7000-7120: link lookup per step, level change =
`bload` of the DMP (all into the one DMP slot; MAPINIT is resident, no loader needed), MAPINIT, SETPOS, VIEW;
goblins only on the main level (MAPINIT empties the object list); keys typed ahead are dropped. Before the change a
popup asks (demo.bas 6900-6950, "GO DOWN?  (Y/N)" etc.; the covered area is saved and restored with VDC block copies;
spec "Level question popup"). All screen texts and docs are in English (user rule). Tile indices of the maps
need not agree (the links go by cell).

Position line (2026-11-30, user request: feedback aid): below the view "X xx  Y yy  D" (cell and view direction), VDC
character set packed to 8 rows at VRAM 40960 (VCS/VMP), only changed fields rewritten on both pages: +14 ms per key
(the whole line every key cost 73 ms). vice_demo skips rows 166-199 of both pages (text not modelled).

Known constraints so far: at most 2 monsters; the look of the demo view (grey depth colours, thick near edges, depth 4,
camera 0.45 cells behind the cell centre, wall height 1.0); Blitz! compiled BASIC.

## State (2026-11-30, build 022)

- View: camera_back 0.45, wall height 1.0, floor dots on, tile seams off; turns in 3 steps (2 intermediate frames, fast
  turns with one 60° frame while keys wait, decided by the lib); all faces flat (gratings, windows, arches: no
  perspective inside a face); panels (window, grating) without reveal faces. VICE tour 340 ms per animated key
  (with the position line, abyss in view on the tour).
- Abyss: simplified look "C" (rim + short strokes at the far corners, `[abyss] stroke = 0.3`; spec "Abyss"), lib code
  in dbew.x (bank 1 from $2000; demo.bas ends the BASIC variables at $2000). Views at the pit ~210 000-230 000 cycles
  per frame (normal ~120 000). Floor pixels (dots, abyss lines) are coloured by their floor distance (spec "Floor colours").
- Levels: stairs (doorway look A) and ladders (look B, hatch + ladder with rungs) to two small levels above and below
  (section "Levels" above). Ladder and shade code in dbew.x (now part of dbew.x at $2000-$3937, BASIC variables end at $2000). A
  ladder in view costs ≈ 45 000 cycles per frame (rails and rungs as plain runs); VICE sprite tour 378 ms per animated
  key (the ladder at 9,8 is in view on the tour).
  A level change in VICE 400-550 ms (stairs) / 900-1230 ms (ladder: the step's frames too), disk loads included (a3af4c9,
  before the question popup). Since build 027 the change loads only the DMP (MAPINIT resident): 233-384 ms from the Y
  answer to the next prompt. Since build 033 visited levels stay in VRAM (VCOPY, lines 7010-7016): seen cells and changes
  survive; since build 040 all levels go to VRAM at the start (lines 190-197), so the game never loads a level from disk.
- Level question popup before every level change (Y/N, saved / restored by VDC block copies; spec "Level question
  popup"). Performance research of the same day, not built (spec "Pattern line cost, copyable patterns, fast
  horizontal lines" and "Pre-rendered pattern faces via VMC / VCL"): a fast horizontal line path (prototype, rejected),
  pre-rendered pattern faces composed by VMC / VCL (≈ −28 % on frontal stairs, ≈ 2 % averaged over this map's views);
  scripts in wire/proto/vmc/, popup / journal mockups wire/proto/mockups.mjs.
- Sound (2026-12-01): a short noise thump per step and a soft noise swish per turn, played by the lib with the first view of a move
  (SNDSET F 20, demo.bas 208, SID voice 3).
- Keys typed ahead (2026-12-01): a move with more keys in the buffer shows only its final view (demo.bas 2120), the last key
  is animated.
- Automap (2026-11-30): module dbew.am (bank 1 right behind dbew.x; the address follows from the build, AMINIT F 17 / AMDRAW F 18, spec "Automap module dbew.am"); key M
  shows the explored map (mode 1) as a popup over the view, any key closes it. Since build 034 every move reveals what the
  player sees (AMINIT Y = 255): own row + 4 ahead, 2 left and 2 right, no view through walls (BLOCKSIGHT); since build 033
  the seen cells of a level survive level changes (VCOPY). Tests: `vice_demo.js ... --tour automap`, `--tour levelmap`.
- Rules: all screen texts and docs in English (user, 2026-11-30); Blitz! sorts BASIC lines, the interpreter (key hook
  builds for Z64K) does not: keep demo.bas lines in ascending order.
- Open: floor seen through openings gets no dots; gratings still cost ≈ 31 000 cycles per frame (pixel work); the user
  is judging the floor dots and the new turns in play.
- All numbers and decisions: spec sections "Tile seams", "Floor dots", "Opening frame columns", "Camera 0.45, wall height
  1.0", "Turns in 3 steps", "Grating cost", "Flat faces" in [docs/specs/W1-wireframe.md](../docs/specs/W1-wireframe.md).
