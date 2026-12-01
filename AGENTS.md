# Notes for agents

## Repository map

| Path | Content |
|---|---|
| `engine/` | DBE lib 0.2 (textured view for VCL): `stub.s` (bank 0 stub at `$0D00`, `sys 3331,f,x,y`, parameter block `$0C00`), `lib.s`, `view.s`, `map.s` (map functions, **shared with `wire/`**), `dbe.inc`, `build.sh` → `build/dbe0.2.stub`, `build/dbe0.2.lib` |
| `wire/` | wireframe lib `dbew` (VDC 640 × 200 bitmap): `wlib.s` (API, set-up loader part), `render.s` (faces, depth pass, edge pass, sprites, thick edges), `w4.s` (openings / layer 2), `color.s` (W5 depth colours), `xfer.s` (frame buffer → VDC transfer), `amap.s` (automap module `dbew.am`, model `tools/js/core/amap.js`), `mode_d.*` / `mode_h.*` (double / hires build modules), `wbss*.s` (variables), `wlib.cfg`, `build.sh` → `build/wire/dbew.lib`, `dbew.lo`, `dbew.ini` (double) and `dbew-h.*` (hires); `wire/test/` its tests, `wire/proto/` prototypes |
| `tools/js/core/` | normative JS models and data tools: `view.js` (DBE `VIEW`), `move.js` (`MOVE`), `map.js` (DMP), `geom.js`, `tex.js`, `spr.js`, `bake.js`, **`wire.js`** (wireframe model: the asm output must be byte-identical), **`wspr.js`** (wireframe sprite sets SW) |
| `tools/js/cli/dbe.js` | command line for all tools (`node tools/js/cli/dbe.js <tool> …`, e.g. `wire build|info|sprite`); `tools/web/` browser editors |
| `demo/` | DBE demo (`build.js`, `demo.bas`, `demo.toml` = the demo map, used by both demos) |
| `demo/wire/` | wireframe demo: `build.js`, `demo.bas` (`@S:` lines only with goblins), `view.toml` (viewport, animation, styles, colours), `goblin.toml` (sprite set) |
| `demo-vector/` | vector demo game on top of `dbew` (copy of `demo/wire/` at tag `dbew-0.1`, 2026-11-29): `build.js`, `demo.bas`, `map.toml` (+ `map-up.toml`, `map-down.toml`: levels, 2026-11-30), `view.toml`, `goblin.toml`; see its README |
| `test/` | DBE engine tests (sim65 in `test/sim/`, VICE scripts) |
| `docs/specs/` | specs with all results and measurements; `W1-wireframe.md` for `dbew` (W1–W5, demo view, audits, loader, grey ramp, camera_back) |

Tags: `v0.1` (engine 0.1), **`dbew-0.1`** (wireframe view as starting point for the vector demo game). The wireframe work (branch `wireframe`) is merged into `main` (2026-11-29); the vector demo game continues on branch `vector-demo`. Current state of the game: `demo-vector/README.md` section "State".

## External tools and repos

- cc65 (`ca65`, `ld65`, `cl65`, `sim65`) in PATH; Node ≥ 24 (`NODE` overrides); VICE 3.10 (`x128`, `c1541`) in PATH; Z64K (`~/.local/bin/z64k`) for visual checks.
- VDC-BASIC v3 checkout: `VDCBASIC_DIR` (default `~/git/vdc-basic`; boot loader, `vdcbasic3.bin`, `test/blitzprep.py`), read only.
- Blitz! compiler: `BLITZC` (default `~/git/blitz-compiler/blitz128/blitzc/js/cli.js`).

## Build

