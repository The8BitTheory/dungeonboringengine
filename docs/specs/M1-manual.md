# M1: dbew user manual (editor + growing BASIC tutorial)

State: plan approved 2026-12-04 (editor E3, BASIC extension B1c, demo build 045). Plan drafted by Fable, decisions by
the user (section 6).

## 1. Goal

A task-oriented manual: how to make a dbew game with the editor (maps and all game data), and a BASIC program that
grows step by step on top of VDC-BASIC and the dbebasic keywords into a playable game. It covers only what exists now;
E4 (monsters, sprite import, loot, combat) is a placeholder chapter that grows later.

Audience: a jam participant who knows BASIC 7 and has VICE, Node and the repository, but no assembly and no engine
internals.

## 2. Layout

```
docs/manual/
  README.md            contents, state table per chapter ("as of build NNN / E3 / B1c"), presentation rule box
  a1-…a9-*.md          Part A: the editor
  b0-…b10-*.md         Part B: the BASIC tutorial
  c1-whats-next.md     E4 placeholders
  img/                 ed-*.png (editor, headless Chrome), c128-*.png (VICE's own VDC rendering)
  tools/shots.sh       editor screenshot regeneration
  tools/sync.mjs       copies listings into chapters (<!-- listing: NAME.bas -->), diffs for steps >= 2
tutorial/              the tutorial game project (own project, derived from demo-vector)
  game.toml            format = "dbewgame"; its tile sets, view styles and sprites taken from demo-vector
  steps/01-view.bas … 08-inventory.bas
  steps.json           per step: keys of the test tour, checkpoints, lines that differ from demo.bas (with reason)
  build.js             node tutorial/build.js [--step N] [--blitz] [--all]
wire/test/vice_tutorial.js        VICE test of the steps
tools/js/test/manual.test.js      static checks
```

Precedent: `~/git/vdc-basic/docs` (numbered chapters, `listings/`, `sync.py`, `img/`).

The manual links to the reference, it never copies it:

| Topic | Reference |
|---|---|
| editor keys, panels | `tools/dbew-editor/README.md` |
| keyword syntax, Blitz! conversion | `docs/dbebasic.md` |
| template rules, reserved arrays | `demo-vector/README.md` |
| project schema, events, items | `docs/specs/E1-dbew-editor.md` 2.1, 5.1, 6.1 |
| `[view]`, lib, `game.res` / RESFILL | `docs/specs/W1-wireframe.md` |
| VDC-BASIC commands | `~/git/vdc-basic/docs/reference/commands.md` |

**Wording rule:** HUD, message area, HP rules, keys and popups are "the tutorial's / demo's choice, written in BASIC;
change it in your game", never engine or editor behaviour (box in README.md and b4; `manual.test.js` checks it).

## 3. Tutorial project

`tutorial/game.toml` is a small game of its own, built on the demo's assets (tile sets, `[view]` styles, sprite sets;
copied or referenced by relative path). Contents (enough for every chapter, nothing more): two levels (a link
between them), a sign text and a once text, a flag with a pressure plate / lever, a secret wall, a trap and a heal,
a teleport, a door locked by flag and one locked by item, items (key, potion, weapon, armour, a gem) with a chest that
gives one. No objects / goblins (E4).

Part A tells how this project is made in the editor, chapter by chapter (a1 starts it by copying `demo-vector/` and
trimming; the editor has no "new project"). Part B programs exactly this data.

## 4. Part A: the editor

| Ch | File | Content | Screenshots |
|---|---|---|---|
| A1 | `a1-getting-started.md` | tools, serving the repo, opening the folder, quick look, Pages URL, window tour, start an own game by copy, save / undo | overview |
| A2 | `a2-maps.md` | map list, selection, quick tiles, copy / paste, resize, outside tile, start, automap marker | selection |
| A3 | `a3-tiles.md` | tile = wall style per face, floor, ceiling, flags, glyph; add / rename / delete, preview | tiles tab |
| A4 | `a4-3d-view.md` | walk W S A D Q E, automap M, the view is the normative model, events do not run | walk, automap |
| A5 | `a5-texts-flags.md` | texts and flags, numbers = file order (`tx$(n)`, `fl%(f)`), generic preview | texts, flags |
| A6 | `a6-events.md` | common options, one subsection per kind, target pick, tile changes, order, grid letters; `monster` = E4 | one per kind |
| A7 | `a7-items.md` | Items tab, `item_fields`, item on a cell, lock by item, give, limits | items tab, item on floor |
| A8 | `a8-by-hand.md` | `[view]` and `[sprites.*]` in the TOML (editor keeps comments); sprite import = E4 | sprite check |
| A9 | `a9-problems-budget-build.md` | problems, budget, build, d81, run in VICE / Z64K | problems (broken copy in a temp dir) |

