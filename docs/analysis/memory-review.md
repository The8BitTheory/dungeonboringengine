# dbew / demo-vector review: memory distribution (branch `vector-demo`, HEAD ce8e8c1, 2026-11-30)

> Status (2026-12-01): analysis by Fable (read-only review), nothing implemented yet. Open questions are at the end;
> the user has not decided them.
>
> **Correction by the main agent (2026-12-01):** A-minor-1 (SETITEM) is not a bug. The documented interface is
> "X = content byte (item and automap bits)" (docs/formats.md, P6-engine.md 16); callers pass the bits themselves
> (P7-crawl line 5500: `SYS3331,16,64` keeps bit 6). `engine/map.s` is shared with DBE, and `dbe0.2.lib` must stay
> byte-identical (W1 decision D1). demo-vector does not call SETITEM. No change made; question 7 stays open as an
> interface question.

**LARGE RESTRUCTURING: no.** The code itself does not need to be rewritten or re-architected. What is needed is a
re-layout: a handful of load addresses and `.segment` assignments (config level: `wlib.cfg`, `view.toml` `load`,
`build.js`, the `bload` / `poke` addresses in demo.bas, the test constants) plus moving about 1.4 KB of cold code out
of CODE with segment switches. Estimated 1 to 1.5 days including the existing parity tests [E]. The one move that would
be a large restructuring (dbew.lo out of bank 0, 4 KB common RAM) is listed and not recommended before the jam.

Marks: [F] fact read from source or tool output today, [D] from a repo document, not re-verified, [E] my estimate,
[V] must be verified before building on it.

Method: sources read as listed in the task; a scratch copy of `wire/` + `engine/` was assembled with `XDEF=-g` outside
the repo; its five output files have the same md5 as `build/wire/dbew.{lib,lo,ini,x,am}` [F], so the label addresses and
sizes below are those of the current build. No emulator was started, no repo file was changed.

## Executive summary (ranked by impact)

1. **Code space is not as short as "CODE has 4 bytes free" suggests; it is fragmented.** Free resident code bytes today:
   CODE 4, XFERX 32, XFER 241, XTRA 487, LOW 81 = 845, plus 953 in the AMAP area [F]. All of XFER, XFERX, XTRA, AMAP and
   LOW are usable with I/O on. 1 105 bytes of CODE are cold (per key or per call, not per frame) and can move by a
   segment switch at 0 cycles (the map functions of `engine/map.s` 739 bytes, MOVE / SCREENSET / VIEW head / animpose
   366 bytes) [F sizes, E cost].
2. **Bank 1 `$4000-$7FFF` wastes about 5.5 KB in four holes** caused by fixed load addresses: `$4314-$47FF` 1 260,
   `$53B0-$57FF` 1 104, `$5C47-$5FFF` 953, `$778C-$7FFF` 2 164 [F]. Packed, the same content leaves one block of about
   5.4 KB. This is the largest single gain and costs only address changes.
3. **The data budget, not the code budget, is the jam bottleneck.** One sprite set is 2 992 bytes, the DWG 6 028 [F].
   Three monster sets + DWG + levels do not fit into `$4000-$7FFF` next to AMAP unless the code areas move below
   `$4000` (finding M3) [E].
4. **The 8 KB common RAM that dbew.lo needs hides bank 1 `$0400-$1FFF` from the lib** [F: `RCR_LIB = $06`]. That is why
   the lib could only take BASIC variable space from the top. Lib-visible space can still grow down to `$2000`
   (3 072 bytes more), leaving 7 168 bytes of BASIC variables against roughly 1.2 KB in use [E, V].
5. **Seen cells and level changes: keep the three DMPs resident at different addresses.** They total 1 364 bytes and
   fit into the existing hole at `$4000-$47FF` [F]. Seen bits then persist with no BASIC code and one disk load per
   level change disappears. Moving MAPINIT (682 bytes) from the loader to resident space removes the other one.
6. **A view-based reveal needs 0 bytes of CODE.** Every in-map cell of the cell loop already passes through `rpwall` or
   `rpitc`, both in XTRA [F]. But the cell loop visits the pose rectangle (9 x 6 cells for the final view) without
   occlusion, so a hook there reveals through walls [F]. Recommended instead: a grid line-of-sight mark inside dbew.am
   (about 200 bytes of its 953 free, per key, not per frame) [E].
7. **Principle "code lives in the bank of its data":** met by the lib, transfer, automap, loader and stub. Not met by
   dbew.lo (render inner loops, 2 223 bytes, bank 0, data in bank 1) and by the blit shift tables L / sort keys
   (bank 1 data at bank 0 `$0400-$07FF`). Both were placed there for space; neither costs cycles. Recommendation:
   tolerate until after the jam, document as exceptions.
