# Memory plan for dbew / demo-vector (2026-12-01)

Implementation plan for the memory review `memory-review.md` (Fable, 2026-11-30). Implemented 2026-12-01 (phases 0-4, builds
025-030).

## User decisions (2026-12-01)

| Question | Decision |
|---|---|
| BASIC variable end `$2C00` → `$2000` (7 168 bytes of variables left) | yes, after measuring the real use of the Blitz! build (phase 0) |
| Monster sprite sets resident at the same time | 3 (about 3 KB each like the goblin) |
| All levels resident (M2) | **no**: levels keep loading per level change into one DMP slot |
| `dbew.am` | own optional file, moved to `$4000` |
| `dbew.lo` and the shift tables in bank 0 | stay as documented exceptions to the bank principle (review default) |
| SETITEM | done (one behaviour for DBE and dbew, 2026-12-01) |

Consequence of "levels per load": seen cells of a level are lost on a level change unless BASIC saves them; that is a
game decision of its own (not part of this plan). M5 (MAPINIT resident) still removes the extra `dbew.ini` load.

## Target map, bank 1

| Range | Today | After the plan |
|---|---|---|
| `$0400–$1FFF` | BASIC variables (to `$2BFF`) | BASIC variables, 7 KB |
| `$2000–$3FFF` | variables; XTRA from `$2C00` (5 KB) | XTRA 8 KB: as today + map functions, MOVE, SCREENSET, VIEW head, animpose, MAPINIT |
| `$4000–$47FF` | DMP slot | `dbew.am` |
| `$4800–$7FFF` | 4 holes (5.5 KB) between DMP, goblins, AMAP, DWG | DWG, DMP slot (largest level), 3 sprite sets, packed |
| `$B400–$DFFF` | CODE, 63 bytes free | render code only, about 1.2 KB free |
| loader `dbew.ini` | INIT, MAPINIT, GEOMSET, SPRITESET | without MAPINIT: one disk load less per level change |

## Phase 0 results (2026-12-01)

- **BASIC variable use** (measured on build 024 code, Blitz! and interpreted, default / levels / automap tours; two RAM
  init patterns, BASIC pointers `$2D–$3A` at every prompt; the Blitz! runtime keeps them valid too):

  | | Blitz! | interpreted |
  |---|---|---|
  | variables + arrays (VARTAB..STREND) | `$0400–$08EA`, 1 259 B (arrays about 1 000 B, DIMmed once) | `$0400–$08BC`, 1 213 B |
  | string peak (down from `$2BFF`, levels tour, mostly garbage before collection) | 1 767 B (lowest `$2519`) | 1 812 B (lowest `$24EC`) |
  | live strings after init | about 443 B | about 340 B |
  | total | about 3 030 B | about 3 025 B |

  With the end at `$2000`: about 4.1 KB of the 7 168 bytes stay free; garbage collection only runs earlier (time not
  measured). Not covered: quit and error exits, larger levels / more monsters, new DIMs. Verdict: **M3 goes ahead.**
- Build id over all segments (3971c51, E_NOLO = 11); sim65 test of AMDRAW `wire/test/sim_amap.js` (189 scenes, all
  equal); W1 spec section 8 current (build 024/025).

- **Phase 1 (M3) done** (build 026): XTRA `$2000–$3FFF`, 3 496 bytes free; tests and timings unchanged (W1 spec
  "Memory plan phase 1").

- **Phase 2 (M4 + M5) done** (build 027): CODE 1 803 bytes free, XTRA 1 042, loader 1 257; level change loads only the
  DMP (W1 spec "Memory plan phase 2").

- **Phase 3 (M1) done** (build 029): dbew.am `$4000`, data packed from `$4600`, 5 040 bytes free at the end; room for
  one more goblin-sized set, not for two (W1 spec "Memory plan phase 3").

- **Phase 4 done** (build 030): no `dbew-h.am`, wlib.cfg comments, Z64K check. **Plan complete.** Result (double build):
  CODE 1 803 bytes free (was 63), XTRA 1 042 (8 KB area), loader 1 257 bytes (was 1 946), bank 1 data area 5 040 bytes free in
  one block (was 4 holes), level change without loading the loader; BASIC variables 7 168 bytes (about 3 KB used).

- **Review 2 changed the layout** (build 032, `docs/analysis/memory-review2.md`, decisions S2 / S3): dbew.am now lies
  directly behind dbew.x, the data start right behind it (no fixed `$4000` / `$4600`), `rpose` / `w2pose` are back in CODE,
  the build id is a weighted sum. Current numbers: CODE 1 109 bytes free, data area 7 217 bytes free (W1 spec section 8 and
  "Review 2 follow-up"). The CODE / XTRA / `$4000` / `$4600` / 5 040 figures above record the state of builds 026-030.

## Phases

Each phase is its own commit with a numbered demo build.

0. **Preparation (no layout change)**
   - Measure variable and string use of the Blitz! build (`test/vice_blitzvars.py` approach on a tour run); decide M3.
   - Stronger build signature: a word over the ends of all segments; `dbew.lo` checked with it (review M-minor-5).
   - sim65 test of AMDRAW against `amapDraw` (review T-major-1).
   - Spec W1 section 8: replace the memory map by the current one.
1. **M3: one low code region.** `poke 58,32`; XTRA `$2000–$3FFF` (header `$1FFE`): `wlib.cfg`, `wsim.cfg`, demo.bas
   line 1, test constants. Risk: the sim65 harness (`MAIN` `$1300`–`$2C00`) shrinks to about 1.1 KB; probably move the
   harness C code into a free data area (1–2 h extra).
2. **M4 + M5: cold code out of CODE, MAPINIT resident.** Map functions (739 bytes) and `w_move` / `w_screenset` /
   `f_view` / `animpose` (366) to XTRA by segment switch (`.ifdef WIRE`, `dbe0.2.lib` md5 unchanged); `rpose` / `w2pose`
   (688) only after a fall-through check. MAPINIT (682) from the loader to XTRA, its `functab` entry direct.
3. **M1: pack the data area.** `build.js` assigns addresses in order (`dbew.am` `$4000`, DWG, DMP slot sized for the
   largest level, sprite sets); demo.bas addresses; test constants. Room for 3 sprite sets checked by the build.
4. **Clean-up.** No `dbew-h.am` for hires (M-minor-6); `wlib.cfg` comments; spec, README; level change time before and
   after (baseline `--tour levels` mean 502 ms, build 022).

Not in the plan: M2 (levels resident, declined), M6 (jam table limits, reserve), M7 (automap popup by page flip, needs a
check of the flip after SCREENSET first), `dbew.lo` to bank 1 (after the jam).

## Tests per phase

`sim_view.js --full --no-cycles --only demo-styled-col-spr`; `vice_wire.js --mode full --plain` (layout);
`vice_demo.js` default, `--tour levels`, `--tour automap`, `--stop`, `--esc` (interpreted and Blitz!); `dbe0.2.lib`
md5; Z64K shots at the end.
