# dbew / demo-vector: review of the memory relayout (branch `vector-demo`, HEAD 85f11e9, 2026-12-01)

> Status (2026-12-01): read-only review by Fable after the memory plan (phases 0-4). Nothing implemented from it yet;
> the open questions at the end are the user's.

**LARGE RESTRUCTURING: no.** The relayout was implemented as planned and I found no correctness bug in it. What is left
is a re-balance at config level: three goblin-sized sprite sets do not fit today (944 bytes short), and they can be made
to fit with linker-config and `build.js` changes plus two to four segment lines (about 2-3 h with the existing tests
[E]). No code has to be rewritten.

Marks: [F] fact (source read or tool output today), [D] from a repo document, not re-verified, [E] estimate, [V] must be
verified before building on it.

Method: sources, diffs `7f5712c..HEAD`, plan, earlier review and W1 spec read. Scratch copies (outside the repo, via
`git archive`) of HEAD, 1b57a5c, 9543bca, 58bd422 and 7f5712c were assembled; the HEAD scratch build is md5-identical
to `build/wire/dbew.{lib,lo,ini,x,am}` and `dbew-h.{lib,lo,ini,x}` [F]. Two link experiments were run in a scratch copy
(chained AMAP, weighted build id). No emulator was started, no tracked file changed, no git state changed.

> **Disclosure (my mistake).** I ran `node demo-vector/build.js --help` in the repo expecting a usage text; the script
> has no help and ran a full interpreted build. Effects [F]: `demo-vector/.build-index` went from 30 to **31**;
> `build/demo-vector/vector-demo-031.d81` was created; the ignored build outputs under `build/` (`build/wire/*`,
> `build/dbe0.2.*`, `build/demo-vector/{demo.prg,demo.dmp,up.dmp,down.dmp,goblin.sw,wire.dwg,boot.*,demo-prep.bas}`,
> `build/demo/art/goblin.png`) were rewritten. The libs are byte-identical to before (md5 checked), `git status` is
> clean. I did not undo anything. Index 031 is consumed by an interpreted build of HEAD with no content change; if that
> is unwanted, delete the d81 and set the index back to 30.

## Executive summary (ranked)

1. **Three sprite sets do not fit, and phase 2 moved code in the wrong direction for that goal.** Free data today:
   5 040 bytes; two more goblin sets need 5 984 [F]. The data area is the bottleneck, CODE is not. Phase 2 moved 2.4 KB
   out of CODE (whose free tail lies under I/O and cannot hold the DMP or anything read by the transfer / automap) into
   XTRA, which borders the data area. Result: 1 803 bytes free where data cannot go, and a fixed 1.5 KB AMAP block
   between XTRA and the data. That was my own M4 recommendation; with the decision "3 sets" it should be partly turned
   around. Fix (S2/S3 below): link dbew.am directly behind XTRA, start the data right behind the module, put `rpose` /
   `w2pose` back into CODE. Then 3 sets fit with about 1 230 bytes spare and CODE keeps about 1 100 free [F link test,
   E totals].
2. **BUILD_ID does not see code moved between segments.** It is the plain sum of the segment ends, so a move of N bytes
   from one segment to another leaves it unchanged. Measured: phase 1 `$50A5`, phase 2 `$50AB`, although 2.4 KB changed
   segment (the 6 comes from 6 net new bytes) [F]. A stale dbew.x from before such a move would pass INIT and jump into
   wrong code. The sum was my proposal in M-minor-5; it was too weak. Fix: weighted sum or a source hash, 0 bytes.
3. **Plan implemented as intended; no correctness bug found.** All claimed numbers match the linker maps [F]. Fall-
   through, short branches, loader references from resident code, I/O visibility and the frame buffer at a level change
   were checked (details below). Two missing guards: no assert for `AM_BASE`, and `build.js` hard-codes `$4600`.