8. **Real bugs found on the way are minor**: SETITEM clears the seen and marker bits of a cell; the build signature
   (`code_end`) does not change when only XTRA / AMAP / LOW / LDR / XFERX change; no sim65 test of AMDRAW. `amap.s`
   matches `amap.js` in every edge case I traced.

## (a) Memory map of the running demo (build 022)

### Bank 0

| Range | Owner | Data bank of what works on it | Used | Free |
|---|---|---|---|---|
| `$0000-$03FF` | zero page, stack, system. Lib: `$FA-$FD` (ZP0 / ZP1), `$63-$72` (ZPB, saved by the stub for F 4 and 12 only), reads `$D0` (NDX) [F] | both | - | - |
| `$0400-$047F` | `KYL` / `KYH` sort keys of the draw order [F render.s:3645] | bank 1 data in bank 0 | 128 | 0 |
| `$0480-$04FF` | nothing [F] | - | 0 | 128 |
| `$0500-$07FF` | `BLL` blit shift tables L, built by SPRITESET [F mode_d.s:46] | bank 1 data in bank 0 | 768 | 0 |
| `$0800-$0AFF` | BASIC stack, system | bank 0 | - | - |
| `$0B00-$0BFF` | cassette buffer, unused by the demo [E, V] | - | 0 | 256 |
| `$0C00-$0CFF` | parameter block, object list to `$0CB0` [F dbe.inc] | bank 0 (BASIC interface) | 177 | 79 |
| `$0D00-$0DFF` | stub `dbe0.2.stub`, 221 bytes [F] | bank 0 | 221 | 35 |
| `$0E00-$0FFF` | nothing in the demo; test helper `zt.s` at `$0E00-$0F4F` in tests [D] | - | 0 | 512 [V] |
| `$1000-$12FF` | function keys, DOS / BASIC work area | bank 0 | - | - |
| `$1300-$1BFF` | `dbew.lo` (LOW): render inner loops `rdeco`, `kmul`, `vline_*`, `lrstep`, `plot`, floor / flat-face code [F] | **bank 1** (frame buffer, DWG, tables) | 2 223 | 81 |
| `$1C00-$2EE9` | VDC-BASIC v3, 4 842 bytes [F file size] | bank 0 + VRAM | 4 842 | - |
| `$2EEA-$3FFF` | reserved for VDC-BASIC [D] | - | 0 | 4 374 [V] |
| `$4001-$8533` | Blitz program `demo` (runtime about 11 KB [D] + byte code), 17 715 bytes [F] | bank 0 | 17 715 | - |
| `$8534-$FEFF` | nothing | - | 0 | 31 180 |

Only `$0000-$1FFF` of bank 0 is visible during a lib call [F stub.s, `RCR_LIB`].

### Bank 1

| Range | Owner | Data bank | Used | Free |
|---|---|---|---|---|
| `$0400-$2BFF` | BASIC variables, arrays, strings (`poke 58,44`) [F demo.bas:9]. **Not visible to the lib below `$2000`** [F] | bank 1 | about 1 200 [E, V] | about 9 000 |
| `$2C00-$3FFF` | `dbew.x` (XTRA): `amcall`, abyss (pit.s), ladders, shades [F] | bank 1 | 4 633 | 487 |
| `$4000-$4313` | `demo.dmp` 788 bytes; `up.dmp` / `down.dmp` 288 each load to the same address [F] | bank 1 | 788 | 1 260 (to `$47FF`) |
| `$4800-$53AF` | `goblin.sw` [F] | bank 1 | 2 992 | 1 104 (to `$57FF`) |
| `$5800-$5FFF` | `dbew.am` (AMAP): code 833, glyph table 144, nibble table 16, variables 102 [F] | bank 1 + VRAM | 1 095 | 953 |
| `$6000-$778B` | `wire.dwg`, includes the 648-byte colour work area [F] | bank 1 | 6 028 | 2 164 (to `$7FFF`) |
| `$8000-$943F` | frame buffer 36 x 144 [F DWG header]; holds `dbew.ini` (1 946 bytes) at set-up | bank 1 | 5 184 | 448 (to `$95FF`) |
| `$9600-$9F0F` | W4 buffers: 6 x 256 per column, kept faces, VM2 / LVM [F w4.s] | bank 1 | 2 320 (672 of it beyond column 143 [E]) | 48 (to `$9F3F`) |
| `$9F40-$AFFF` | XFERX: transfer 1 073 + attributes about 430, `qmul16`, blit, colour, floor, thick edges [F] | bank 1 + VRAM | 4 256 | 32 |
| `$B000-$B3FF` | XFER: entry 9 bytes, then W4 render code (774 bytes, no I/O) [F] | bank 1 | 783 | 241 |
| `$B400-$DFFF` | CODE; `$D000-$DFFB` lies under I/O [F] | bank 1 | 11 260 | 4 |
| `$E000-$E7FF` | WBSS variables [F] | bank 1 | 2 024 | 24 |
| `$E800-$F40F` | WTAB: `wl` / `idb` / `wh` 3 x 320, colour RAM 192 (164 used), `rowl` / `rowh` 2 x 200, tile tables 3 x 256, `lb8` / `hb8` / `chi` 3 x 256 [F] | bank 1 | 3 088 | 28 inside |
| `$F410-$F4FF` | item list of the cell loop (80 x 3) [F] | bank 1 | 240 | 0 |
| `$F500-$F8FF` | quarter squares [F] | bank 1 | 1 024 | 0 |
| `$F900-$FBFF` | sprite list; `PFL` / `PFN` of the abyss share `$F900-$FAFF` [F] | bank 1 | 768 | 0 |
| `$FC00-$FEFF` | `BLR` blit shift tables R [F] | bank 1 | 768 | 0 |
| `$FF00-$FFFF` | MMU, copy of the Kernal interrupt switch [F stub.s] | - | - | - |

