# Vector demo (game)

Demo game on top of the wireframe view `dbew` (`wire/`, spec [docs/specs/W1-wireframe.md](../docs/specs/W1-wireframe.md)).
Starting point: tag `dbew-0.1`; the files here started on 2026-11-29 as a copy of [demo/wire/](../demo/wire/) (the wireframe
demo stays as the engine's reference demo). Game and engine are developed in parallel: engine changes go into `wire/` and
the model `tools/js/core/wire.js` (sim65 parity, see [AGENTS.md](../AGENTS.md)), the game into this folder.

| File | Content |
|---|---|
| `game.toml` | **all game data in one file** (since 2026-12-01, phase E0 of [docs/specs/E1-dbew-editor.md](../docs/specs/E1-dbew-editor.md), schema 2.1): `[game]` (title, start map, program, disk name), `[view]` (viewport, depth 4, camera_back 0.45, wall height 1.0, animation, wall styles, grey depth colours, thick edges, floor dots, ladders, abyss, `tile_seams` off), tile set `[tilesets.dungeon]` (shared by all maps), the levels `[maps.main]` (copy of `demo/demo.toml` with the abyss as walkable floor; stairs and ladders since 2026-11-30), `[maps.up]` and `[maps.down]` (the small levels above and below: two rooms each, each leads back to the main level), the goblin sprite set `[sprites.goblin]`, since E2 the texts `[texts.*]`, flags `[flags.*]` and typed events `[[maps.ID.events]]` (section "Events" below). Read and written by `tools/js/core/project.js` (comments are kept); converted on 2026-12-01 from the former `map.toml`, `map-up.toml`, `map-down.toml`, `view.toml`, `goblin.toml` (`tools/js/cli/dbew-convert.js`, command in its header) |
| `art/goblin.png` | goblin picture (made by `demo/build.js` `makeGoblinPng`), referenced by `[sprites.goblin]` |
| `art/items.png` | floor pictures of the items (E3: key, potion, sword, gem; 32 × 32 each, white with a black outline on the key colour), made by `art/make-items.mjs`, referenced by `[sprites.key]`, `[sprites.potion]`, `[sprites.sword]`, `[sprites.gem]` |
| `demo.bas` | the game program and template (BASIC 7 + VDC-BASIC v3; since B1c it calls the lib with the DBE keywords `DMOVE`, `DVIEW`, `DERR(0)` … of [docs/dbebasic.md](../docs/dbebasic.md); `@S:` lines only with sprites, `@N:` only without, `@I:` only in the interpreted build (loading the extension `dbebasic`); since E2 the event dispatcher, section "Events") |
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
user decision "B": with rungs; spec "Ladders"); stepping onto one changes the level after the step. A link is a `link` event
with its target (map, cell, direction or keep, link kind; since E2; until E1 a pair of type-128 events that the builder
paired into DATA lines 650 ..., converted by `dbew-convert.js --e2` with the same targets: stairs lead to their one
walkable neighbour, facing away from them; a ladder to the ladder cell itself, the direction stays). demo.bas 7000-7125: link of the blocked cell (stairs) or the enter event of the new cell (ladder), level change =
`bload` of the DMP (all into the one DMP slot; MAPINIT is resident, no loader needed), MAPINIT, SETPOS, VIEW;
goblins only on the main level (MAPINIT empties the object list); keys typed ahead are dropped. Before the change a
popup asks (demo.bas 6900-6950, "GO DOWN?  (Y/N)" etc.; the covered area is saved and restored with VDC block copies;
spec "Level question popup"). All screen texts and docs are in English (user rule). Tile indices of the maps
need not agree (the links go by cell).

Position line (2026-11-30, user request: feedback aid): below the view "X xx  Y yy  D" (cell and view direction), VDC
character set packed to 8 rows at VRAM 40960 (VCS/VMP), only changed fields rewritten on both pages: +14 ms per key
(the whole line every key cost 73 ms). Since E2 vice_demo models the text rows too (position line, HP, message area, font at 40960).

Known constraints so far: at most 2 monsters; the look of the demo view (grey depth colours, thick near edges, depth 4,
camera 0.45 cells behind the cell centre, wall height 1.0); Blitz! compiled BASIC.