- Engine: `sh engine/build.sh`. Wireframe lib: `sh wire/build.sh` (both modes and the loaders).
- DBE demo: `node demo/build.js` → `build/demo/dbe-demo.d81`.
- Wireframe demo: `node demo/wire/build.js [--blitz] [--nosprites] [--nostyles] [--nocolor]` → `build/demo/wire/dbew-demo[-blitz].d81` (builds both libs first; `--blitz`: Blitz! improved runtime, fast math auto). Demo data: map `demo/demo.toml` (abyss patched to walkable), DWG from `demo/wire/view.toml` at bank 1 `$6000`, goblins at `$4800`.
- `dbe0.2.lib` must stay byte-identical when `engine/map.s` changes for the wireframe lib (compare md5 before / after),
  unless the user decides one behaviour for both engines (as for SETITEM, 2026-12-01; then run the DBE tests and the Crypt bot).

## Wireframe tests (`dbew`)

- `node wire/test/sim_view.js` — sim65 parity with `wire.js` (bitmap, row masks, attributes, sprite count) for 17 configs (`wire/test/views.js`; `demo*` follow `demo/wire/view.toml`), plus boundary, loader and limit checks; prints cycles per render. `--only <config>`, `--full --no-cycles`, `--max`, `--phases`.
- `node wire/test/vice_wire.js --mode full --plain` — the lib in VICE (VRAM, registers, transfer extents, accesses) for hires, double, small.
- `node wire/test/vice_demo.js --blitz --sprites --styles` — key tour of the demo, both VRAM pages compared with the model at every prompt, ms per animated key; `--z64k --shots DIR --at 0,11,22,29` for Z64K screenshots (visual checks only there).
- Vector demo game: `node demo-vector/build.js --blitz`; test `node wire/test/vice_demo.js --game demo-vector --blitz --sprites --styles`.
- `node wire/test/prof_view.js <config>` — cycle profile per routine.
- VICE monitor ports 6640–6644 (`--port`, `DBE_VICE_PORT`), never 6510; event driven, no sleeps; kill only own PIDs.
- Record new timings in the spec section of the change (with commit and date); baselines come from there.


## Tests

- Only run tests related to the change. Which ones follows from the changed code and its callers. Example: a change to the VMC row loop affects the VMC/VMF/VCL/VMS tests, not the drawing tests (`VDL`/`VDR`/`VDB`), which do not use that code.
- Long runs (e.g. complete suites in Z64K) only if the change really affects them. State briefly in the report which tests ran and which were deliberately skipped.
- Do not re-measure old versions: take baseline values from the recorded results (specs, result files) and store new results there with version/checksum/date.

## Optimisations: measure first, then implement

- Before implementing, build a small prototype (core path only, e.g. in sim65 or as a micro-benchmark) and measure it on real scenes. Time box about 15–20 minutes.
- Decide on the measured number, not on an estimate from instruction counting. If the gain is small, drop it before the full implementation with all tests starts.
- Full implementation only after that, with a fixed time frame. In the report, put forecast and actual value side by side.
- Record rejected attempts with measurements and reason in the related spec so they are not repeated.

## Test selection by kind of change

Source: `dungeonboringengine/docs/analysis/fable-2026-11-26.md` 3.4. Paths refer to the respective repo (engine = dungeonboringengine, VDC-BASIC = vdc-basic, game = dungeoncrawlerjam2025). Run times: (m) measured, (d) from docs, (e) estimated. Put the commands of the matching row into every task, together with what does not run.