### VRAM (64 KB)

| Range | Content | Used | Free after it |
|---|---|---|---|
| 0-15999 | page 0 bitmap | 16 000 | 384 |
| 16384-32383 | page 1 bitmap | 16 000 | 384 |
| 32768-34767 | attributes page 0 | 2 000 | 48 |
| 34816-36815 | attributes page 1 | 2 000 | 4 144 |
| 40960-41727 | 8-row font of the position line | 768 | 3 328 |
| 45056-46975 | level popup: bitmap save, 2 x 896 used of 2 x 1 024 | 1 792 | 128 |
| 47104-47343 | level popup: attribute save, 2 x 112 | 224 | 1 808 |
| 49152-59519 | automap popup: bitmap save, 2 x 5 184 | 10 368 | 0 |
| 59520-60815 | automap popup: attribute save, 2 x 648 | 1 296 | 4 720 |

All from demo.bas lines 21-24, 89-99 [F]. No save area overlaps another or the font [F]. Free VRAM in total about
14.9 KB in six pieces.

## (b) Waste

| # | What | Evidence | Bytes | Remark |
|---|---|---|---|---|
| W1 | Four holes in bank 1 `$4000-$7FFF` | table above | 5 481 | fixed load addresses; all three data formats take their address as a parameter [F demo.bas:27, 33, 37] |
| W2 | BASIC variable area far larger than its use | demo.bas:9; my count of the variables | about 9 000 [E, V] | only the part above `$2000` is useful to the lib (3 072) |
| W3 | AMAP area half empty and reserved as a whole | wlib.map: AMAP `$447` of `$800` | 953 | optional file, so nothing else may be placed there today |
| W4 | `dbew.ini` is loaded from disk at every level change only for MAPINIT | demo.bas:104 | 0 RAM, one 8-block load per change | MAPINIT + helpers are 682 bytes [F labels `p0_zp0`...`offtab`] |
| W5 | Popup saves both pages to VRAM | demo.bas:89-91 | 11 664 VRAM | see finding B2 for a variant without saving |
| W6 | Tables sized for API limits the jam build never uses | wlib.s:31, 15, 672-688 | about 900 [E] | `MAXNC` 320 although colour, openings, abyss and ladders all need NC <= 256 [D]: 192; `MAXVH` 200 vs. 144: 6 tables x 56 = 336; tile tables 256 entries: 384 if limited to 128 tiles |
| W7 | W4 per-column buffers 6 x 256 for NC = 144 | w4.s:11-31 | 672 [E] | page-aligned `abs,x`; packing costs render changes: leave |
| W8 | Frame buffer area tail | `$9440-$95FF`, `$9F10-$9F3F` | 496 | fixed W4 address `$9600`; too small and split: leave |
| W9 | `fill = yes` padding inside dbew.lib | wlib.cfg XFERX, XFERIO | 273 on disk | harmless |
| W10 | Duplicated nibble-doubling table | amap.s:374 `am_nib` = mode_d.s:36 `dbl4`, byte for byte [F] | 16 | `dbl4` lies at `$DFEC` under I/O, so amap cannot read it while drawing: keep the copy |
| W11 | Duplicated VDC register helpers | amap.s:354-372 `vaddr` / `vput` vs. xfer.s:608 `wrreg` / `xwd` (`$AE28`, below `$D000`) [F] | about 21 | use `wrreg` / `xwd` from amap; AMAP is not scarce, low priority |
| W12 | Six multiply and six divide routines | `kmul`, `fmul`, `fmulu`, `qmul16`, `smulp`, `am_mul`; `udiv`, `udivd`, `div24`, `udiv16`, `divw`, `udivs` [F labels] | unknown | each is tuned to its operand widths; `am_mul` (30 bytes) is the only one in a non-hot path. Not worth the risk before the jam |
| W13 | Stored tables that could be generated | `gbit`...`lmask` 96 bytes, `am_tab` 144, `am_nib` 16 | 96 in CODE | a generator costs about 40 bytes of loader code; net gain about 96 in CODE only if the tables move to WTAB / WBSS, which have 24-28 bytes free: not possible without W6 |