4. **Seen cells: cheapest good design is a generic lib block copy bank 1 <-> VRAM** (about 80-90 bytes in XTRA or
   AMAP [E]). BASIC decides what to save. It can keep whole levels in free VRAM, which also removes the disk load at a
   level change, and it costs no bank 1 data space. Zero-asm alternative: `bsave` / `bload` of the DMP slot per level.
5. **`build.js` and demo.bas handle exactly one sprite set** (`goblin.sw`, one `ms`) [F]. Three sets need a list there,
   independent of the memory question. Worth doing before the jam because the jam forbids gen-AI.
6. **Docs are partly stale** (spec section 8 header and some numbers, README, comments "CODE is full" / "dbew.x is
   full"). No functional effect.
7. **Nothing must be reverted for correctness.** The only recommended turn-around is the `rpose` / `w2pose` part of
   phase 2, as a re-balance (item 1).

## Plan vs. implementation

| Item | Plan / earlier finding | Implemented | Verdict |
|---|---|---|---|
| Phase 0: variable use | measure Blitz! build | plan table, about 3 030 bytes [D] | done; quit / error exits and larger levels not covered [D] |
| Phase 0: build id (M-minor-5) | word over all segment ends, dbew.lo checked | `BUILD_ID` wlib.s:841-845; in entry, dbew.x, dbew.ini, dbew.am, dbew.lo `$1301`; `E_NOLO` = 11 wlib.s:247-252 [F] | done, but too weak: finding R-major-1 |
| Phase 0: sim test AMDRAW (T-major-1) | sim65 against `amapDraw` | `wire/test/sim_amap.js`, `SIM_AM` build [F exists; D 189 scenes equal] | done |
| Phase 0: spec section 8 | current memory map | tables updated to build 030 values, header and several numbers still say build 024 [F] | done with stale spots (R-minor-6) |
| Phase 1 (M3) | XTRA `$2000-$3FFF`, `poke 58,32`, `wsim.cfg` | wlib.cfg, wlib.s `XTRA_BASE` + link assert, demo.bas:1 both demos, vice_wire.js [F]. `wsim.cfg` kept at `$2C00` | done; sim layout deviates on purpose (documented) |
| Phase 2 (M4) | map functions 739, MOVE / SCREENSET / VIEW head / animpose 366; `rpose` / `w2pose` after a fall-through check | `COLDSEG` = XTRA; all listed blocks moved [F labels `$2081-$29E0`] | done; fall-through re-checked by me, clean |
| Phase 2 (M5) | MAPINIT resident, direct `functab` entry | wlib.s:184, loader table entry 0, helpers `p0_zp0` ... `addtab`, `eqtab`, `e_format` resident [F] | done |
| Phase 3 (M1) | dbew.am `$4000`, data packed, addresses generated, "room for 3 sets checked by the build" | AMAP `$4000-$45FF` (plan said `$47FF`: tighter, good); build.js packs DWG, DMP slot, set; line 16 `md` / `mg` / `ms`; overflow check [F] | done, except: the build does not check for 3 sets, and 3 do not fit |
| Phase 4 (M-minor-6) | no `dbew-h.am` | amap.s not included with HIRES, `amcall` returns `E_NOAM`, optional segments, build.sh [F] | done |
| Phase 4: comments, README, level change time | | wlib.cfg comments done; README and some source comments stale; 233-384 ms [D] | mostly done |
| A-minor-1 (SETITEM) | keep bits 6 / 7 | map.s:716-720: content = old AND (`$C0` EOR Y) OR X [F] | done |
| `dbe0.2.lib` byte-identical | | md5 `57dad504...` for the engine of 7f5712c and of HEAD (both built in scratch) [F] | met. Spec line 1655 still quotes an older md5 (`2757b277...`, before the SETITEM decision) |

Claimed numbers against today's maps [F]:

| Claim | Map | ok |
|---|---|---|
| CODE 1 803 free | CODE `$B400-$D8F4`, size `$24F5` of `$2C00` | yes |
| XTRA 1 042 free | XTRA `$2000-$3BED`, size `$1BEE` of `$2000` | yes |
| loader 1 257 bytes | LDR `$8000-$84E8` | yes |
| dbew.am 1 095 of 1 536 | AMAP `$4000-$4446` | yes (441 free) |
| data: DWG `$4600`, DMP slot `$5D8C` (788), set `$60A0`, end `$6C50`, 5 040 free | build.js layout line (build 031, see disclosure) | yes |
| hires: CODE `$24A9`, XTRA `$1BF0` | CODE size `$24A9` yes; XTRA size is `$1BDA` (1 062 free), not `$1BF0` | spec typo |
| LOW 79 free, XFERX 32, XFER 241, WBSS 24 | LOW `$8B1`/`$900`, XFERX `$10A0`/`$10C0`, XFER `$30F`/`$400`, WBSS `$7E8`/`$800` | yes. Hires WBSS: `$7FC`, **4 bytes free** |

## Findings

### Major

**R-major-1: BUILD_ID is blind to moves between segments.** wlib.s:841-845. [F] Sum of the ends: moving N bytes from
CODE to XTRA changes `code_end` by -N and `xtra_end` by +N. Scratch builds: 1b57a5c `$50A5`, 9543bca `$50AB`, with
CODE -1 740, LDR -708, XTRA +2 454. Mixed files of builds 026 and 027 would differ only because 6 bytes were added. The
case "same lengths, other content" is documented in the spec; this one is not.
Fix A (0 bytes, tested in scratch, links fine): weights, e.g.
`code_end + 3*xtra_end + 5*low_end + 7*xfer_end + 11*xferx_end + 13*ldr_end + 17*bss_end + 19*wtab_end + 23*am_end`.
Fix B (0 bytes, stronger): build.sh passes a hash of all sources (`-D SRCID=...`, default 0 for the test builds) and
BUILD_ID adds it. B also catches same-length changes. Recommended: A now, B if wanted. All test scripts that build the
lib themselves (sim_view.js, sim_amap.js, vice_wire.js xc builds) keep working with the default.

**R-major-2: three goblin-sized sets do not fit; the reservation scheme wastes the space that would make them fit.**
[F] Need DWG 6 028 + DMP slot 788 + 3 x 2 992 = 15 792; available `$4600-$7FFF` = 14 848. Fixed reservations in front
of the data: XTRA tail 1 042 + AMAP tail 441 = 1 483 bytes free but unusable for data. See "Options for 3 sprite sets".
Recommended: S2 + S3.

### Minor

- **R-minor-1: no guard that `AM_BASE` equals the AMAP start.** wlib.s:31-34, amap.s:15. `XTRA_BASE` has a link
  assert (wlib.s:118), `AM_BASE` has none [F grep `.assert`]. A changed wlib.cfg start would link the module at one
  address and load / call it at another. Fix: `.assert am_hdr = AM_BASE, lderror, ...` in amap.s (non-SIM), 0 bytes.
  Obsolete if `AM_BASE` becomes `__AMAP_START__` (S2).
- **R-minor-2: `DATA_START = 0x4600` is hard-coded in build.js:35** and repeats the AMAP size of wlib.cfg [F]. If the
  AMAP area grows in the cfg, build.js still packs from `$4600` and the DWG overwrites the module; nothing checks it.
  Fix: read the AMAP end from `build/wire/wlib.map` (or `am_end` from the lbl). 10 lines of JS.
- **R-minor-3: every function except INIT now runs code in dbew.x without a check.** `functab` (wlib.s:184-188)
  points into XTRA for MAPINIT, SETPOS, MOVE, VIEW, CELL, SETCELL, ITEMSET, SCREENSET, SETITEM, `amcall` [F labels].
  Only INIT verifies dbew.x. A program that ignores the INIT error and goes on crashes. demo.bas stops at line 30 [F].
  Accept and document ("no call after a failed INIT"); a guard in `dispatch` would cost about 10 bytes of CODE.
- **R-minor-4: MAPINIT working-copy range check does not match the dbew layout.** map.s:343-355 accepts a target from
  `$4000` up to `LIB` = `$B000` [F]. In dbew that includes dbew.am, the frame buffer, W4 buffers and XFERX
  (`$9F40-$AFFF`). Not used by the demo (P1 = 0). Old behaviour, not caused by the relayout; relevant only if option K5
  is chosen. Fix under `.ifdef WIRE`: upper bound `FB`, +0 bytes.
- **R-minor-5: sim65 does not run the real layout.** In SIM, COLDSEG = LIBCODE, XTRA at `$2C00` (5 KB), AM_BASE
  `$5800` [F wlib.s:65-69, wsim.cfg]. Placement errors (I/O visibility, a wrong load address) can only be found by the
  VICE tests. That is how the first phase 1 attempt failed (INIT hung [D]). Acceptable; keep `vice_wire --mode full
  --plain` and `vice_demo` as the mandatory tests for any cfg change.
- **R-minor-6: stale documentation.** [F]
  - Spec section 8: "As of build 024 ... a relayout is planned"; table headings "(demo, build 024)"; `dbew.lib`
    `$9F40-$DFC0` / 11 201 (now `$D8F4` / 9 461); "CODE ... now `$DFC0`"; `dbew.ini` (`$8000-$8799`) in the frame
    buffer row (now `$84E8`); hires ends (`$DF74`, `$3E59`, `$876A`; now `$D8A8`, `$3BD9`, `$84B9`); md5 at line 1655.
  - demo-vector/README.md:55, 58, 69 (`$2C00`, `$5800`).
  - demo.bas comment before line 221 ("goblin at `$4800`") and before 7000 ("load the map and the set-up loader").
  - build.js:6, 15, 16, 72 and the `MAPS` comment (`$5800`, `$4000`, `$6000`, `$4800`).
  - Source comments that are no longer true: map.s:694 "CODE is full", ladder.s:617 "dbew.x is full", mode_d.s:35
    "XFERX is full" (still true: 32 free), wlib.s:68 / wsim.cfg sim-only notes are fine.
- **R-minor-7: vice_wire.js leaves `build/wire/dbew-xc.lib.am` and `dbew-h-xc.lib.am` behind** (it renames `.lo`,
  `.ini`, `.x` only, vice_wire.js:66-68) [F]. Harmless clutter; delete or rename like build.sh does.
- **R-minor-8: hires WBSS has 4 bytes free** [F wlib-h.map]. The next lib variable in WBSS breaks the hires build.
  New variables can live in XTRA next to their code, as pit.s / ladder.s already do.

### Checked and found correct

- **Fall-through and branches at the COLDSEG boundaries** [F]: render.s:260 `rclear_e: rts` before `rpose`;
  render.s:467-473 `jmp w2pose`, `neg8 ... rts`; render.s:2158 `rts` before `w2pose`, 2245 `rts` after; wlib.s:204-236
  (`e_noldr: bne ret0`, always taken, then the XTRA `amcall` block, then `ok`); wlib.s:284-293; wlib.s:351 `rts`,
  591 `jmp ok`, 706 `rts`; map.s:96, 227, 688, 721. A short branch across segments cannot link, and the build links.
- **Self-modified code**: `w2pose_m` writes `rmk`, `rmk1+1`, `rmk2+1` (CODE) by absolute address, unaffected [F].
- **Nothing resident calls into the loader.** MAPINIT's callees (`p0_zp0`, `chkeq`, `chkw`, `ldacc`, `addtab`,
  `mtiles`, `offtab`, `eqtab`, `e_format`) are all at `$2021-$3BED` [F labels]. A scan of dbew.x, dbew.lib, dbew.lo and
  dbew.am for absolute operands equal to a loader label found no JSR / JMP / absolute load (11 coincidental byte pairs
  behind non-absolute opcodes) [F, heuristic]. `sim_view.js` expects MAPINIT = 0 without the loader [F source, D run].
