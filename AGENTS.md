# Notes for agents

## What this is, and how to split the work between BASIC and assembly

DBE (dungeonboringengine) is a game engine for the Commodore 128, designed to be used from **BASIC 7**. Games are
always written in BASIC (usually compiled with Blitz!); the engine is machine code called with `sys 3331,f,x,y`.

- BASIC is by nature the slowest part of the game loop. That matters only where functionality written in BASIC can,
  from an architectural point of view, sensibly be expressed as machine code. Speed alone is not a reason to move game
  logic into the engine.
- Machine code is for two things: making low-level hardware access optimal (VDC, MMU, memory transfers) and covering
  expensive calculations (the 3D view, its geometry and drawing).
- Everything the BASIC programmer has to control stays visible and reachable from BASIC: game rules, level changes,
  triggers, menus, what counts as seen or used. Do not hide such decisions inside machine code. When an engine
  function covers a common case automatically, BASIC must still be able to override it (example: `SETITEM` keeps the
  automap bits by default, and Y lets BASIC clear them).
- Code lives in the RAM bank where the data it mainly works on lives (bank 1: maps, geometry, frame buffer, tables;
  bank 0: parameter block, stub, BASIC side). Exceptions (I/O below `$D000`, common RAM) are documented in the spec.

Two views exist: the textured DBE lib (`engine/`, used by Crystal Crypt in `~/git/dbe-crypt`) and the wireframe /
vector lib `dbew` (`wire/`). **`dbew` is the engine for the DCEX jam 2026** (12–20 Dec 2026; limits: < 100 000 logical
pixels, ≤ 64 colours; engine preparation only before the jam, no generative AI during it). Its game is `demo-vector/`.

## Repository map

| Path | Content |
|---|---|
| `engine/` | DBE lib 0.2: `stub.s` (bank 0 stub `$0D00`, parameter block `$0C00`), `lib.s`, `view.s`, `map.s` (map functions, **shared with `wire/`**), `keys.s` (keyboard helper `dbe0.2.keys` for all games: RUN/STOP off / as ESC), `dbebasic.s` (BASIC keywords for the lib calls, bank 0 `$3800`, `docs/dbebasic.md`; token file `dbebasic.txt`), `build.sh` |
| `wire/` | `dbew`: `wlib.s` (API), `render.s`, `w4.s`, `color.s`, `xfer.s`, `pit.s`, `amap.s` (automap module), `mode_d.*` / `mode_h.*`, `wlib.cfg`, `build.sh`; `wire/test/` tests, `wire/proto/` prototypes |
| `tools/js/core/` | normative JS models (asm output must be byte-identical): `view.js`, `move.js`, `map.js`, `wire.js`, `wspr.js`, `amap.js`, `project.js` (dbew game project, E0 of `docs/specs/E1-dbew-editor.md`), `dbewres.js` (events, texts, flags, `game.res`, E2), `dbebasic.js` (DBE keywords → POKE / SYS for Blitz!, B1b; CLI `tools/js/cli/dbebasic.js`), … |
| `tools/js/cli/dbe.js`, `tools/web/` | command line and browser editors (`docs/tools-manual.md`) |
| `tools/dbew-editor/` | dbew game editor (browser, E1 of `docs/specs/E1-dbew-editor.md`; `README.md` there, `smoke.sh`) |
| `tools/js/cli/dbew-build.js`, `dbew-convert.js`, `dbew-project.js` | dbew game builder (project file -> d81), converter of separate game files, file side of the project model |
| `demo/`, `demo/wire/` | reference demos of DBE and `dbew` |
| `demo-vector/` | the vector demo game on `dbew` (branch `vector-demo`): all data in `game.toml`, program `demo.bas`; state in its `README.md` |
| `docs/manual/`, `tutorial/` | the user manual (editor + BASIC tutorial, spec `docs/specs/M1-manual.md`) and its tutorial game (`game.toml`, steps `steps/01-view.bas` … `08-inventory.bas`, `steps.json`, `build.js`) |
| `test/` | DBE engine tests (sim65 `test/sim/`, VICE scripts) |
| `docs/` | `specs/` (all results and measurements; `W1-wireframe.md` for `dbew`, `P6-engine.md` for DBE), `formats.md`, `testing.md`, `analysis/` (reviews) |

## External tools

- cc65 (`ca65`, `ld65`, `cl65`, `sim65`), Node ≥ 24 (`NODE`), VICE 3.10 (`x128`, `c1541`) in PATH; Z64K
  (`~/.local/bin/z64k`) for visual checks.
- VDC-BASIC v3: `VDCBASIC_DIR` (default `~/git/vdc-basic`), read only. Blitz!: `BLITZC` (default
  `~/git/blitz-compiler/blitz128/blitzc/js/cli.js`).

## Build

- `sh engine/build.sh` (DBE), `sh wire/build.sh` (`dbew`, both modes, all files).
- `node demo-vector/build.js --blitz` (= `node tools/js/cli/dbew-build.js demo-vector/game.toml --blitz`) → `build/demo-vector/vector-demo-blitz-NNN.d81`; `--no-index` for builds that must not consume an index. Every demo build carries its
  build index NNN; hand over a runnable d81 with the index in its name.
- `node demo/build.js`, `node demo/wire/build.js [--blitz]` for the reference demos.

## Rules

- **Tests:** run only the tests related to the change (selection table and commands: `docs/testing.md`); say which ran
  and which were skipped. Emulator tests are event driven (breakpoints, prompts), never `sleep`; a timeout is only a
  guard, and a run longer than a few minutes means something is wrong: stop it. VICE on own monitor ports 6631–6649
  (`--port`, `DBE_VICE_PORT`), never 6510; end only your own processes. VDC visuals are judged only in Z64K.
- **Measure first:** prototype the core path (sim65 or micro-benchmark, about 15–20 min) before a full implementation;
  decide on measured numbers; record results and rejected attempts with commit and date in the spec section of the
  change; take baselines from there, never re-measure old versions.
- **Shared `engine/map.s`:** `dbe0.2.lib` stays byte-identical (compare md5) unless the user decides one behaviour for
  both engines; then run the DBE tests and the Crypt bot too.
- **Design:** looks and gameplay are the user's decisions; offer options and wait instead of substituting own
  workarounds.
- **Blitz!:** `demo.bas` must stay Blitz!-compatible (no variables `Q0`–`Q9`, nor `za`, `zx`, `zy`, `z0`–`z9` of the DBE keyword converter; key reads only through the shared
  subroutines, see `demo-vector/README.md`).
- **Manual:** a change to `demo-vector/demo.bas`, the DBE keywords (`engine/dbebasic.s`) or the editor tabs updates the
  manual chapter named in `docs/manual/README.md` ("State per chapter"); listings into the chapters with
  `node docs/manual/tools/sync.mjs`; checks `manual.test.js` and `wire/test/vice_tutorial.js` (`docs/testing.md`).
- **Language:** screen texts, code comments and docs in English.