No data is stored twice in RAM today: MAPINIT is called without a working copy [F demo.bas:27], so the DMP is the only
copy of the map.

## (c) Hot / cold placement

Constraints [F]: code that runs with `$FF00 = $7E` must lie outside `$D000-$DFFF` (today: `wx_xfer`, `xattr`, `amap.s`
and what they call; `tileflags` at `$B48A`, `wrreg` at `$AE28`, WBSS / WTAB above `$E000` are fine). Everything else
only needs bank 1 or common RAM. A routine entered by `jsr`, `jmp` or through `functab` costs the same cycles wherever
it lies; only fall-through pairs must stay together.

| Candidate (current place) | Bytes | Runs | Move to | Cycle cost | Effort / risk |
|---|---|---|---|---|---|
| Resident map functions of `engine/map.s`: `cell_range` ... `f_itemset` (CODE `$B46B-$B74D`) | 739 | per key / per call; only `map.s` and `amap.s` call the helpers [F grep] | XTRA region | 0 | `.ifdef WIRE` segment switch as already done for MAPINIT; check `dbe0.2.lib` md5 unchanged |
| `w_move`, `w_screenset`, `f_view`, `animpose` (CODE `$B74E-$B8BB`) | 366 | once per call | XTRA region | 0 | trivial |
| `rpose` block (CODE `$B9E5-$BBEB`) | 519 | once per frame | XTRA region | 0 to 12 | check fall-through into `neg8` / `nbtest` first [V] |
| `w2pose` (CODE `$CAC3-$CB6B`) | 169 | once per frame | XTRA region | 0 | [V] same check |
| `dispatch`, `functab`, `ldrcall`, `ok` / `ret0` / `e_state` / `range` (CODE `$B400-$B46A`) | 107 | per call; works on registers and the parameter block | bank 0 common RAM (principle) | 0 | needs a sixth file or free common RAM; see (c2) |
| MAPINIT + helpers (LDR) | 682 | per level | resident, XTRA region | 0; saves a disk load per level change | loader table entry becomes a direct `functab` entry |
| `am_tab` glyphs (AMAP) | 144 | read per draw | stays | - | - |

Moving the first two rows frees 1 105 bytes in CODE at no run-time cost. With the third and fourth, 1 793.

What must stay where it is: the transfer and attribute code below `$D000`; the per-column and per-pixel loops of
render.s (fall-through chains, self-modified addresses); the hot tables `lb8` / `hb8` / `chi` / quarter squares.

### (c2) Principle "code lives in the bank of its main data"

| Module | Code bank | Main data | Verdict |
|---|---|---|---|
| stub `$0D00` | 0 | registers, parameter block, MMU | ok |
| dispatch / return codes (CODE) | 1 | registers, parameter block (bank 0, common) | mild violation, 107 bytes; harmless, the parameter block is common RAM |
| render.s, w4.s, color.s, pit.s, ladder.s, shade.s | 1 | DMP, DWG, frame buffer, WTAB | ok |
| xfer.s | 1, below `$D000` | frame buffer -> VDC | ok (VDC is bank independent) |
| amap.s | 1, below `$D000` | DMP -> VDC | ok |
| loader dbew.ini | 1 | DMP, DWG, SW, tables | ok |
| **dbew.lo** (render inner loops) | **0** (common) | frame buffer, DWG, WTAB in bank 1 | **violation**, 2 223 bytes. Placed there for space (spec W2-2 [D]). No cross-bank access happens, because the area is common RAM; the price is the 8 KB common setting, which hides bank 1 `$0400-$1FFF` from the lib |
| **`BLL` shift tables, `KYL` / `KYH`** | data at bank 0 `$0400-$07FF` | used only by bank 1 blit / sort code | **violation**, 896 bytes. Side effect [D]: a write to the 40-column screen destroys the tables and SPRITESET must run again |
| BASIC program, VDC-BASIC, popups, key handling | 0 | BASIC side, VRAM | ok |

Conflicts and recommendations:

- **dbew.lo.** Following the principle strictly means moving 2.2 KB into bank 1, the scarce bank, and gains nothing
  functional by itself. It only pays off together with a 4 KB common setting (then bank 1 `$1000-$1FFF` becomes
  lib-visible: +4 KB, and BASIC variables shrink to `$0400-$0FFF` = 3 KB). That is the large restructuring; it touches
  the stub shared with DBE. Recommendation: keep dbew.lo, record it as a deliberate exception.
- **`BLL` / keys.** Moving them to bank 1 costs 896 bytes of the data budget, which is the jam bottleneck (d).
  Recommendation: keep; `$0400-$07FF` has no other safe use in an 80-column game.