- **I/O visibility.** The moves only lowered addresses: CODE shrank, moved code went to `$2000-$3FFF`. `tileflags`
  (called by amap.s with I/O on) is at `$20A0` [F]. `dbl4` (`$D8E5`, under I/O) is read by mode_d.s render code only
  [F grep]. `wx_xfer` and amap.s restore `$FF00` themselves (xfer.s:594, amap.s:189) [F].
- **Frame buffer not cleared at a level change.** The transfer leaves the frame buffer zero after every VIEW (xfer.s
  header; spec line 121) and MAPINIT does not touch `$8000-$9F3F` [F]. OCEL is cleared per frame through `cmin` /
  `cmax` (w4.s:128) [F]. The old reload only cleared an area that was already zero. `--tour levels` 83/83 [D].
- **E_NOLO.** INIT (loader) compares `$1301/$1302` after the dbew.x check; a missing dbew.lo gives 11 as well [F].
  SIM: `low_start` exists in WLOW, the id leaves `am_end` out consistently [F].
- **Hires build without dbew.am**: links, no `.am` file, `amcall` = `E_NOAM` [F scratch build].
- **demo.bas addresses**: no DMP / DWG / set literal left; 16384 in lines 120, 220, 6800-6940 is the VRAM page [F].
  `peek(md+10)` fixed in phase 3 [F]. demo/wire (reference demo) keeps `$4000` / `$6000` and loads no dbew.am: no
  conflict [F]. vice_wire.js, sim_view.js, prof_view.js use their own layout without dbew.am: no conflict [F].