## Events (E2, 2026-12-01; docs/specs/E1-dbew-editor.md 5.1 / 10.3)

Data: `[texts.ID]`, `[flags.ID]` and `[[maps.ID.events]]` in `game.toml` (edited in the dbew editor: inspector event
forms, Texts and Flags tabs). The builder compiles them (`tools/js/core/dbewres.js`) into `game.res` (bank 1 behind the
sprite set, `mr` in line 16) and into the DMPs (one record per event: type = kind code, param = local index).

**Template rules** (`demo.bas`; keep them in a game built on it):

- Engine init order: line 1 (`poke 57,0:poke 58,32:clr`), the libs, INIT, `bload"game.res"` (42), **the fixed DIM lines
  (44: the E2 arrays, 45: the E3 arrays; never edit them, they run once)**, RESFILL F 21 (46; in `dbew.ini`, so before
  the first VIEW), then the rest (49-50: the sprite sets from `sf$()` to `sa%()`).
- **No `CLR` and no `RUN` after line 1** (they delete the filled arrays; reloading would need lines 44-46 again, and a
  second DIM is REDIM'D).
- **Reserved array names** (filled by RESFILL, never DIM them elsewhere or use the names for other data): `tx$(n)` texts,
  `fl%(f)` flags (0 off, 1 on; the game changes them), `ev%(e,k)` events (k: 0 kind (0 = disabled), 1 trigger (1 enter,
  2 use), 2 once, 3 needs flag, 4 sets flag (-1 none), 5 map, 6 cell, 7 ... 10 p1 ... p4), `eo%(m)` first event of map m
  (`eo%(nm)` = number of events), `ch%(c,k)` tile changes (0 map, 1 cell, 2 tile A, 3 tile B), `ma$(m)` map files;
  E3 (section "Items"): `in$(i)` item names, `it%(i,k)` item fields, `ix$(i,j)` text fields of the items, `sa%(s)` /
  `sf$(s)` address / disk file of sprite set s. Assigning to a `tx$()` element is allowed.
- **DBE keywords** (B1c, 2026-12-03): the lib is called with keywords (`DINIT`, `DMAP`, `DMOVE`, `DVIEW`, `DAMDRAW`,
  `DSETPOS`, `DSETCELL`, `DVCOPY`, `DOBJ`, …; results `DERR(0)`, `DRX(0)`, `DRY(0)`, `DPAR(n)`; reference
  [docs/dbebasic.md](../docs/dbebasic.md)). Interpreted, lines 12-13 (`@I:`) load and install the extension `dbebasic`
  after VDC-BASIC (the builder puts it on the disk); `--blitz` drops those lines and converts the keywords to POKE / SYS /
  RREG (`tools/js/core/dbebasic.js`). Rules: no variable name may start with a keyword (`drx…`, `dpar…`, `dobj…`, `dmap…`,
  …; `dr`, `dx()`, `dy()`, `ds` are fine); `za`, `zx`, `zy`, `z0`–`z9` belong to the converter; keep the result of a call
  in a variable when other calls follow before it is used (`mx=drx(0)` after `DMOVE`); `DCELL` not in a THEN / ELSE
  part; a converted line must stay below 250 bytes (split long keyword lines).
- Template variables: `hp` / `hm` hit points (example rule: traps and fountains, never below 1), `mf` message shown,
  `cq%()` tile changes waiting for their level, `kc()` / `ke()` door locks of the level, `eq()` events of one cell,
  `nm` maps, `nc` changes, `mh` map height, `eb` / `ne` DMP event records of the level, `bn` number of a BASIC event,
  `mx` the result of the last `DMOVE` (0 moved, 1 blocked, 2 object; 1 also for a door lock); E3: `iv%()` the 8
  inventory slots (item numbers, 0 empty), `ew` / `ea` the equipped weapon / armour (item numbers, 0 none), `ci` the item
  on the cell of the last step, `kp` (an event keeps itself although once), `ii` / `j` (item search, free slot).
  Interpreted BASIC finds variables in the order they were made: the E3 arrays are dimensioned after the E2 ones,
  `iv%()` last (line 240), and the E3 scalars are made only when they are first set, so the main loop's variables stay
  in front.
- Dispatcher: after a successful step's final view the **enter** events of the new cell (MOVE P2 -> DMP records,
  7200); **SPACE** runs the **use** events of the cell in front (7400); a step into a cell with a **door lock** whose flag
  is off is blocked before MOVE (7150, shows the lock's text); disabled (`once` ran) and needs-flag-off events are
  skipped; sets flag after the event (a switch toggles its flag instead). Kinds 7310-7390: text, trap (random damage),
  teleport (SETPOS; another level: the level change without question), link (the level question 6900 and the level
  change 7000), switch / secret wall (SETCELL now, changes for another level when it is entered, 7520), heal, BASIC
  (**hook line 8500** with `bn` = the event's number: the game's own rules go there).
- Message area: bitmap lines 184-199 under the position line, 2 lines of 36 characters (texts are broken at the last
  space; the editor warns when a text does not fit), cleared by the next successful move; HP on the position line.
- Demo events: sign (0,10, use from 1,10), dart trap 4,10, fountain 5,9 (use from 5,10), pressure plate 5,11 (flag
  `plate`) opening the magic barrier at 8,2, secret wall 9,4 (use from 8,4), teleport 1,14 -> 17,7 behind the gate
  14,7, BASIC hook 18,8, teleport back 18,9 -> 1,13, once text 3,9; level above: lever 9,5 (use from 8,5, flag `gate`)
  opening the gate 14,7 of the main level. Test: `node wire/test/vice_demo.js --game demo-vector --blitz --sprites
  --styles --tour events` (every kind, 178 prompts; `--dry` prints the model's path and messages).
- Open (user decisions): look of the message area and the HP display, what happens at HP 0, the E0 enemy events kept as
  `monster` placeholders until E4.

## Items (E3, 2026-12-03; docs/specs/E1-dbew-editor.md 6.1 / 10.4)

Data: `[items.ID]` in `game.toml` (name, kind, floor sprite = a `[sprites.ID]`, the extra fields of `[game] item_fields`;
number = order + 1), a map cell names its item in the legend (`item = "rusty_key"`); edited in the dbew editor (Items
tab, the inspector's item dropdown). The builder writes the item arrays and the sprite set addresses into `game.res` and
the item numbers into the content layer of the DMPs.

**Arrays the program reads** (filled by RESFILL, reserved names):

| Array | Content |
|---|---|
| `in$(i)` | name of item i (i = 1 … ni, ni = `peek(mr+37)`; `in$(0)` = "", so `in$(content and 63)` works on an empty cell too) |
| `it%(i,k)` | k = 0: kind (1 weapon, 2 armour, 3 consumable, 4 key, 5 quest, 6 misc), 1: floor sprite set (−1 none), 2 …: the `int` extra fields in the order of `item_fields` (the demo: 2 damage, 3 armour, 4 heal) |
| `ix$(i,j)` | the `text` extra fields in their order (the demo: 0 info) |
| `sa%(s)`, `sf$(s)` | bank 1 address and disk file of sprite set s (s = order of `[sprites]`, max index `peek(mr+52)`; set 0 = goblin) |

**What the template does with them** (BASIC; layout and keys are the game's choice, this is the first simple version):

- Set-up: every sprite set is loaded (`bload(sf$(i)),b1`, 49) and set (`dsprites i,sa%(i)`, 221); every item gets its
  floor sprite (`ditem i,it%(i,1)+1`, 224).
- A step onto an item shows "YOU SEE: NAME. (G: TAKE)" (2140 → 9820; MOVE P1 = content byte, no extra call).
- **G** (9800): takes the item of the own cell into the first free slot ("YOU TAKE THE …", "YOUR PACK IS FULL.", "THERE
  IS NOTHING TO TAKE HERE."); `dsetitem pc,0` clears it (automap bits kept), the change stays in the level's DMP and in its
  VRAM copy like SETCELL changes; the view is drawn again (an item on the own cell is in view).
- **I** (9700): the inventory popup over the view (both pages; the covered area is saved and restored as for the
  automap): "INVENTORY", slots 1-8, "WEAPON: name (DMG n)", "ARMOUR: name (ARM n)"; a digit 1-8 uses / equips that slot
  after the popup closes (9750): weapon and armour swap with the equipped one, a consumable heals by `it%(i,4)` and is
  gone, other kinds "YOU CANNOT USE THE … HERE."; any other key only closes it.
- Door lock by item (7170-7178): the step into the lock is blocked while the party does not carry the item (the lock's
  text); with the item that step unlocks it ("YOU UNLOCK IT WITH THE …", the item is used up if the lock says so) and
  the next step passes.
- Give (event kind 10, 7395): the item goes into the first free slot (the event's text); with a full pack "YOUR PACK IS
  FULL." and a `once` give stays.
- Demo items: rusty key (main level 8,3, behind the magic barrier; opens the door 7,3 on the level above and stays in
  the lock), healing potion (start room 5,12, heals 8), short sword (yard 16,3, damage 4), blue gem (behind the grating
  17,6, not reachable: shows the "draw content" flag), leather armour (armour 2; from the chest at 7,1 behind the locked
  door, give, once). Test: `node wire/test/vice_demo.js --game demo-vector --blitz --sprites --styles --tour items`
  (114 prompts, the popup compared too).
- Open (user decisions): the look of the popup and the messages, the keys G / I, no drop, what equipment does (combat:
  E4).

## State (2026-12-03, build 045: items, E3)

- Items on the floor, pick up, inventory, equipment, door lock by item, give (section "Items"); four item sprite sets
  besides the goblin. Behaviour of the existing tours unchanged except where they pass an item (the "you see" message,
  the items in view); all prompts of all tours equal to the model (default, levels, events, items, automap, levelmap,
  burst 3, sound; Blitz! and interpreted). Time per animated key, Blitz!: default 426 ms, levels 518, events 509, items
  508 (build 044: 422 / 515 / 509); interpreted default 731, levels 798, events 803, items 811 (715 / 781 / 789). Bank 1
  data end `$70C3`, 3 901 bytes free to `$8000` (was 5 194): sprite sets 3 886 bytes, `game.res` 1 229 bytes. BASIC
  variables at the end of the items tour (Blitz!): scalars 539 bytes, arrays 1 292, string heap 733, 4 604 bytes free.
  Program 8 739 bytes interpreted, ≈ 21 190 bytes compiled. Disk `build/demo-vector/vector-demo-blitz-045.d81`.

## State (2026-12-03, build 044: B1c follow-up)

- Goblin step (line 3100) writes only cell and phase with an empty-parameter `DOBJ` (`dobj g,c,,,ph`, B1-12, `dbebasic`
  v1.1; line 12 asks for at least v1.1); the converter keeps only the RREG results that may be read and splits words
  faster (spec B1 "Result B1c follow-up"). Behaviour unchanged (default, levels, events, automap, levelmap tours: all
  prompts equal). Time per animated key, Blitz!: default 422 ms, levels 515, events 509 (E2: 421 / 514 / 508, B1c: 427 /
  520 / 514); interpreted 715 / 781 / 789. Program 6 790 bytes interpreted, 19 810 bytes compiled; bank 0 `$3800`–`$3BCA`
  holds `dbebasic` in the interpreted build. Disk `build/demo-vector/vector-demo-blitz-044.d81`.

## State (2026-12-03, build 043: DBE keywords, B1c)

- The template uses the DBE keywords (section "Events", template rules; spec
  [docs/specs/B1-basic-extension.md](../docs/specs/B1-basic-extension.md) "Result B1c"). Behaviour unchanged (all
  `vice_demo.js` tours, interpreted and Blitz!, all prompts equal). Time per animated key (VICE, sprites + styles):
  Blitz! default 427 ms (421 at build 042), events 514 (508), levels 520 (514); interpreted default 720 (806 before),
  events 794 (887), levels 786 (878). Program 6 764 bytes interpreted (was 7 514), 19 908 bytes compiled (was 19 314);
  bank 1 layout unchanged (data end `$6BB6`, 5 194 bytes free to `$8000`); bank 0 `$3800`–`$3BBB` holds `dbebasic` in the
  interpreted build.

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