- **Bank 0 space for bank-0-side code.** Free common RAM: `$0E00-$0FFF` 512 [V: VDC-BASIC v3 and the Blitz runtime
  must not use it; `zt.s` would move], `$0B00-$0BFF` 256 [V], stub tail 35, parameter block tail 79, LOW 81. The only
  lib code with bank-0-side data is the dispatch block (107 bytes) and `amcall` (27). Moving them needs a sixth file for
  134 bytes. Recommendation: not worth it; take the 1 105 cold bytes from (c) instead. Keep `$0E00-$0FFF` as the
  reserve for code that must run with I/O on and off.
- Bank 0 above `$1FFF` (`$2EEA-$3FFF` 4.3 KB, `$8534-$FEFF` 31 KB) cannot hold lib code: it is not mapped during a call.
  It is the right place for BASIC-side data (texts, tables read by `peek`, files passed through `RTV`).

## (d) Headroom for the coming features

| Feature | Needs | Where | Fits? |
|---|---|---|---|
| Full-screen UI (frame, party panel, messages, layout A) | BASIC + VDC-BASIC code; no lib memory. Popups over larger areas need more VRAM save space | bank 0 program space (31 KB free), VRAM (14.9 KB free; 26.5 KB without the automap save, B2) | yes |
| View-based automap reveal | about 200 bytes of code, per key | AMAP (953 free) | yes, 0 bytes of CODE (see space plan) |
| Seen cells per level | W x H bytes per level | resident DMPs: 1 364 bytes for today's three levels in `$4000-$47FF`. Not through VRAM: `RTV` / `VTR` address bank 0 only [D vdc-basic README:96] | yes today; with 32 x 32 levels (about 2.4 KB per DMP [E]) at most 3-4 levels resident, see M3 |
| More monsters / sprite sets | 2 992 bytes per set like the goblin [F]; lib limit 8 sets [F wlib.s] | bank 1 `$4000-$7FFF` | **today no** (largest hole 2 164). After M1: one more set. After M1 + M3: three sets in total. More only with per-level sets loaded to one address |
| Custom 4-pixel font | 768 bytes per 96 characters, VRAM only | VRAM 41728 | yes |

## (e) Recommended target map and moves

### Moves ranked by bytes gained per effort

| # | Move | Gain | Effort | Risk |
|---|---|---|---|---|
| M1 | Pack the data in `$4000-$7FFF`: no gaps between DMPs, sprite sets, DWG | 5.4 KB contiguous instead of 4 holes | 2-3 h: `view.toml` `load`, `build.js` (DMP / SW addresses), 6 numbers in demo.bas, test constants | low |
| M2 | All DMPs resident at their own addresses; drop the DMP `bload` in line 7010 | seen bits persist with no code; one disk load less per level change | 1 h: `MAPS` gets an address per file, `m$()` becomes an address table | low |
| M3 | One low code region: lower the BASIC variable end to `$2000` (`poke 58,32`), XTRA = `$2000-$3FFF`, AMAP directly behind or merged | +3 072 bytes of code space; `$4000-$7FFF` entirely data | 2 h: `wlib.cfg`, `wsim.cfg`, demo.bas line 1, `build.js` key-hook regex already accepts any number [F build.js keyHook] | medium: needs the user's consent for the variable space and a check of real variable use [V] |
| M4 | Cold code out of CODE (map functions 739, MOVE / SCREENSET / VIEW head / animpose 366) | 1 105 bytes free in CODE | 2 h + `sim_view.js`, `vice_wire.js` | low |
| M5 | MAPINIT (682) from the loader to the low code region | level change without disk access [E: about 100 ms instead of 400-550 ms in VICE [D]; more on a real drive] | 2 h | low; needs M3 or the AMAP hole |
| M6 | Jam-build table limits: `MAXNC` 256, `MAXVH` 160, 128 tiles | about 900 bytes in `$E000-$F4FF`, usable as I/O-safe code space with one more memory area | 0.5 day: constants are shared with the model and tests | medium; only if M3 + M4 are not enough |
| M7 | Automap popup on the hidden page only, flip, flip back, SCREENSET (B2) | 11.6 KB VRAM, about half of the 650 ms | 1 h + test model | [V] |
| - | dbew.lo to bank 1 with 4 KB common RAM | +4 KB lib-visible, -7 KB BASIC variables | days | high: not before the jam |

### Target map (after M1-M5)