- **Sprite set swap needs no loader**: SPRITESET only validates the header, stores the pointer and calls `blsinit`,
  which builds set-independent shift tables (wlib.s:539-591, mode_d.s `blsinit`) [F].

## Current memory map and assessment

### Bank 0

| Range | Content | Data bank of what works on it | Used | Free | Assessment |
|---|---|---|---|---|---|
| `$0400-$07FF` | `KYL` / `KYH`, `BLL` | bank 1 data (exception) | 896 | 128 | keep |
| `$0B00-$0BFF` | cassette buffer | - | 0 | 256 [V] | reserve |
| `$0C00-$0DFF` | parameter block, stub | 0 | 398 | 114 | keep |
| `$0E00-$0F8F` | nothing (`zt.s` in tests) | - | 0 | 400 | reserve for common code |
| `$0F90-$0FFF` | `dbe0.2.keys` | 0 | 102 | 10 | keep |
| `$1300-$1BFF` | dbew.lo | bank 1 data (exception) | 2 225 | 79 | keep; tight |
| `$1C00-$3FFF` | VDC-BASIC v3 + reserve | 0 + VRAM | 4 842 | 4 374 [D] | game's |
| `$4001-$856C` | Blitz! program (`c.prg` 17 774 bytes [F]) | 0 | 17 772 | - | - |
| `$856D-$FEFF` | nothing | - | 0 | about 31 100 | plenty for BASIC text and tables |