Screenshots: `docs/manual/tools/shots.sh`, same headless Chrome call as `smoke.sh` (`unset DISPLAY`,
`DBUS_SESSION_BUS_ADDRESS=disabled:`), opens `tutorial/game.toml`; editor URL parameters `map=ID` (shown map) and
`row=ID` (selected row of the Texts / Flags / Items / Tiles tab) are added for it (approved).

## 5. Part B: the BASIC tutorial

Steps build against `tutorial/game.toml` with `node tutorial/build.js --step N` (needs `dbew-build.js --program FILE` /
`build({program})`, approved). They keep the template's line numbers and variable names (2000 main loop, 6800
automap, 6900 / 7000 levels, 7200–7480 events and messages, 9600 status, 9700–9855 items); a line shared with
`demo-vector/demo.bas` is identical or listed in `steps.json` as differing, with the reason. Every step keeps `16 @mem`,
the exact line 1 (`1 poke 57,0:poke 58,<n>:clr:trap 9000`) and `2000 getkey k$` (key hook, Blitz!); listings are
Blitz!-safe (no `za zx zy z0`–`z9`, no `Q0`–`Q9`, no names starting with a keyword).

| Step | Chapter, listing | Teaches |
|---|---|---|
| – | `b0-toolchain.md` | build and boot, edit-build-run cycle, `@mem` `@I:` `@S:` `@N:`, bank 0 / bank 1 |
| 1 | `b1-first-view.md`, `01-view.bas` | memory set-up, loading the lib, DINIT, DMAP, DGEOM, DSCREEN, one DVIEW, error lines |
| 2 | `b2-walking.md`, `02-walk.bas` | main loop, DMOVE, results in variables, intermediate frames, type-ahead, step sound, position line |
| 3 | `b3-automap.md`, `03-automap.bas` | DAMINIT, DAMDRAW marking and popup |
| 4 | `b4-game-data.md`, `04-resources.bas` | `game.res`, DIM lines 44 / 45, DRES, no CLR afterwards, message area, dispatcher: text, once, flags, use trigger |
| 5 | `b5-events.md`, `05-events.bas` | trap, heal (example rules), switch, secret wall (DSETCELL), lock by flag, teleport (DSETPOS), BASIC hook |
| 6 | `b6-levels.md`, `06-levels.bas` | all levels into VRAM (DVCOPY), link, question popup, level change, deferred tile changes |
| 7 | `b7-items.md`, `07-items.bas` | sprite sets, DSPRITES, DITEM, content byte, "you see", take (DCELL, DSETITEM) |
| 8 | `b8-inventory.md`, `08-inventory.bas` | inventory popup, use / equip, extra fields, lock by item, give |
| – | `b9-compiling.md` | Blitz!: `--blitz`, converter, rules, timing |
| – | `b10-to-the-template.md` | step 8 against `demo.bas` (generated from `steps.json`), where own rules go (hook 8500, HP 0, combat) |

Interpreted first (readers LIST and change it); step 8 also tested with Blitz!. DOBJ / DOBJN come with E4 monsters.

Disks: `build/manual/tutorial-sN.d81` per step (not committed, no index), and one collection disk
`build/manual/tutorial-NNN.d81` (build index) with all steps and the shared data; the manual names the RUN command
per step.

## 6. Decisions (2026-12-04)