| Region | Contents | Data bank | Size | Change vs. today |
|---|---|---|---|---|
| bank 0 `$0400-$07FF` | sort keys, `BLL` | bank 1 data (exception) | 1 024 | none |
| bank 0 `$0C00-$0DFF` | parameter block, stub | 0 | 512 | none |
| bank 0 `$0E00-$0FFF` | reserve for common code | - | 512 | named as reserve |
| bank 0 `$1300-$1BFF` | dbew.lo | bank 1 data (exception) | 2 304 | none |
| bank 0 `$1C00-$FEFF` | VDC-BASIC, Blitz program | 0 | - | none |
| bank 1 `$0400-$1FFF` | BASIC variables | 1 | 7 168 | was 10 240 |
| bank 1 `$2000-$3FFF` | XTRA: abyss, ladders, shades, `amcall`, + map functions, MOVE, SCREENSET, VIEW head, animpose, MAPINIT; about 6 420 used [E] | 1 | 8 192 | was 5 120; about 1 770 free |
| bank 1 `$4000-$47FF` | dbew.am incl. the reveal code, about 1 300 used | 1 + VRAM | 2 048 | moved from `$5800`; about 750 free |
| bank 1 `$4800-$5F8B` | DWG | 1 | 6 028 | moved from `$6000` |
| bank 1 `$5F8C-$7FFF` | sprite sets and resident DMPs, packed: goblin 2 992 + levels 1 364 | 1 | 8 308 | 3 952 free in one block |
| bank 1 `$8000-$9F3F` | frame buffer, W4 buffers; loader at set-up only | 1 | 8 000 | loader now only for INIT, GEOMSET, SPRITESET |
| bank 1 `$9F40-$B3FF` | XFERX, XFER | 1 + VRAM | 5 312 | none (273 free) |
| bank 1 `$B400-$DFFF` | CODE: render only | 1 | 11 264 | about 1 109 free |
| bank 1 `$E000-$FEFF` | WBSS, WTAB, lists, tables | 1 | 7 936 | none |

If the user does not want to give up more variable space (M3), the fallback is: M1 + M2 + M4 with the moved code going
into the 487 free bytes of XTRA and into the AMAP area, which then has to become mandatory.

## Findings

### Memory / layout

- **M-major-1: fixed load addresses fragment the data area.** `demo-vector/build.js` (DMP `0x4000`, `cfg.load !==
  0x6000` check), demo.bas:14-15, 27, 33, 37, 104. Fix: M1. Estimate above.
- **M-major-2: level change reloads the map and the loader.** demo.bas:104 loads `m$(mi)` and `dbew.ini`; the seen
  bits live in the loaded DMP (README "Seen cells are lost") [F]. Fix: M2 + M5. This keeps the rule that saving seen
  cells is BASIC's business: BASIC simply stops overwriting them.
- **M-major-3: CODE is full while 1 105 cold bytes sit in it.** wlib.map; labels `cell_range`...`f_itemset`,
  `w_move`...`animpose`. Fix: M4.
- **M-minor-4: XFER, the only fixed I/O-safe segment, is used as overflow for W4 render code** that needs no I/O
  (`w4pose`...`rcol0`, 774 bytes, w4.s / color.s). Not wrong; rename the segment comment in `wlib.cfg` so that nobody
  assumes "XFER = transfer". 0 bytes.
- **M-minor-5: build signature too weak.** wlib.s:109, 139, amap.s:15: all files carry `"DBW"`, version and
  `code_end`. `code_end` only moves when CODE changes; a change in pit.s, amap.s, LOW or a WBSS reorder leaves it equal,
  so a stale dbew.x / dbew.am / dbew.lo passes the check and jumps to wrong addresses [F]. dbew.lo is checked by nothing
  but a version byte [F wlib.s:91]. Fix: replace `.word code_end` by a word that sums the ends of all segments and
  `bss_end` (0 bytes), and compare the same word at `$1301`. Becomes more relevant after M4, when CODE changes less.
- **M-minor-6: dbew-h.am is built with the double layout** (build.sh comment). In a hires build it draws double-width
  glyphs. Either do not build it for hires or return `E_MODE`. 0-5 bytes.

### Automap module (amap.s against amap.js)

Traced and found equal [F]: window origin in 16 bit with a negative start (amap.s:76-95, 195-199, 222-226); W or H
odd / even (`lsr` = `>> 1`); window larger than the map (blank outside); player glyph and cleared marker
(amap.s:227-235 = amap.js:74); mode 1 unseen cells; `automap_char & 15` including the value 16 (-> 0 on both sides);
marker colour and OR of glyph 11; `am_span` for size 1 and for centre + r > 255; the `cpy am_x+1 / iny / bcc` loop ends
correctly at column 254 (the largest column of a 255-wide map) and would at 255; the row loop likewise; dispatch
arithmetic `AM_BASE+6-34` for X = 34 / 36 (wlib.s:172-175); R18 = high, R19 = low, R31 selected last with a ready wait
before every data write (amap.s:354-372); `tileflags` keeps Y unused afterwards and X is saved in `am_sx`; only
ZP0 / ZP1 are used, which need no saving by the stub; all code and data touched with I/O on lie below `$D000` or above
`$E000`; `range` / `e_state` / `ok` are reached only with `$FF00 = $7F`.