Unchanged by the relayout. No action.

### Bank 1

| Range | Content | Data bank | Used | Free | Assessment |
|---|---|---|---|---|---|
| `$0400-$1FFF` | BASIC variables | 1 | about 3 030 [D] | about 4 100 [D] | fine. Not lib-visible, so it cannot hold lib buffers |
| `$2000-$3FFF` | dbew.x (XTRA) | 1 | 7 150 | 1 042 | **free tail is stranded** between code and module (R-major-2) |
| `$4000-$45FF` | dbew.am (AMAP) | 1 + VRAM | 1 095 | 441 | **fixed reservation**; about 200 planned for the reveal [D] |
| `$4600-$5D8B` | DWG incl. 648-byte colour work area | 1 | 6 028 | 0 | fine |
| `$5D8C-$609F` | DMP slot | 1 | 788 | 0 | fine: generated from the largest level, no slack needed |
| `$60A0-$6C4F` | goblin set | 1 | 2 992 | 0 | fine |
| `$6C50-$7FFF` | free | 1 | 0 | 5 040 | one block, good; 944 short of two more sets |
| `$8000-$943F` | frame buffer 36 x 144 | 1 | 5 184 | 448 (to `$95FF`) | tail too small and bound to this view size: leave |
| `$9600-$9F3F` | W4 buffers | 1 | 2 320 | 48 | leave (672 unused inside [E earlier review]; packing touches hot code) |
| `$9F40-$AFFF` | XFERX | 1 + VRAM | 4 256 | 32 | full; I/O-safe space is gone here |
| `$B000-$B3FF` | XFER (entry + W4 render code) | 1 | 783 | 241 | the only fixed I/O-safe reserve |
| `$B400-$DFFF` | CODE, `$D000-$D8F4` under I/O | 1 | 9 461 | 1 803 | **free in the least useful place** (only I/O-off code, or data read only with I/O off) |
| `$E000-$E7FF` | WBSS | 1 | 2 024 | 24 (hires 4) | tight, see R-minor-8 |
| `$E800-$F40F` | WTAB | 1 | 3 088 | 0 | M6 (about 900 [E]) stays a reserve; it does not help the sprite sets (not contiguous with the data) |
| `$F410-$FEFF` | item list, quarter squares, sprite list, `BLR` | 1 | 2 800 | 0 | leave |

