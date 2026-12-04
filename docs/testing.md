# Testing: which tests a change needs

As of 2026-12-01 (moved here from `AGENTS.md`). Rules for agents (only relevant tests, no sleeps, own VICE ports) stay in
`AGENTS.md`; this file holds the commands, the run times and the per-change selection.

## Wireframe lib `dbew` and the vector demo

- `node wire/test/sim_view.js` — sim65 parity with `wire.js` (bitmap, row masks, attributes, sprite count) for 17 configs (`wire/test/views.js`; `demo*` follow `demo/wire/view.toml`), plus boundary, loader and limit checks; prints cycles per render. `--only <config>`, `--full --no-cycles`, `--max`, `--phases`.
- `node wire/test/sim_amap.js` — sim65 test of the automap module (`wire/amap.s`, F 17 / 18) against `tools/js/core/amap.js`: VRAM writes (bitmap and attribute rows), marking and return codes, 189 scenes / 2 206 AMDRAW, ≈ 5 s (own build `wsim-am.prg` with `-DSIM -DSIM_AM`; `--seed N`, `--random N`).
- `node wire/test/vice_wire.js --mode full --plain` — the lib in VICE (VRAM, registers, transfer extents, accesses) for hires, double, small.
- `node wire/test/vice_demo.js --blitz --sprites --styles` — key tour of the demo, both VRAM pages compared with the model at every prompt, ms per animated key; `--z64k --shots DIR --at 0,11,22,29` for Z64K screenshots (visual checks only there).
- Vector demo game (data in `demo-vector/game.toml`): `node demo-vector/build.js --blitz` (wrapper of `node tools/js/cli/dbew-build.js demo-vector/game.toml`, `--no-index` / `--out DIR` for comparison builds); test `node wire/test/vice_demo.js --game demo-vector --blitz --sprites --styles`. `--stop` holds RUN/STOP down from the first prompt on (the game must ignore it); `--esc` emulates one RUN/STOP press
and expects ESC (27) in the keyboard buffer (DBE keyboard helper `dbe0.2.keys`). `--sound`: step / turn sounds per prompt
against the model (watch on `$D40F`). `--tour levelmap`: automap before and after
a level round trip (levels kept in VRAM by VCOPY). `--tour events` (E2): every event kind of `game.toml` (texts in the
message area, trap / heal HP, plate + door lock, secret wall, teleports, BASIC hook, lever on another level), 178 prompts,
≈ 13 s Blitz! / 17 s interpreted; since E2 the model also compares the text rows (position line, HP, message area) and the
font at VRAM 40960; `--dry` runs the model alone (path, events, messages; `--png FILE` page render).
`node wire/test/vice_resfill.js [--blitz]`: RESFILL F 21 (set-up loader) with the game.res of `demo-vector/game.toml` in
VICE, both modes, ≈ 3 s each (after `wire/build.sh`). `node wire/test/vice_vcopy.js` (`--z64k`): VCOPY F 19 in VICE / Z64K. After changing AM_RAYS in tools/js/core/amap.js:
`node wire/proto/gen_amap_reveal.mjs` (regenerates wire/amap_reveal.inc), then `node wire/test/sim_amap.js`.
- `node wire/test/prof_view.js <config>` — cycle profile per routine.
- VICE monitor ports 6640–6644 (`--port`, `DBE_VICE_PORT`), never 6510; event driven, no sleeps; kill only own PIDs.
  `wire/test/vice_tutorial.js` (tutorial steps of the manual) uses 6645–6649.