- **A-minor-1: SETITEM overwrites the whole content byte** (map.s:700-710 stores `argx`), so placing or removing an
  item clears bit 6 (seen) and bit 7 (marker) [F]. With radius 1 the next AMDRAW re-marks the cell, so it does not show
  today; a marker is lost. Fix in the wire build: `eor (ZP0),y / and #$3F / eor (ZP0),y` before the store, +6 bytes, or
  document that BASIC must OR the bits in. The model needs the same rule.
- **A-minor-2: interrupts are off for the whole AMDRAW** (amap.s:72-190). 18 x 18 cells are about 5 200 data writes
  plus 648 attribute writes, roughly 0.3 M cycles [E]. The jiffy clock and keyboard scan stop for that time. Fix:
  `plp` / `php` + `sei` per pixel line costs about 10 bytes; only needed if a timer is used.
- **A-minor-3: a glyph table or map under `$D000-$DFFF` would be read from I/O.** Impossible today (code lies there);
  add one line to the spec.
- **A-minor-4: `mk,x` is cleared twice on the blank path** (amap.s:220-221 and 262-263). 5 bytes, cosmetic.
- **A-minor-5: magic numbers.** `AMMAXW`, `AMMAXH`, the content bits `$40` / `$80`, flag 16 and tile offset 7 appear
  as literals in amap.s and amap.js without a shared source; amap.js exports only the glyph numbers. Fix: export them
  from amap.js and check them in the proposed sim test.

### BASIC side

- **B-ok:** popup addresses and sizes are consistent: bitmap `16*80+2 = 1282`, 36 x 144; attributes `2*80+2 = 162`,
  36 x 18; both save areas are adjacent without overlap (49152 + 2 x 5184 = 59520; 59520 + 2 x 648 = 60816) [F]. The
  `if py then 7000` in lines 2111 / 2140 is only reached after `gosub 6900` set `py` [F]. Key reading goes through
  line 6950 in both popups; `build.js` fails on any other `getkey` [F].
- **B1-minor: `a<>0 then 9100` inside the popup loop** (demo.bas:90) leaves the map half drawn and the save areas
  unrestored; acceptable for a fatal path.
- **B2-option: no save / restore for the automap** (M7). Draw with AMDRAW into the hidden page only, show it with a
  page flip, flip back on the key and call SCREENSET, which resets the page extents (wlib.s:543-556) so that the next
  VIEW rewrites the view area of that page. [V]: whether the transfer then really rewrites every row including the
  attribute cells; `xfer.s` must be read for that before building it.
- **B3-minor: three AMDRAW 0 x 0 calls per key path** (lines 45, 77, 110) cost one `sys` each for marking; they
  disappear or stay depending on the reveal option chosen below.

### Tests

- `vice_demo.js` compares VRAM `$0000-$8FFF` (both bitmaps and both attribute areas) with the model at every prompt
  and models the automap popup with `amapDraw` / `amapMark` [F lines 29, 44, 192-198, 345]. Rows 166-199 are skipped.
- **T-major-1: no sim65 test of AMDRAW.** The SIM build replaces `amcall` by `E_NOAM` and leaves amap.s out
  (wlib.s:160-163, 646-648) [F]. Never executed in any test: mode 0, an own glyph table, P1 = `$FFFF`, W = 40 / H = 25,
  windows beyond all four map edges at once, maps 255 wide, marker bit 7, the error returns 5, 6 and 10 [F: the tour
  uses 18 x 18, mode 1, built-in table only]. Fix: include amap.s in the sim build with the VDC data port mocked as the
  transfer cycle runs already do [D], and compare with `amapDraw` over random maps, positions and sizes. About 2-3 h,
  runs in seconds. Worth it before the reveal code is added to the module.
- **T-minor-2:** the level popup is not compared ("question on screen, not compared", vice_demo.js:339).

### Code quality

- Spec section 8 still describes `$4000-$5FFF` DMP, `$6000-$7FFF` DWG and four files; XTRA and AMAP are only in later
  sections. One current memory table in section 8 (the one above can be pasted) would prevent the next layout mistake.
- `wlib.cfg` header comment says XTRA "5 KB since the ladders"; the AMAP area has no comment line there.
- `build.sh` is fine (`set -e`, four renames). `build.js` `keyHook` guards are fine.

## Space plan for a view-based reveal

What the cell loop visits [F render.s:598-741, wire.js:281-290]: the pose rectangle `amin..amax x bmin..bmax` baked into
the DWG (final view 9 x 6 = 54 cells; turn poses 7 x 7), clipped to the map per row (`rrange`). There is no occlusion at
cell level: hidden faces are rejected later per face (`zpass` block test) and per column (W buffer). Every in-map cell
ends in `rpwall` (cell with faces) or `rpitc` (cell without), both in XTRA (pit.s:78, 91).