Free code-capable bytes in total: 1 042 + 441 + 241 + 32 + 79 + 1 803 = 3 638 [F]. Free data bytes: 5 040. The balance
is the problem, not the total: about 1.5 KB of the code reserve can be turned into data space at no cost (S2).

Is the distribution optimal? Not yet. Three rules give the optimum for the decision "3 sets, levels per load":

1. Code that never needs I/O fills CODE first (it is the only kind of content CODE's tail can take).
2. XTRA and AMAP hold only what must be below `$D000` or does not fit into CODE, and are linked back to back.
3. The data area starts at the first byte behind the module and is assigned by build.js (already the case from
   `$4600`).

**Best use of the freed CODE space:** put `rpose` + `neg8` (525) and `w2pose` (169) back (render code, once per frame,
never with I/O on; they were in CODE before). That converts 694 bytes of stranded CODE space into data space through
rule 2. Keep the remaining 1 100 bytes for render work before the jam. MAPINIT + `mtiles` + `offtab` (597) can follow
if more data space is needed. Keep the map helpers (`tileflags` is called with I/O on) and MOVE / SCREENSET / VIEW head
in XTRA.

### VRAM

Unchanged since the earlier review (demo.bas:100-125, 6800-6940) [F]: bitmaps 0-15999 and 16384-32383, attributes
32768-34767 and 34816-36815, font 40960-41727, level question saves 45056-46975 and 47104-47343, automap saves
49152-60815. Free: 36816-40959 (4 144), 41728-45055 (3 328), 46976-47103 (128), 47344-49151 (1 808), 60816-65535
(4 720), 2 x 384 behind the bitmaps; about 14.9 KB. Nothing uses it for level data yet; see K3.

## Options for 3 sprite sets (need 15 792 bytes of data; today 14 848 available)

Sizes [F]: goblin set 2 992 = 96 header / tables + 2 896 image data; per phase 684 + 392 + 200 + 112 + 60; the nearest
scale is 47 % of the set. In the double build every byte holds 4 pixels as equal bit pairs, so half of the bits are
redundant.

| # | Option | Data space after it | Spare with 3 sets | Cost | Remark |
|---|---|---|---|---|---|
| S0 | today | 14 848 | -944 | - | 2 sets fit, 2 048 left |
| S1 | build.js starts the data at the real module end (`$4447`) instead of `$4600` | 15 289 | -503 | 10 lines JS (R-minor-2 fix) | not enough alone; shrinks the reveal room to whatever is left |
| **S2** | **Chain the module behind XTRA**: wlib.cfg `XTRA ... define = yes`, `AMAP: start = __XTRA_LAST__`; `AM_BASE = __AMAP_START__` (import); build.js reads the AMAP end. Data from `$4035` | 16 331 | **+539** | cfg 2 lines, wlib.s 2 lines, build.js 10 lines; 0 bytes. **Tested in scratch: ld65 2.18 links it, AMAP `$3BEE-$4034`, dbew.am gets load address `$3BEE`** [F] | changes "dbew.am at `$4000`" to "directly behind dbew.x" (user decision). Hires needs the import under `.ifndef HIRES` [V]. SIM keeps `$5800` |
| **S3** | S2 + `rpose` / `neg8` / `w2pose` back to CODE (two `.segment` lines in render.s) | 17 025 | **+1 233** | 0 bytes; CODE free 1 109, cycles unchanged | recommended. After the 200-byte reveal: about 1 030 spare |
| S4 | S3 + MAPINIT / `mtiles` / `offtab` (597) to CODE | 17 622 | +1 830 | 0 bytes; CODE free 512 | if the real monsters are larger than the goblin |
| S5 | DMP slot into the XTRA tail (`$3BEE-$3FFF`), no relink | 15 636 (with S1: 16 077) | -156 (with S1: +285) | build.js only | level limited to the XTRA tail (1 042 today), shrinks with every XTRA byte. Inferior to S2 |
| S6 | Sets per level: 2 resident, the third slot reloaded by `bload` at a level change | 14 848 | fits today | 0 bytes; one more disk load of 12 blocks per change [E 100-200 ms in VICE] | needs no SPRITESET and no loader [F]. A fallback, also on top of S3 for more than 3 monster types |
| S7 | Smaller sets: nearest scale with one phase (-684), or 4 scales | - | +424 with one-phase nearest scale on 2 of 3 sets | 0 bytes | look decision, the user's |
| S8 | Nibble-packed SW in the double build (expand through `dbl4`) | - | about -1 450 per set [E] | hot blit loop +8-10 cycles per byte [E], format + model + tests, 1 day or more | not before the jam |
| S9 | Colour work area (648) out of the DWG, into the XTRA tail | +648 | -296 alone | DWG format, model, lib; half a day [E] | S2 gives more for less |
| S10 | M6 table limits | 0 | - | half a day | frees space above `$E000`, not contiguous with the data: no help |
| S11 | A set in the CODE tail | - | - | - | 1 803 < 2 992: does not fit |

Recommended: **S2 + S3**, and generalise build.js / demo.bas to a list of sets with the overflow check printing the
budget (the plan's "room for 3 sets checked by the build").

## Options for keeping seen cells

Facts [F]: DMP = 24-byte header, tile layer W x H, content layer W x H (bit 6 seen, bit 7 marker, low bits item),
tile table, events. Demo levels: 20 x 16 (788 bytes), 10 x 8 (288) twice; content layers 320 + 80 + 80 = 480 bytes.
The lib sees bank 1 only from `$2000`, so BASIC variable space cannot be a lib buffer. VDC-BASIC `RTV` / `VTR` address
bank 0 only [D].

| # | Design | Asm bytes | RAM | Time per level change | Keeps | Verdict |
|---|---|---|---|---|---|---|
| K0 | today | 0 | 0 | - | nothing | - |
| K1 | BASIC `peek` / `poke` loop over the content layer into an integer array | 0 | 2 bytes per cell of BASIC variables (640 for the main level; 4.1 KB free [D]) | 2 x 320 iterations: about 0.3-0.6 s Blitz!, 2 s or more interpreted [E] | content layer | too slow beyond small levels |
| K2 | `bsave` the DMP slot per level to disk at leaving, `bload` the saved file if it exists | 0 | 0 | + one disk write of 4 blocks [E: 0.3 s VICE, 1-2 s real drive] | everything in the DMP (seen, items, SETCELL changes); doubles as a save game | zero-asm fallback; needs a writable disk and save-and-replace handling |
| **K3** | **Lib function "VCOPY": P0 = bank 1 address, P1 = VRAM address, count, direction.** BASIC keeps each level's DMP (or only its content layer) in free VRAM and copies it in / out | 80-90 in XTRA or AMAP [E]; reuses `wrreg` / `xwd` (`$AE28`, below `$D000`) | 0 bank 1; VRAM 1 364 for the three whole DMPs (14.9 KB free) | about 35 cycles per byte [E]: 788 bytes = 28 000 cycles = 14 ms; replaces the 233-384 ms disk load [D] | everything in the DMP | **recommended.** Generic memory primitive, no game logic in asm. Levels are then loaded once at start into VRAM. Four 32 x 32 levels (about 2.4 KB each [E]) fit as well. [V] VDC read through R31 in VICE and Z64K; prototype first |
| K4 | Lib copy content layer <-> buffer in the CODE tail (I/O-off RAM; INIT returns `code_end` in P0 [F]) | 30-40 in XTRA [E] | 480 for the demo out of 1 803 | 16 cycles per byte: 320 cells = 5 100 cycles = 2.6 ms [E] | content layer | works today, but competes with S3 / S4, which use the same tail for code. Only if S2-S4 are not done |
| K4b | as K4, seen bit only, bit-packed | about 60 [E] | W x H / 8 per level (128 for 32 x 32) | about 40 cycles per cell [E] | seen bit only (items and markers lost) | fits beside S3 (1 109 free = 8 levels of 32 x 32). More asm, less kept |
| K5 | MAPINIT working copy per level (P1) + new flag "adopt, do not copy" | about 8 in XTRA [E] | 2 W x H per level in the data area: 960 for the demo | 0 | tile and content layers | uses the scarce data area (S3 leaves 1 233); fix R-minor-4 first |
| K6 | all levels resident (M2) | 0 | 576 more than the slot today | 0 | everything | declined by the user; listed for completeness. Fits after S3 for today's levels |

Recommended default: **K3**, with a JS / sim65 prototype of the copy loop first (repo rule). K2 if no asm is wanted.

## Other points before the jam (12 Dec 2026)

- **No gen-AI during the jam** [D memory note]: the layout should be self-adjusting and self-checking before then.
  That is the reason to prefer S2 (elastic) over hand-tuned fixed addresses, to add the R-minor-1/2 guards, and to
  let build.js print the budget for N sets and stop with a clear message.
- **build.js / demo.bas for N sprite sets** (list in a table, `ms0`, `ms1`, ... or `ms(i)` in line 16, one SPRITESET
  call per set). Today exactly one set is wired [F build.js:71-78, demo.bas:221].
- **Garbage collection time** with the string area ending at `$2000`: "not measured" [D plan]. One `--tour levels`
  run with the per-key maximum (not the mean) against the stored 381 / 503 ms baselines would settle it [V].
- **M7 (automap popup by page flip)** stays optional: VRAM is not short even with K3.
- **Do not revert** phases 1, 3, 4 or MAPINIT resident. Phase 2 for `rpose` / `w2pose`: turn around as part of S3.

## Open questions for the user (recommended defaults)

1. dbew.am directly behind dbew.x (address assigned by the linker, about `$3BEE` today) instead of fixed at `$4000`,
   so that the data area starts right behind it? **Default: yes** (S2). It stays an own optional file.
2. `rpose` / `w2pose` back into CODE to gain 694 bytes of data space (CODE then about 1 100 free)? **Default: yes**
   (S3). MAPINIT too (S4) only if the real monster sets exceed about 3.4 KB each.
3. BUILD_ID: weighted sum (A) or source hash from build.sh (B)? **Default: A now**; B if stale files have ever been a
   practical problem.
4. Seen cells / level state: lib block copy bank 1 <-> VRAM with all levels kept in VRAM (K3), or disk saves (K2), or
   leave as is? **Default: K3 after a prototype.** Note: K3 makes levels resident in VRAM, not in bank 1; say so if
   that contradicts the intent of the "levels per load" decision.
5. More than three monster types in the game? **Default: no**; if yes, S6 (third slot reloaded per level) on top.
6. Build index 031 (my accidental build): keep it as consumed or reset to 30? **Default: reset and delete the d81.**
