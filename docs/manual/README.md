# dbew manual: making a game with the editor and BASIC

As of build 045 / E3 / B1c (2026-12-04).

This manual shows how to make a game on the wireframe engine `dbew` for the Commodore 128: the levels and all game data
in the dbew editor (Part A), and a BASIC program that grows step by step into a playable game (Part B). It covers only
what exists today; monsters, sprite import, loot and combat (E4) follow later (chapter C1).

You need: BASIC 7 (you know it), VICE 3.10 (`x128`), Node 24 or newer, this repository and VDC-BASIC v3
(`~/git/vdc-basic`). No assembly, no engine internals.

Both parts use one small game, the tutorial project [tutorial/game.toml](../../tutorial/game.toml): two levels joined by
stairs, a sign, a pressure plate and a magic barrier, a secret wall, a dart trap, a fountain, a teleport, a lever in the
cellar that opens a grating upstairs, a door that needs a key, a chest, and five items. Part A tells how this project is
made in the editor; Part B programs exactly this data.

> **Presentation is the game's choice.** The HUD (position line and hit points), the message area, the HP rules, the
> keys and the popups (automap, level question, inventory) are the tutorial's / demo's choice, written in BASIC; change
> them in your game. Neither the engine nor the editor knows about them: the engine draws the 3D view and the automap
> and runs the map functions, the editor makes the data. Everything a player sees around the view is your program.

## Contents

### Part A: the editor

| Ch | Topic |
|---|---|
| [A1](a1-getting-started.md) | getting started: tools, serving the repository, opening a project, a quick look, the window, starting an own game by copying, save and undo |
| [A2](a2-maps.md) | maps: map list, selection, quick tiles, copy / paste, resize, outside tile, start, automap marker |
| [A3](a3-tiles.md) | tiles: wall style per face, floor, ceiling, flags, automap glyph |
| [A4](a4-3d-view.md) | the 3D view: the engine's model, walking in the editor, the automap; events do not run |
| [A5](a5-texts-flags.md) | texts and flags: ids, numbers = file order (`tx$()`, `fl%()`) |
| [A6](a6-events.md) | events: common options, one section per kind, target cells, tile changes |
| [A7](a7-items.md) | items: the Items tab, extra fields, items on the floor and in events |
| [A8](a8-by-hand.md) | by hand: `[view]` and `[sprites.*]` in the TOML, checking a sprite set |
| [A9](a9-problems-budget-build.md) | problems, budget, building the disk, running it in VICE |

### Part B: the BASIC tutorial

| Ch | Step | Topic |
|---|---|---|
| [B0](b0-toolchain.md) | – | build and boot, the edit-build-run cycle, builder markers, bank 0 and bank 1 |
| [B1](b1-first-view.md) | 1 | the first view: memory set-up, loading the lib, `DINIT`, `DMAP`, `DGEOM`, `DSCREEN`, `DVIEW` |
| [B2](b2-walking.md) | 2 | walking: the main loop, `DMOVE`, intermediate frames, type-ahead, step sound, position line |
| [B3](b3-automap.md) | 3 | the automap: `DAMINIT`, `DAMDRAW`, a popup over the view |
| [B4](b4-game-data.md) | 4 | game data: `game.res`, the fixed DIM lines, `DRES`, the message area, text events, the dispatcher |
| [B5](b5-events.md) | 5 | more events: trap, heal, switch, secret wall (`DSETCELL`), door lock, teleport (`DSETPOS`), BASIC hook |
| [B6](b6-levels.md) | 6 | levels: all levels in VRAM (`DVCOPY`), the level question, the level change, waiting tile changes |
| [B7](b7-items.md) | 7 | items on the floor: sprite sets, `DSPRITES`, `DITEM`, the content byte, taking (`DCELL`, `DSETITEM`) |
| [B8](b8-inventory.md) | 8 | the inventory: popup, use and equip, extra fields, lock by item, give |
| [B9](b9-compiling.md) | – | compiling with Blitz! |
| [B10](b10-to-the-template.md) | – | from step 8 to the demo's template, where your own rules go |
| [C1](c1-whats-next.md) | – | what comes with E4 |

## State per chapter

| Chapter | As of |
|---|---|
| A1–A9 | build 045 / E3 / B1c, editor screenshots `docs/manual/tools/shots.sh` |
| B0–B10 | build 045 / E3 / B1c, steps 1–8 tested (`wire/test/vice_tutorial.js`) |
| C1 | E3 (placeholder) |

When `demo-vector/demo.bas`, the DBE keywords (`engine/dbebasic.s`) or the editor tabs change, update the chapter named
here (rule in [AGENTS.md](../../AGENTS.md)): the BASIC side is Part B (B4–B8 follow the template line by line), the
keywords B1–B8, the editor tabs Part A.

## The tutorial files

| Path | Content |
|---|---|
| [tutorial/game.toml](../../tutorial/game.toml) | the tutorial project (its view, tile set and item pictures come from `demo-vector/`) |
| [tutorial/steps/](../../tutorial/steps/) | the listings `01-view.bas` … `08-inventory.bas` |
| [tutorial/steps.json](../../tutorial/steps.json) | per step: the test tour and its checkpoints, the lines that differ from `demo-vector/demo.bas` and the lines changed from the step before, each with its reason |
| [tutorial/build.js](../../tutorial/build.js) | `node tutorial/build.js --step N [--blitz]` (one step), `node tutorial/build.js --all` (every step and the collection disk) |
| [wire/test/vice_tutorial.js](../../wire/test/vice_tutorial.js) | VICE test of the steps (`--step N`, `--blitz`, `--shots docs/manual/img`) |
| [tools/sync.mjs](tools/sync.mjs) | copies the listings into the chapters (`node docs/manual/tools/sync.mjs`) |
| [tools/shots.sh](tools/shots.sh) | the editor screenshots `img/ed-*.png` of Part A (headless Chrome; `docs/manual/tools/shots.sh [NAME ...]`) |
| `tools/js/test/manual.test.js` | static checks of this manual (`cd tools/js && node --test test/manual.test.js`) |

Disks (in `build/manual/`, not in git): `tutorial-sN.d81` boots straight into step N; the collection disk
`tutorial-NNN.d81` (NNN = build index) holds every step as `STEP1` … `STEP8`: `RUN"BOOT"`, then `RUN"STEP4"`.

## References

The manual links to the references instead of copying them:

| Topic | Reference |
|---|---|
| editor keys, panels | [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md) |
| keyword syntax, Blitz! conversion | [docs/dbebasic.md](../dbebasic.md) |
| template rules, reserved arrays | [demo-vector/README.md](../../demo-vector/README.md) |
| project schema, events, items | [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) sections 2.1, 5.1, 6.1 |
| `[view]`, the lib, `game.res` / RESFILL | [docs/specs/W1-wireframe.md](../specs/W1-wireframe.md) |
| VDC-BASIC commands | `~/git/vdc-basic/docs/reference/commands.md` (VDC-BASIC repository) |