- Record new timings in the spec section of the change (with commit and date); baselines come from there.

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
| `tools/js/core/project.js`, `dbewres.js`, `tools/js/cli/dbew-*.js` (dbew game project, events / game.res, builder; E1 E0 / E2) | `cd tools/js && node --test test/project.test.js` (DWG / SW hashes of build 040, DMP hashes of E3, game.res bytes, items); events / game.res / template: `vice_demo.js --game demo-vector --blitz --sprites --styles --tour events` and `--tour items` (E3: pick up, inventory popup, equipment, lock by item, give) (+ interpreted), `vice_resfill.js` when the resource format changes; builder changes: comparison build with `--no-index --out DIR` against the previous builder (files byte-identical; Blitz! output differs between runs by design, compare `demo-blitz-src.prg`), then `vice_demo.js --game demo-vector --blitz --sprites --styles` (default and `--tour levels`) | ≈ 3 s (m); build ≈ 5 s, VICE ≈ 10 s per tour (m) | sim65, Z64K |
| `tools/dbew-editor/` (dbew editor app, E1 / E2 / E3), `tools/js/core/gridsel.js` / `mapcells.js` / `dbewlayout.js` / `wpage.js` | `tools/dbew-editor/smoke.sh [SHOTDIR]` (headless Chrome: view CRC against the model, scripted edit / undo / walk, event add / form / pick, text rename, Texts / Flags tabs, E3: a view with an item against the model, Items tab, item add / on a cell / rename / lock by item / delete; ≈ 15 s, but ≈ 25 s per Chrome start on 2026-12-03 when the page comes over HTTP: Chrome waits that long before its first request, the editor itself loads in < 1 s) plus `cd tools/js && node --test test/dbew-editor.test.js test/project.test.js`; `dbewlayout.js` changes: also the builder comparison build of the row above | ≈ 5 s + ≈ 2 s (m) | sim65, VICE |
| `tools/web/` (editor app, P8) | `tools/web/smoke.sh` (headless Chrome) plus the `tools/js` tests of the core modules it uses | ≈ 2 s (m) | sim65, VICE |
| `tools/js/` infrastructure (io, cli) | `cd tools/js && node --test` (all, ≈ 1 min) | ≈ 1 min (m) | sim65, VICE |
| `wire/amap.s`, `tools/js/core/amap.js` (automap module) | `node wire/test/sim_amap.js` (≈ 5 s) | ≈ 5 s (m) | VICE |
| `wire/wlib.s` RESFILL (F 21, LDR) | `node wire/test/vice_resfill.js` and `--blitz`; `vice_demo.js --game demo-vector --blitz --sprites --styles --tour events` | ≈ 3 s each + ≈ 13 s (m) | sim65 view sets (RESFILL is not in a render path), Z64K |
| `wire/*.s`, `tools/js/core/wire.js` / `wspr.js` (wireframe view `dbew`) | `node wire/test/sim_view.js` (all configs, ≈ 3–5 min; `--only <config>` while iterating, `--full --no-cycles --only demo-styled-col-spr` before commit); for lib layout / transfer / VDC: `node wire/test/vice_wire.js --mode full --plain`; for demo.bas or MOVE / animation: `node wire/test/vice_demo.js --blitz --sprites --styles` (prints ms per animated key, record in the spec); look only in Z64K (`vice_demo.js ... --z64k --shots DIR --at 0,11,22`) | sim ≈ 4 min (m), vice_wire ≈ 3 min (e), vice_demo ≈ 2 min (e) | DBE engine tests (but check `dbe0.2.lib` md5 unchanged when `engine/map.s` changes) |
| `engine/dbebasic.s`, `engine/dbebasic.txt` (BASIC extension, B1) | `cd tools/js && node --test test/dbebasic.test.js` (token file against the source tables, token bytes, table order, no prefix of a BASIC 7 / VDC-BASIC keyword); `node test/vice_dbebasic.js` (every keyword against its SYS / POKE form: parameter block, A/X/Y, object list, whole VRAM; error cases; LIST and keyboard round trip of all keywords; `--verbose` lists every step); since B1c the interpreted template runs on the extension: when a keyword's behaviour changes also `node wire/test/vice_demo.js --game demo-vector --sprites --styles` (default, `--tour events`) | ≈ 1 s + ≈ 10 s (m) | sim65, Z64K |
| `tools/js/core/dbebasic.js`, `tools/js/cli/dbebasic.js` (keyword converter for Blitz!, B1b) | `cd tools/js && node --test test/dbebasic-convert.test.js` (converted text of every keyword, table = `dbebasic.s` descriptors, empty parameters, refusals, the RREG liveness analysis); `node test/vice_dbebasic_blitz.js` (keyword pass interpreted = converted interpreted = converted Blitz!: parameter block, A/X/Y, object list, VRAM); builder step changes: comparison build of `demo-vector` with `--no-index` (since B1c `demo.bas` uses the keywords: compare `demo-dbe.bas` / `demo-blitz-src.prg` with the previous converter) and `vice_demo.js --game demo-vector --blitz --sprites --styles` (default, `--tour events`) | ≈ 1 s + ≈ 14 s (m) | sim65, Z64K |
| `docs/manual/`, `tutorial/` (manual, tutorial game and steps, M1) | `cd tools/js && node --test test/manual.test.js` (listings in the chapters = files, declared changes / differences from `demo.bas` in `tutorial/steps.json`, template lines, keywords, links, "as of" lines, presentation rule); when a step, `tutorial/game.toml`, `steps.json` or the template changes: `node wire/test/vice_tutorial.js` (all steps interpreted, every prompt's page against the model, the checkpoints of `steps.json`; ports 6645–6649) and `--step 8 --blitz`; `--collection build/manual/tutorial-NNN.d81` for a collection disk; `--shots docs/manual/img` regenerates the C128 screenshots (VICE's own VDC rendering) | ≈ 2 s + ≈ 24 s + ≈ 8 s (m) | sim65, Z64K |
| Docs or specs only | none (chapters of `docs/manual/`: `manual.test.js`) | 0 | everything |

Notes on the table: paths refer to the respective repo (engine = dungeonboringengine, VDC-BASIC = vdc-basic). The rows
"`game/crawl.bas`" refer to the original Crawl 128 game (dungeoncrawlerjam2025); the current games are the vector demo
(`demo-vector/`, tests above) and Crystal Crypt (`~/git/dbe-crypt`, its own `AGENTS.md`: build with `--blitz --test`,
bot `tools/vice_play.js --bot levels/walkthrough.json`). When `engine/map.s` changes on purpose for both engines (as
SETITEM, 2026-12-01), run the DBE rows for `lib.s` set functions, the `dbew` rows and the Crypt bot.