1. Own tutorial project (may build on the demo's assets), not the demo's `game.toml`.
2. `dbew-build.js --program` and the editor parameters `map=` / `row=`: approved.
3. One d81 per step plus a collection disk.
4. Objects / goblins left out until E4.
5. C128 screenshots must be accurate: taken from VICE's own VDC rendering (monitor `screenshot` of the VDC window),
   not from a VRAM dump rendered by own code. (Visual correctness tests stay in Z64K.)

## 7. Verification and maintenance

- `tools/js/test/manual.test.js` (seconds): listings in chapters equal their files; step N keeps step N−1's lines
  unless declared changed; shared lines equal `demo.bas` or are listed; lines 1, 16, 44, 45, 46 equal the template;
  every keyword of `engine/dbebasic.txt` is used or listed as not in the tutorial (DLIB, DOBJ, DOBJN until E4);
  relative links and images exist; every chapter has its "as of" line; the wording rule box exists.
- `wire/test/vice_tutorial.js`: ports 6645–6649 (`--port`, `DBE_VICE_PORT`); event driven (break at GETIN `$FFE4`,
  prompt = BASIC line 2000 / 6950 and empty key buffer; any other stop fails and dumps the screen; timeout only as a
  guard); keys via `$034A` / `$D0`; per step the tour and checkpoints of `steps.json` (pose, view of the shown page
  against `wire.js` render / `wpage.js`, VRAM text cells against the font in VRAM, HP range, popup); `--step N`,
  `--blitz`, `--shots docs/manual/img`. About 5–15 s per step. Not reusing `build({trapexit})` (stale: it expects
  `9000 trap:slow:`, demo.bas has `9000 trap:gosub 8995:slow:`).
- `docs/testing.md` row; `AGENTS.md` rule: a change to `demo.bas`, the keywords or the editor tabs updates the manual
  chapter named in `docs/manual/README.md`.
- E4 growth: `a10-monsters.md`, `a11-loot.md`, sprite import moves out of A8, new steps for objects / monsters and an
  example combat.

## 8. Order

1. Skeleton (README, c1 stub, links), this spec.
2. `--program`, `tutorial/game.toml`, `tutorial/build.js`, `steps.json` schema, `sync.mjs`.
3. `vice_tutorial.js`, proven on step 1.
4. Steps 1–3 + b0–b3; 5. steps 4–6 + b4–b6; 6. steps 7–8 + b7–b8; 7. b9, b10, `manual.test.js`, collection disk.
8. Editor `map=` / `row=`, `shots.sh`, `ed-*.png`; 9. Part A a1–a9 (parallel to 5–7 once 2 exists).
10. `docs/testing.md`, full run, read-through against the wording rule.

## 9. State (2026-12-04, Part A added the same day)

Order items 1–10 done. Items 1–7 (Part B): commits `6558b2b` (`--program`), `c4d5433` (tutorial project, steps,
`build.js`, `steps.json`, `vice_tutorial.js`), `4a1cab8` (skeleton, b0–b10, c1, `sync.mjs`, `manual.test.js`,
`--collection`) and the follow-up. Items 8–10 (Part A, 2026-12-04): commit `0e0280a` (editor `map=ID` / `row=ID`; `row`
on the Tiles tab takes `TILE` or `SET.TILE`), then `docs/manual/tools/shots.sh` with 22 screenshots `img/ed-*.png`, the
chapters a1–a9, `docs/testing.md` rows.

- Part A: every coordinate, id and event of the walkthroughs is the tutorial's (`tutorial/game.toml`); E4 items (monster
  events, sprite import, Styles tab) are marked as future; `[view]` and `[sprites.*]` are hand-edited TOML (a8). Read
  through against the wording rule (HUD, message area, HP, keys, popups = the tutorial's BASIC).
- `shots.sh` (≈ 18 s for all 22): headless Chrome as `smoke.sh`, own `http.server` on a free port over a temp web root
  (symlinks to `tools/`, `tutorial/`, `demo-vector/`, `build/` and the broken copy `broken/game.toml`: leather armour on
  a cellar floor cell, an unused flag, the stairs link as `ladder_down` → three warnings). The header shows the server's
  port, so a regenerated PNG differs in those pixels even when nothing else changed.
- `manual.test.js` checks in addition: every picture of `img/` is shown in a chapter, every row of the `shots.sh` table
  has its `img/ed-*.png`.
- Fixed on the way: b4 claimed an editor warning for texts longer than two message lines; the editor only counts the
  characters (the header comment of `tools/dbew-editor/js/records.js` still mentions a width check: stale).
- Not done: Z64K is named in a9 only as the repository's visual check emulator (no command line given: its options are not
  documented in the repository). Item 10's run: `manual.test.js` and `smoke.sh`; `vice_tutorial.js` not rerun
  (`tutorial/` and `demo-vector/` unchanged).
- Tests (Part B): `vice_tutorial.js` all 8 steps interpreted ≈ 24 s (1–6 s per step, 216 prompts, 76 checkpoints), step 8 with
  Blitz! ≈ 8 s (build 3.4 s), `--collection build/manual/tutorial-003.d81` ≈ 24 s; `manual.test.js` ≈ 2 s. Collection disk
  `build/manual/tutorial-003.d81`.
- How the test works (beyond section 7): the model page is `wpage.page()` of `wire.js render()` at the lib's pose
  (`pos` / `vdir` of `wlib.lbl`), with the map and its content layer read from the DMP slot in bank 1 (so tile changes,
  taken items and seen bits need no game model in the test); the level is identified by its DMP header. Errors: break at
  the BASIC 7 error handler `$4D3F` (X ≥ 128 is READY / END) and, for Blitz!, at the runtime's handler (vector `$0300` at
  the first prompt); the end at the main loop `$4DC6` once the step program is in memory (compared with `demo.prg`).
- Screenshots: monitor `screenshot "file" 2` of x128 with `-80col` gives the VDC canvas; in warp mode it holds a stale
  frame, so the test leaves warp for 4 Kernal IRQs first. The PNG is cropped to the left half of the screen (320 × 200,
  the game's area) and doubled in height.
- Decisions within the spec: steps 4–5 have a placeholder line `2144 rem …` (declared); item locks stay locked before
  step 8 (`7174`, declared); the collection disk's `BOOT` ends with `NEW` (the reader types `RUN"STEPn"`), program names
  `STEP1` … `STEP8`, file `tutorial-NNN.d81` with the counter `tutorial/.build-index`.