| Option | Where | Bytes | Cycles | What gets marked | Verdict |
|---|---|---|---|---|---|
| A: mark every cell of the cell loop | XTRA, heads of `rpwall` / `rpitc`; content pointer = `celld` + (`map_cont` - `map_cells`) | about 50 XTRA, 0 CODE [E] | about 40 per cell, 2 200 per frame; needs a "final frame only" flag [E] | the whole rectangle, through walls | cheap but worse than radius 1 for play |
| B: mark the cell of every face that passes `zpass_vis`, plus the open cell in front of it | 3 bytes in CODE (`jsr`), 70-90 in XTRA [E] | about 60 per face, 1 200 per frame [E] | wall cells with a face not rejected by the block test; open cells next to them | "seen" would depend on an optimisation (16-column block minimum); the model would have to copy it; outer-tile and opening faces take other paths [V] |
| C: per-column cell number written in the depth loops, scan after the frame | CODE, in the hottest loops; 256-byte buffer | 30-50 CODE [E] | +7 per column write, about 3 000 per frame, every frame [E] | exactly what the view shows | too expensive in the scarce place |
| **D: grid visibility in dbew.am** (AMDRAW mark mode 2): cells of the final pose rectangle reachable from the player through non-OCCLUDING cells, plus the wall cells next to them | AMAP | about 150-200 [E] | 6 000-10 000 per key, not per frame (3-5 ms in FAST) [E] | never through walls; slightly more than the view around corners inside the 9 x 6 box; sees through gratings and windows as the view does | **recommended** |
| D2: as D with one grid ray per rectangle cell | AMAP | about 250 [E] | about 25 000 per key [E] | conventional line of sight | if D looks too generous |

D and D2 need no hook in render.s and no CODE or XTRA bytes; the rectangle comes from `ph` (WBSS, left by the last
VIEW) or from four numbers given to AMINIT. Follow the repo rule: prototype D in JS on the demo maps first and look at
the result before writing asm.

## Past decisions on the branch

| Decision | Verdict | Reason |
|---|---|---|
| Asm only for graphics and expensive view math; game logic in BASIC | keep | fixed; M2 and D respect it (BASIC stops reloading; the module only marks) |
| JS model normative, asm byte-identical | keep | amap.s matches; add the sim test (T-major-1) |
| Code space taken from the BASIC variables (`poke 58,44`) | keep, extend to `$2000` if the user agrees | only `$2000` and above is lib-visible; 7 KB of variables remain |
| dbew.x as a mandatory resident file checked by INIT | keep | becomes the single low code region |
| dbew.am as an own optional file at `$5800` | change the address; keep the file | `$5800` sits in the middle of the data area and blocks packing |
| `amcall` signature check on every call (27 bytes) | keep | cheap; improve the signature (M-minor-5) |
| Set-up loader in the frame buffer area | keep | right idea |
| MAPINIT inside the loader | change | it is per-level code, not set-up code, once there are levels |
| All levels load to `$4000` | change | cause of the lost seen bits and of one disk load |
| dbew.lo in bank 0 common RAM | keep (exception to the bank principle) | moving it costs bank 1 space and days |
| `BLL` / sort keys at bank 0 `$0400-$07FF` | keep (exception) | bank 1 data space is the bottleneck |
| Chebyshev radius 1 marking | change to option D after a prototype | user wish; no CODE cost |
| Popup saves both pages by block copies | keep for the small level question; change for the automap if M7 verifies | 11.6 KB VRAM and half the popup time |
| `MAXNC` 320, `MAXVH` 200, 256 tiles in the double build | keep for now; M6 as reserve | only needed if M3 + M4 do not give enough |
| W4 buffers fixed at `$9600`, 256 per column | keep | packing touches hot code |
| Separate hires build of every file | keep, except dbew-h.am | see M-minor-6 |

## Open questions for the user

1. May the BASIC variable end go down from `$2C00` to `$2000` (7 168 bytes of variables left)? **Default: yes**, after
   measuring the real variable and string use of the Blitz build once ([V]; my count is about 1.2 KB).
2. Should dbew.am stay an optional file of its own or be merged into dbew.x? **Default: own file, moved to `$4000`**
   (your original request); merging would save 27 bytes, one `bload` and the `E_NOAM` path.
3. Reveal rule: grid visibility in the module (D) instead of a hook in the render cell loop? **Default: D**, with a JS
   prototype on the three maps shown to you first.
4. Levels resident (M2): acceptable that the number and size of levels is then limited by bank 1 data space (about
   3.9 KB free after M1 + M3 with one sprite set)? **Default: yes for the jam**; if the levels grow beyond that, load
   per level again and save only the content layer.
5. How many different monster types at the same time? This decides whether M3 is necessary. **Default: plan for
   three sets resident**, which needs M1 + M3.
6. dbew.lo and the shift tables stay in bank 0 as documented exceptions to the bank principle until after the jam?
   **Default: yes.**
7. Fix SETITEM so that it keeps bits 6 and 7 (A-minor-1)? **Default: yes** (6 bytes, model + sim test).