| Changed | Needed | Run time | Not needed |
|---|---|---|---|
| `engine/view.s`, `VIEW` parts of `lib.s` | `node test/sim/run_sim.js` (rebuilds), `node test/sim/run_crawl.js --fix --no-cycles`; at the end `node test/vice_view.js --only c --fix --no-sim` | 49 s + 5 s (m) + ≈ 15 s (m) | VDC-BASIC tests, Z64K, `vice_zp`, `vice_blitzvars`, game timing |
| `lib.s` set functions (`MAPINIT`, `GEOMSET`, `TEXSET` …) | `node test/sim/run_sim.js`; `vice_smoke.py --only c` | 49 s (m) + < 1 min (e) | full `vice_view`, demo |
| `engine/stub.s`, MMU, zero page, `dbe.inc`, `lib.cfg` (addresses) | `vice_smoke.py`, `node test/vice_zp.js` (+ `--funcs`), `node test/vice_view.js --only c --fix`, `vice_blitzvars.py`; then `vice_crawl.py` | ≈ 1 min each (e); `vice_crawl` ≈ 25 s (d) | full sim65 sets (the stub does not run there) |
| `tools/js/core/view.js` (reference) | `node --test test/view*.test.js` (in `tools/js`), `node test/sim/run_sim.js`, `node test/sim/run_crawl.js` | ≈ 10 s + 49 s + 5 s (m) | VICE |
| `tools/js/core/` tex, spr, geom, map, crawl, bake | `cd tools/js && node --test` (or the matching `test/<module>*.test.js`); if the output changes, also `view*` and for Crawl data `crawl01` | 5–60 s (m) | sim65, VICE (except format changes) |
| VDC-BASIC VMC/VMF row loop, `block_copy_target` | old-vs-new difference test (today only `build/p2f/h/diff.py`), `run.sh` with the 29 listings for VMC/VMF/VCL/VMS/VMP/VMB in VICE, the same with `-z`; `vice_crawl.py`; one timing run | VICE ≈ 2 min (e), Z64K ≈ 4–5 min (d, pro rata), 25 s (d) | RXV and drawing suites, engine sim65 |
| VDC-BASIC `VCL` dispatcher, VMS | `run.sh test/vcl-*.bas test/vms-*.bas` (VICE, + `-c`), `-z` only these; `node test/vice_view.js --only c --fix` | ≈ 1–2 min (e) + ≈ 2 min Z64K (d, pro rata) | drawing, RXV |
| VDC-BASIC `RXV` | `run_rxv.py` (VICE), `--emu z64k` | VICE < 1 min (e), Z64K 1 min 18 s (d) | everything else |
| VDC-BASIC drawing commands | `test/ref` unit tests, `run_draw.py --quick`; for acceptance the full set and once `--emu z64k` | ≈ 30 s (d), Z64K 3 min 25 s (d) | engine, game |
| VDC-BASIC only moved (size changed) | `run.sh test/smoke.bas test/layout.bas`, full `run_draw.py` in VICE, `vice_crawl.py` | ≈ 1 min (e) | Z64K |
| `game/crawl.bas` logic or AI | `vice_crawl.py`, `--timing` one run per configuration | 25 s (d) + ≈ 1–2 min (e) | engine and VDC-BASIC tests |
| `tools/web/` (editor app, P8) | `tools/web/smoke.sh` (headless Chrome) plus the `tools/js` tests of the core modules it uses | ≈ 2 s (m) | sim65, VICE |
| `tools/js/` infrastructure (io, cli) | `cd tools/js && node --test` (all, ≈ 1 min) | ≈ 1 min (m) | sim65, VICE |
| `wire/*.s`, `tools/js/core/wire.js` / `wspr.js` (wireframe view `dbew`) | `node wire/test/sim_view.js` (all configs, ≈ 3–5 min; `--only <config>` while iterating, `--full --no-cycles --only demo-styled-col-spr` before commit); for lib layout / transfer / VDC: `node wire/test/vice_wire.js --mode full --plain`; for demo.bas or MOVE / animation: `node wire/test/vice_demo.js --blitz --sprites --styles` (prints ms per animated key, record in the spec); look only in Z64K (`vice_demo.js ... --z64k --shots DIR --at 0,11,22`) | sim ≈ 4 min (m), vice_wire ≈ 3 min (e), vice_demo ≈ 2 min (e) | DBE engine tests (but check `dbe0.2.lib` md5 unchanged when `engine/map.s` changes) |
| Docs or specs only | none | 0 | everything |
