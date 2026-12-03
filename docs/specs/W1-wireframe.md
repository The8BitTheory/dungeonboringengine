# W1 – Wireframe view (`dbew`)

As of: 2026-11-28. Branch `wireframe`. A second visualisation for the dungeonboringengine: the dungeon as monochrome
wireframe in the VDC bitmap mode (640 × 200, 1 bpp), with hidden edges removed and with intermediate frames for steps
and turns. Engine in assembly, called from BASIC 7 like DBE (same stub, same parameter block, same map format);
VDC-BASIC is not needed by the engine but coexists (the game draws its UI with it).

Normative reference for all integer results: `tools/js/core/wire.js` (`bakeDwg`, `render`, `encodeVdc`, `animPose`).

Note (2026-12-01, E0 of `E1-dbew-editor.md`): the files `demo-vector/view.toml`, `map.toml`, `map-up.toml`,
`map-down.toml` and `goblin.toml` named in the sections below are now tables of `demo-vector/game.toml` (`[view]`,
`[maps.main]`, `[maps.up]`, `[maps.down]`, `[sprites.goblin]`); the records below keep the old names.
The assembly code must produce the same frame buffer byte for byte (sim65 test) and the same VRAM (VICE test).

## 1. Decisions

| # | Decision |
|---|---|
| D1 | Own lib `dbew` in bank 1 at `$B000`, same stub (`dbe0.2.stub`, unchanged) and call `SYS 3331,F,X,Y`. Map functions shared with DBE via `engine/map.s` (`MAPINIT`, `SETPOS`, `MOVE`, `CELL`, `SETCELL`, `SETITEM`, `ITEMSET`); `dbe0.2.lib` stays byte-identical. |
| D2 | Modes: hires (640 px scale, NC = width_px columns) and double (320 logical columns, every pixel 2 bits wide). Viewport freely definable (width in bytes, height in lines, origin, stride), VW · VH ≤ 12 288. |
| D3 | Monochrome bitmap, attributes off or pre-filled; the engine never touches attribute memory. Since W5 (2026-11-29): optional depth colours through the attributes of the viewport cells, data-driven by `[color]` (section "Depth colours (W5)"); a DWG without it renders exactly as before. |
| D4 | Render into a RAM frame buffer in bank 1, then transfer to the hidden VRAM page row by row with literal bytes and fill runs; page flip at vertical blank (double buffering, two pages given by the game). |
| D5 | Hidden lines: per-column depth buffer (W ∝ 1/Z) of the occluding faces, then an edge pass over the columns. Walls are full-height vertical quads, so occlusion per column is exact. |
| D6 | Camera poses baked by the tool (DWG): projected grid corners per pose, no multiplication for corners at runtime. Turn: T poses per 90° (default 4: 0°, 22.5°, 45°, 67.5°), step: S − 1 intermediate offsets (default S = 4) for forward and strafe. All other moves map onto these (6). |
| D7 | Only OCCLUDING faces in W1. Non-occluding faces (windows, gratings, arches), door frames and monochrome sprites follow in W2/W3. |

## 2. Measurements W0 (`wire/proto/vdcbench.s`, 2026-11-28)

C128, FAST, VDC bitmap mode 640 × 200 without attributes, 4096 bytes per test, time with CIA 2 (µs):

| Test | VICE 3.10 | Z64K | per byte / operation (Z64K) |
|---|---|---|---|
| 1 R31 writes with ready wait | > 65 000 | 62 200 | 15.2 µs |
| 2 as 1 + clear source on the fly | > 65 000 | > 65 000 | > 15.9 µs |
| 3 block fill (R30 = 255 chunks) | 3 100 | 2 300 | 0.56 µs |
| 4 512 × (address R18/R19 + 1 byte) | 45 800 | 30 200 | 59 µs (≈ 4 accesses) |
| 5 R31 writes without wait (CPU bound) | 30 200 | 30 000 | 7.3 µs (loop) |
| 6 as 1 with R36 = 0 | > 65 000 | 62 000 | no effect |
| 7 block copy VRAM → VRAM | 5 100 | 5 900 | 1.4 µs |

Consequence: the cost of a frame is the number of VDC accesses (≈ 15 µs each), not the number of bytes; fills and
copies are almost free. A plain copy of a 512 × 144 viewport (9 216 bytes) would take ≈ 140 ms.

JS model (`wire/proto/measure.js`, demo map, all walkable cells × 4 directions × 10 poses, hires 512 × 144,
fov 70°, depth 6): turn poses ≈ 1 200 accesses (max 2 086) ≈ 18 ms, step poses ≈ 1 240 (max 2 164); with the page
extents (5) ≈ 900. Per frame ≈ 800 plotted pixels, ≈ 1 600–1 900 depth-buffer columns, ≈ 27–35 faces.

## 3. Viewport configuration (`view.toml`)

```toml
[viewport]
mode       = "hires"   # or "double"
width_px   = 512       # 640-pixel scale; multiple of 8 (hires) or 16 (double)
height     = 144       # lines
origin     = 0         # byte offset of the top left corner in a page
stride     = 80        # bytes per VDC line
fov        = 100       # horizontal field of view in degrees (decision 2026-11-28: C)
wall_height = 0.75     # wall height in cell widths
eye        = 0.5       # eye height as fraction of the wall height
horizon    = 72        # line of the horizon (default height / 2)
pixel_aspect = 0.4167  # width / height of a column (hires 0.4167, double 0.8333)
near       = 0.25      # near plane in cells; K = floor(65535 · near), W = round(K / Z)
depth      = 6         # draw distance in cells
thick_edges = 0        # vertical edges 2 columns wide where the surface is nearer than this (cells; 0 = off, since 2026-11-29)
[anim]
turn_steps = 4         # poses per 90° (T)
step_steps = 4         # frames per step (S)
adapt_sprites = 0      # adaptive step frames: N >= 1 drawn sprites in the last final view -> S - 2 intermediate frames
                       # (needs S >= 3; 0 = off, default); see "Turns in 2 steps, adaptive step frames"
[output]
name = "wire"
load = 0x6000
```

## 4. DWG v1 (wireframe geometry)

PRG file, default load address `$6000` (bank 1, up to `$7FFF`). Words little endian, offsets relative to the content.

Header (32 bytes): 0–1 `"D" "W"`, 2 version 1, 3 mode (0 hires, 1 double), 4 VW (bytes), 5 VH (lines), 6–7 NC
(columns), 8–9 stride, 10–11 origin, 12 T, 13 S, 14 number of poses (T + 2 (S − 1)), 15 adapt_sprites N (0 = off, since 2026-11-29), 16–17 offset YT,
18–19 offset YB, 20–21 offset pose directory, 22–23 total length, 24–25 K, 26–31 0.
Later extensions: 26–27 style table (W2), 28–29 hz256, 30–31 fx · 64, 32–33 floor class, 34 near · 256 (W3), 35 thick-edge
threshold (W high byte, 0 = off; "Grey ramp, layer-2 depth colour, thick edges"), 36–37 colour table (W5), 38 tile seams (id bit 5 mask: $20 on, 0 off; "Tile seams").

YT, YB (512 bytes each): row of the top / bottom edge for the class k = W >> 7; 255 = outside the viewport (YT: above,
YB: below).

Pose directory: one word per pose (offset of the pose block). Order: turn k = 0 … T − 1 (k = 0 is the cardinal view),
forward f = 1 … S − 1 (camera at (0, f/S)), strafe right f = 1 … S − 1 (camera at (f/S, 0)).

Pose block (14–15: offset of the floor block since "Floor dots", 0 = none): 0 amin, 1 amax, 2 bmin, 3 bmax (signed; corner rectangle, the cells are i = amin … amax − 1,
j = bmin … bmax − 1), 4 jn (near face visible if j ≥ jn), 5 jf (far face visible if j ≤ jf), 6 il (left face
visible if i ≥ il), 7 ir (right face visible if i ≤ ir), 8 number of near entries, 9 na = amax − amin + 1,
10–11 offset corners, 12–13 offset near table (relative to the pose block), 14–15 0.
Corners: row by row b = bmin … bmax, a = amin … amax, 4 bytes each: sx (signed word, column boundary), W (word,
0 = behind the near plane). Near table (12 bytes per entry): i, j, side (0 near, 1 far, 2 left, 3 right), 0,
sx0, W0, sx1, W1: faces with exactly one corner behind the near plane, clipped there.

## 5. Algorithm of `VIEW` (normative: `render`, `encodeVdc` in `wire.js`)

1. Clear W buffer (NC words) and id buffer (NC bytes).
2. Faces: for j = bmin … bmax − 1, for i = amin … amax − 1: map cell = base + i · right(v) + j · forward(v)
   (outside the map: outer tile). Only tiles with flag OCCLUDING and at least one wall style. Sides in the order
   near, far, left, right; cull test with jn/jf/il/ir; wall style of the map face (near (v+2)&3, far v, left (v+3)&3,
   right (v+1)&3) ≠ 0. Corners from the pose table; both W = 0: skip; one W = 0: entry of the near table (i, j,
   side; none: skip). Order so that sx0 ≤ sx1; skip if sx0 = sx1, sx1 ≤ 0 or sx0 ≥ NC.
   Plane id: near/far `$40 | (b & $3F)` (b of the first corner), left/right `$80 | (a & $3F)`.
3. Depth pass: dW = trunc(((W1 − W0) · 256) / (sx1 − sx0)); x0 = max(sx0, 0), x1 = min(sx1, NC);
   acc = W0 · 256 + (x0 − sx0) · dW; per column x0 … x1 − 1: w = acc >> 8 (floor); if w > wbuf[x]: wbuf[x] = w,
   idb[x] = id; acc += dW.
4. Edge pass per column (t = YT[w >> 7], b = YB[w >> 7]): plot top and bottom unless 255. Same id as the right
   neighbour: connect top edges and bottom edges with a vertical run in column x (rows strictly between; 255 counts
   as −1 resp. VH). Different ids (one may be 0): vertical edge in the column with the larger w (equal: x) from its
   t to its b (255 → 0 resp. VH − 1).
5. Transfer (6) into the hidden page, page flip.

Pixel: hires byte y · VW + (x >> 3), mask `$80 >> (x & 7)`; double byte y · VW + (x >> 2), mask `$C0 >> 2 (x & 3)`.

## 6. Transfer and pages

Per row r: nonzero range [lo, hi) of the new frame; write range = union with the range that was nonzero in this page
(page extents; after `SCREENSET`/`GEOMSET` the whole row). Empty: row skipped. Otherwise new address R18/R19 (only if
it does not continue the previous row; only R19 if the high byte of the VRAM address equals that of the end of the previous write, since "Transfer for the demo view"), then runs: ≥ 3 equal bytes as fill (R31 = byte, R30 = n − 1, at most 256
bytes per fill), otherwise literal R31 writes. Every `$D601` access waits for the ready bit (Z64K requires it).
The bytes read are cleared in the frame buffer (invariant: the frame buffer is zero before `VIEW`). VDC registers
touched: R18, R19, R24 (bit 7 = 0 for fill; restored), R30, R31, R12/R13 (display start at the page flip, after
waiting for vertical blank, status bit 5).

## 7. Functions

Like DBE (`docs/formats.md`); different or new:

| F | Name | Input | Output |
|---|---|---|---|
| 0 | `INIT` | – | X = 1 (dbew version), signature `"DBW"` at `$B003` |
| 3 | `MOVE` | as DBE | as DBE; additionally P3 = number of intermediate frames of this move (0 if nothing moved; steps with adaptive step frames: S − 2 after an expensive final view) |
| 4 | `VIEW` | X = frame k (0 = current position, 1 … P3 = intermediate frame of the last `MOVE`), Y bit 0 = no page flip | A = 0; 5 without GEOMSET/MAPINIT/SCREENSET |
| 12 | `GEOMSET` | P0 = DWG, P1 = origin (`$FFFF` = from the DWG; W5: the attribute offset always comes from the DWG) | A = 1 format, 6 frame buffer too large, 7 (`E_MODE`, dbew only) DWG mode does not match the lib build (double `dbew.lib`, hires `dbew-h.lib`) |
| 15 | `SCREENSET` | P0 = VRAM page 0, P1 = VRAM page 1, X = page shown now (0/1); W5: P2 / P3 = attribute area of page 0 / 1 (R20/R21 value, used only with a colour DWG) | A = 0; page extents reset |
| 9, 13, 14 | – | – | A = 255 (W3: `SPRITESET` for monochrome sprites) |
| 21 | `RESFILL` (set-up loader, E2) | P0 = resource `game.res` in bank 1 | fills the arrays the program has dimensioned by name (section "RESFILL and game.res"); A = 0, X = number of arrays; A = 1 format, 12 (`E_NOARR`) an array is not dimensioned, 13 (`E_SHAPE`) other type / size, X = the entry |

**Set-up functions** (since 2026-11-29, section "Set-up loader"; MAPINIT resident since 2026-12-01): 0 `INIT`, 9 `SPRITESET`, 12 `GEOMSET`
and 21 `RESFILL` (E2) are code of the loader file `dbew.ini` (bank 1 `$8000`) and exist only while it is resident, i.e. from its `BLOAD` until
the first `VIEW` (which clears `$8000–$9F3F`). Without it they return A = 8 (`E_NOLDR`), X = Y = 0, and change nothing;
the other functions (including `SCREENSET` and `ITEMSET`) are always there. A later set-up loads `dbew.ini` again.

Intermediate frames (`animPose`): forward k: base old cell, pose fwd k; backward: base new cell, fwd S − k; strafe
right: old cell, strafe k; strafe left: new cell, strafe S − k; turn right: old direction, turn k; turn left: new
direction, turn T − k; turn around (2T − 1 frames): k < T old direction turn k, else direction + 1 turn k − T.
Adaptive step frames (DWG byte 15 = N > 0): steps use k' = k + 1 instead of k after an expensive final view (P3 = S − 2).

BASIC:
```
SYS 3331,3,A:RREG E,R:N=PEEK(3078):IF R=0 THEN FOR K=1 TO N:SYS 3331,4,K:NEXT
SYS 3331,4,0
```

## 8. Memory

As of 2026-12-01 (build 032, after the memory plan `docs/analysis/memory-plan.md` and the second review
`docs/analysis/memory-review2.md`; sections "Memory plan phase 1" ... "Review 2 follow-up" at the end of this spec record
the steps). Numbers below are from the current linker maps (`build/wire/wlib.map`, double build; `build/keys.map`;
`build/dbe0.2.stub`) and the demo-vector build (`node demo-vector/build.js`, line "bank 1 data:"). **The addresses of
`dbew.am` and of the data behind it (DWG, DMP slot, sprite sets) follow from the build: they move whenever `dbew.x`
grows or shrinks; the generated line 16 of demo.bas carries them.** The hires build differs only slightly (CODE ends
`$DB5E`, XFERX `$AFDA`, XFER `$B318`, XTRA `$3923` (no `dbew.am`), WBSS `$E7FB` (4 bytes free), LDR `$84B9`).

**Two builds, display mode chosen at build time** (user decision 2026-11-28): `wire/build.sh` assembles the same sources
twice, double (default, `build/wire/dbew.lib` / `dbew.lo` / `dbew.ini` / `dbew.x` / `dbew.am`, maps `wlib.map` /
`wlib.lbl`; the demo uses it) and hires (`-DHIRES`, `dbew-h.*`, `wlib-h.*`); `WMODES=d` or `h` builds one. The
mode-dependent macros and constants are in `wire/mode_d.inc` / `mode_h.inc` (included at the top of `render.s`), the
routines and tables (`pxcol`, `colvis`, `blit`, column masks, shift tables) in `wire/mode_d.s` / `mode_h.s` (included at
its end, segment XFERX); the remaining mode differences in `render.s` are `.if LIBMODE` blocks, there is no runtime mode
branch. `GEOMSET` rejects a DWG of the other mode with A = 7 (`E_MODE`).

**Files** (one ld65 run with `wire/wlib.cfg`; the areas other than `dbew.lib` are written as `<output>.lo` / `.ini` /
`.x` / `.am` and renamed by `build.sh`; PRG format, load address = first address of the area):

| File | Bank, range | Segment | Size (bytes) | Role |
|---|---|---|---|---|
| `dbe0.2.stub` (DBE) | 0 `$0D00-$0DDC` | CODE | 221 | stub, calls the lib in bank 1 |
| `dbe0.2.keys` (DBE, optional) | 0 `$0F90-$0FF5` | CODE | 102 | keyboard helper, section "RUN/STOP ignored, RUN/STOP types ESC" |
| `dbew.lo` | 0 `$1300-$1BB0` | LOW | 2 225 | version byte, build id, render inner loops; common RAM, runs with I/O on or off |
| `dbew.x` | 1 `$2000-$3937` | XTRA | 6 456 | resident code: abyss, ladders, shades, map functions incl. MAPINIT, MOVE, SCREENSET, VIEW head, animpose (`rpose` / `w2pose` are in CODE again); INIT checks its signature; XTRA area `$2000-$7FFF`, AMAP follows it |
| `dbew.am` (optional) | 1 `$3938-$3D7E` (right behind XTRA) | AMAP | 1 095 | automap module, section "Automap module dbew.am" |
| `dbew.ini` | 1 `$8000-$86DB` | LDR | 1 756 | set-up loader (INIT, GEOMSET, SPRITESET, RESFILL (E2; 1 257 bytes before); MAPINIT resident since build 027); lies in the frame buffer until the first `VIEW` clears it |
| `dbew.lib` | 1 `$9F40-$DBAA` | XFERX, XFER, CODE | 4 256 + 783 + 10 155 (+ fill) | main code, load address `$9F40` |
| (no file) | 1 `$E000-$F40F` | WBSS, WTAB | 2 024 + 3 088 | variables and tables, cleared / built by INIT |

**Load sequence** (BASIC, demo.bas lines 20-40): `bload"dbe0.2.stub",b0` · `bload"dbew.lo",b0` ·
`bload"dbew.lib",b1` · `bload"dbew.ini",b1` · `bload"dbew.x",b1` · `bload"dbew.am",b1` · `bload"dbe0.2.keys",b0` ·
`sys 3984,3` (keyboard helper) · `sys 3328` (INIT), then `bload` of the DMP, DWG and sprite set and the set-up calls
(MAPINIT, GEOMSET, SCREENSET, SPRITESET) before the first `VIEW`. The hires build uses the `dbew-h.*` files. The BASIC
variables end at `$2000` (`poke 57,0:poke 58,32`, since 2026-12-01 / build 026; `$2C00` before, `$4000` before
2026-11-30, `$3800` before the ladders), so `dbew.x` lies above them, at the lowest address the lib sees beside its 8 KB of
common RAM. Every file carries the build id BUILD_ID (weighted sum of the segment ends, section "Review 2 follow-up"; it changes also when code moves between segments); a file of another build is refused (`dbew.lo`: `E_NOLO`). Zero page as DBE (`$FA–$FD`; `$63–$72` only in `VIEW` and `GEOMSET`, saved by
the stub).

**Frame buffer and W4 buffers** (bank 1 `$8000–$9F3F`): VW · VH ≤ **8 000** (= 160 × 200 logical double; 12 288 until
W1c, 9 216 until "Render for the demo view"); with openings (W4) VW · VH ≤ `$1600` and NC ≤ 256, because `$9600–$9F0F`
then holds the W4 buffers: per column (256 each) cell number, first / end row of the opening, layer-2 W low / high and
id at `$9600 … $9B00`, the kept faces (11 × 48 bytes) at `$9C00–$9E0F`, the blit masks VM2 / LVM (128 each) at
`$9E10–$9F0F`. The first `VIEW` after a set-up clears `$8000–$9F3F` (before 2026-11-29 `GEOMSET` cleared the frame
buffer and `$9600–$96FF`); **at set-up the area holds the loader `dbew.ini`** from `$8000`, section "Set-up loader".
Layout of `dbew.lib`: `$9F40–$AFDF` segment XFERX (transfer `xfer.s`, the mode file, quarter-square multiply; runs with
I/O on or off, bank 1 RAM below `$C000`), `$B000` entry (segment XFER, entry then W4 render code, until `$B3FF`), from
`$B400` CODE (`$D000–$DBAA` lies under I/O, the lib runs with `$FF00 = $7F`). Variables `$E000–$E7FF` (incl. page
extents and row masks, read with I/O on), tables `$E800–$F40F` (W buffer, id buffer, row table, tile tables; since W5
the double build has MAXNC = 320 and keeps the colour RAM, lb8/hb8 and chi there too, see "Depth colours (W5)"), item
list of the cell loop (W3) `$F410–$F4FF`, quarter squares `$F500–$F8FF`, sprite list `$F900–$FBFF`, blit shift tables R
`$FC00–$FEFF` (double build, built by `SPRITESET`). The SETCELL / SETITEM block moved from CODE into XTRA on
2026-12-01 (CODE ended near `$DFFB` in build 022, now `$DBAA`). The test helper `wire/test/zt.s` lives at
`$0E00–$0F4F` (VIC sprite area, free in C128 mode) with its result table at `$1000–$10FF` (key definitions, not used in
the tests).

**Rule and exceptions.** Code lives in the bank of the data it works on (bank 1: frame buffer, DWG, tables). The
documented exceptions are both in bank 0 `$0000–$1FFF`, which is common RAM and visible with I/O on and off during
every lib call: the code file `dbew.lo` (inner loops that must run with I/O on or off, placed in DBE's engine buffer,
which dbew does not use) and bank-0 data of the render loops: the `KYL` / `KYH` sort keys of the draw order (W3) and
the `BLL` blit shift tables L (built by `SPRITESET`; a sprite set must be set again after something else wrote there,
e.g. the 40-column screen). The rest of bank 0 is DBE's (stub, parameter block `$0C00`) or the game's.

In the tables, "free" = bytes unused up to the end of the row's range. **Only bank 0 `$0000–$1FFF` is visible during a
lib call**; rows marked "lib-visible" lie there, BASIC text and VDC-BASIC above `$2000` are never touched by the lib.

### Bank 0 (demo, build 032)

| Range | Owner / content | Used | Free |
|---|---|---|---|
| `$0000–$03FF` | zero page, stack, system; lib: `$FA–$FD`, `$63–$72` (saved by the stub), reads `$D0` | – | – |
| `$0400–$047F` | lib-visible. `KYL` / `KYH` sort keys (bank-1 data, exception) | 128 | 0 |
| `$0480–$04FF` | nothing | 0 | 128 |
| `$0500–$07FF` | lib-visible. `BLL` blit shift tables L (exception) | 768 | 0 |
| `$0800–$0AFF` | BASIC stack, system | – | – |
| `$0B00–$0BFF` | cassette buffer, unused by the demo | 0 | 256 |
| `$0C00–$0CFF` | lib-visible. parameter block (object list to `$0CB0`) | 177 | 79 |
| `$0D00–$0DFF` | lib-visible. stub `dbe0.2.stub` (`$0D00–$0DDC`) | 221 | 35 |
| `$0E00–$0F8F` | nothing in the demo (`zt.s` in tests) | 0 | 400 |
| `$0F90–$0FFF` | lib-visible. `dbe0.2.keys` (`$0F90–$0FF5`) | 102 | 10 |
| `$1000–$12FF` | function keys, DOS / BASIC work area | – | – |
| `$1300–$1BFF` | lib-visible. `dbew.lo` (LOW; code exception) | 2 225 | 79 |
| `$1C00–$1FFF` | lib-visible, never written by the lib. Start of VDC-BASIC v3 | – | – |
| `$2000–$2EE9` | rest of VDC-BASIC v3 (`$1C00–$2EE9` = 4 842 bytes; bank 0 + VRAM) | – | – |
| `$2EEA–$37FF` | reserved for VDC-BASIC (B1-5: its code must end below `$3800`, assertion in `vdcbasic.asm`) | 0 | 2 326 |
| `$3800–$3FFF` | BASIC extension `dbebasic` (`$3800–$3BBB`, B1a 2026-12-03, `docs/dbebasic.md`; the interpreted demo-vector program loads it since B1c, lines 12-13; compiled programs do not); runs in BASIC's configuration, never seen by the lib | 956 | 1 092 |
| `$4001–$8568` | Blitz! program `demo` (runtime about 11 KB + byte code) | 17 768 | – |
| `$8569–$FEFF` | nothing | 0 | 31 127 |

### Bank 1 (demo-vector, build 032)

| Range | Owner / content | Used | Free |
|---|---|---|---|
| `$0400–$1FFF` | BASIC variables, arrays, strings (`poke 58,32`); not visible to the lib | about 3 030 (measured 2026-12-01: variables + arrays 1 259, string peak 1 767) | about 4 100 |
| `$2000–$3937` | `dbew.x` (XTRA) | 6 456 | 0 (it grows into the free space behind the data if needed: everything behind it moves) |
| `$3938–$3D7E` | `dbew.am` (AMAP: code, glyph table, nibble table, variables), right behind XTRA | 1 095 | 0 |
| `$3D7F–$550A` | DWG `wire.dwg` (incl. the 648-byte colour work area), data start = end of dbew.am | 6 028 | 0 |
| `$550B–$581E` | DMP slot (largest level, `demo.dmp`; `up.dmp` / `down.dmp` (288 each) load to the same address) | 788 | 0 |
| `$581F–$63CE` | sprite set `goblin.sw` | 2 992 | 0 |
| `$63CF–$7FFF` | free (two more goblin-sized sets fit, 1 233 bytes left) | 0 | 7 217 |
| `$8000–$95FF` | frame buffer 36 × 144 (`$8000–$943F`); holds `dbew.ini` (`$8000–$84E8`) at set-up | 5 184 | 448 |
| `$9600–$9F3F` | W4 buffers (`$9600–$9F0F`: 6 × 256 per column, kept faces, VM2 / LVM) | 2 320 | 48 |
| `$9F40–$AFFF` | XFERX (`$9F40–$AFDF`): transfer, attributes, `qmul16`, blit, colour, floor, thick edges | 4 256 | 32 |
| `$B000–$B3FF` | XFER (`$B000–$B30E`): entry, W4 render code | 783 | 241 |
| `$B400–$DFFF` | CODE (`$B400–$DBAA`, render only); `$D000–$DBAA` lies under I/O | 10 155 | 1 109 |
| `$E000–$E7FF` | WBSS variables (`$E000–$E7E7`) | 2 024 | 24 |
| `$E800–$F40F` | WTAB: `wl` / `idb` / `wh` 3 × 320, colour RAM 192, `rowl` / `rowh` 2 × 200, tile tables 3 × 256, `lb8` / `hb8` / `chi` 3 × 256 | 3 088 | 0 (about 28 unused inside) |
| `$F410–$F4FF` | item list of the cell loop (80 × 3) | 240 | 0 |
| `$F500–$F8FF` | quarter squares | 1 024 | 0 |
| `$F900–$FBFF` | sprite list (`PFL` / `PFN` of the abyss share `$F900–$FAFF`) | 768 | 0 |
| `$FC00–$FEFF` | `BLR` blit shift tables R | 768 | 0 |
| `$FF00–$FFFF` | MMU, Kernal interrupt switch copy | – | – |

### VRAM of the demo (64 KB)

Bitmap pages at 0 / 16384, attributes at 32768 / 34816 (demo.bas lines 24, 120–125, 6800–6950). The popups (level
question, automap) save the covered area to free VRAM with `vmc` and copy it back; no save area overlaps another or the
font.

| Range (decimal) | Content | Used | Free after it |
|---|---|---|---|
| 0–15999 | page 0 bitmap (640 × 200) | 16 000 | 384 |
| 16384–32383 | page 1 bitmap | 16 000 | 384 |
| 32768–34767 | attributes page 0 (80 × 25) | 2 000 | 48 |
| 34816–36815 | attributes page 1 (`32768–36863` is filled at start) | 2 000 | 4 144 |
| 40960–41727 | 8-row font of the position line (96 × 8) | 768 | 3 328 |
| 45056–46975 | level question: bitmap save, 2 × 896 of 2 × 1 024 | 1 792 | 128 |
| 47104–47343 | level question: attribute save, 2 × 112 of 2 × 128 | 224 | 1 808 |
| 49152–59519 | automap: bitmap save, 2 × 5 184 | 10 368 | 0 |
| 59520–60815 | automap: attribute save, 2 × 648 | 1 296 | 4 720 (to 65535) |

Free VRAM in total about 14.9 KB in six pieces.

## 9. Tests

| Test | Purpose |
|---|---|
| `node wire/test/sim_view.js` | lib in sim65: frame buffer of `VIEW` byte-identical with `render()` over the demo map (all poses), cycles |
| `node wire/test/vice_wire.js` | real x128: VRAM of both pages against the model after a tour, VDC accesses; occasionally `--emu z64k` |
| `node wire/proto/measure.js` | model statistics (accesses, pixels) |

## 10. Steps

W1a skeleton (lib, build, map include) · W1b render core (asm, sim65 parity) · W1c transfer and pages (VICE) ·
W1d animation and BASIC demo · W2 non-occluding faces and doors · W3 monochrome sprites and items.

## Result W1b (render core, 2026-11-28)

`wv_render` in `wire/render.s` (variables `wire/wbss_r.s`). After W1b-2 (below): 4 397 bytes of code ($B8CC–$C9F8),
no new WTAB tables, about 160 bytes of variables. Zero page: ZPB ($63–$72), ZP0 ($FA/$FB, neighbour test) and ZP1
($FC/$FD). Self-modifying code: table operands of the column loops are patched per segment of at most 256 columns.
(Steps 0–7 below: 3 483 bytes, ZP0 unused.)

Test `node wire/test/sim_view.js` (lib with `-DSIM`, `VIEW` without the transfer). It compares the frame buffer with
`render()`, both with direct calls (rb_* + `wv_render`) and through `SETPOS`/`MOVE`/`VIEW k` against `animPose`.
Two configurations: hires 512 × 144 and double 512 px (NC 256). Default (≈ 3 s): every 4th walkable cell, 1 280
direct frames + 916 `VIEW` frames per configuration. `--full` (≈ 20 s, with `--max` ≈ 1 min): 5 040 direct +
14 376 `VIEW` frames per configuration, all byte-identical. `--phases` splits the cycles with the switches
`SIM_NOFACES`/`SIM_NOEDGES`/`SIM_NOZ`/`SIM_NOZL`.

Cycles per render in sim65 (all 5 040 cases of the demo map; avg = run with renders minus run without, max = one
sim65 run per case). Base: commit b5de06f plus the W1b working tree.

| Step | hires avg | double avg | Forecast | Actual (hires) |
|---|---|---|---|---|
| 0 straightforward implementation | 293 487 (max 534 012) | 182 661 (max 358 580) | – | – |
| 1 edge pass: same plane with the same top/bottom skips the run code | 272 367 | 172 850 | −35 000 | −21 120 |
| 2 top/bottom pixels collected per byte column | 263 703 | 172 934 | −16 000 | −8 664 (double ±0) |
| 3 edge-pass state in free zero page, collection inlined | 249 105 | 165 630 | −10 000 | −14 598 |
| 4 own z loop for dW = 0 (constant w, compare with immediates) | 226 751 | 154 499 | −20 000 | −22 354 |
| 5 edge pass as a run scanner: columns with the same (id, top, bottom) cost ≈ 45 cycles, each run is drawn as horizontal byte spans, pair actions only at run ends (replaces 1–3) | 186 116 | 136 982 | −35 000 | −40 635 |
| 6 division for D < 256 (95 % of the divisions): 16 steps with the remainder in C:A | 178 332 | 128 910 | −8 000 | −7 784 |
| 7 sloped z loop: A holds acc bits 16–23 at the loop head (no reload) | **175 684 (max 412 463)** | **127 617 (max 299 593)** | −2 700 | −2 648 |

Final split (hires / double): clear + pose 11 818 / 6 566, cells + face tests 29 177 / 29 242, z setup + division
17 774 / 17 959, z loops 66 766 / 36 884, edge pass 50 148 / 36 966. Turn poses take longer than step poses
(hires 201 588 vs 158 414). At 2 MHz the average render takes ≈ 88 ms (hires) / 64 ms (double); the maximum
(x = 10, y = 9, v = 1, 45° turn pose) takes ≈ 206 ms / 150 ms.

Model statistics per frame (hires, `wire.js`): 88 cells, 29 relevant, 53 face tests, 30 faces drawn,
1 723 z columns (819 with dW = 0, only 496 written), 463 columns with a plane, 459 same-plane pairs (435 with the
same top and bottom), 21 divisions (20 with D < 256), 2.7 near-table lookups.

Rejected or not attempted (estimates, no prototype):
- Skipping occluded z blocks (minimum of wh per 8 columns, a face skips a block if its maximum w lies below it):
  ≈ 600 hidden sloped columns per frame would save ≈ 20 000, but keeping the block minima up to date
  (≈ 9 000) and the per-block tests (≈ 4 000) eat most of it; net ≈ −7 000 (4 %) for considerable complexity.
- Clearing W/id in the edge pass instead of `rclear`: three extra stores per column (≈ 8 700) against ≈ 8 000 for
  the clear loop, no gain. Not clearing `wl` is wrong for W < 256 (possible with near = 0.05 and depth 12).
- A 16-bit DDA instead of the 24-bit accumulator: not bit-exact with `zpass()`. Keeping the low acc byte in X
  is already done; moving acc bits 8–15 into X saves nothing (no `stx abs,y`).
- Fewer `SITE` patches per z segment (shared bases): ≈ 1 000 (0.5 %).
- Changing the face order: not allowed (equal w keeps the first face, so the order changes idb).

### W1b-2: inner faces, further optimisation (2026-11-28, on top of b4ac869)

Model change in `render()` (main agent): a face is skipped when the cell beyond it is blocked (OCCLUDING and all four
walls; `tsm` bit 6). In asm: `nbtest` (neighbour steps per side computed once per pose, bounds against the map,
outside: outer tile), called before the corners are read. Model effect per frame (hires): 53 → 17 face tests,
30 → 9.5 faces, 1 723 → 633 z columns (301 flat, 452 written), 21 → 6.5 divisions, 27 run ends in the edge pass.
New baseline measured with it (target hires avg ≤ 120 000):

| Step | hires avg (max) | double avg (max) | Forecast | Actual (hires) |
|---|---|---|---|---|
| 8 inner-face test (model change), new baseline | 124 766 (219 426) | 93 250 (173 086) | – | (−50 918 vs. step 7) |
| 9 edge scan compares the 9-bit depth class (two loop copies for class bit 8, own loop for empty columns); top/bottom only looked up when the class changes | 119 801 | 92 210 | −7 000 | −4 965 |
| 10 cell loop: per row the in-map range ka … kb of cells (`rrange`), no per-cell 16-bit coordinates and bounds; outer cells skipped when the outer tile has no faces; cell coordinates only for relevant cells (`setxy`) | 116 391 | 88 800 | −5 000 … −7 000 | −3 410 |
| 11 whole face hidden: lower bound of the W high byte per 16-column block (`bmn`, raised after each face over its fully covered blocks); a face whose largest W lies below all its blocks is skipped before the division | 115 904 (217 243) | 89 281 (179 900) | −4 000 (max case −30 000) | −487 (case 10/12/3/2: 221 791 → 198 575) |
| 12 run end: last byte/mask computed once and reused for the next run start and for the columns of spans/vertical edges | **114 239 (211 515)** | **87 263 (172 831)** | −3 000 (max −9 000) | −1 665 (max −5 728) |

Old vs. new: step 7 (old model) 175 684 / max 412 463; step 8 (new model) 124 766 / 219 426; final 114 239 / 211 515
(hires, ≈ 57 ms average at 2 MHz). Double: 127 617 → 93 250 → 87 263 (max 172 831).
Final split (hires / double): clear + pose 12 402 / 7 150, cells + face tests 26 613 / 26 633, z setup + division
7 774 / 7 782, z loops 26 525 / 13 862, edge pass 40 924 / 31 836. Edge pass detail (hires, `--defs SIM_NOERUN` /
`SIM_NOVRUN`): horizontal spans ≈ 8 900, vertical runs ≈ 4 900. The max case (x = 8, y = 1, v = 2, pose 3, 67.5°):
cells + face tests 44 138, z setup 24 520, z loops 46 947, edge pass 83 509 with 90 run ends (≈ 650 cycles each).

Note on step 9: the first version was slower (128 022) because `cmp ccl` overwrote the carry that still had to
select the class half (bit 8). That made extra run ends: 133 instead of 90 in a 45° pose, with an identical image.
Fixed with separate entries `escan_c0`/`escan_c1`.

Rejected (measured or estimated with the JS model):
- Per-block z skipping (8/16/32 columns, test and skip inside the face loop): with the inner-face model it skips
  173 of 633 columns per frame (≈ −7 000 gross, ≈ −3 000 net after the block tests and the loop counter). Only
  the whole-face part (step 11) was implemented. In the max case the per-block skip would add 743 − 534 columns.
- Tracking the top and bottom line as separate runs: in all frames of the demo map the top and the bottom change
  together (eye = 0.5), so no run end would be saved.
- Not clearing `wl` and division by a reciprocal table: not bit-exact in all configurations (see above).

Code size: render grew by 914 bytes to 4 397 (above the ≈ 4 KB guide; lib code ends at $CCEA, 790 bytes free below
$D000).

Changes outside render.s: `wire/wlib.s` only skips `jsr wx_xfer` under `SIM`. `wire.js` needed no fix; the
inner-face rule came from the main agent.

### W1b-3: row group masks for the transfer (2026-11-28, on top of 7c205ab)

Interface: `rgm_l`/`rgm_h` (`wbss_r.s`, WBSS, exported, MAXVH bytes each). Bit g of row r (groups 0–7 in `rgm_l`, 8–15
in `rgm_h`) = frame buffer bytes 8 g … 8 g + 7 of row r may be nonzero. They are zero when `wv_render` starts, the
transfer clears them per row. `w_geomset` clears them and now rejects VW > 128 (E_FORMAT). The render sets them where
it writes the frame buffer (there are only two places):
- horizontal byte spans (`erun`/`hspan`): group mask of the bytes rb0 … last byte from four 16-entry tables (groups ≥ g,
  groups ≤ g), computed once per run end, then ORed into the row by each of the two spans (top, bottom);
- vertical runs (`vrun`): one group bit per run, ORed per row inside the pixel loop (row index in X, array `rgm_l`/`rgm_h`
  selected by a patched operand).

Test (`sim_view.js`): after every frame (direct and `VIEW` path) the harness checks that every nonzero 8-byte group has
its bit set and that no bit lies beyond VW, then clears the frame buffer and the masks. Result over all 5 040 + 14 376
frames per configuration: 0 missing bits, 0 bits beyond VW. The masks are exact: 168.9 set groups per frame, the same
number as truly nonzero groups (100 %), hires; double 168.0 / 168.0. They are exact because every set bit belongs to a
byte that receives at least one pixel.

Cycles (sim65, all 5 040 cases; the `wire.js` defaults changed meanwhile to fov 100, wall height 0.75, so the base is
re-measured with the build switch `SIM_NOMASK`):

| Step | hires avg (max) | double avg (max) | Forecast | Actual (hires) |
|---|---|---|---|---|
| base without masks (`--defs SIM_NOMASK`), new defaults | 136 285 | 107 833 | – | – |
| 13 masks, separate row loop in `vrun` | 142 592 (257 637) | 114 121 (224 314) | +3 700 | +6 307 |
| 14 mask update merged into the `vrun` pixel loop | **142 169 (257 195)** | **113 707 (223 872)** | −1 000 | −423 (mask cost now +5 884 = 4.3 %; without masks the merged loop costs +447 because of `inx/cpx` instead of `dex/bne`) |

## Result W1c (transfer and page flip, 2026-11-28)

Files: `wire/xfer.s` (`wx_xfer`), `wire/wbss_x.s`, test `wire/test/vice_wire.js` with helper `wire/test/zt.s` (bank 0 `$1300`:
pattern fill, checksum, timed call with CIA 2, VRAM dump). Code: 636 bytes (`wx_xfer`, `zrun`, `wrreg`, `pgmask`).

**Fill semantics** (tiny test programs, VICE 3.10 and Z64K, identical): R31 = byte writes one byte, R30 = m then writes
m further copies, so m + 1 bytes in total; the update address afterwards points behind the last byte (a literal R31 write
continues there). Checked for n = 3 ... 255. Hence R30 = n − 1 as in section 6. R24 bit 7 must be 0; `wx_xfer` clears it
only if it is set and restores it at the end.

**Implementation notes.** Extent of an empty row = (lo `$FF`, hi 0), so the union is min/max; a page without ext_ok bit
is pre-filled with [0, VW) first. A row is scanned for lo (up) and hi (down); the write range [aa, bb) is split into zeros
in front of nlo (fill/literal without reading the frame buffer), the nonzero range [nlo, nhi) (run detection, only there)
and zeros behind nhi; this gives exactly the accesses of `encodeVdc`. Only nonzero frame buffer bytes are cleared (during
the VDC wait). `encodeVdc` needed a fix: an empty new row wrote [prev lo, VW) instead of only the previous extent (inflated
`acc` by up to 20 % after empty rows; fixed in `wire.js`).

**Tests** (`node wire/test/vice_wire.js [--mode preload|full] [--emu vice|z64k] [--plain] [--variant hires,double,small]`):
preload = frames of `render()` plus synthetic ones (empty, all `$FF`, `$55`, noise, runs of exactly 3, bytes at the row
ends, no-flip frames) loaded into the frame buffer, `wv_render` patched to RTS; full = MOVE/VIEW tour with all
intermediate frames (22 actions, 83 VIEW calls). Both pages are pre-filled with a pattern (never touched outside the
viewport). Variants: hires 512 × 144 origin 1608, double 512 × 144, hires 320 × 100 origin 4020.
- VICE (checks per VIEW: whole VRAM `$0000-$7FFF`, R12/R13, `pg_show`, ext_ok, ext_lo/ext_hi, frame buffer zero, VDC
  accesses = `acc` of the model, counter in the `-DXCOUNT` build): preload 3 × 20 frames, full 3 × 83 VIEW calls: all equal,
  also with the normal lib (`--plain`, without access counter).
- Z64K (checksum of VRAM and R12/R13 in the BASIC program): preload 3 × 10, full 3 × 21 VIEW calls: all equal.

**Time per VIEW** (CIA 2, FAST 2 MHz; calibration loop 327 680 cycles = 175.9 ms, i.e. 1.86 MHz effective with the Kernal
IRQ; interrupts enabled), transfer only (preload, Z64K): hires mean 114 ms (80 ... 182 ms, the maximum is the synthetic
`$FF` frame), double 114 ms, small 58 ms. With render (full tour, Z64K): hires 187 ms, double 165 ms, small 112 ms. VICE
cycle counts agree within ±5 % (VICE does not model the VDC wait, so the VDC share is smaller there). VDC accesses
(model): hires mean 940, i.e. 14 ms at 15 µs, so the measured time is about 8 times `acc · 15 µs`. The transfer is **CPU bound**, not VDC bound: pure scan of an empty frame
without flip (no VDC access) 67.5 ms = 126 000 cycles (12 cycles per byte for lo and hi scan over 9 216 bytes), the VDC
accesses ≈ 14 ms, the vertical blank wait of the flip up to one frame (not measured separately), the rest is run
detection and clearing (≈ 14 cycles per byte inside [nlo, nhi) and per cleared byte of a fill).

Open: (1) the scan dominates; the render core could keep per-row min/max byte columns (≈ 800 plots, but vertical runs
touch many rows) or the transfer could scan with an unrolled loop (estimate: 12 → 8 cycles per byte, not measured); the first changes W1b. (2) Interrupts stay on:
the Kernal screen editor IRQ may touch the VDC (cursor) and corrupt an access sequence; not seen in the test runs (cursor
off while BASIC runs); to be re-checked in the game.

### W1c follow-up: scan, flip, runs (2026-11-28)

Baseline = the first W1c version, measured again with the same frames and the same render.s in Z64K (CIA 2, hires 512 × 144):

| | old | new |
|---|---|---|
| transfer only (preload, 10 frames) | 112.4 ms | 100.5 ms (-11 %) |
| full tour (21 VIEW calls) | 174.9 ms | 158.2 ms (-10 %) |

double 512 × 144 and small 320 × 100 (new): transfer 100.4 / 53.1 ms, full tour 141.9 / 98.4 ms. All equal to the model
(VICE preload 3 × 20 and full 3 × 83 VIEW calls with and without the access counter; Z64K preload and full, 3 variants;
VICE also with page 1 = `$4080`, i.e. different low bytes).
1. **Scan with OR of 8 bytes** (`lda (fp),y / iny / ora (fp),y` × 8, 7 cycles per byte plus the loop; lo ascending, hi
   descending; a group that hits is searched byte by byte; the OR may read up to 7 bytes behind the row, a hit found only
   there counts as empty; VW must be ≤ 248). Measured in VICE on an empty frame without flip: 67.5 → 51 ms; on rendered
   frames ≈ 5 ms (4.5 %), because the locate steps and the per-row work remain. Absolute,Y with patched operands was
   estimated worse (patching 8 operands per row ≈ 30 000 cycles per frame) and not built. The scan is still ≈ 40 % of the
   transfer; the real fix is per-row extents from the render core.
2. **Flip without vblank wait** if `pg0` and `pg1` have the same low byte: only R12 is written (one register, atomic).
   The display start is latched once per frame: VICE 3.10 takes R12/R13 after the last displayed line (`vdc.c`, "Screen
   address will be taken after last displayed line"); Z64K has `display_start_latch` / `set_latches` in `MOS8563` (class
   inspected for names only, not decompiled, no frame dump taken); for the real 8563 the vdc-basic notes only say "probably
   latched at the frame start (presumption)". Saves ≈ 8 ms (mean half a frame). With different low bytes the vblank
   wait and R12 + R13 stay. Caveat: without the wait the old page is still displayed until the next frame start, so a
   following VIEW must not start writing into it earlier than that; a VIEW takes ≥ 50 ms here, a frame is 16.7 to 20 ms.
3. **Zero runs inside [nlo, nhi)**: a run of ≥ 3 zero bytes is counted with `iny / lda (fp),y / beq` (10 instead of
   15 cycles per byte, no bound check, because the last byte nhi - 1 is nonzero). ≈ 1 % on rendered frames. Literal
   bytes and nonzero fills are paced by the VDC wait (≈ 28 cycles per access), so nothing to gain there; clearing happens in
   that wait already.

Code size of xfer.s now 739 bytes (was 636).

### W1c round 3: scan from the row group masks (2026-11-28)

`wx_xfer` no longer scans the frame buffer for nlo/nhi: per row it reads `rgm_l`/`rgm_h` (render core, bit g = bytes
8g ... 8g+7 may be nonzero), clears both bytes, takes the first and last set group and refines inside them byte by byte
(a superset mask is fine; if no nonzero byte is found between the first set group and the last byte the row counts as
empty). Zero mask = empty row, no frame buffer read. `-DNOMASK` keeps the previous group scan (for comparison). Size 752
bytes (with the old scan source excluded). The mask after the transfer is zero (checked per VIEW in VICE).

Test (`vice_wire.js --mask exact|super|full|mixed`): preload computes the masks and BLOADs them into `rgm_l`/`rgm_h` with the
frame (exact; superset with 30 % random extra groups; all groups set); a control run with all-zero masks fails as it must.
VICE preload 2 variants × 20 frames for each kind, with and without the access counter: all equal. Z64K preload hires, 10
frames, exact masks: all equal.

Time per VIEW, same frames, same render (NOMASK → masks): VICE transfer only (12 rendered frames) 98.8 → 70.9 ms (-28 %);
Z64K transfer only (10 frames) 100.8 → 74.3 ms (-26 %); VDC accesses are 14.6 ms of it (15 µs each).
Full tour: with the render state at the time of the test (render.s being changed in parallel) the VRAM of the tour did not
match the model even with the old scan (frame 0: 269 bytes), so the tour was **not** validated with masks; VICE timing only
as an indication: 172.7 → 146.2 ms.

**Rejected: skipping zero groups inside [nlo, nhi) with the masks** (`-DZSKIP`, kept in `xfer.s` as an option, off by default).
At every group boundary of a zero run the next set group is found from the row mask (table `zge`, 16-bit lowest-bit search)
and the zero groups in between are not read. Correct (VICE preload, mixed masks, 3 variants × 20 frames), but slower:
VICE 12 rendered frames, hires, exact masks, same render: 68.7 ms without, 71.1 ms with (+3.4 %); Z64K 10 frames: 70.0 vs
72.3 ms (+3.3 %); `-DNOMASK` (group scan) 94.7 / 97.4 ms. Reason: the boundary test costs 7 cycles per byte before each
boundary plus ≈ 60 cycles per skipped run, and the zero runs inside a row are short (the wireframe is dense), so the plain
10 cycles per byte loop wins. Test DWGs of `vice_wire.js` are built without `[styles]` (the `hires` variant no longer reads
`demo/wire/view.toml`).

### W1c round 4: profile and cuts of the transfer CPU time (2026-11-28)

Profile (VICE, monitor stopwatch between code labels of one VIEW, hires, rendered frame with ≈ 900 accesses, 83 ... 103 ms in
VICE because the monitor build has the access counter off; µs of the stopwatch, rows = 144):

| part | ms | note |
|---|---|---|
| zero bytes inside [nlo, nhi) (`@zc`) | 27 (frame A) / 11 + 14 (frame B, with the literal before it) | 5 000 zero bytes at 10 cycles; frame A has one long gap per row, frame B 2.5 runs per row |
| scan of the mask groups (lo/hi locate) | 24 → 13 after the rewrite | was 310 cycles per row |
| R18/R19 of each row | 11 | 2 accesses with ready wait, VDC bound |
| fill emission (R31, R30) | 7.5 | VDC bound |
| union with the extents, row advance, end of row | 4.5 + 4.2 + 1.8 | ≈ 100 cycles per row |
| literal tail bytes / head / tail zeros | 4 + 1 | |

Changes kept: (1) lo/hi locate unrolled (8 loads without bound check per step, false groups of a superset mask are cleared
and the search continues; the highest group is clamped to VW - 1); (2) the first byte of a fill (R31) is written before the
run is counted, so the VDC works while the CPU counts. VICE 12 rendered frames, plain lib: 68.7 → 64.8 ms (-6 %); Z64K
10 frames: 70.0 → 67.5 ms. Verified: VICE preload 3 variants × 20 frames (mixed masks), hires with exact / superset / full masks,
full tour hires and double 83/83, vice_demo 63/63; Z64K preload and full hires equal.

Rejected (measured): mask based skipping of zero groups in a run, now with the rest of the group read first and a lowest-bit
search (`@zr`): frame A 97.6 → 78.8 ms but frames with several short runs 83.1 → 85.7 and 61.1 → 63.4, mean 65.1 → 65.5 ms,
and 170 bytes more code (XFER is 897 of 1 024 bytes). Not done: only R19 when the high byte of the update address is
unchanged (≈ 1 ms, changes `acc` of the model), a group aligned extent instead of the byte exact one (no byte locate,
changes the model), per-row `[nlo, nhi)` from the render core. The target of ≤ 40 ms is not reachable with the byte exact
model: ≈ 14 ms are VDC accesses, ≈ 12 ms row set-up and union, ≈ 25 ms the run detection of the nonzero range.

## W2 – Outlines and patterns per wall style (model, 2026-11-28)

Decision (user, 2026-11-28): non-occluding faces get their outline **and** a pattern per wall style; occluding faces
may also carry a pattern (e.g. a door on a wall). Default geometry C (fov 100°, wall height 0.75).

`view.toml`: `[styles.<n>] lines = [["v", u, v0, v1], ["h", v, u0, u1], ...]` for wall style n = 1 … 31; u runs
across the face from its screen-left end, v up from the floor, both 0 … 1; at most 32 lines per style.
Without any `[styles]` section the DWG has no style table and `VIEW` behaves exactly as W1 (only occluding faces).

DWG: header 26–27 = offset of the style table (0 = none), 28–29 = horizon · 256 (signed word, `hz256`).
Style table: NSTY, 0, c_top (word), c_bot (word), then NSTY words (offset of the pattern of style 1 … NSTY relative
to the table, 0 = none). Pattern: n, then n entries of 6 bytes: `0, u, c_a, c_b` (vertical line at u from height
class c_a to c_b) or `1, u0, u1, c, 0` (horizontal line at height class c from u0 to u1). u as 0 … 255.
Height class c = round(G · 2^20 · (eye − v)), G = fy · wall_height / K; row y(W, c) = (hz256 + floor(W · c / 4096)) >> 8.

Algorithm (normative: `decorate`, `line`, `faceW`, `colOf`, `rowOf` in `wire.js`), after the edge pass:
- Faces collected in the face loop (same cull, near-table and inner-face rules): every non-occluding face (tile
  without OCCLUDING, wall style ≠ 0) and every occluding face whose style has a pattern; in face-loop order.
- Visibility per column: occluding face `idb[x] = plane id`; non-occluding face `faceW(x) >= wbuf[x]` with
  faceW(x) = (W0 · 256 + (x − sx0) · dW) >> 8 (dW as in the depth pass; any x).
- Non-occluding faces: outline = horizontal lines c_top and c_bot from column sx0 to sx1 − 1 and vertical lines at
  sx0 and sx1 − 1 from c_top to c_bot. Then the pattern lines of the style.
- Column of u: colOf = min(sx0 + floor((sx1 − sx0) · u · W0 / ((255 − u) · W1 + u · W0)), sx1 − 1).
- Vertical line at column x: rows y(faceW(x), c_a) … y(faceW(x), c_b). Horizontal line: from (xa, y(faceW(xa), c))
  to (xb, y(faceW(xb), c)).
- `line`: along the longer axis (x if |dx| ≥ |dy|), other coordinate f(t) = a + floor((2 (t − t0)(b − a) + n) / 2n);
  only pixels inside the viewport whose column passes the visibility test.

Model numbers (demo map, demo view.toml with styles 2 grating, 3 window, 4 arch): turn poses ≈ 1 345 VDC accesses
(max 3 730), step poses ≈ 1 185; pixels ≈ 1 340 per frame (W1: ≈ 790). DWG 7 687 bytes (fov 100° needs wider pose
rectangles; the $6000–$7FFF slot is almost full at depth 6).

## Result W2 (render side, 2026-11-28, on top of e1fea24)

Implementation in `wire/render.s`, section "W2" (variables `wire/wbss_r.s`):
- `w2pose` reads header 26–29 per render (style table, hz256). Without a table: `w2on = 0`, the cell loop keeps the
  W1 relevance mask $84, and nothing else changes. With a table the mask is $80 (any wall); `cellfaces` notes
  OCCLUDING (`cocc`) and the side's wall style (`fsty`).
- Collection: at the end of `face` (after cull, near table, inner-face and sx tests, before `zpass` clips e1)
  `dpush` stores the face when it is non-occluding or its style has lines (`haspat`). The list has at most
  `MAXDECO` = 24 entries (WBSS, structure of arrays); the demo map needs at most 7.
- `rdeco` runs after the edge pass. Per face: dW (`ddw`, the same division as the depth pass), then for colOf the
  per-face values dx · W0, 255 · W1 and W0 − W1 (`colpre`). Then the outline (non-occluding faces) and the pattern
  lines. Pixels are ORed, so the order does not matter; every pixel also sets its row group bit (`rgm_l/rgm_h`).
- Exact integer paths (value ranges):
  - faceW is only evaluated in [sx0, sx1), so W0 · 256 + k · dW lies in [0, 2^24) and is computed mod 2^24
    (k · dW with k < 256 as an 8-step multiply).
  - rowOf: w · c as 32 bit. For |c| < 4096 a 12-step multiply directly yields the high bytes w·|c| >> 12, and for
    negative c the result is −q or ¬q (remainder ≠ 0) = floor. Otherwise the generic 16 × 16 product with an
    arithmetic shift. hz256 is sign-extended, y = s >> 8 arithmetic.
  - colOf: numerator dx · u · W0 ≤ 2^40 as 32 × 8, denominator 255 · W1 + u · (W0 − W1) < 2^24. The quotient is
    ≤ dx < 2^16 (8 division steps if dx < 256, else 16); cx = sx1 is clipped to sx1 − 1.
  - `line`: DDA along the longer axis; start at the first visible column/row with q = floor(N / 2n),
    N = 2 t d + n (32 bit, floor for negative N via −q′ − 1, r = 2n − r′). There is no arithmetic for t = 0. Remainder
    and 2n are 24 bit, because n can be up to 65 534 for faces reaching far outside.
  - Vertical lines (x0 = x1) test visibility once and draw with `vrun`.
  - The x-major inner loop uses zero page state, patched immediates (dW, 2d, 2n, VH, plane id) and incremental
    pointers into wl/wh or idb, pixel mask and row group. y-major lines use the simple loop (none in the demo).

Test: `sim_view.js` has two new configurations, `hires-styled` (demo/wire/view.toml) and `double-styled` (same,
mode double). Over 5 040 direct + 14 376 `VIEW` frames per configuration the frames are byte-identical with
`render()`, the masks have 0 missing bits and are exact (188.1 / 187.3 set = nonzero groups per frame). The
unstyled configurations are unchanged: 142 212 (was 142 169, +43 for the W2 checks in the face loop) and 114 181.

Cycles (sim65, all 5 040 cases; avg (max)):

| Step | hires-styled | double-styled | Forecast | Actual (hires) |
|---|---|---|---|---|
| without the decoration pass (`--defs SIM_NODECO`) | 145 345 | 117 316 | – | – |
| 1 straightforward (generic 16-step multiply, per-pixel visibility and plot via subroutines) | 408 215 (1 437 583) | 321 046 (1 104 616) | – | – |
| 2 colOf with per-face precomputation + 8-step division for dx < 256; 8-bit multiplier fast path | 359 254 | – | −35 000 | −48 961 |
| 3 tight x-major loop (zero page, patched constants, incremental pointers/mask/group) | 299 986 | 242 534 | −55 000 | −59 268 |
| 4 DDA start without arithmetic for t = 0; rowOf as 12-step multiply for \|c\| < 4096 | 282 196 | – | −16 000 | −17 790 |
| 5 faceW acc of the line end point reused at the line start | **280 487 (846 535)** | **223 209 (664 796)** | −3 000 | −1 709 |

Split of the final hires-styled average: frame without decorations 145 345, decoration arithmetic (dW, colOf,
faceW, rowOf; `--defs SIM_NOLINE`) ≈ 64 000, line drawing ≈ 71 000. Model per frame: 1.4 decorated faces (max 7),
11.2 colOf, 26.9 rowOf, 6.3 x-major lines with 292 columns, 7.1 vertical lines with 167 rows, 364 plotted pixels.
The max case (x = 13, y = 7, v = 0, pose 0) has 23 x-major lines (1 675 columns), 24 vertical lines and 1 957
pixels.

Not done / rejected:
- Quarter-square multiplication tables (2 KB, 8 × 8 in ≈ 30 cycles) would cut most of the ≈ 64 000 cycles of
  arithmetic, but they do not fit: the lib CODE area $B400–$DFFF has only ≈ 130 bytes left (W2 code 4 214 bytes,
  render total 8 855).
- Per-pixel visibility skipping over hidden column runs of a line (blocks as in W1b step 11): not measured.

Code size: W2 part 4 214 bytes (`w2pose` … `plot`); `wv_render` with W1 + W2 now 8 855 bytes. Variables: W2 adds
≈ 400 bytes to WBSS (deco list 264).

### W2-2: speed, quarter-square tables, code in bank 0 (2026-11-28, on top of 2aaa857)

Tool: `node wire/test/prof_view.js [config] [--case x,y,v,pose] [--every n]`. It runs the sim65 build image in a
JS 6502 interpreter (`wire/test/prof6502.js`, official opcodes with page-cross and branch penalties) and prints
cycles per routine label. Every profiled frame is checked against `render()`; the totals agree with sim65.

| Step (hires-styled avg, max; double-styled avg) | hires-styled | double-styled | Forecast | Actual |
|---|---|---|---|---|
| base = W2 step 5 | 280 487 (846 535) | 223 209 | – | – |
| 6 x-major loop: pixels collected in a pending byte (written at byte / row change, row range checked only then), column offset in Y instead of pointer increments, 8-bit counter fast path, flags skip the faceW add (dW = 0) and the DDA step (d = 0) | 257 584 | 213 904 | −24 000 | −22 903 |
| 7 quarter-square multiplication (tables f(n) = ⌊n²/4⌋, n = 0 … 511, lo $F500 / hi $F700, built by GEOMSET with `qsinit`; for a factor b the zero page pointers QSLO + b / QSHI + b give f(a + b) directly, f(\|a − b\|) is computed explicitly): rowOf 2 × 2 bytes, faceW k · dW (low 24 bits), colOf numerator 4 × 1 and denominator 3 × 1 | 240 855 | 197 587 | −26 000 | −16 729 |
| 8 code size: `qpart` as a subroutine, one `qmul16` (rowOf, colOf precomputation, DDA start) instead of the shift-add `umul`, visibility patch by a 10-byte template | 244 754 | 201 348 | +3 000 | +3 899 |
| 9 code size: `mul24` replaced by the shared `kmul` (k × dW, also the depth-pass clip), grouped patch lists `psites` for the cold `SITE` sequences of `rclear` and `redges` | **247 272 (727 336)** | **202 682 (581 628)** | +2 000 | +2 518 (hires unstyled +2 480: 144 707) |

Final hires-styled profile (≈ 247 000): the W1 part of the frame ≈ 145 000. The edge scan, vertical runs, `rclear`,
`nbtest` and the depth loops are the largest items there. The decoration pass is ≈ 102 000: x-major loop ≈ 27 000,
vertical lines (`vrun`) ≈ 8 000, colOf division ≈ 6 000, rowOf tail (negation, shift) ≈ 4 500, the rest spread
over setup and calls.

Memory (real build): `dbew.lib` XFER $B000–$B380, CODE $B400–$D5F8, so **2 567 bytes are free** in $B400–$DFFF
for W3. `dbew.lo` (LOW, bank 0) $1300–$1BF3 = 2 292 bytes (12 left). The quarter-square tables take $F500–$F8FF.
Moved to LOW (`.segment LOWSEG`, two ranges): `rdeco`, `outh`, `outv`, `ddw`, `facc`, `kmul`, `qpart`, `qmul16`,
`qset`, `qsinit`, `rowof`, `colpre`, `colof`, `udiv8`, `udiv`, `vline`, `hline`, `savlac0`, `lstart` and
`lrstep`, `vis`, `pxcol`, `plot`. sim65: `wsim.cfg` MAIN starts at $1300 with segment WLOW first (`LOWSEG` =
"WLOW" under SIM in `wlib.s`; the exe header takes its load address from `__MAIN_START__`), then the C harness
from ≈ $1BF4; the C stack stays at $2C00–$2DFF. `sim_view.js` aborts if WLOW ends above $1BFF.

Target not reached: hires-styled avg 247 272 instead of ≤ 200 000 (max 846 535 → 727 336). The next steps
need code space, which is used up (LOW full, main must keep 2.5 KB for W3):
- Run-slice line drawing (one remainder update per row run instead of per column), measured in the model: 292
  x-major columns per frame, mostly shallow lines. Forecast ≈ −16 000, ≈ +250 bytes.
- rowOf via y = (w·c + hz256 · 2^12) >> 20 (one 2-byte shift instead of the 3-byte shift by 4 plus the add):
  ≈ −2 000.
- A second table pair f(\|n − 255\|) for the difference term would need 2 KB in total ($F410–$FBFF is 2 032
  bytes): not possible.
- Patch lists instead of inline `SITE` in `zpass`: −≈ 100 bytes, but ≈ +1 500 cycles per frame; not done.

## W3 – Monochrome sprites (model, 2026-11-28)

Objects of the object list (`OBJN`/`OBJL` as DBE: cell, set 0 … 7, direction or `$FF`, phase, flags with sub-position
bits 0–2 and invisible bit 6) and items of the content layer (`ITEMSET`, phase `ITEMPH`, direction `$FF`, centre) are
drawn as pre-scaled monochrome bitmaps with mask. New function 9 `SPRITESET`: X = set 0 … 7, P0 = SW address (0 =
delete); A = 1 format, 6 set number. Normative model: `sprites`, `blit`, `parseSw` in `wire.js`; tool
`tools/js/core/wspr.js`, CLI `dbe.js wire sprite sprites.toml` (demo: `demo/wire/goblin.toml`, 4 392 bytes at `$4800`).

DWG additions (compatible; offsets were already read from the header): header 40 bytes — 30–31 fx · 64 (word),
32–33 floor height class c_floor (signed, rowOf of v = 0), 34 near · 256; pose block 24 bytes — 16–17 cos θ · 16384,
18–19 sin θ · 16384 (signed), 20 / 22 ox · 256, 21 / 23 oz · 256 (low / high byte, signed; camera position incl. `camera_back`).

SW v1 (v2 since "Render for the demo view": per line w mask bytes, then w data bytes instead of (mask, data) pairs): see the header of `wspr.js` (header 16 bytes + NS thresholds, index table (phase · NA + ai) · NS + s, image
directory 6 bytes per image, data as (mask, data) byte pairs per line; hires bit 7 leftmost, double 2 bits per pixel).

Per object (order: object list, then items by cell in face-loop order j, i): only cells inside the pose rectangle and
inside the map. Ground point in 1/256 cell: dx = 256 i + ox_p − ox256, dz = 256 j + oz_p − oz256 (sub-position offsets
±64 from `SUBOFS` via the view table of `map.js`); X = (dx · c − dz · s) >> 14, Z = (dx · s + dz · c) >> 14
(arithmetic shifts); Z < near256: skip. W = min(65535, floor(K · 256 / Z)); scale s = first with W ≥ thr[s] (none:
skip); viewing angle a = (2 + v − o) & 3 (o = `$FF`: 0); image = index[((phase mod NP) · NA + angle_map[a]) · NS + s]
(`$FE`: skip); sx = NC/2 + floor(X · fx64 / (64 Z)); foot row y = rowOf(W, c_floor); top left = (sx − fx, y − fy).
Pixels: mask bit 1, inside the viewport, column with W ≥ wbuf[x] → pixel = data bit.

Order after the edge pass: without sprites the W2 faces as before. With sprites: W2 faces (key (W0 + W1) >> 1) and
sprites (key W) back to front (ascending key; faces before sprites on equal keys; otherwise list order). Painter's
order between sprites and non-occluding faces (as DBE P6i), exact per column against occluding walls.

## Result W3 (render side, 2026-11-28, on top of 45a1ca4)

Implementation:
- `wlib.s`: function 9 `w_spriteset` (X = set 0 … 7, else A = 6; P0 = 0 deletes; without `GEOMSET` A = 5; magic
  "SW", version 1 (now 2) and mode = DWG mode, else A = 1). The set addresses `swl/swh` are in WBSS (INIT clears them).
- `render.s` section W3:
  - `rspr` (after the edge pass): nothing without a loaded set. Objects of `OBJL` (at most 16, invisible bit 6
    skipped, cell inside the map; cell → (x, y) by a 16/8 division, then i, j in the pose frame and the test
    against the pose rectangle). Then items of the content layer in face-loop order (only if `itemn` > 0; cells
    inside the map; `itemtab`, phase `ITEMPH`, centre, direction $FF).
  - Per sprite `one`:
    - X/Z: in poses with s = 0 X = dx, Z = dz directly, otherwise 4 signed products by quarter squares, >> 14.
    - W = K·256 / Z (65535 when the quotient would not fit) and the scale.
    - The angle and phase index (8-bit loops), the image entry.
    - sx = NC/2 + ⌊X·fx64 / 64Z⌋ (floor for negative X; sprites with |sx − NC/2| ≥ 7 936 cannot reach the
      viewport and are dropped, the image stays the same).
    - The foot row via `rowof`, then x0/y0.
  - The list holds at most 32 sprites (demo map: at most 26) and lies in $F900–$FBFF together with the visibility
    bytes, the draw order and the W3 scalars.
  - `rdraw`: without sprites `rdeco` unchanged; otherwise a stable insertion sort of the W2 faces (first) and
    sprites by key, then `rdeco_l` for single faces (new range `dk … dlim`) or `blit`.
  - `blit`: byte-wise. Per sprite a visibility byte per destination byte (columns with W ≥ wbuf[x]; bytes outside
    the row 0). Per line and destination byte the source mask and data are shifted by sh = x0·bpc & 7 through a
    `lsr/ror` chain entered via a patched jump. Then FB = (FB & ~m) | (d & m). Row group bits: per line all
    groups of the visible bytes of the sprite (superset).

Test (`sim_view.js`, 4 new configurations `hires-spr`, `double-spr`, `hires-styled-spr`, `double-styled-spr`): goblin
set from `demo/wire/goblin.toml` built with `wspr.buildSw` (for double mode with a double view) at $4800. Map copy
with items in every fifth cell (ITEMSET 1, 2 → set 0, item 3 without a set, ITEMPH 1). Per frame 10 objects
relative to the view: all sub-positions, directions 0–3 and $FF, phases 0–9, one invisible, one with the unloaded
set 1. Some are inside walls, behind gratings / windows (styled) and partly off-screen. 5 040 frames per
configuration, all byte-identical with `render()`, 0 missing mask bits (masks ≈ 88 % tight). The four
configurations without sprites stay byte-identical.

Cycles per frame (sim65, all 5 040 cases, final code, avg / max):

| Configuration | without sprites | with the test sprites | difference per frame |
|---|---|---|---|
| hires | 149 395 / 272 687 | 495 890 / 933 508 | +346 495 |
| double | 120 213 / 238 921 | 448 811 / 859 194 | +328 598 |
| hires-styled | 250 438 / 725 598 | 598 035 / 1 297 512 | +347 597 |
| double-styled | 205 933 / 580 642 | 535 633 / 1 166 756 | +329 700 |

With 15.4 sprites per frame that is ≈ 22 500 cycles per sprite (hires), ≈ 21 300 (double). The frames without
sprites cost +4 700 (hires, 144 707 → 149 395) because of the W3 hooks and the size cuts of step 5.

In the model the sprite scenes have
15.4 drawn sprites per frame (max 26) of on average 280 destination byte-lines. Measured per frame (difference
with / without the sprite set, JS 6502 profiler): 12 000 … 36 000 per sprite. The blit costs about 90–100 cycles per
visible destination byte, so near goblins (13 bytes × 49 lines) dominate. Building one sprite costs ≈ 4 000–8 000
(two divisions, the products in rotated poses, the index).

Steps (hires-spr default subset, 1 280 cases):

| Step | hires-spr | Forecast | Actual |
|---|---|---|---|
| 1 first version (after the fixes below) | ≈ 496 000 | – | – |
| 2 poses with s = 0 without products (X = dx, Z = dz) | 496 026 | – | (measured together with 1) |
| 3 blit tests the visibility byte before the shift chains; division in the zero page; visibility loop unrolled | 490 020 | −10 000 | −6 006 |
| 4 32/16 division (16-bit remainder) for W and sx; left shift chains for sh > 4 | 472 170 | −15 000 | −17 850 |
| 5 code size (CODE overflowed by 555 bytes): `SEGN`/`SEGADV` as subroutines, `colvis` loop again, left chains removed, `zpass` patches via `psites` | **489 600** | +10 000 | +17 430 (hires without sprites +3 605) |

Bugs on the way (all found by the parity test or the JS profiler):
- `smulp` jumped into its negation loop with uninitialised X/Y (anonymous label `:+` instead of `:++`) and
  overwrote WBSS.
- hz256 was only read with a style table (y0 off by the horizon).
- W3 scalars at the start of WTAB moved `wl` off its page boundary (+1 000 cycles in unstyled frames; now
  equates at $FB80).
- `psites` used ZP1 = tile record of the face loop when called from `zpass`; it now uses ZPB+8 … ZPB+11.

Memory (real build): CODE $B400–$DFFC (3 bytes free), LOW $1300–$1BCD (50 bytes free), XFER $B000–$B380, WBSS to
$E782, WTAB to $F40F, tables $F500–$F8FF (quarter squares) and $F900–$FBFF (W3). W3 code: 3 069 bytes before the
size cuts; to fit, steps 4/5 traded ≈ 17 000 cycles per sprite frame for 558 bytes. There is no code space left for
further speed work.

Open:
- Per-sprite cost (≈ 22 000 average in the test scenes): a faster blit would need pre-shifted images (RAM) or more
  code (left chains, unrolled loops).
- More than 32 sprites in view are dropped (no limit in the model).
- The item scan walks all cells of the pose rectangle (≈ 20 000 cycles per frame with items).

## Demo view 144 × 176 double (2026-11-28, on top of 1c2d2aa)

User decision: the view takes the left half of a logical 320 × 200 screen (double mode, 144 × 176 logical = 288 × 176
native, origin line 12 byte 2 = 962, 8 logical pixels / 12 lines left for the UI frame), geometry fov 65, wall height
1.25 (model previews: fov 100 / 0.75 leaves the walls a flat band in the upright view). The demo runs in FAST all the
time. The sim65 / profiler configs `hires-styled`, `double-styled` (and `-spr`) keep the old demo view
(`wire/test/view512.toml`, 512 × 144 hires, fov 100, wall 0.75) so the numbers above stay comparable; new configs
`demo`, `demo-styled`, `demo-styled-spr` read `demo/wire/view.toml`; `vice_wire.js --variant demo` = demo view without styles.

Baseline (lib 1c2d2aa, unchanged):

| measurement | value |
|---|---|
| sim65 render, `demo` (all 1 280 cases of the subset) | 81 116 cycles (turn poses 91 151, step poses 74 427) |
| sim65 render, `demo-styled` | 137 891 cycles |
| sim65 render, `demo-styled-spr` (10 test objects per frame) | 379 294 cycles |
| sim65 render, `hires` (reference, unchanged) | 148 180 cycles |
| VICE `vice_wire.js --mode full --variant demo --plain`, 67 frames | 113.4 ms per VIEW (CIA), 948 accesses avg (14.2 ms) |
| VICE `vice_demo.js --styles` | 655 ms per animated key (steps 592, turns 835) |
| VICE `vice_demo.js --sprites --styles` | 706 ms per animated key (steps 650, turns 886) |

So the transfer (≈ 113 − 44 ≈ 69 ms of an unstyled VIEW) now dominates: 176 rows instead of 144, while the render
shrinks with the column count (144 instead of 512).

## Transfer for the demo view (2026-11-28, on top of 631994c)

Goal: cut the transfer CPU time of the demo view (288 × 176 native, 36 × 176 bytes). Tools: `wire/test/vice_wire.js` (VICE, CIA / stopwatch) and
a cycle-exact profiler that is not part of the repository (JS 6502 interpreter `wire/test/prof6502.js` + mock VDC, runs `wx_xfer` of the real `dbew.lib`
on 60 rendered frames of `W.render`, exact group masks, VRAM compared with the frame, FB and masks checked; per-label cycles from the ld65 debug file).
Calibration of the mock against VICE (same 20 preload frames, per frame): VICE needs ≈ 60 CPU cycles (≈ 30 µs) per `$D601` access as busy time
(mock `vdcw = 60` agrees with the VICE stopwatch within 2 %, after allowing for the Kernal IRQ); Z64K/real VDC ≈ 15 µs = 30 cycles (`vdcw = 30`).
All VICE times below include the render (VIEW as a whole); the transfer part is the difference.

### Profile of the baseline (631994c), demo, 60 rendered frames, cycles per frame (mock, no VDC wait)

| part | cycles | share |
|---|---|---|
| row loop set-up (read/clear masks, FB pointer) | 6 632 | 6.7 % |
| lo/hi locate (mask groups, then bytes) | 20 178 | 20.4 % |
| union with the page extents | 15 245 | 15.4 % |
| R18/R19 of the row | 10 085 | 10.2 % |
| zero runs in front of / behind the nonzero range / new-empty rows | 7 408 | 7.5 % |
| run detection and literal dispatch (`@pa`, `@l1`) | 9 814 | 9.9 % |
| zero bytes inside the range (`@zc`) | 6 385 | 6.5 % |
| fill counting, R30, clearing | 4 149 | 4.2 % |
| literal tails and VDC wait loops of literals | 6 790 | 6.9 % |
| end of row (`x_le`) and row advance | 11 662 | 11.8 % |
| prologue, flip, extent pre-fill | 383 | 0.4 % |
| **total** | **98 743** | |

Further numbers: 176 rows per frame, of which 78 are empty (new and in most cases old extent too) and 98 nonempty with mean nonzero range 10.6 bytes,
244 nonzero bytes and 78 fills (75 of them zero runs) per frame; 45 % of the nonempty rows have exactly one nonzero byte, 31 % a range > 16 bytes.
Accesses per frame 822: R18 128 + R19 128, R30 150, R31 416. A VDC busy time of 60 cycles per access (VICE) adds 14 000 cycles (+14 %) on top of the CPU
work (mock `vdcw = 60`: 112 700), at 30 cycles (real) only +2 500 (+2.5 %): the transfer is CPU bound, because between two accesses there are
on average 120 CPU cycles. The Kernal IRQ share measured in VICE: 0.85 ms of 99 ms (0.9 %), not 7 %. Flip: pages with equal low byte, no vblank wait.
(The ≈ 69 ms of the task are VICE time with the VDC busy time and the IRQ; mock CPU work is 54 ms at 1.84 MHz.)

### What was done (kept)

1. **Empty rows skipped early.** A row with both masks zero costs only the check of the old extent (`@e1`: previous extent empty -> next row,
   ≈ 45 cycles including the VRAM row address advance; before ≈ 200). Old extent nonempty: only its zeros are written (no FB read). The test
   "aa >= bb" of the union is dropped for the fast path. -12 000 cycles.
2. **FB row pointer from the row table** (`rowl/rowh` of the render core) only for nonempty rows instead of an add per row.
3. **Table based locate** (`lb8`, `hb8`, 2 × 256 bytes in XFERX): first byte of the lowest / last byte of the highest set group by one lookup,
   then an unrolled chain of at most 8 byte reads without loop counter (replaces the bit shift search and the group arithmetic); for VW <= 64 (`rgm_h` = 0)
   only. A false group (superset mask, or reading into the next row behind a partial last group) leaves the fast path for the general code
   (unchanged, kept for VW > 64 and false groups). **Bug fixed** (also in the old code): for VW not a multiple of 8 the last group reads into the next row;
   a nonzero byte found at x >= VW now counts as a false group (preload with `--mask full|super|mixed` failed for the demo view at 631994c).
4. **R19 only** if the high byte of the update address is unchanged (the address is known: end of the last write). Model change: `encodeVdc(..., base)`
   counts 1 instead of 2 for such a row, `base` = page + origin (callers `vice_wire.js`, `vice_demo.js` pass it; `measure.js` does not, base 0).
   Accesses per frame 822 -> 727 (-12 %), also helps in VICE (60 cycles per access).
5. **SEI** during the transfer (`php/sei ... plp`), `-DNOSEI` switches it off. Gain measured in VICE: 99.78 -> 98.94 ms (-0.85 %), so small that it is
   mainly useful as protection: no Kernal IRQ (cursor, keyboard scan) can touch the VDC inside a register/data sequence. Side effects: during a VIEW
   the jiffy clock (TI) and the keyboard scan lose the ticks of one IRQ period (the CIA IRQ stays pending, so at most one tick is caught up); NMI
   is not affected. The stub's IRQ copy in bank 1 is not reached during the transfer any more.
6. **Inlined R18/R19 writes**, `x_lv` set only when R18 is written, row counter in Y, 4 x unrolled zero count (`@zc`, -0.5 %).
7. **Moved the transfer to `$A400`.** FB_MAX 12 288 -> **9 216** (not 8 000: the 512 × 144 test variants `hires` and `double` need 9 216 bytes),
   `tools/js/cli/wire.js` check 9 216, `wlib.cfg` new area XFERX `$A400–$AFFF`, file header `$A400` (`.word __XFERX_LOAD__`; the loader takes the
   address from the file). XFERX holds 1 646 of 3 072 bytes, XFER (`$B000`) only the entry; code space free: 1 426 bytes in XFERX, 1 017 in XFER.
   The 12 288 limit in the spec above is replaced by 9 216. The test build (`-DXCOUNT`) uses the same layout. Bank 0 space was not needed
   (`zt.s` unchanged at `$0E00`).

### Result (mock, mean over 40 rendered frames, cycles per transfer; VICE, `vice_wire.js --mode full --plain`, 67 VIEW calls incl. render)

| variant | mock old | mock new | mock vdcw 60 old -> new | VICE VIEW old | VICE VIEW new | accesses old -> new (mock) |
|---|---|---|---|---|---|---|
| demo 288 × 176 | 99 372 | 76 918 (-22.6 %) | 113 356 -> 88 159 (-22.2 %) | 110.3 ms (113.4 in the first run) | 98.6 ms | 826 -> 731 |
| hires 512 × 144 | 92 976 | 74 448 (-19.9 %) | 107 189 -> 86 011 | 150.3 ms | 138.0 ms | 808 -> 719 |
| double 512 × 144 | 92 511 | 73 974 (-20.0 %) | 106 337 -> 85 153 | 134.1 ms | 121.5 ms | 796 -> 707 |
| small 320 × 100 | 58 465 | 45 650 (-21.9 %) | 67 931 -> 53 530 | 102.2 ms | 93.9 ms | 514 -> 459 |

VICE run-to-run difference of the same code: up to 3 ms (old demo 110.3 ... 113.4 ms). Demo transfer share (VIEW minus ≈ 44 ms render): ≈ 66-69 ms -> ≈ 55 ms.
The target of <= 35 ms is **not reached** (about -20 % instead of -50 %); see below what is left.

Verified: `vice_wire.js --mode full --variant hires,double,small,demo --plain` 67/67 each, all equal; `--mode preload` (access counter build, mixed masks, 20 frames) all four
variants equal; demo and small also with `--mask exact`, `super`, `full`; the mock (VRAM, FB and masks per frame) equal for exact / superset / full masks, all four
variants. Not run: `vice_demo.js`, Z64K, `sim_view.js` (render.s untouched). **Known, not from this change** (identical at 631994c): `--mode full --variant demo` with the
access counter build (without `--plain`) fails in frames 57, 60, 64 (render result differs from the model in row 0, byte 3; the same lib in the normal layout is
correct), so the full tour of the demo view was verified with `--plain` only.

### Checklist (user guidance)

1. *Values recomputed per iteration:* `VW - 1` (now `x_vm1`, once per VIEW); FB row pointer (add per row -> table lookup only for nonempty rows);
   row start check "aa >= bb" (dropped); `d_stride`/`d_vh`/`d_vw` are absolute loads each row (1 cycle each, left); the range test of the first-row flag
   `x_lv` (now set once). Not done: the VRAM row address `x_va` is still an add per row (176 adds, 2 800 cycles); a per-page table `va[r]` (800 bytes, built
   when `ext_ok` for the page is 0) would save ≈ 1 400 cycles net.
2. *Passes over the same data:* render (masks) -> locate (reads the bytes of the first/last group) -> run detection (reads the range again) -> clear (in the
   run loop) are already fused for clearing and emitting; the locate pass reads ≈ 8 bytes per row twice. Per-row byte extents from the render core would remove
   it, but the vertical runs of the render touch one row per step: min/max per row costs ≈ 20 cycles per run row (≈ 36 000 per frame) against 16 000 for the whole
   locate now; **not built**. Byte-exact bit masks (one bit per byte, the render patches the array per column as for the group masks, bit `1 << (x & 7)` instead of
   the group bit) would make the locate a table lookup (≈ 40 cycles per row instead of ≈ 110), but `hspan` (horizontal spans, 5 places in render.s) must set bit ranges and
   the masks need `VW/8 × VH` bytes (880 for the demo): estimated -7 000 cycles, **not built** (render.s risk, no prototype).
3. *Tables:* `lb8`/`hb8` (512 bytes) done; mask -> extents would need the byte exact masks above. Bank 0 `$0400–$07FF` etc. not used (code and tables fit in `$A400`).
4. *Special routines:* the fast path is specialised for VW <= 64 (one mask byte), exact masks and a nonempty row; the general code remains for VW > 64 and false
   groups. Not done: a path for the 45 % rows with exactly one nonzero byte (skips `@pa`: saves ≈ 30 cycles of ≈ 500, -1.7 % estimated); self-modified absolute operands for the
   FB row (4 instead of 5 cycles per read, patch 14 per row: no gain) and for the page extents (1 cycle per access, 600 cycles per frame, no gain).

### Rejected / not built (with numbers)

- *Group aligned extents* (no byte locate, the range is [8 g_lo, min(VW, 8 g_hi + 8))): saves the byte locate (≈ 13 000 cycles) but writes the zeros of the partial groups:
  expected ≈ 2 more accesses per row (≈ 200 per frame, 60 cycles each in VICE = 12 000), net ≈ 0, changes the model; not built.
- *Mask based zero skipping* inside the range: measured slower in round 3/4 (+3 %); `@zc` 4 x unrolled instead: -0.5 % (kept).
- *Page extents via patched absolute operands* instead of `(x_elo),y`: -1 cycle per access, i.e. ≈ 600 of 76 000; not built.
- *VDC busy time*: in VICE every `$D601` write blocks ≈ 60 cycles; the CPU work behind the last write of a row hides only 60 cycles of the ≈ 350 cycles of
  next-row set-up. Software pipelining (next row's locate/union between the data writes of this row) would hide more but needs a second set of row state variables; not built.
- *Left*: the 78 + 98 rows still cost ≈ 330 cycles of fixed overhead per nonempty row (mask read, locate 2 × ≈ 40, union ≈ 60, address ≈ 50, advance ≈ 30); halving the
  transfer needs the byte exact render side extents/masks (item 2).

## Render for the demo view (2026-11-28, on top of 68b5759)

Goal: speed of `wv_render` for the demo view (double 144 × 176 logical, fov 65, wall 1.25), priority `demo-styled` and
`demo-styled-spr`. Normative model unchanged except the SW layout (v2, below); every step was measured with
`sim_view.js` (1 280 cases, parity + masks) and profiled with `prof_view.js` (new: `-spr` configs, `--pcs label` per
instruction, opcodes `$51`/`$55` in `prof6502.js`). Measurement log of this round: avg cycles per render, sim65.

### Decisions and layout changes (user, during the round)

- **FB_MAX 8 000** (160 × 200 logical double) instead of 9 216; the lib file starts at `$9F40` (frame buffer
  `$8000–$9F3F`), XFERX is `$9F40–$AFFF` (`wlib.cfg`, `wlib.s`, `tools/js/cli/wire.js`, sim65 `wsim.cfg`/`wsim.c`).
- **Display mode is a build-time choice**: two libs from the same sources (section 8), `E_MODE` = 7 from `GEOMSET` for
  a DWG of the other mode (section 7; tested by `sim_view.js` for both builds). Tests run the matching build per config:
  `sim_view.js` / `prof_view.js` build `wsim.prg` (double) and `wsim-h.prg` (`-DHIRES`); `vice_wire.js` builds
  `dbew[-h][-xc].lib` and puts the matching one on the disk as `dbew.lib`; `vice_demo.js` uses the double build.
- **Test configs replaced** (512 × 144 no longer fits): `hires` = 320 × 176 hires, `double` = 288 × 176 double, both fov
  100, wall 0.75; `-styled` with the old styles (`wire/test/viewref.toml`, replaces `view512.toml`; shared config list
  `wire/test/views.js`); vice_wire `hires` / `double` the same sizes (origin 960), `small` unchanged. The numbers of the
  earlier sections stay as history.
- `sim_view.js` fix: the `hires-spr` / `hires-styled-spr` configs built the goblin set from the (now double) demo view
  and failed with SPRITESET A = 1 at 68b5759; the SW is now built in the mode of the config.

New baselines (68b5759 render code, new layout and configs, before the optimisations):

| config | before (old configs / layout) | new baseline |
|---|---|---|
| hires (320 × 176) | 148 180 (512 × 144) | 120 112 |
| double (288 × 176) | 119 128 (512 × 144) | 98 483 |
| hires-styled | 250 149 | 205 560 |
| double-styled | 205 505 | 172 808 |
| hires-spr | – (failed) | 520 981 |
| double-spr | 460 322 | 474 740 |
| hires-styled-spr | – (failed) | 607 564 |
| double-styled-spr | 547 834 | 550 197 |
| demo | 81 116 | 81 201 |
| demo-styled | 137 891 | 137 887 |
| demo-styled-spr | 379 294 | 379 419 |

### Steps (avg cycles per render, sim65, 1 280 cases; – = not measured for that config in this step)

| Step | demo | demo-styled | demo-styled-spr | Forecast | Actual |
|---|---|---|---|---|---|
| 0 baseline (new layout) | 81 201 | 137 887 | 379 419 | – | – |
| 1 two builds, no runtime mode branches (`EPIX`, `PMSTART`/`PMEND`, `lxsetup`, `pxcol`, `colvis` per mode) | 81 027 | 137 418 | 378 178 | small | −174 / −469 / −1 241 |
| 2 double blit (mode_d.s): SW v2 (mask line, data line: mask, data and frame buffer share Y), shift tables R[b] = b >> sh (`$FC00`) and L[b] = b << (8 − sh) (bank 0 `$0500`) built by SPRITESET, own loop for sh = 0, XOR merge FB ^ ((FB ^ d) & m), vertical clip once per sprite | – | – | 299 747 | −60 000 | −78 431 (double-spr 474 740 → 334 650) |
| 3 items of the content layer recorded by the cell loop (`rfaces_it`, list `$F410`, at most 80, more: old scan) instead of a second walk over the pose rectangle | 81 490 | 137 997 | 290 538 | −10 000 | −9 209 (+463 in frames without items, see 10) |
| 4 `divw` (cell → x, y): 8 steps (cell < 256 W, the high byte is the first remainder) | – | – | 287 663 | −2 000 | −2 875 |
| 5 sx = ⌊⌊a / 64⌋ / Z⌋ (a = \|X\| · fx64): 16-step `udiv16` instead of the 24-step division by 64 Z | – | – | 285 472 | −4 000 | −2 191 |
| 6 painter sort: keys once per entry (`KYL`/`KYH`, bank 0 `$0400`) instead of `okey` per comparison | – | – | 284 641 | −3 000 | −831 |
| 7 `nbtest`: cells off the map border (`cint`, from `setxy`) step the cell pointer without bounds | 80 429 | 136 870 | – | −3 000 | −1 061 / −1 127 |
| 8 `SITES` inline (macro, shared operands) instead of `psites` lists | 75 980 | 132 558 | – | −2 500 | −4 449 / −4 312 |
| 9 `vrun`: mask, group bit and end row as patched immediates, no `clc` per row | 75 416 | 131 404 | – | −1 000 | −564 / −1 154 |
| 10 `rowof` y = (hz256 · 2^12 ± w \|c\|) >> 20 (no 32-bit negation, 2-byte shift); `qmul16` with inline `qpart`, moved to XFERX | – | 128 243 | 271 854 | −4 000 | −3 161 / (with 7–9) |
| 11 item hook of the cell loop as a patched `jmp` (no `bit` per cell) | 75 267 | – | 271 585 | −350 | −149 / −269 |
| 12 `udiv16`: quotient bits by `rol`, remainder low byte in A, 2 steps per loop pass | – | – | 269 002 | −3 000 | −2 583 |
| 13 `erun` (double, ex < 256): last byte / masks / next run start from 4-entry tables by ex & 3 (`ERUNFAST`) | 74 423 | 127 128 | 268 259 | −1 500 | −844 / −1 115 / −743 |
| 14 blit visibility only over the bytes inside [0, VW) (zero fill first) | – | – | 267 001 | −4 000 | −1 258 |
| 15 blit inner loops return with `jmp` (no `jsr`/`rts` per line) | – | – | **266 469** | −600 | −532 |

**Result** (final code, all configs; baseline = new baseline above):

| config | baseline | final | change |
|---|---|---|---|
| demo | 81 201 (81 116 at 68b5759) | **74 423** | −8.3 % |
| demo-styled | 137 887 | **127 128** | −7.8 % |
| demo-styled-spr | 379 419 | **266 469** | −29.8 % |
| hires | 120 112 | 111 212 | −7.4 % |
| double | 98 483 | 89 708 | −8.9 % |
| hires-styled | 205 560 | 190 598 | −7.3 % |
| double-styled | 172 808 | 158 641 | −8.2 % |
| hires-spr | 520 981 | 480 727 | −7.7 % (hires blit unchanged apart from SW v2) |
| double-spr | 474 740 | 296 320 | −37.6 % |
| hires-styled-spr | 607 564 | 560 903 | −7.7 % |
| double-styled-spr | 550 197 | 366 043 | −33.5 % |

Per sprite (demo view, 10 test objects + items; (spr − styled) / 15, assuming ≈ 15 sprites per frame as in W3):
≈ 9 300 cycles instead of ≈ 16 100. Inner loop of the blit (instruction count): 46 cycles per visible destination byte
for sh = 0, 77 for sh ≠ 0 (before ≈ 160 at sh = 6).

VICE (`vice_wire.js --mode full`, 67 VIEW calls, mean per VIEW incl. transfer, CIA; run-to-run ±3 ms): demo 95.3 / 98.6 ms
in two `--plain` runs (98.6 at 68b5759), counter build 96.7 / 95.4 ms; double 288 × 176 83.6–85.8 ms, hires 320 × 176
99.1–101.5 ms, small 89.6–91.8 ms. `vice_demo.js --sprites --styles`: all 72 prompts equal, **566 ms per animated key** (steps 516,
turns 724; before 706 / 650 / 886).

Code (final): double build XFERX `$9F40–$A9F3` (2 740 bytes, 1 548 free), XFER entry (1 017 free), CODE `$B400–$DF4B`
(180 free), LOW `$1300–$1B04` (251 free); hires build XFERX `$9F40–$A947` (2 568, 1 720 free), CODE `$B400–$DF0C`
(243 free), LOW 251 free. `dbew.lib` 16 398 bytes, `dbew-h.lib` 16 335 bytes, `dbew.lo` / `dbew-h.lo` 2 055 bytes.
RAM newly used: bank 1 `$F410–$F4FF` (item list), `$FC00–$FEFF` (R tables, double); bank 0 `$0400–$047F` (sort keys),
`$0500–$07FF` (L tables, double). Dropping the hires mode would not make the double build smaller or faster any more
(build-time choice: the double build contains no hires code); it would only remove `mode_h.s`/`mode_h.inc` (old blit
with shift chains, hires `pxcol`/`colvis`), the `.if LIBMODE` blocks and the hires test configs.

### Known issue: `vice_wire.js --mode full --variant demo` with the access counter build (frames 57, 60, 64)

Cause: not in the lib. `vice_wire.js` linked the counter build (`-DXCOUNT`) with its own configuration (XFER `$0600`,
CODE from `$B600`, WBSS `$E400`, **WTAB from `$EC00`**). WTAB then ran to `$F80F` and overlapped the quarter-square
tables `$F500–$F8FF` (`rowh` from `$F448`, `tpl`/`tph`/`tsm` from `$F510`): `qsinit` (GEOMSET) and the tile tables
(MAPINIT) overwrote each other, so some frames used wrong tile records / row addresses. The plain build has WTAB at
`$E800–$F40F`, hence the difference. Fix: the counter code lives in XFERX since the transfer moved there, so the counter
builds now link with `wire/wlib.cfg` itself (both modes); `--mode full` without `--plain`: hires, double, small, demo
67/67 equal.

### Checklist (user guidance)

1. *Values recomputed per iteration / frame:*
   - `psites` (operands per call) → inline `SITES` (step 8, −4 400; the base itself changes per face/segment, so a
     per-GEOMSET patch would only cover `rclear`/`redges` (≈ 600 cycles of the 4 400) and was not needed).
   - `nbtest`: a per-map precomputed bit per wall (MAPINIT/SETCELL) needs W · H / 2 bytes (up to 4 KB for an 8 KB DMP),
     no RAM; instead interior cells skip the bounds (step 7). Remaining cost ≈ 3 000 (`nbtest` + `setxy` + `cint`); a
     per-row interior range from `rrange` (instead of `setxy` per relevant cell) estimated at net −1 300: not built.
   - `hz4` = hz256 << 12 once per frame (step 10); `vrun` constants once per run (step 9); per-sprite vertical clip
     and table pages once per sprite (step 2); sort keys once per entry (step 6); item recording once in the cell
     loop (step 3).
   - Not done: `hz4` per GEOMSET (60 cycles per frame).
2. *Passes fused:* item scan into the cell loop (step 3, −9 200). `rclear` into the edge pass: impossible since W2
   (`faceW >= wbuf`) and W3 (`colvis`) read the W buffer after the edge pass; clearing after `rdraw` costs the same as
   now (≈ 2 900). Sprite column clipping: visibility computed only for bytes inside the viewport (step 14).
3. *Tables:* shift tables of the blit (1.5 KB, step 2), `ERUNFAST` masks (step 13), `dbl4` (exists). Reciprocal
   tables for the W / sx divisions: not bit-exact with `floor(K · 256 / Z)` / the floor of the sx quotient for all Z,
   not built. A second quarter-square pair f(|n − 255|) (≈ 1 KB) would save ≈ 14 cycles per partial product
   (≈ 2 000 per styled frame): no RAM left in bank 1, not built.
4. *Special routines:* double blit with own sh = 0 loop and table loop (step 2), double `colvis` (4 unrolled 16-bit
   compares, abs,x instead of pointers), `ERUNFAST`, `pxcol` per mode. Pre-shifted images at SPRITESET: the goblin set
   is 4.4 KB, 4 shifts would need ≈ 20 KB, no RAM.

### Rejected / not built (with numbers; estimates from instruction counts unless marked measured)

- *Rotation table instead of R/L pairs* (3 tables, 768 bytes, all in bank 1): +16 cycles per visible byte (two `and`
  and a temp per source byte) ≈ +10 000 per sprite frame; the L tables went to bank 0 instead.
- *Fully unrolled `udiv16`*: −5 cycles per step (≈ −1 200 per sprite frame) for ≈ 350 bytes; the 2-step unroll
  (step 12) was kept.
- *`rclear` unrolled ×2*: ≈ −360 for NC = 144; not built.
- *Per-sprite divisions by one reciprocal of Z*: not exact (see 3).
- *The remaining per-sprite work* (`one`, estimated ≈ 2 700 cycles per sprite: two 16-step divisions, 1–5 quarter-square products,
  the index) has no exact shortcut found; X/Z in rotated poses could be built from per-pose products of the 5
  sub-positions and i · 256 c (≈ −800 per sprite in turn poses), not built.
- `vrun` (≈ 40 cycles per row, ≈ 4 900 in demo) keeps the per-row group bit; a run list for the transfer instead of
  per-row bits would change the transfer interface, not built.

## Demo view 144 × 144 (2026-11-28, on top of 30720d6)

User decision: 144 rows instead of 176 (origin unchanged at line 12, 44 lines free below for the UI). Same geometry
(fov 65, wall 1.25; the walls keep their size, only the top and bottom rows are cut). Measurements:

| measurement | 176 rows (30720d6) | 144 rows |
|---|---|---|
| sim65 render `demo` / `demo-styled` / `demo-styled-spr` | 74 423 / 127 128 / 266 469 | 72 615 / 124 787 / 261 175 |
| VICE VIEW `--variant demo --plain` | 95–99 ms | 89.0 ms (CIA), 789 accesses |
| VICE `vice_demo.js --sprites --styles` per animated key | 566 ms | 553 ms (steps 508, turns 695) |

The forecast of ≈ 15 % did not hold: the removed rows were mostly empty (ceiling / floor beyond the walls), and empty
rows already cost only ≈ 45 cycles in the transfer; the cost is in the non-empty rows and the render.

## Openings (W4) (model, 2026-11-28, on top of 505dade)

User decision: a window shows what lies behind it only through its opening, not over the whole wall face. Styles
with an opening: window (style 3) and arch (style 4); the grating (style 2) stays fully see-through (bars as pattern
lines). One level only. Normative: `render`, `openings`, `edges` (layer 2), `decorate`, `blit` in `wire.js`.

`view.toml`: `[styles.<n>] opening = [u0, u1, v0, v1]` (face coordinates as the pattern lines, u0 < u1, v0 < v1).
Demo: window `[0.2, 0.8, 0.3, 0.85]` (inside its frame lines), arch `[0.2, 0.8, 0.0, 0.8]`. The opening's outline is
drawn by the style's pattern lines (already there for window and arch).

DWG (compatible extension of the W2 style table): byte 1 of the style table = 1 when openings follow; then after the NSTY
pattern offsets NSTY records of 6 bytes: u0, u1 (0 … 255; u0 = u1 = 0: no opening), c(v1) (word, top line of the
opening), c(v0) (word, bottom line). Height classes as the pattern lines (`c = round(G · 2^20 · (eye − v))`). Limits
with openings (CLI and `GEOMSET`, A = 6): VW · VH ≤ `$1600` (5 632) and NC ≤ 256, because the buffers lie at
`$9600–$9F0F` (section 8). SW images at most 127 bytes wide (CLI, `SPRITESET` A = 1).

Algorithm (additions to 5 and W2/W3):
1. Face loop: a face whose style has an opening is **occluding** for the depth pass (whatever the tile flags say) and
   is collected for W2 as an occluding face (pattern lines, no outline; visibility by plane id). The first
   `MAXZF` = 48 faces of the depth pass (face order) are kept for W4 with their cell number: cells are numbered
   1, 2, … in face-loop order when they have their first opening face; other faces have 0.
2. Clip columns: for every kept opening face f (face order): xa = colOf(u0), xb = colOf(u1); columns x = max(xa, 0) …
   min(xb, NC − 1) with idb[x] = id of f (faces with the same id never overlap) get cell[x] = cell of f and the rows
   yt < y < yb, where yt / yb lie on the screen-space lines through (xa, rowOf(faceW(xa), c(v1))) and
   (xb, rowOf(faceW(xb), c(v1))) (bottom: c(v0)): y(x) = ya + ⌊(2 (x − xa)(yb − ya) + n) / 2n⌋, n = xb − xa
   (n = 0: ya) — the DDA of the pattern lines, so the clip boundary meets the frame pixels.
3. Layer 2 (only if there are clip columns): w2 / id2 = nearest surface over the kept faces, same DDA and tie rule as
   the depth pass, in the clip columns only, skipping the faces whose cell number equals cell[x] (the opening faces of
   the same cell are see-through there: the hole through a window or arch block). Openings of other cells act as
   occluding walls.
4. Edge pass as before (layer 1; the opening face has its top / bottom edges and its vertical edges like a wall), then
   the edge pass over (w2, id2): only clip columns, pairs only of two clip columns, pixels only inside the rows of
   their column.
5. W2 lines and W3 sprites: a pixel (x, y) is visible if it is visible in layer 1 as before, or if x is a clip column,
   yt < y < yb and it is visible in layer 2: occluding faces id2[x] = id, opening faces and non-occluding faces
   faceW(x) ≥ w2[x], sprites W ≥ w2[x].

Consequences: window / arch faces merge with coplanar walls into one plane (no vertical edge between a window cell
and its wall neighbours). The arch keeps its bottom edge across the doorway (threshold). Reveals (the side faces of the
neighbouring wall cells) show only where they fall inside [u0, u1]; at the demo frame width 0.2 they mostly hide behind
the frame.

Model numbers (demo-styled, all 5 040 cases of the demo map): 1 970 frames (39 %) have clip columns, on average 30.0
(max 144); at most 25 depth-pass faces per frame (34 in the 288 / 256 × 152 test configs, under `MAXZF`).
Previews: scratchpad `w4/p1.png` … `p3.png` (before / after).

### Result W4 (render side, 2026-11-28)

Files: `wire/w4.s` (new: `w4pose`, `w4geo`, `zfpush`, `ropen`/`oface`/`odds`/`odda`, `rz2`, `redges2`, `plot2`/`vr2`,
`cls2`, `spanb`, `vis2`, `lx_w4`; segments XFER, XFERX and LOWSEG), hooks in `render.s` (`face_in`: `zocc` =
`cocc | opst[style]`, `dpush` stores it, `zfpush` before `zpass`; `cellfaces` resets the cell number; `wv_render` calls
`ropen` after `rfaces` and `redges2` after `redges`; `lstart` also computes faceW for opening faces; `vline` and the
y-major loop ask `vis2` when layer 1 fails; the x-major loop sends invisible pixels to `lx_w4` through a patched branch
when the frame has clip columns), the blits in `mode_d.s` / `mode_h.s` (`colvis2`: VM2 per destination byte; per line
`blvm` builds LVM = VM | the VM2 columns whose opening contains the row, the inner loops read LVM through patched
operands), `wlib.s` (`GEOMSET`: limits with openings, `w4geo`; `SPRITESET`: image width ≤ 127 bytes, now in XFER).
Variables in `wbss_r.s` (W4 block, ≈ 75 bytes), buffers `$9600–$9F0F` (section 8). Tie and order rules as in the model:
the depth pass of layer 2 is strict (`w > w2`), faces in face order, the clip DDA per column with the remainder kept in
24 bits (both lines in one loop).

Tests: `sim_view.js` with openings in `demo/wire/view.toml` and `wire/test/viewref.toml` (test views now hires 256 × 152
and double 288 × 152, see "Openings (W4)"): all 11 configurations byte-identical with `render()`, masks without missing
bits; `--full` for demo-styled, demo-styled-spr, hires-styled-spr, double-styled-spr: 5 040 direct (+ 14 376 `VIEW`)
frames each, all equal. New checks: `GEOMSET` with openings and VW · VH = 6 336 returns 6.

Cycles (sim65, 1 280 cases; before = render code of 505dade with the test views of this round and the views without
`opening` (old semantics), after = W4 code with openings):

| config | before | after | change |
|---|---|---|---|
| demo | 72 615 | 73 178 | +0.8 % (hooks, no style table) |
| demo-styled | 124 787 | 128 330 | +2.8 % |
| demo-styled-spr | 261 175 | 269 645 | +3.2 % |
| hires (256 × 152) | 100 388 | 101 217 | +0.8 % |
| double (288 × 152) | 89 665 | 90 446 | +0.9 % |
| hires-styled | 174 657 | 192 015 | +9.9 % |
| double-styled | 158 566 | 168 624 | +6.3 % |
| hires-spr | 480 596 | 485 038 | +0.9 % |
| double-spr | 296 111 | 297 782 | +0.6 % |
| hires-styled-spr | 555 654 | 587 704 | +5.8 % |
| double-styled-spr | 365 802 | 384 165 | +5.0 % |

So W4 is not cheaper overall: behind the demo windows there is mostly nothing (outside tile), so little drawing is
saved, while the opening work is paid in 39 % of the frames. Split of the demo-styled difference (JS profiler, every 4th
case, the same code with and without `opening`): drawing saved ≈ −8 000 (vertical runs, line loops); added ≈ +11 000:
layer-2 edge pass ≈ 4 300 (`redges2`, `cls2`, `plot2`, `vr2`), clip DDA ≈ 3 000 (`odda`), layer-2 depth pass ≈ 1 900
(`rz2`, incl. one `ddw` division per face in the clip range), `zfpush` ≈ 1 100 (every face of a styled frame), opening
set-up (`colof`, `rowof`, `ddw`) ≈ 2 000. Max case (prof_view sample): 454 000 instead of 380 000.

Steps kept: `opst` once per `GEOMSET` (−600 per styled frame); `OCEL` cleared only over the clip columns of the last
frame (`GEOMSET` clears all; −1 400); both clip lines in one column loop, clamping inline (−570); direct pixel plot of
the layer-2 tops / bottoms (`plot2` with `PX8` of the mode file instead of `pxcol` + `vrun`; −900).

Not done (estimates): dW of the depth pass kept per face (`rz2`/`oface` without `ddw`; ≈ −600 per frame, needs 120 bytes
and `MAXZF` 40); run-based layer-2 edge pass like `redges` (≈ −2 000); `zfpush` only of faces that can lie behind an
opening (unknown before the face loop ends).

VICE: `vice_wire.js --mode full --variant hires,double,small,demo` (variants without styles, W4 inactive): 67/67 equal
each, `--plain` (demo 89.1 ms per VIEW, 89.0 at 505dade) and with the access counter builds (demo 90.5 ms).
`vice_demo.js --sprites --styles` (openings active): all 72 prompts equal, 557 ms per animated key (steps 517, turns
688; 553 / 508 / 695 at 505dade); `vice_demo.js --styles`: all 63 prompts equal, 515 ms.

Code (final): double build XFERX `$9F40–$AF6D` (146 bytes free), XFER `$B000–$B39B` (100 free), CODE `$B400–$DF95`
(106 free), LOW `$1300–$1BBC` (67 free); hires build XFERX to `$AF8B`, CODE to `$DF59`, LOW to `$1BBC`; the access
counter builds link with 62 (double) / 30 (hires) bytes left in XFERX. Code space is now used up in all areas.

## Blitz! compilation of the demo (2026-11-29, on top of fe0ddf6)

`node demo/wire/build.js --blitz` compiles `demo.bas` (after `blitzprep.py` of VDC-BASIC) with blitzc `--runtime improved --fastmath auto` to image 2 at `$4001` (C/ 15 875 B, Z/ 456 B, 11 extensions, 0 errors); disk `build/demo/wire/dbew-demo-blitz.d81`. `vice_demo.js --blitz` (the compiled program does not keep the BASIC line in `$3B/$3C`, so every GETIN with an empty buffer counts as the prompt).

Measured (VICE, `vice_demo.js --sprites --styles --blitz`, styled + goblins, 72/72 prompts equal to the model): **392 ms per animated key** (steps 353, turns 516), interpreted 557 ms (fe0ddf6). Blocked keys ≈ 155 ms, the time is now mostly lib (render + transfer).

## 3 animation steps, walkable abyss (2026-11-29, on top of f0f65bc)

User: frames with goblins are too slow → one animation step less: `[anim] turn_steps = 3, step_steps = 3` (2 intermediate frames per step/turn, 5 for turn-around; DWG 5 623 → 4 253 bytes). The abyss of the chamber (x 14-17, y 8-9) looked like free floor (the view draws no floor) but was solid: the wire demo build maps `":"` to corridor (demo/wire/build.js), the DBE demo map is unchanged; the render tests (sim_view, prof_view, vice_wire) keep the original map.

Measured (VICE, `vice_demo.js --sprites --styles --blitz`, 72/72 equal to the model): 3 steps with the old map 313 ms per animated key (steps 291, turns 385); with the walkable abyss the goblin tour takes a different path, 328 ms (steps 310, turns 385; not comparable with the 392 ms of 4 steps, other path).

### Sprite path analysis (2026-11-29, sim65 prototypes on f0f65bc + 3 steps, 896 cases per demo config; not built)

Measured on demo-styled-spr (every 4th case): per frame `one()` 15 calls ≈ 57 500 cycles (≈ 4 530 per listed sprite, two udiv16 ≈ 17 500 + products ≈ 16 000), blits 69 788 (off-screen 330, occluded 1 418, visible 21 186 each; visible byte loop 70 cycles per byte, ≈ 20 % of it on bytes outside the viewport, zero-mask or occluded bytes). Prototypes, each byte-identical to the model (`sim_view --full` demo-styled-spr 3528/3528, default configs 1280/1280):

| # | Change | demo-styled-spr | other | Bytes |
|---|---|---|---|---|
| P2 | off-screen reject in `one()` before the W division (bound uq ≥ NC/2 + 1 + E[set], E from SPRITESET) | −14 119 | double-spr −10 971, hires-spr ≈ −14 500 | CODE +45, XFER +40…74, WBSS +16 |
| P1 | blit inner loops clipped to the visible byte range + zero mask fast path (double) | −7 072 | double-spr −16 181 | XFERX +66 |
| P5 | cheaper blit line loop (no rgm_h for VW ≤ 64, row pointer + d_vw, W4 trampoline) | −2 520 | double-spr −4 533 | XFERX +43 |
| P4 | opaque byte ($FF mask) fast path | −1 326 | double-spr −2 525 | XFERX +47 |
| P3 | skip W2 pattern lines without visible column | −254 | demo-styled −705 | ≈ 106 (does not fit) |
| P6 | exact x0 test before rowof (estimated) | ≈ −600 | | ≈ 25 |
| P7 | conservative occlusion pre-test before the W division (estimated, not recommended) | ≈ −4 000 net | | ≈ 80 |

P1–P5 combined: demo-styled-spr 271 930 → 246 639 (−9.3 %), visible sprite blit 21 186 → ≈ 17 500. P1+P2+P4+P5 fit if `blsinit` moves to CODE. Rejected: index cache (phases differ), pre-shifted line buffer (≈ 96 vs 78 cycles per byte), skipping bytes covered by nearer sprites (not exact), per-line mask extents (SW v3 format change, user decision).

#### Result (2026-11-29, built: P1, P2, P4, P5; P3, P6, P7 not taken)

Changes: P2 in `one()` (render.s, sx before the W division, named labels), E[set] in the SPRITESET image loop (wlib.s, XFER;
temporaries `spe_e` (WBSS) and ZP0 instead of ZPB, which the stub does not save for SPRITESET: +81 bytes instead of the
prototype's ~74 with ZPB), P1/P4/P5 in mode_d.s. Code space: `blsinit` → CODE, double `pxcol` → LOW (41 bytes), the
access counter of the test build (`ACNT`, -DXCOUNT) calls a counter in LOW (3 bytes per site in XFERX) — without it the
counter build overflowed XFERX by 58 bytes.

Cycles (sim65 `sim_view.js`, all byte-identical; `--full` demo-styled-spr 3528/3528):

| config | before | after | change |
|---|---|---|---|
| demo-styled-spr (896 cases) | 271 930 | 247 121 | −9.1 % |
| demo-styled | 127 814 | 127 814 | 0 (no sprites) |
| double-spr | ≈ 297 900 (after − sum of the prototype deltas) | 263 734 | ≈ −11.4 % |
| hires-spr / hires-styled-spr / double-styled-spr | | 470 931 / 573 293 / 350 374 | |

prof_view (every 4th case): demo-styled-spr 246 235, demo-styled 127 057, double-spr 258 280 (all frames equal).
VICE `vice_demo.js --sprites --styles --blitz`: 72/72 prompts equal, time per animated key mean 326 ms (steps 308,
turns 384); before (0423f31) 328 ms (310 / 385). `vice_wire.js --mode full` (plain and counter build): all 67 frames
of hires/double/small equal.

Free bytes after the change (normal build; counter build in parentheses):

| segment | double (dbew.lib) | hires (dbew-h.lib) |
|---|---|---|
| XFERX ($9F40-$AFFF) | 69 (42) | 116 (89) |
| XFER ($B000-$B3FF) | 19 | 19 |
| CODE ($B400-$DFFF) | 23 | 121 |
| LOW ($1300-$1BFF) | 26 (14) | 67 (55) |

Reverted (2026-11-29, user): P1, P2, P4 and P5 only speed up sprites and gained 2 ms per animated key in the real tour (328 → 326 ms), but used most of the free code space (double: XFERX 146 → 69, XFER 100 → 19, CODE 106 → 23). The code is back to 0eddd8d; the numbers above stay as the record, the implementation is commit c98d18b.

## Depth colours (W5) (2026-11-29, on top of ae02b7c, working tree)

User decisions (approved): the VDC bitmap with attributes colours the wireframe by distance. One attribute cell = one
byte (8 native pixels: 4 logical columns in double, 8 in hires) × 8 lines (R9 = 7), background black (high nibble 0), the
foreground (1 bits = low nibble) is the colour. Colour of a cell column = ramp colour of the nearest surface in that
column; sprite cells take the colour of the sprite if it is nearer; W4 cells inside an opening are dark blue (since 2026-11-29:
the demo uses `layer2 = "depth"`, the colour of the surface behind the opening, and a grey ramp; see "Grey ramp, layer-2 depth
colour, thick edges"). Optional
and data-driven: a DWG without `[color]` renders exactly as before (monochrome, no attribute work).

### view.toml and model (normative: `colorize`, `colorIndex`, the marks of `blit` in `wire.js`)

```toml
[color]
ramp   = [15, 7, 3, 6, 2, 2]  # 1 ... 8 RGBI colours, nearest first (demo until 2026-11-29: white, light cyan, light blue,
                              # dark cyan, dark blue; since then [15, 15, 14, 14, 1, 1]: white, light grey, dark grey)
layer2 = 2                    # optional: colour of the W4 cells inside an opening, or "depth" (since 2026-11-29: ramp colour of
                              # the surface behind the opening, rule 3)
```

Limits (`bakeDwg`): NC ≤ 256 (colour RAM of the lib, a column index fits in X) and the origin on a cell row (origin line
multiple of 8; the attribute cells are aligned to the screen rows). `render()` returns `attr` (VW × AH bytes, AH =
⌈VH / 8⌉, row by row) next to the bitmap. Per cell (r, c) with the columns PPC·c … PPC·c + PPC − 1 (PPC = 4 double,
8 hires) and the rows 8r … min(8r + 8, VH) − 1:

1. Ramp index of W: `colorIndex(W)` = number of thresholds t_i (i = 1 … n − 1) with (W >> 8) < t_i, where
   t_i = round(2K / ((2i + 1) · 256)). This is the user's rule clamp(⌊K / W − 0.5⌋, 0, n − 1) (Z = K / W cells, the scale of
   `one()`) with each boundary rounded to a multiple of 256 in W: the boundary Z = 1.5 lies at 1.49 instead, 2.5 at 2.46,
   3.5 at 3.55, 4.5 at 4.57, 5.5 at 5.33 (demo, K = 16 383). W = 0 (no surface): n − 1. **Design choice of the
   implementation**, not of the user: the exact 16-bit compare with the cell maximum (low byte only when the high byte meets
   a threshold) costs ≈ 110 more bytes of code, which the lib does not have.
2. base = colorIndex(max W of the cell's columns) (layer 1, `wbuf`).
3. W4: if the frame has clip columns, `layer2` is set and every pixel of the cell lies inside an opening
   (`L.in(x, y)` for all its columns and rows): base = n (the layer-2 "index", farther than every ramp entry); with
   `layer2 = "depth"` base = colorIndex(largest layer-2 W `L.w2` of the cell's columns) instead (no surface behind: n − 1).
4. Sprites: every pixel a blit writes (mask bit 1, inside the viewport, visibility test passed, set or cleared) marks its
   cell with colorIndex(W of the sprite); per cell the smallest mark counts (nearest sprite).
5. index = min(base, mark); colour = ramp[index], index n = layer2.

Precedence that follows: inside an opening any visible sprite wins (also one seen through the opening, with its own
distance colour); elsewhere a sprite wins only if its ramp index is smaller than the column's; the layer-2 colour also
applies to cells inside the opening that contain pattern lines of the opening face itself (e.g. the cross of the demo
window, which then is dark blue, its frame not).

### DWG and VRAM

Header 36–37 = offset of the colour table (0 = none). Colour table (20 bytes): 0 n, 1 layer-2 colour ($FF = none, $FE =
"depth"), 2–3
attribute offset of the origin `(origin div (8 stride)) · stride + origin mod stride`, 4 AH, 5–11 thresholds t_1 … t_7
(W high bytes), 12–19 ramp (8 bytes). Directly behind the table the **work area** of VW · AH zero bytes (part of the DWG
file and its length; the CLI's $6000–$7FFF check includes it): the lib keeps the sprite / opening marks there.

VRAM: two attribute areas given by the game, **SCREENSET P2 / P3** (attribute area of page 0 / 1, the R20/R21 value). The
lib writes only the VW × AH cells of the viewport (attribute area + offset + r · stride + c) on the hidden page; GEOMSET
P1 does not change the attribute offset (it always comes from the DWG). Page flip: R12 (+ R13) and directly behind them
R20 and R21 of the shown page. No extra vertical-blank wait: when the page low bytes are equal, R12 and R20/R21 are
written back to back (≈ 3 accesses, ≈ 20 µs); if the frame start latch fell between them, one frame would show the new
bitmap with the old attributes (not seen in the tests; the latch window is ≈ 0.1 % of a frame). Demo: pages 0 / 16 384,
attributes 32 768 / 34 816 (`vmf 32768,15,4096` fills both white, `rgo 25,192` = bitmap + attributes, `attr 32768`),
view origin 1 282 (line 16, byte 2), frame `vdr 14,14,292,148,1` / `vdr 12,12,296,152,1`.

### Lib

- **GEOMSET** (`clgeo`, `clexr`, color.s): copies the table to `clt` (WBSS), work area address `clwk`, builds `chi`
  (256 bytes: ramp index per W high byte) and the work area row pointers `exrl/exrh`, patches the blit sites on (jsr,
  branch offset 0) or off (bit abs, branch over the mark store). `cl_on` bit 7 = colour.
- (`layer2 = "depth"`, `rcol2` per cell instead of n: see "Grey ramp, layer-2 depth colour, thick edges".)
- **Render** (sim65-tested): `rcol0` after `rspr`: mark ranges `elo/ehi` (per cell row: cells [lo, hi) that may hold
  marks) empty, `colc[c]` = chi[largest W high byte of the cell's columns] (`CMAXH` per mode). Blit (mode files): per
  sprite `spc` = chi[W high] + 1 and the mark ranges of its cell rows (visible bytes b_bf … b_bl), per line the row pointer
  `ex_p` (double: when b_r crosses a cell row; hires: patched operand per line); at the three write sites of the double
  blit (one in hires) `lda spc / sta (ex_p),y` into the work area: painter order is ascending W, so the last store is the
  smallest index. `rcol2` after `rdraw` (W4 frames with layer-2 colour): for the cells inside [cmin, cmax] whose columns are
  all clip columns, rows r0 = ⌈max OYT / 8⌉ … r1 = (min OYB = VH ? AH : min OYB >> 3) get bit 7 in their mark (+ range).
- **Transfer** (`xattr`, xfer.s, after the bitmap rows, inside the SEI section): row 0 = the column colours as runs
  (R31 = colour, R30 = n − 1 for n ≥ 2, R24 bit 7 still 0 from the bitmap rows); copy mode (R24 bit 7), R32 once; rows
  1 … AH − 1 by block copy from row 0 (R19, R18 only if the high byte of the update address changes, R33, R32 only if row 0
  + VW crosses a page, R30 = VW); R24 as found; then per cell row the marks in [elo, ehi): $80 = layer-2 colour,
  $80 | m = ramp[m − 1], m < $80 = ramp[m − 1] if m − 1 < colc[c] (else the copied colour stays); runs of written cells
  share one R18/R19; every mark read is cleared (the work area is zero between frames, like the frame buffer).
- Not in the access counter build (`-DXCOUNT`, vice_wire): that build counts the bitmap transfer of `encodeVdc` only and
  has no `xattr` (code space; the counter calls `xc1` / `xc2` now, 3 bytes per site instead of 7 per count).

Memory (section 8 changed): double build `MAXNC` = 320 (NC = width_px / 2 ≤ 320): WTAB = wl (320), colour RAM `clram`
(192, the rest of that page: colc 64, elo 25, ehi 25, exrl 25, exrh 25), idb (320, page-aligned), wh (320), rowl, rowh,
tpl/tph/tsm, then **lb8, hb8** (transfer tables, built by INIT `lbinit` in LOW instead of 512 bytes of code in XFERX) and
**chi**, ending at $F40F as before. Hires build: WTAB unchanged; lb8/hb8/chi at $FC00/$FD00/$FE00 (the R shift tables are
double only), `clram` = wl + 384 (unused because colour needs NC ≤ 256). W3V+84 … 89 (temporaries, `spc`), WBSS
`cl_on`, `clwk`, `clt` (23 bytes). SCREENSET copies P0 … P3 to pg0, pg1, ap0, ap1 with one loop.

### Tests

- `sim_view.js`: new configs `demo-col`, `demo-styled-col`, `demo-styled-col-spr` (demo view with its `[color]`) and
  `hires-styled-col-spr` (viewref, hires 256 × 148, origin 1 280, 3 animation steps: the last cell row is partial). After
  every render the harness dumps colc, elo/ehi and the work area, decodes them with the rule of `xattr` and compares with
  `render().attr`; a mark outside its row range is an error; then it clears the work area. Default (896 frames each, VIEW
  path for the configs without sprites) and `--full` (3 528 direct + 10 928 VIEW frames for demo-styled-col; 3 528 for the
  -spr configs): bitmap, masks and attributes all equal. The 11 configs without colour stay byte-identical.
- `vice_demo.js` compares $0000–$8FFF (both bitmaps and both attribute areas) at every prompt; the model fills the
  attributes white (demo.bas) and writes `attr` per VIEW. `--nocolor` builds the demo without `[color]`.
- `vice_wire.js --mode full` (plain and counter builds): hires, double, small 67/67 equal (monochrome).
- Z64K (`vice_demo.js --sprites --styles --z64k --at 0,12,21,34`): start room (window: cyan frame, dark-blue cross inside the
  opening), corridor north (white near, cyan, blue far), arch from two cells (goblin behind it dark blue), courtyard from
  the arch (goblin at Z 3 light blue, far wall and windows dark blue, near reveals white). Z64KShot already writes RGBI
  indices; `rawToPng` maps them with the RGBI palette.

### Measurements (2026-11-29, ae02b7c + working tree)

sim65 render, `sim_view.js` default subset (896 cases), avg cycles per render (render side only; the attribute transfer is
not in sim65):

| config | without colour | with colour | colour cost |
|---|---|---|---|
| demo | 73 043 | 75 647 (`demo-col`) | +2 604 (+3.6 %) |
| demo-styled | 128 044 | 132 290 | +4 246 (+3.3 %) |
| demo-styled-spr (10 test objects + items) | 273 814 | 285 471 | +11 657 (+4.3 %) |

Split (prof_view, demo-styled-col, every 4th case, before the last two steps below): colc ≈ 2 200 (`CMAXH` ≈ 50 per cell),
row pointers ≈ 940 (now at GEOMSET), opening cells ≈ 2 100 per frame on average (W4 frames only; now only the cells in
[cmin, cmax], ≈ −900 measured for both), sprite marks ≈ 9 cycles per written byte + ≈ 10 per line.
Monochrome DWGs (no attribute work, the patched sites cost a taken branch per written sprite byte and a `bit abs` per sprite
line): demo-styled 127 814 → 128 044 (+0.2 %, mostly code layout), demo-styled-spr 271 930 → 273 814 (+0.7 %),
double-spr ≈ 297 900 → 301 232 (+1.1 %).

Attribute transfer (model statistics, demo-styled-col, all 3 752 frames): ≈ 81 VDC accesses per frame (row 0 7.6 instead of
36 literal, copies 57, exceptions 14.3 for 11.2 cells, R20/R21 2). In VICE (≈ 60 CPU cycles per access) ≈ 3.5–4 ms per
frame incl. the block copy time (≈ 1.3 µs per byte, 612 bytes) and the CPU work; Z64K / real VDC ≈ 15 µs per access.

VICE `vice_demo.js --sprites --styles --blitz` (72/72 prompts equal incl. attributes): **347 ms per animated key**
(steps 329, turns 404); baseline at ae02b7c 328 (310 / 385): +19 ms per key (+5.8 %), ≈ 8 ms per drawn frame (2.4 frames
per animated key in this tour). Steps on the way: first version 351 ms; without the attribute transfer (`-DNOXATTR`,
measurement build) 337 ms, i.e. render ≈ 9 ms and transfer ≈ 14 ms per key; row 0 as runs + conditional R18/R32 348 ms;
row pointers at GEOMSET + opening cells only in [cmin, cmax] 347 ms. The target of ≈ 3 ms per frame is **not reached**:
VICE's VDC access time makes the 81 accesses ≈ 2.6 ms alone, the colour pass of the render ≈ 1.8 ms.

Free code bytes after W5 (before: double XFERX 146, XFER 100, CODE 106, LOW 67):

| segment | double (dbew.lib) | hires (dbew-h.lib) | counter builds (double / hires) |
|---|---|---|---|
| XFERX ($9F40–$AFFF) | 1 | 18 | 326 / 343 (no `xattr`) |
| XFER ($B000–$B3FF) | 15 | 8 | 15 / 8 |
| CODE ($B400–$DFFF) | 1 | 67 | 1 / 67 |
| LOW ($1300–$1BFF) | 3 | 3 | 3 / 3 |
| WBSS ($E000–$E7FF, variables) | 30 | 10 | |

Code moved for space: lb8/hb8 tables → RAM (INIT), `lbinit` → LOW, `clgeo` → CODE, `rcol0`, `exln` (double), `hexln`
(hires) → XFER, `xext` → LOW (`rcol2`, `clexr`, `xattr` and the blit hooks are in XFERX), the page extent pointers of `wx_xfer` from a table (−15 bytes), GEOMSET
offset loop `cpx #6` (−6 bytes), the blit site patching inside `clgeo` (one macro per mode).

Not done / open:
- The exact 16-bit threshold compare (rule 1, ≈ 110 bytes).
- Fewer copy accesses: copying whole rows with the stride (one overlapping block copy that replicates row 0) would write
  the attributes outside the viewport (UI) and was not built; skipping rows whose colours are unchanged on that page
  would need the last colc per page (2 × 64 bytes RAM) and rarely hits during animation.
- `CMAXH` (≈ 50 cycles per cell) could use a per-cell maximum kept by the depth pass (render core change).

## Turns in 2 steps, adaptive step frames (2026-11-29, on top of 9b84447, working tree)

User decisions: (1) turns always in 2 animation steps: demo `[anim] turn_steps = 2` (`step_steps` stays 3): a turn has 1
intermediate frame (45°), the turn-around 3 (45°, 90°, 135°); DWG poses T + 2 (S − 1) = 6 (turn 0°, 45°, fwd 1/3, 2/3,
strafe 1/3, 2/3), data change only (`poseList`, GEOMSET and `animpose` were already generic in T). (2) Adaptive step
frames, decided by the lib (not BASIC), deterministic and reproduced by the model.

### Rule (normative: `animFrames`, `animPose`, `adaptive`, `blitVisible` in `wire.js`)

- `[anim] adapt_sprites = N` (0 … 255, default 0 = off; N > 0 needs `step_steps` ≥ 3) → DWG header byte 15. Demo: N = 1.
- Counter: every `VIEW` starts with nbl = 0; a sprite counts if its blit reaches the line loop, i.e. at least one of its
  destination bytes inside [0, VW) has a visible column (W ≥ wbuf[x], or W4 clip column with W ≥ w2[x]). Bytes: B0 = x0
  >> 3 (hires) / x0 >> 2 (double), floor; hires w + 1 bytes, double w bytes (+ 1 if x0 & 3). Rows and image mask bits are
  not looked at (a sprite whose columns are visible but whose rows are outside the view still counts; rare). Model:
  `render().stats.blits`.
- `MOVE` of a step (actions 0–3) after a VIEW with nbl ≥ N (N > 0): P3 = S − 2 instead of S − 1, and `VIEW` k shows the
  pose of k + 1 (S = 3: one intermediate frame at 2/3 of the way). Turns are not affected. In the lib:
  k' = k + S − 1 − an_n. MOVE reads nbl of the most recent VIEW; with the protocol of 7 (every move ends with VIEW 0, a
  blocked move draws nothing or only VIEW 0) that is the last final view. The model (`vice_demo.js`) takes
  `stats.blits` of the last k = 0 frame.
- demo.bas needs no change (it loops K = 1 … PEEK(3078)).

### Lib (code)

| place | change | bytes |
|---|---|---|
| GEOMSET | d_adapt = byte 15 − 1 ($FF = off: nbl > d_adapt never holds) | +8 |
| MOVE | step: `lda d_adapt / cmp nbl / lda d_steps / sbc #0` (C = 0: one less); branches reordered | +8 |
| VIEW | `sta nbl` (A = 0 already) | +3 |
| `animpose` | k' = k + S − 1 − an_n for steps | +8 |
| blit (mode_d.s, mode_h.s) | `inc nbl` after the "nothing visible" exit (once per visible sprite, ≈ 6 cycles) | +3 each |
| WBSS | d_adapt, nbl | +2 |

Space found without removing features or touching hot paths: INIT clears the WBSS pages with an `(ZP0),y` page loop
(A = 0 is kept for the parameter clear) −12; GEOMSET row group mask clear without `cpx #$FF` −2; GEOMSET format/mode errors
through near trampolines (`gfmt`, `gmode`: 13 of the 14 long branches become short) −33; double `dbl4` (16 bytes, read only by
`colvis`/`colvis2` in the render, I/O off) XFERX → CODE.

Free code bytes after the change (before, after W5: double XFERX 1, XFER 15, CODE 1, LOW 3, WBSS 30; hires XFERX 18,
XFER 8, CODE 67, LOW 3, WBSS 10):

| segment | double (dbew.lib) | hires (dbew-h.lib) | counter builds -DXCOUNT (double / hires) |
|---|---|---|---|
| XFERX ($9F40–$AFFF) | 14 | 15 | 339 / 340 |
| XFER ($B000–$B3FF) | 15 | 8 | 15 / 8 |
| CODE ($B400–$DFFF) | 5 | 87 | 5 / 87 |
| LOW ($1300–$1BFF) | 3 | 3 | 3 / 3 |
| WBSS ($E000–$E7FF, variables) | 28 | 8 | 26 / 6 |

### Tests and measurements (2026-11-29, 9b84447 + working tree)

- `node wire/test/sim_view.js --no-cycles`: all 15 configurations byte-identical to the model; new: nbl after every direct
  render of the sprite configurations equal to `stats.blits` (hires-spr 1280/1280, mean 5.55 per frame; double-spr 5.15;
  demo-styled-spr 768/768, 3.44; hires-styled-col-spr 896/896, 5.54); VIEW path with nbl set before MOVE alternately
  below / at the threshold (P3 and all intermediate frames as `animFrames`/`animPose` with nspr; demo configs N = 1).
- `vice_demo.js --sprites --styles --blitz`: 72/72 prompts equal (VRAM incl. attributes, pg_show). **Time per animated
  key: mean 292 ms (steps 302, turns 261)**; baseline 9b84447 347 ms (steps 329, turns 404). Adaptive step frames: 7 of
  33 moved step keys reduced (2 instead of 3 frames incl. the final view; these keys still take ≈ 555 ms on average, the
  heaviest goblin views of the tour). The turn gain comes from 1 instead of 2 intermediate frames.
- `vice_wire.js --mode full --plain`: hires, double, small 67/67 frames equal.
- Demo disks rebuilt (`node demo/wire/build.js`, `--blitz`): DWG 4 527 bytes.


## Slow view analysis and decision-chain audit (2026-11-29, prototypes on de49d43; built since: see "Audit A–F built")

Slowest tour keys: (13,7) facing N through the arch into the courtyard, 670-760 ms per key in VICE. Model replay of the tour (150 frames, `--sprites --styles`, colour, 2 goblins) through the lib in prof6502 (transfer on a mock VDC, 60 cycles per access), all frames equal to the model. Measured, cycles:

| frame | render | transfer | VDC accesses |
|---|---|---|---|
| key 28 final view (13,7 N) | 673 286 | 243 199 | 2655 |
| key 28 intermediate | 294 974 | 160 974 | 1328 |
| tour mean | 144 390 | 84 052 | 669 |

Causes: the arch is the adjacent face, 136 of 144 columns are clip columns (per-column layer-2 passes: odda 24-bit DDA on horizontal lines, rz2, redges2 per pixel); a goblin partly in layer 2 rebuilds the line mask per sprite line (blvm 110 k); W2 colof recomputed for the same u (≈ 1 300 cycles per call); W5 marks the 34 × 17 cells inside the opening (≈ 600 single attribute accesses); hidden opening faces still set up (≈ 9 k each).

Prototypes (byte-identical to the model: sim_view all configs, --full double colour configs, tour 150/150):

| # | change | key 28 final | tour mean per frame | demo-styled / -col-spr | bytes |
|---|---|---|---|---|---|
| A | global clip row range: sprite lines all inside → VM2 merged once, no per-line blvm | −106.6 k | −1.0 k | +186 / −462 | XFERX +57, XFER +6, WBSS +2 |
| E | redges2 reuses cls2(x+1); spanb early exit for empty range | −21.5 k | −0.7 k | −792 / −785 | XFERX +10, LOW +10, WBSS +1 |
| C | horizontal opening lines (2d = 0): skip both OSTEPs (patched jmp) | −25.9 k | −1.7 k | −1 144 / −1 109 | XFERX +32 |
| B | columns mostly inside an opening get colc = layer-2 colour, marks only outside | −25.8 k render, −34 k transfer | −0.5 k / −1.1 k | +4 / −94 | XFERX +90, WBSS +1 |
| F | oface: skip faces without any column idb = fid before the DDA set-up | −26.6 k | −1.9 k | −1 299 / −1 317 | XFER +47 |
| D | colof cache per face (3 entries) | −23.7 k | −4.3 k | −5 335 / −5 336 | LOW +57, WBSS +10 |

All six: key 28 final 916 k → 655 k (−29 %), key 28 ≈ −140 ms, tour mean −11 k per frame (−4.9 %), demo-styled −6.5 %; ≈ 290 bytes. Estimated, not prototyped: G (facc/rowof cache for shared line ends, ≈ −1.5…2 k per styled frame, ≈ 40 B), H (rz2 skip the only clip cell's face, −6.6 k on key 28), I (xfer VW ≤ 64 re-test, ≈ −1.2 k per frame, needs a second row entry), J (run-based layer-2 edges). Test gap found: a wrong boundary in A (sprite line ending at gyb) passed all parity tests. Prototypes: scratchpad audit/diffs/{A..F}.diff (session scratch, not durable).

## Set-up loader (2026-11-29, on top of a0687b3, working tree)

User decision: code that runs only at set-up leaves the resident lib and goes into a loader file that is loaded once,
executed for the set-up and then no longer needed, so that its memory is used again.

### Design

- **Place: bank 1 `$8000–$9F3F`**, the frame buffer area (8 000 bytes). Nothing else uses it before the first `VIEW`: the
  frame buffer, the W4 buffers (`$9600–$9F0F`) and the colour work area are written by the render only. The loader file
  `dbew.ini` (`dbew-h.ini` for the hires build) is a PRG with load address `$8000`, built from the same sources as the lib
  (segment `LDRSEG` = `LDR` in `wire/wlib.cfg`, header `LDRHDR`; ld65 writes `<output>.ini`, `wire/build.sh` renames it).
  Double build 1 699 bytes, hires 1 652 (`.assert` against `$9F40`). In the sim65 harness the segment is `WLDR` at `$8000`
  inside the image (`wire/test/sim/wsim.cfg`).
- **Frame buffer clear moved to the first VIEW.** `GEOMSET` cannot clear the frame buffer any more (the loader lies there and
  `SPRITESET` follows `GEOMSET`). `wv_render` starts with `lda FB / bne rfbclr` (7 cycles per render): a nonzero first byte with
  the signature `"DBW"` at `$8000` means the loader is still there, and `rfbclr` clears `$8000–$9F3F` (≈ 88 000 cycles ≈ 45 ms,
  once; this also gives OCEL = 0, which `w4geo` did before). Without the signature nothing happens (the invariant "frame buffer
  zero before VIEW" holds otherwise; only sim65 cycle runs keep frames). Because the test is the content and not a flag, a
  reloaded `dbew.ini` (for a later set-up) is always cleared again before the next frame.
- **Interface unchanged.** BASIC calls the same function numbers. `functab` entries 0, 1, 9, 12 point to `ldrcall`, which
  compares the 6 bytes at `$8000` (`"DBW"`, version, `code_end` of the resident lib) with the lib's own copy at `$B003–$B008`
  (2 bytes were added behind the entry signature) and jumps through the loader's table (`$8006 + 2 F`, addresses − 1).
  Mismatch (not loaded, cleared by a VIEW, or a loader of another build): **A = 8 (`E_NOLDR`)**, X = Y = 0, nothing changed.
  Cost: 26 bytes in CODE, 2 in XFER.
- **Use:** `bload"dbew.ini",b1` after `dbew.lib`, before `sys 3328` (INIT is in the loader); then MAPINIT, GEOMSET,
  SCREENSET, SPRITESET; the first VIEW ends the set-up. A later set-up (other map, other DWG, new sprite set, after the
  40-column screen overwrote the L shift tables) loads `dbew.ini` again; the next VIEW clears it. demo.bas line 20.

### What moved (survey of everything not called per MOVE / VIEW)

| routine | was in | bytes | note |
|---|---|---|---|
| header + function table | – | 32 | |
| `f_init` (WBSS clear, parameters) + `e_format`/`e_mode` | CODE | 72 | INIT |
| `lbinit` (lb8/hb8 of the transfer) | LOW | 39 | INIT |
| `p0_zp0`, `chkeq`, `ldacc`, `chkw`, `addtab` (`engine/map.s`, `.ifdef WIRE` segment switches; `dbe0.2.lib` byte-identical) | CODE | 91 | set-up helpers |
| `f_mapinit`, `mtiles`, `offtab` (map.s) | CODE | 591 | MAPINIT |
| `w_geomset` (+ `gmode`/`gfmt`), row table only, no frame buffer clear | CODE | 407 | GEOMSET |
| `qsinit` (quarter squares $F500) | LOW | 74 | GEOMSET |
| `clgeo` (colour table, chi, blit sites), `clexr` (work area rows) | CODE, XFERX | 112 + 31 | GEOMSET |
| `w4geo` with the **opst build** (was done lazily by `w4pose` in the first render after GEOMSET, flag `opok` removed) | XFER | 64 | GEOMSET |
| `w_spriteset` | XFER | 127 | SPRITESET |
| `blsinit` (R/L shift tables, double) | XFERX | 38 | SPRITESET |
| `eqtab` (header magics) | CODE | 21 | |

Kept resident on purpose: `SCREENSET` (32 bytes; it also resets the page extents, which a game may call during play after
drawing over the view), `ITEMSET`, `SETPOS`, `SETCELL`, `SETITEM`. Not moved: per-frame header reads (`w2pose`: style table,
hz256; `w4pose`: openings flag) — they would need render changes and cost only ≈ 100 cycles per frame.

Free bytes, normal build (before → with the loader; freed):

| segment | double (dbew.lib) | hires (dbew-h.lib) |
|---|---|---|
| XFERX ($9F40–$AFFF) | 14 → 83 (+69) | 15 → 46 (+31) |
| XFER ($B000–$B3FF) | 15 → 221 (+206) | 8 → 211 (+203) |
| CODE ($B400–$DFFF) | 5 → 1 238 (+1 233) | 87 → 1 314 (+1 227) |
| LOW ($1300–$1BFF, bank 0) | 3 → 116 (+113) | 3 → 116 (+113) |
| WBSS ($E000–$E7FF) | 28 → 29 (+1, `opok`) | 8 → 9 (+1) |

`dbew.lib` 16 491 → 15 340 bytes, `dbew.lo` 2 303 → 2 190, new `dbew.ini` 1 701 (with the load address).

### Tests (loader alone)

`sim_view.js --no-cycles`: all 15 configurations byte-identical (the direct and cycle runs clear `$8000–$9F3F` in the scene,
`setupD`, so no render pays the clear; the VIEW path runs the lib's own clear). New check per build: the image holds the
signature at `$8000`; set-up, first VIEW frame equal to the model and the frame buffer area behind the frame zero; then
GEOMSET, INIT, MAPINIT, SPRITESET return 8 and SCREENSET 0; after writing the loader back GEOMSET and VIEW work again (and
clear it). Mutation check: with the clear disabled the VIEW path fails (row 0 byte 0 = $44). `vice_wire.js --mode full
--plain --variant demo,hires`: 67/67 each. `prof_view.js` clears the area after its set-up.

## Audit A–F built (2026-11-29, on top of the set-up loader, working tree)

The six prototypes of "Slow view analysis and decision-chain audit" (A global clip row range for the blit, B layer-2 colour
for mostly-inside cell columns, C horizontal opening lines without DDA steps, D colof cache per face, E redges2 reuses cls2,
F oface skips hidden opening faces) built as prototyped. Changes against the prototype diffs: D's cache (`cqn`, `cqu`,
`cql`, `cqh`, 10 bytes) lies at `W3V+90 … +99` ($FBDA–$FBE3, free table RAM behind the W3 scalars) instead of WBSS, because
the hires WBSS has only 9 bytes; the rest (A `gyt`/`gyb`, B `clt` + 1, E `c2x`) is in WBSS. The XFERX code of the
prototypes (+189 bytes) did not fit the 83 free bytes; the render-only part of `w4.s` that was in XFERX (clip-column DDA
`odda`, `rz2`, `redges2`, `cls2` …, ≈ 1 100 bytes) moved to CODE, which the loader had freed (it runs with I/O off).

**New test for A's boundary** (`sim_view.js`, "sprite lines at the opening rows"): views facing an arch with gyb < VH
(demo-styled-col-spr at 13,8 N: clip columns 49 … 111; hires-styled-col-spr at 13,7 N and 13,8 N), an object 1–3 cells ahead
behind the arch, a synthetic SW set with one opaque **black** image per (first line, line count) whose first / last lines
lie at gyt − 1, gyt, gyt + 1 and gyb − 1, gyb, gyb + 1 (gyt = max OYT, gyb = min OYB from the model's layer 2). 36 + 111
frames, bitmap and attributes equal; 14 / 43 of them have all lines inside (the merged path). Why the old tests missed the
off-by-one: in the demo views mostly gyb = VH (the merge cannot overrun), and rows gyt − 1 / gyb are the opening's outline
lines, already white, so a white sprite line there changes nothing. Mutation check: the off-by-one version (`clc` before
`adc b_nl`, accepts a last line at gyb) fails 5+ frames of the double case (row 111 byte 12: $f0 <> $ff).

### Measurements

sim65 (`sim_view.js` default subset, avg cycles per render; loader = the set-up loader alone, A–F = all six on top):

| config | loader | A–F | change |
|---|---|---|---|
| demo | 72 981 | 72 985 | 0 |
| demo-styled | 126 909 | **118 513** | −8 396 (−6.6 %; audit forecast −8 380) |
| demo-styled-spr | 269 903 | 260 765 | −9 138 (−3.4 %) |
| demo-col | 75 567 | 75 605 | +38 |
| demo-styled-col | 131 109 | 122 622 | −8 487 (−6.5 %) |
| demo-styled-col-spr | 281 545 | **272 315** | −9 230 (−3.3 %; forecast −9 103) |
| hires / double | 101 075 / 90 363 | 101 038 / 90 365 | 0 |
| hires-styled / double-styled | 192 070 / 168 684 | 178 479 / 156 024 | −7.1 % / −7.5 % |
| hires-spr / double-spr | 489 150 / 301 506 | 489 212 / 301 084 | 0 / −0.1 % |
| hires-styled-spr / double-styled-spr | 591 954 / 387 996 | 578 427 / 374 273 | −2.3 % / −3.5 % |
| hires-styled-col-spr | 631 464 | 618 021 | −2.1 % |

All 15 configurations byte-identical (bitmap, masks, attributes, nbl); `--full`: demo-styled-col 3 024 direct + 8 196 VIEW
frames, demo-styled-col-spr 3 024 direct, all equal.

VICE `vice_demo.js --sprites --styles --blitz` (72/72 prompts equal incl. attributes): **mean 268 ms per animated key
(steps 277, turns 241)**; baseline de49d43 280 ms (290 / 251). Slowest keys now 608 / 557 / 552 ms (keys 29 S, 22 W, 33 W,
all at 13,7 N through the arch with goblins), before 760 / 675 / 671 ms (≈ −150 ms each; audit forecast ≈ −140 ms). Then
498, 476, 465, 464 ms (6,12 E; 10,11 N; 7,12 E; 13,6 N). `vice_wire.js --mode full --plain`: hires, double, small 67/67
(100.7 / 85.0 / 91.2 ms per VIEW, CIA); counter builds (`-DXCOUNT`) 67/67 each.

Free bytes after A–F (normal build; counter builds `-DXCOUNT` in parentheses where different):

| segment | double (dbew.lib) | hires (dbew-h.lib) |
|---|---|---|
| XFERX ($9F40–$AFFF) | 1 014 (1 339) | 1 018 (1 343) |
| XFER ($B000–$B3FF) | 168 | 158 |
| CODE ($B400–$DFFF) | 118 | 194 |
| LOW ($1300–$1BFF) | 49 | 49 |
| WBSS ($E000–$E7FF) | 25 (23) | 5 (3) |
| LDR ($8000–$9F3F, dbew.ini) | 6 301 | 6 348 |

## Grey ramp, layer-2 depth colour, thick edges (2026-11-29, on top of 40d09e7)

User decisions 2026-11-29 (approved look; the model is normative, `colorize` and `edges` in `wire.js`):

1. Colours only white / light grey / dark grey: `demo/wire/view.toml` `[color] ramp = [15, 15, 14, 14, 1, 1]` (Z < 2.5
   white, < 4.5 light grey, else dark grey).
2. `[color] layer2 = "depth"` (DWG colour table byte 1 = `$FE`): a W4 cell completely inside an opening (rule 3 of W5) gets
   base = colorIndex(largest layer-2 W `L.w2` of the cell's columns) instead of the fixed index n; no surface behind
   (`L.w2` = 0): n − 1. Sprites as before: index = min(base, mark). A numeric `layer2` (fixed colour, index n) and no
   `layer2` work as before.
3. Window cross removed (`[styles.3]` lines: frame only; data only).
4. Thick vertical edges: `[viewport] thick_edges = 2.5` (cells) → DWG header byte 35 = round(K / (thick_edges · 256)),
   a W high-byte threshold (0 = off). In `edges()`, at a vertical edge between two planes (`else if (id || id2)`, edge
   column xe = the one with the larger W) with (W[xe] >> 8) ≥ byte 35, a second column xs = xe − 1 (edge in x) or
   xe + 1 (edge in x + 1), i.e. inside the nearer surface, gets the same rows y0 … y1 when 0 ≤ xs < NC. This applies to
   the main pass and to the W4 layer-2 pass (W = `L.w2`, pixels clipped by `L.in` like every layer-2 pixel). Pattern
   lines, opening outlines and the floor / ceiling edges stay one column wide.

### Lib

- **GEOMSET** (`thgeo`, loader, before `clgeo`): byte 35 → immediate of `cmp #thick` at `thc0`, `thc1`, `thc2`; the jumps
  `thj0` / `thj1` (render.s `escan_xe0` / `escan_xe1`, after `vedge`) and `thj2` (w4.s `re2_d`, after `vr2`) point to
  `thk0` / `thk1` / `thk2`, or with byte 35 = 0 to the normal continuation (`escan_new`, `re2_n`). The decision is made
  once per GEOMSET; a DWG without thick edges pays one `jmp` per vertical edge (`escan_xe0` had that jmp already).
- **Main pass** (`thk0`, `thk1`, XFERX): the W high byte of the edge column comes from the run class (`ccl8:ccl` for x,
  `ncl8:ncl` for x + 1, class = W >> 7) as `lda ccl8 / lsr / lda ccl / ror`, no extra table reads or patched sites.
  The column x − 1 / x + 2 is derived from `zxb` / `zmsk` of the edge column (`THKL` / `THKR` of the mode file: mask
  shifted by one column; 0 → previous byte with `PMLAST0` / next byte with `PMSTART0`); bounds: byte 0 for x − 1, byte VW
  for x + 2 (NC = PPC · VW). Rows: `vedge` again with the same top / bottom (`ct`/`cb` or `nt`/`nb`); `vrun` keeps the
  row group masks.
- **Layer 2** (`thk2`, XFERX): OW2H of the edge column ≥ thick → column o_x − 1 (edge in o_x; none at 0) or o_x + 2
  (none at 256), only if OCEL ≠ 0 (a non-clip column has OCEL = 0, also beyond NC), rows again from o_t / o_b
  (`r2rows`, now a subroutine shared with the edge itself; `vr2` clips them to the opening).
- **Colour** (`rcol2`, color.s): byte `$FE` no longer counts as "no layer-2 colour" (the test is `cmp #$FF`). Per frame
  `c2l` (W3V+86, was free) = `$FF`; with "depth", per cell that passed the all-clip-columns test, `c2l` = chi[largest OW2H
  of its columns] (one `bit cl_l2` per cell; a fixed colour skips the loop). Mostly-inside cell columns (audit B):
  colc = min(n, c2l) (fixed: n, as before; depth: c2l). Inside rows of the other cells: mark = $80 | min(m, c2l + 1)
  computed as (m − 1 mod 256) vs c2l, i.e. a fixed colour still stores $80 | m ($80 without a sprite = layer-2 colour)
  and "depth" stores $80 | (c2l + 1) or the nearer sprite. `xattr` (transfer) and the mark encoding are unchanged.

### Tests

- `sim_view.js`: the `demo*` configs follow `demo/wire/view.toml` (grey ramp, `layer2 = "depth"`, thick edges 2.5, no
  window cross). New: `hires-styled-dep-spr` (hires 256 × 148 colour view with the grey ramp, "depth", thick edges 2.5)
  and `demo-styled-l2-spr` (demo view with the old fixed layer-2 colour 2 and old ramp, no thick edges). Fixed layer2 +
  thick 0: `hires-styled-col-spr`, `demo-styled-l2-spr`; thick 0 without colour: hires, double, hires-styled,
  double-styled (+ -spr). All 17 configurations byte-identical (bitmap, masks, attributes, nbl). The boundary test
  ("sprite lines at the opening rows") also runs on `hires-styled-dep-spr` (111/111). `--full --no-cycles`:
  demo-styled-col 3 024 direct + 8 196 VIEW frames, demo-styled-col-spr 3 024, hires-styled-dep-spr 3 528, all equal.
  Loader check, E_MODE / limit checks unchanged and green.
- Mutation checks (each must fail): `thk2` off → demo-styled-col and hires-styled-dep-spr fail (layer-2 thick pixels);
  `thk0`/`thk1` off → demo and hires-styled-dep-spr fail; "depth" loop skipped → attribute failures in both colour
  configs.
- VICE `vice_wire.js --mode full --plain`: hires, double, small 67/67 equal (100.5 / 84.8 / 90.9 ms per VIEW, CIA
  100.8 / 85.0 / 91.2 ms; before 100.7 / 85.0 / 91.2 ms CIA). The counter builds (`-DXCOUNT`) link.
- VICE `vice_demo.js --blitz --sprites --styles`: all 72 prompts equal incl. attributes.
- Z64K (`vice_demo.js --sprites --styles --z64k --at 0,7,13,22,29`): start room (window frame without cross, near corner
  with a thick white edge), corridor (light grey end wall), the arch at 13,7 N with the goblin behind it (goblin, far wall and
  windows behind the opening light grey by depth, arch edges thick white), the goblin close (white). PNGs in the session
  scratchpad `greyz/` (not kept).
- `dbe0.2.lib` byte-identical (md5 2757b277…).

### Measurements (2026-11-29, 40d09e7 + working tree)

sim65, `sim_view.js` default subset, avg cycles per render. "A–F" = the recorded numbers of "Audit A–F built" (the demo
configs there use the old view: cyan ramp, fixed layer 2, window cross, no thick edges, so they are not the same scene);
"no thick" = the same lib and view with `thick_edges` removed (temporary configs, measured once):

| config | A–F (old view) | now | no thick | thick cost |
|---|---|---|---|---|
| demo | 72 985 | 75 944 | 72 989 | +2 955 (+4.0 %) |
| demo-styled | 118 513 | 113 898 | 111 857 | +2 041 (+1.8 %) |
| demo-styled-spr | 260 765 | 256 087 | – | – |
| demo-col | 75 605 | 78 530 | – | – |
| demo-styled-col | 122 622 | 118 352 | 116 311 | +2 041 (+1.8 %) |
| demo-styled-col-spr | 272 315 | **267 985** | 265 944 | +2 041 (+0.8 %) |
| demo-styled-l2-spr (fixed layer 2, no thick) | – | 265 684 | | |
| hires / double | 101 038 / 90 365 | 101 048 / 90 371 | | |
| hires-styled / double-styled | 178 479 / 156 024 | 178 466 / 156 025 | | |
| hires-spr / double-spr | 489 212 / 301 084 | 488 748 / 300 981 | | |
| hires-styled-spr / double-styled-spr | 578 427 / 374 273 | 577 986 / 374 170 | | |
| hires-styled-col-spr (fixed layer 2) | 618 021 | 617 638 | | |
| hires-styled-dep-spr | – | 619 483 | 618 021 | +1 462 (+0.2 %) |

The removed window cross saves ≈ 6 700 cycles per styled demo frame (demo-styled 118 513 → 111 857 without thick edges).
Cost of "depth" against a fixed layer-2 colour: demo-styled-col-nt-spr 265 944 vs demo-styled-l2-spr 265 684 (+260), hires
618 021 vs 617 638 (+383). The configurations without thick edges and colour are unchanged (±0.1 %, code layout); the
thick code lies at the end of XFERX so that the blit code does not move (a first placement before `w4.s` shifted it and
cost ≈ +1 100 cycles in the hires sprite configs).

VICE `vice_demo.js --blitz --sprites --styles`: **mean 266 ms per animated key (steps 275, turns 239)**; baseline 40d09e7
268 ms (277 / 241). Slowest keys 590 / 558 / 554 ms (keys 29 S, 22 W, 33 W, at 13,7 N through the arch with goblins), before
608 / 557 / 552; then 510, 487, 467 ms (6,12 E; 10,11 N; 7,12 E), before 498, 476, 465. The thick edges (≈ +1 ms per frame)
and the removed cross (≈ −3 ms per styled frame) roughly cancel.

Free bytes (normal build; counter builds `-DXCOUNT` in parentheses where different):

| segment | double (dbew.lib) | hires (dbew-h.lib) |
|---|---|---|
| XFERX ($9F40–$AFFF) | 1 014 → 793 (1 118) | 1 018 → 799 (1 124) |
| XFER ($B000–$B3FF) | 168 | 158 |
| CODE ($B400–$DFFF) | 118 → 136 (`r2rows` shared) | 194 → 212 |
| LOW ($1300–$1BFF) | 49 | 49 |
| WBSS ($E000–$E7FF) | 25 (23) | 5 (3) |
| LDR ($8000–$9F3F, dbew.ini) | 6 301 → 6 229 (`thgeo`) | 6 348 → 6 276 |

## Camera behind the cell centre, depth 4 (2026-11-29, on top of 01d6b72)

User decision: standing directly in front of a wall should show more of it (top / bottom edges and, at a wall end, the side
edge); depth 4 instead of 6 for speed (level design adapts).

- `[viewport] camera_back` (cells, 0 … 0.45, default 0): the camera sits this far behind the cell centre along the view
  direction. `poseList`: (ox, oz) of every pose = step / strafe offset − camera_back · (sin θ, cos θ), i.e. turn poses
  orbit the cell centre (the end poses of a turn match the cardinal poses). View transform, culling (`cull` from ox, oz)
  and the near table are unchanged (they already take the pose origin). `cellRelevant`: minZ ≤ depth + 0.5 + camera_back,
  so `depth` still counts cells from the cell centre.
- Pose block bytes 20 / 22 = ox · 256, 21 / 23 = oz · 256 (low / high byte, signed 16; bytes 22–23 were 0). Lib: the object
  path (`render.s`, dx = 256 i + ox − ox256, dz likewise) subtracts the high bytes `ph+22` / `ph+23` instead of 0.
- Demo: `camera_back = 0.35`, `depth = 4`. The wall ahead lies at Z 0.85: full width visible (≈ 1.08 cells, both corners)
  and its top / bottom edges on rows 2 / 141 (with 0.3 they fell just outside the 144 rows). The colour and thick-edge
  classes stay the same per cell distance (wall d cells ahead: Z = d − 0.15). Goblin scales shifted by 0.35:
  [1.35, 1.85, 2.6, 3.6, 5.1]. Farthest wall: Z 4.85, ≈ 6.2 tiles wide (depth 6 without camera_back: Z 6.5, ≈ 8.3).

Measurements (sim65 avg cycles per render, demo-styled-col-spr, 768 cases): depth 6 267 985, depth 5 251 848, depth 4
234 703 (both without camera_back, measured before the decision), depth 4 + camera_back 0.35 **240 763** (−10 %). All 17
sim65 configs equal, `--full --no-cycles` demo-styled-col-spr equal; vice_wire 67/67 (hires, double, small); vice_demo
`--blitz --sprites --styles` 72/72: mean **259 ms** per animated key (was 266), steps 256 ms, turns 270 ms (was 239: turn
frames now show the near walls of the own cell, more transfer), slowest keys 508 / 468 / 458 ms (was 590 / 558 / 554).
Z64K (prompts 0, 11, 22, 29): wall ahead with its edges, corner with thick edge, arch with goblin far / near. Open: the
Z64K shot after 22 keys (13,7 N) shows bottom rows that differ from the model (floor line higher, short ticks) although
VICE compares that prompt equal; the same was visible in the shot of 40d09e7, so not new.

## Tile seams (2026-11-29, on top of 3bed604, working tree)

User request (vector demo): every wall tile visibly separated, i.e. a wall of 3 tiles in a row shows the two inner
boundaries as vertical edges, not only the outer ones.

- `[viewport] tile_seams = true` → DWG header byte 38 = `$20` (0 = off; `demo/wire` off; `demo-vector` on until the
  floor dots replaced it the same day, now off: user wants to try the dots in play first).
- Model (`render` in `wire.js`): plane id = `$40 | (b & $1F)` (near / far) or `$80 | (a & $1F)` (left / right), was
  `& $3F` (same ids for the small ranges of a, b); with seams bit 5 = parity of the cell along the plane (i for near / far,
  j for left / right). Neighbouring coplanar faces then differ in id, so the edge pass draws the boundary as an ordinary
  vertical edge (incl. the thick-edge rule); faces with equal id still never overlap (W4 clip columns, W2 visibility).
- Lib: `fidx` (render.s, LIBSEG, 11 bytes) builds the id bits for the four sides of `cellfaces`; `thgeo` patches byte 38
  into its `ora #` (`seamm`).
- Tests: `wire/test/views.js` new configs `vector`, `vector-styled-col-spr` (demo-vector/view.toml), `hires-styled-seam`;
  sim65 parity all ok (`vector-styled-col-spr` also `--full`), `demo-styled-col-spr` unchanged.
- Measurements (sim65, 768 cases): `vector-styled-col-spr` 252 341 cycles per render vs `demo-styled-col-spr` 241 755
  (+4.4 %); set row groups 273.5 vs 214.3 per frame (full set, +28 % transfer rows). VICE tour
  `vice_demo.js --game demo-vector --blitz --sprites --styles` 72/72 equal: mean **303 ms** per animated key (steps 302,
  turns 306), without seams 260 ms (steps 256, turns 270).

## Floor dots (2026-11-29, on top of the tile seams, working tree)

User request: anchor points for the eye while moving (long corridors), instead of the tile seams; like Dungeon Master's
alternating floor, but fixed to the floor cells so they move with the animation frames. User decisions: **dots only, up
to 3 cells ahead**, seams off for now.

Prototype (model only, `wire/proto/floor.js`, VDC accesses with page extents over all floor cells x 4 directions x all
poses of demo-vector): base 831 (turn) / 537 (step); tile seams 1 259 / 820; dots (4 per cell, all depths) 885 / 596;
4 dots + 1 stroke 919 / 623; 2 dots + 2 strokes 926 / 624. Forecast for the lib: +5 ms per frame, +12–15 ms per animated key.

- `[floor] dots = [[u, w], ...]` (1–8 points of a cell in view coordinates, u right, w ahead, −0.5 … 0.5 from the cell
  centre), `depth` (rows j ≤ depth, default 3). Variant 1 (map cells with (x + y) odd) = variant 0 mirrored (u → −u).
- DWG: pose header 14–15 = offset of the floor block: nfj (rows bmin … bmin + nfj − 1), grid ni × nfj words (offset of the
  cell's lists from the block, 0 = none), lists n0, n0 × (column, row), n1, n1 × (column, row). Dots outside the viewport or
  behind the near plane are dropped at bake time; row = YB formula of `edgeTables` at the dot's Z. Limits: NC ≤ 256,
  ni ≤ 16, nfj ≤ 8 (MAXFJ).
- Model (`floorDots` in `wire.js`, after both edge passes, before patterns / sprites): cells of the block inside the map
  with floor style ≠ 0 and no wall; dot (x, y) drawn unless idb[x] ≠ 0 and YB[wbuf[x] >> 7] ≥ y (255 = hidden). Floor seen
  through an opening (W4 layer 2) gets no dots (the opening face hides it).
- Lib (render.s; code and variables in XFERX): `rflinit` (from rpose: block pointer, row limit, cell masks), `rflrow` (per
  row of rfaces: flrow, flr), `rflrec` (rfaces, cell without faces in a floor row: tile record byte 4 = floor, tsm bit 7
  = no wall → bit i − amin in flm_l / flm_h), `rfloor` (after redges2: grid word → list, variant by bit 0 of
  amin + bmin + x + y + r + c, visibility by the YB class of the column, `plot`). CODE +17 bytes (rfaces branch, calls),
  XFERX now $F92 of $10C0.
- Tests: `views.js` configs `vector`, `vector-styled-col-spr` (demo-vector/view.toml with `[floor]`) and
  `hires-styled-floor-spr` (reference, fov 80, depth 4, floor depth 2); full sim65 set all ok.
- Measurements (sim65, avg cycles per render): `vector-styled-col-spr` 248 984 vs `demo-styled-col-spr` 242 495 (+6 489, +2.7 %);
  floor off costs 740 cycles (`demo-styled-col-spr` 241 755 before). VICE tour `vice_demo.js --game demo-vector --blitz
  --sprites --styles` 72/72 equal: mean **275 ms** per animated key (steps 271, turns 286), without dots 260 ms (forecast
  +12–15 ms, actual +15 ms). DWG 3 651 → 5 089 bytes.
- Build index (same day): `demo-vector/build.js` from the command line numbers its disks (`vector-demo-blitz-NNN.d81`,
  disk name "vector demo NNN", counter `demo-vector/.build-index`).

## Opening frame columns (2026-11-29, on top of "Floor dots", working tree)

User report (Z64K/VICE screenshot): dark lines from behind a window cover the window frame. Cause: the frame columns
xa = colOf(u0) and xb = colOf(u1) were clip columns; an attribute cell whose columns and rows all lay inside the opening
took the layer-2 colour (rule 3 of W5, dark grey with `layer2 = "depth"`), so the frame line in it turned dark, and
layer-2 pixels could land in the frame column itself. Fix (model `openings`, lib `odda` in w4.s): clip columns only
strictly between xa and xb; the frame columns belong to the face. Cost: a few instructions per opening face, no per-column
code; sim65 `vector-styled-col-spr` 248 984 → 248 338 cycles per render (fewer clip columns). Tests: full sim65 set all
ok, `vice_wire.js --mode full --plain` all equal, `vice_demo.js --game demo-vector --blitz --sprites --styles` 72/72
equal, mean 274 ms per animated key (steps 270, turns 285). Disk `build/demo-vector/vector-demo-blitz-002.d81`.

## Camera 0.45, wall height 1.0 (demo-vector, 2026-11-29, on top of 4ad090c, commit d4ec538)

User request: camera farther back in the cell, to see more of the walls and of floor / ceiling. `camera_back` alone (0.35 →
0.45, the parser maximum) moves the wall ahead from Z 0.85 to 0.95; it still overfills the 144 rows (half view height at Z
= 0.637 Z < half wall height 0.625 up to Z 0.98), so the gain is small. Beyond 0.5 the camera would stand in the cell behind
(the renderer would need cells behind the camera); not done. Turn poses at 0.45 show no near-plane holes (model PNGs).

Variants rendered with the model (`wire/proto/floor.js --png`, DWG bytes, VDC accesses per frame turn / step):
now (0.35, fov 65, wall 1.25) 5 089, 876 / 579; A 0.45 5 129, 895 / 566; B 0.45 + fov 75 5 663, 884 / 579; **C 0.45 + wall
height 1.0** 5 153, 801 / 489; D 0.45 + fov 75 + wall 1.1 5 663, 822 / 535. **User pick: C** (the wall ahead fits the view,
floor and ceiling visible above / below it).

Measurements (C): sim65 `vector-styled-col-spr` 252 488 cycles per render (turn poses 278 110, step poses 239 675; was
248 338), all ok; `vice_demo.js --game demo-vector --blitz --sprites --styles` 72/72 equal, mean **259 ms** per animated
key (steps 255, turns 272; was 274 / 270 / 285: shorter lines, less transfer). Z64K prompts 0, 4, 11, 22 checked. Disk
`build/demo-vector/vector-demo-blitz-003.d81`. Goblin scales and colour classes unchanged per cell distance (Z = d − 0.05).

## Turns in 3 steps, fast turns while keys wait (demo-vector, 2026-11-30, on top of 74862d4)

User report: with one 45° intermediate frame a turn sometimes looks like turning the other way (the 45° image is symmetric
between start and end). User request: one more frame for a single turn, the short variant when the turn is part of a
longer key buffer.

- demo-vector `turn_steps = 3` (poses 30°, 60°; turn-around 5 frames). DWG 5 153 → 5 840 bytes.
- MOVE (lib, no BASIC parameter; like the adaptive step frames the lib decides itself): turns while keys wait in the Kernal
  keyboard buffer (NDX `$D0` ≠ 0, read at MOVE after GETKEY took the current key) and T ≥ 3 show every second frame:
  P3 = (T − 1) / 2 or (2T − 1) / 2, frame k = turn pose 2k (T = 3: single turn 60°, around 60° / 120°). T = 2 (demo/wire)
  unchanged. Model `animFrames` / `animPose` with argument `fast`; lib `an_fast` (WBSS), CODE now $2BEF of $2C00 (17 free).
- Tests: sim65 full set all ok, VIEW path with NDX = 0 and 3 for every move (harness `wsim.c` allows writing `$D0`);
  vice_wire full all equal; vice_demo (demo-vector) 72/72 equal and `--burst 3` (type-ahead, fast turns) 25/25 equal.
- Measurements (vice_demo demo-vector, single keys): mean 286 ms per animated key (was 259), steps 255, turns **385 ms**
  (was 272: 3 frames instead of 2). Disk `build/demo-vector/vector-demo-blitz-004.d81`.

## Grating cost: scene computation vs. drawing (prototype, 2026-11-30, `wire/proto/grating.js`, not built)

Question: do gratings (style 2, non-occluding, 4 bars) slow down the scene computation or only the drawing? All 372 frames
(all poses) of demo-vector that see a grating, lib cycles (JS 6502 profiler, sim build) and VDC accesses (model, no
previous extents); A = normal map, B = grating tiles without walls (open cell):

| variant | cycles A − B per frame | accesses A − B |
|---|---|---|
| 4 bars (current) | +41 369 (≈ 41 ms; A 149 325, B 107 956) | +144 (≈ 2.2 ms) |
| 2 bars | +31 846 | +105 |
| no bars (outline only) | +21 633 | +21 |

So ≈ 22 000 cycles come from the grating faces themselves (faces that do not occlude: everything behind them is processed
too, plus their outline, the far grating face of the cell), ≈ 20 000 from rasterising the 4 bars into the frame buffer;
the transfer adds only ≈ 2 ms. Even a barely visible grating costs ≈ 30 000 cycles. Top routines of the difference:
vrun_l 7 800, qpart 3 300, lx_s 2 200, udiv_l 1 800, lxflush 1 700, cof_m 1 400, qset 1 200.

## Flat faces (2026-11-30, on top of 962077f; supersedes colOf / perspective-correct columns in W2 and W4)

User decisions: partially transparent walls as simple as possible, always flat, no perspective or depth effect inside a
face (model preview of gratings accepted); then the same for windows and arches, so the perspective code can go
(comparison renders of oblique windows accepted: frontal identical, oblique windows sit a little nearer and wider).

- Model (normative): `flatGeo(d, e0, e1)` in `wire.js`. Corner rows R(c) = rowOf at W0 (column sx0) and W1 (column
  sx1 − 1); a point t (u = 0 … 255; t = 256: the right end) lies at x = sx0 + floor(n t / 256) (n = sx1 − sx0),
  W = W0 + floor((W1 − W0) t / 256), row R0(c) + floor((R1(c) − R0(c)) t / 256). `decorate`: vertical lines at t
  with W(t) for the W tests (occluding: idb as before), horizontal lines (outline top / bottom, 'h' patterns) between
  their end points with the per-column faceW visibility; outline of non-occluding faces top, bottom, left (t = 0),
  right (t = 256). `openings`: xa = xAt(u0), xb = xAt(u1), rows ta / tb / ba / bb = rAt there. `colOf` removed.
- Lib (render.s, LOWSEG): `fpre` (per face: n, |W1 − W0| and its sign, class cache empty), `fcls` (class cache, 3
  entries per face: R0 / R1 by rowof on a miss), `frow`, `fpos` (W difference as magnitude + sign: it can exceed 16 bit
  signed), `fmul` / `fmulu` (16 × 8 bit by quarter squares), `rflat`, `fouth`, `fhline`, `fvl`, `fhl`; `rdeco` uses
  them for all faces; w4.s `ocol` replaces colpre / colof / orows. Removed: colpre, colof, udiv8, the old vline head,
  hline, outh, outv (≈ 570 bytes). LOW now $88F of $900, XFERX / CODE unchanged; WBSS +2 (fdws, fb0).
- Fixed on the way (pre-existing, first hit by the new column positions): redges2 used c2x = $FF as "no column
  loaded", but with NC = 256 column 255 is real (hires-styled, 14,7: one layer-2 edge pixel missing); now cmin − 1.
- Tests: sim65 full set all ok; vice_wire full all equal; vice_demo demo-vector 72/72 and `--burst 3` 25/25 equal;
  Z64K route to the grating (start, 24, 26, 28 keys: window frontal, grating from both sides).
- Measurements: grating prototype (`wire/proto/grating.js`, 375 frames with a grating): A − B 41 369 → **31 399** cycles
  per frame (−10 000; B, the scene without gratings, 107 956 → 105 573 since windows got cheaper too); remaining cost is
  pixel work (vrun, line loop of the outline) and one fpos + 2 frow (~1 100) per bar. sim65 `demo-styled-col-spr`
  241 862 → 239 107 cycles per render (−1.1 %); `vector-styled-col-spr` 255 853 (turn 3 poses, no baseline before).
  vice_demo demo-vector mean **283 ms** per animated key (was 286), steps 253, turns 381. Disk
  `build/demo-vector/vector-demo-blitz-005.d81`.

## Panels without reveal; two NC = 256 sentinel fixes (2026-11-30, on top of a1c210f)

User report (screenshots at 2,13 S and 3,13 S): a vertical line left of a window, sometimes drawn, sometimes not (tile
edges were rejected). Cause: the face of the neighbouring wall towards the window cell (the reveal inside the window
block) touches the window plane at its corner; the depth tie decided per pose whether its column won (an id change, so an
edge). User decision: panels are flat. Rule (model `render`, lib `nbtest` → `nbpanel` in LOWSEG): a face of an OCCLUDING
cell towards a panel neighbour (SOLID, a wall, not OCCLUDING: window, grating) is skipped, like an inner face. Arches
(walkable) keep their passage sides.

Sentinel fixes (both pre-existing, hit by the flat column positions: a single clip column 255 with NC = 256, hires):
redges2 started with c2x = $FF ("no column loaded"), now `jsr cls2` for cmin (c2x is always a real column); ropen cleared
OCEL only if cmin ≠ $FF, so a frame whose only clip column was 255 left OCEL[255] set for later frames (sprite masks /
counts differed, the bitmap edges not); now "none" is cmax < cmin.

Tests: sim65 full set all ok; vice_wire full all equal; vice_demo demo-vector 72/72 equal (mean 286 ms per animated key,
position line included); Z64K 2,13 S and 3,13 S without the line. Disk `build/demo-vector/vector-demo-blitz-007.d81`.
Test tools: prof_view `--case a/b/...` (frame sequences), `--diff`, `--cases`, `--labels`, `--wbuf` (depth buffer, W4
arrays and sprite count lib vs model); prof6502 inclusive cycles per JSR target (`cpu.incl`).

## Abyss (2026-11-30, on top of 7078091; simplified look "C" since b1f6ec9)

User decisions: first the full look (preview `wire/proto/abyss.js`: rim, bottom edges, corner verticals clipped by the
pit opening; built, b5fc1e3), then, because views with a visible pit cost 280 000-380 000 cycles and the colours did not
fit, a simplified look chosen from three model renders (A outline, B outline + far wall, C outline + short corner
strokes): **C**. From 12,8 E the pit bottom would not be visible anyway (sight line over the near rim at Z 1.95 reaches
the bottom 1.5 below the eye at Z 5.85, the far rim is at 5.95, beyond the view depth).

- `[abyss] stroke = s` (wall heights, 0.05 ... 1, default 0.3; needs `[styles]`, NC <= 256, pose rectangle <= 16 x 16)
  -> DWG byte 39 = round(16 s).
- Model (normative, `pits()` in wire.js, after the floor dots, before patterns / sprites): pit = cell of the pose
  rectangle inside the map without walls and floor style 0; cells outside the rectangle are no pit and have no walls.
  Hidden pit cells (all corners in front of the near plane, every column of their x range has a surface nearer than the
  nearest corner) draw nothing. Rim: per visible pit cell and side towards a non-pit cell without walls, line at c_bot
  between the side ends (corner table or near table). Corner strokes: lattice corners where the boundary turns and a far
  side ends, vertical line c_bot ... cs = c_bot + floor((c_bot - c_top) s16 / 16), skipped if W = 0 or behind a nearer
  surface at the corner column, and only if the camera is on the pit side of the lateral boundary line at the corner
  (ox256 vs. 256 a - 128; user report: at 13,7 E the far left stroke hung over the floor in front of the pit). Visibility of all lines: fv = not (idb and YB[class] >= y), as the floor dots.
- Lib (`wire/pit.s`, resident file `dbew.x` at bank 1 $3800-$3FFF, taken from the BASIC variables: programs end them at
  $3800 with `poke 58,56`; INIT returns E_NOX = 9 if dbew.x is missing or of another build; sim65: segment WXTRA at
  $3800): rfaces marks pit / wall cells per row (rpitc, rpwall; rpinit per pose), rpits: corner table row addresses,
  visible mask (phid, early exit), per-column floor arrays PFL / PFN at $F900 / $FA00 (sprite list area, filled by rspr
  afterwards), rims and strokes through the lib's `line` with visibility mode focc = $10 (x-major template "lda zly / sec
  / sbc (ZP0),y / cmp (ZP1),y / bcs", y-major `pvis`, vis2 off). XTRA $77C of $800.
- Fixed on the way: NC = 256 line limit (byte 0) in an intermediate version; `hires-styled-floor` (views.js) inherits
  `[abyss]` from demo-vector/view.toml, so hires with NC = 256 is covered. The demo key hook (build.js) no longer matched
  line 1 after the variable end changed: the Z64K shot runs waited for keys until their 20-minute timeout guard; the hook
  now matches any variable end and throws if it does not apply.
- Tests: sim65 full set all ok, `--full --no-cycles` vector-styled-col-spr and hires-styled-floor-spr all ok; vice_wire
  full all equal; vice_demo demo-vector and demo/wire 72/72 equal; Z64K (look of b5fc1e3) 11,8 / 12,8 / 13,8 E.
- Measurements (lib cycles per render, JS profiler, demo map): 13,8 E 226 134 (rpits 117 859; full look 381 590, first
  version 588 926), 12,8 E 209 127 (326 081), 11,8 E 204 378 (284 845), hidden pits ~0. vice_demo demo-vector mean
  **331 ms** per animated key (full look 361, before the abyss 286); demo/wire unchanged. Disk build 011.

## Floor colours (2026-11-30, on top of 99e9774)

User report: the left and the right rim of the abyss had different colours (the W5 colour of a cell column follows the
nearest surface of the column, i.e. the wall behind the floor). Rule (model `floorMark` / `colorize`, lib color.s): a
floor pixel (floor dot, abyss rim or stroke) marks its attribute cell with min(mark, fmk[r]), fmk[r] = ramp index of the
floor W at the top row y = 8 r of the cell row (first version: the bottom row; user report at 8,12 E: the far
wall's bottom line changed colour where floor dots shared its cells, the nearest floor point is lighter than the wall), W = ((y << 8) - hz256) * 4096 / c_floor (floor
division, <= 65535; none above the horizon). Sprites then overwrite the marks of the cells they write (painter order,
the last wins; the model used min before, equivalent for sprites alone). Colour = ramp[min(base, mark)] as before.

- Lib: fmk computed by GEOMSET (clfmk, loader; udiv), pfmk / pfmk_x / pfmk_a (XFERX) write the marks with min and widen
  the row's mark range (zpp low byte kept 0, the plot convention); hooks: lxflush (focc = $10, abyss lines x-major), pvis
  (abyss lines y-major), rfloor (dots). rcol0 (colc, mark ranges reset) now runs before the floor dots instead of after
  rspr. CODE $2BFF of $2C00 (1 byte free), XFERX $1021.
- Tests: sim65 full set all ok, `--full --no-cycles` vector-styled-col-spr / hires-styled-floor-spr all ok; vice_wire
  all equal; vice_demo demo-vector and demo/wire 72/72 equal; Z64K 10,12 E, 13,8 E.
- Measurements: vice_demo demo-vector mean **340 ms** per animated key (331 before; floor dots and abyss lines mark
  their cells), demo/wire 259 ms unchanged. Disk build 012; top-row variant 339 ms, Z64K 8,12 E with a uniform
  wall bottom line, build 013.

## Ladders, stairs, level links (2026-11-30, on top of a3af4c9)

User request: level changes; a wall tile with stairs down and one with stairs up; ladders to other floors through a hatch
in the ceiling or in the floor; the levels above and below are small areas leading back. Looks chosen from model renders
(model preview, two variants each): **stairs A** (a doorway; down: the stairwell ceiling falls away inside,
up: steps rising and receding), **ladders B** (with rungs). Code space: the user agreed to take it from the BASIC
variables (bank 1 is the only place for lib code: the lib runs with bank 1 mapped, bank 0 above $1BFF is VDC-BASIC and
the program).

- Stairs: plain wall styles 5 / 6 of demo-vector/view.toml (W2 pattern lines, no opening); no lib change.
- `[ladder]` (needs `[styles]`; NC <= 256): `floor` (floor style of a ladder down, 0 = none), `ceiling` (ceiling style of a
  ladder up), `hatch` (side of the square hatch, cells), `width` (rail distance, cells), `rise` (height of a ladder down,
  wall heights), `rungs` (heights, ascending, at most 8). DWG bytes 40-41 (header now 42 bytes): offset of the ladder
  block: 0 floor style, 1 ceiling style, 2 hatch half side, 3 rail half distance (1/256 cell), 4-5 c(rise), 6 rungs below
  rise, 7 rungs, 8 ... c(rung) (classes as the style lines).
- Model (normative, `ladders()` in wire.js, after the abyss, before patterns / sprites): cells of the pose rectangle inside
  the map without walls, floor style = `floor` (down) else ceiling style = `ceiling` (up), face-loop order, at most 8.
  Points as the sprites (dx = 256 i - ox256, dz = 256 j - oz256, X / Z with the exact 32-bit products >> 14; the hatch
  corners (+-h, +-h) expanded from the products), W = min(65535, floor(K 256 / Z)), column NC/2 + floor(X fx64 / (64 Z));
  a ladder with a point Z < near256 or a column quotient >= 7936 is not drawn. Hatch: closed square at c_bot (down) / c_top
  (up); visibility down as the floor dots, up: not (idb and (YT = 255 or YT <= y)). Ladder: billboard at the centre, rails
  at the columns of X -+ half distance from rowOf(W, c_bot) to c(rise) / c_top, rungs as lines between the rails (down:
  those below rise); visibility W >= wbuf. W5: every ladder pixel marks its cell with the ramp index of the centre W
  (pfmk override `fmo`).
- Lib (`wire/ladder.s`, included by pit.s, in dbew.x): rlinit (from rpinit: block, styles), rlcell (from rpitc: records
  the cell; zrec kept), rlad (rpits = rpitsa + rlad, after the abyss): per ladder 4 products (smulp), 5 points (32-bit
  sums, lshr), lwz / lsx (as the sprite code), rows by rowof, fills of PFL / PFN only over the ladder's columns (pfillf
  floor, pfillc ceiling, pfillw W >= wbuf), lines through `line` with focc = $10. pit.s: the floor fill is a subroutine
  (pfillf, range X ... pfe). color.s pfmk: `fmo` <> 0 replaces fmk[row] (+5 bytes XFERX).
- dbew.x grows to 4 KB: XTRA $3000-$3FFF (header $2FFE), programs end the BASIC variables at $3000 (`poke 58,48`; demo,
  demo/wire, vice_wire); sim65 WXTRA at $3000. Use: XTRA $F48 of $1000 (pit.s 1 998, ladder.s 1 908 bytes).
- Bugs on the way: rlinit read the block through ZP1 = zrec (the pose block rflinit still needs): every frame wrong; a
  `cpy` inside the 32-bit add / subtract loops clobbered the carry (fixed by unrolling).
- Level links (demo-vector): event type 128, parameter = link number, once in each of two maps; build.js `links()` pairs
  them (stairs: target = the one walkable neighbour, facing away; ladder: the ladder cell, direction kept) and writes the
  table to demo.bas DATA 650 ... . demo.bas: a blocked step into a link cell (stairs) changes the level at once, a step
  onto one (ladder) after its frames: bload DMP + dbew.ini, MAPINIT, SETPOS, VIEW; goblins only on the main level.
- Tests: sim65 test map with 4 ladder cells (views.js `addLadders`, also prof_view.js); `hires-styled-floor` gets
  `[ladder]` too; sim65 full set all ok, `--full --no-cycles` vector-styled-col-spr 3 528 / hires-styled-floor-spr 5 040
  all ok; vice_wire all equal; vice_demo demo/wire 72/72 (259 ms), demo-vector sprite tour 72/72, `--tour levels` (new:
  all 8 level changes) 73/73 equal; Z64K 2,12 S (ladder down).
- Measurements: a ladder in view ≈ 62 000 cycles per frame (2,10 S with two ladders: rpits 144 653 inclusive; lines 87 000
  for 19 lines, rails 41 700, projection ≈ 30 000). VICE sprite tour 384 ms per animated key (351 without `[ladder]`,
  340 at a3af4c9: stairs, link lookup). Level change in VICE 400-550 ms (stairs), 900-1230 ms (ladder, with the step).
  Not built (offered): rails and rungs as plain vertical / horizontal runs with one visibility test per column (the
  ladder's visibility is all or nothing per column), est. −35 000 cycles per ladder. Disk build 014.

### Follow-ups the same day: plain ladder runs, slanted lines, shades (build 015)

- **Ladder rails and rungs as plain runs** (user: "einfache Striche"): lvrun / lhrun (ladder.s; lvis and lhrun in XFERX)
  draw the same pixels as line() (a vertical / horizontal line has one column / one row) with one visibility test per
  column and one W5 mark per cell; pfillw removed. Measured: 2,10 S (two ladders) rpits 144 653 -> 115 386 inclusive
  (≈ −15 000 per ladder; the estimate of −35 000 was too high: hatch ≈ 17 500, rungs pixel by pixel, projection).
- **Stairs, user decision A refined:** down: doorway (wall colour), two slanted lines from its top corners to the top
  corners of a passage in the lower half (passage: verticals 0 ... 0.5 and lintel 0.5); up: the steps, above the top step
  two verticals (step width) up to the lintel. Colours: slants and steps light grey (shade 2), the inner passage dark grey
  (shade 4); "the nearer line wins" a shared attribute cell (user).
- **Slanted pattern lines** `["d", u0, v0, u1, v1]`: type 2, two 6-byte records (the second holds c(v at u1)); model
  decorate draws them like "h" with the second class at u1; lib: rdeco's dispatch is `pdisp` (shade.s), which loads the
  second class into pent+6/7 (fhl uses it for the end at u1; pent 8 bytes) and steps dq over the second record.
- **Shades** (optional last element of a style line, 0 ... 6 = ramp index the line's cells get at least): type byte bits
  4-6 = shade, bit 7 = the style has shaded lines. Model: every pattern line of such a style marks its pixels' cells with
  v = 7 − shade (max wins = the nearest line); sprites clear the mark of the cells they write; then the cells of the top /
  bottom edge rows (YT / YB of the class, columns with a surface) that have a mark get v = 7; colorize: in cell columns
  without W4 clip columns base = min(n − 1, max(base, 7 − v)), then min(base, floor / sprite mark) as before. Lib
  (shade.s, dbew.x): v in bits 4-6 of the W5 mark byte (floor / sprite mark in bits 0-3, blits overwrite the byte); hooks
  lxflush (lxmk), vline_r (vrunm: one mark per cell), y-major plot (plotm), rdeco (pdisp), wv_render's end (rcol2s:
  shsweep edge rows and clears shade bits in the cell columns of W4 clip columns (OCEL), then rcol2); xattr: a mark with
  shade bits -> xshade (index min(min(n − 1, max(colc, 7 − v)), m − 1), no write if = colc). CODE 8 bytes free again.
- dbew.x 5 KB: XTRA $2C00-$3FFF (header $2BFE), programs end the BASIC variables at $2C00 (`poke 58,44`); sim65 harness:
  MAIN $1300-$29FF, C stack $2A00-$2BFF, WXTRA $2C00. XTRA $11FE of $1400.
- Tests: test map (views.js `addLadders`) also has stair tiles (style 5 at 0,3, style 6 at 8,0); the hires colour
  configs (HCOL, HDEP) get the stair styles; sim_view's attribute emulation knows the shade bits. sim65 full set all ok;
  `--full` vector-styled-col-spr, hires-styled-col-spr, hires-styled-dep-spr (3 528 each), hires-styled-floor-spr (5 040)
  all ok; vice_wire all equal; vice_demo demo/wire 72/72 (260 ms), demo-vector sprite tour 72/72 (378 ms), `--tour levels`
  73/73; Z64K 1,5 N, 1,3 W (stairs down), 8,1 N (stairs up). Disk build 015.

### Pattern line cost, copyable patterns, fast horizontal lines (2026-11-30, measurements and prototype)

User question: draw common combinations of vertical lines (doors, windows, stairs) as patterns kept in VRAM and copied
with the VDC block copy? Measured (demo-vector view, model / JS profiler, cycles at 2 MHz):

| view | pattern lines CPU | of it h / d lines | v lines | transfer extra (accesses x 15 us) |
|---|---|---|---|---|
| arch 13,8 N | 16 827 | 7 495 | 9 189 | +234 (3.5 ms) |
| window 12,2 N | 23 341 | 15 044 | 8 091 | +162 (2.4 ms) |
| grating 17,7 N | 57 943 | 19 881 | 37 490 | +1 144 (17.2 ms) |
| stairs down 1,3 W | 87 805 | 60 885 | 26 336 | +868 (13.0 ms) |
| stairs up 8,1 N | 120 654 | 64 379 | 55 365 | +794 (11.9 ms) |

- Copying stored patterns does not fit: the lib draws into a RAM frame buffer (a vertical line costs one ora/sta per row);
  a VDC block copy is horizontal, a vertical pattern needs one copy command per row (dest, source, count: ≈ 4-5
  register accesses), patterns change size and pixel phase with the distance, and other content lies between the lines.
- Generalised: rows equal to the row above (whole view row) as one block copy each. All 3 528 views of the demo-vector
  map (every walkable cell, 4 directions, 7 poses, model): 34.7 % of the non-empty rows equal the row above; transfer
  accesses per view 449 -> 376 (−16 %, ≈ 1 ms per frame; gratings up to −1 184 accesses ≈ 18 ms); one copy per run of
  equal rows −33 %, but only with full 80-byte rows (it would overwrite anything right of the view). Not built.
- Horizontal runs already go to VRAM as fills (encodeVdc / xfer: >= 3 equal bytes = R31 + R30); in RAM a horizontal
  pattern line went through the general line routine (per pixel DDA and visibility).
- Prototype (pixel-identical; **rejected by the user and removed**, numbers kept): `fhline` -> `hfq` (shade.s): a line with ly0 = ly1 of an occluding face
  (focc = $04), no W4 clip columns this frame, NC <= 256: per column only the id test (idb = fid) and the pixel mask,
  one lxflush per byte. Gain small: stairs up 257 639 -> 244 767 cycles per frame, stairs down 199 966 -> 195 056; arch,
  window and grating views have openings (no fast path). The rest of a pattern line is geometry: fpos / frow per end
  point (≈ 1 100 cycles each; stairs up: frow 34 000, rowof 22 600 per frame). Not pursued (user): rows R0(c) / R1(c) once
  per class and face instead of per end point.

### Level question popup (demo-vector, 2026-11-30)

User decision: before a level change a popup asks (journal area mocked up too, popup chosen; screen texts in English).
demo.bas 6900-6950: keys typed ahead dropped; on both pages the covered area (bitmap lines 112-143, byte columns 6-33;
its 4 attribute rows) is saved with rectangle block copies (`VMC src,dst,28,32,28,80`) to free VRAM (45056 / 47104 ...),
cleared (`VMF ...,0,28,32,80`), framed (`VDR`), written (`VMP`, VDC character set 2, capitals only), question line
yellow; Y = yes, any other key = no; the area is copied back. Texts per link kind (build.js `links()` kind: 0 stairs down,
1 stairs up, 2 ladder down, 3 ladder up; DATA 640-645). A step into stairs asks before anything else; a step onto a
ladder asks after its frames (no: you stay on the ladder cell). Key hook builds (Z64K) hook line 6950 too.
vice_demo: the prompt with the popup on screen is not compared (not modelled); after the answer the VRAM must equal the
model again (restore checked). `--tour levels` now answers Y everywhere and N once (stairs down): 83/83 equal. Time
until the question shows: ≈ 0.29 s (Blitz). Note: Blitz! sorts lines, the interpreter does not: DATA lines must stay in
ascending order in demo.bas (the interpreted key-hook build read text DATA as route numbers: ?type mismatch in 223).
Disk build 018 (after removing the horizontal-line prototype).

### Pre-rendered pattern faces via VMC / VCL (research, 2026-11-30; not built)

User idea: draw frequent vertical-line combinations (stairs, doors, windows) from pre-rendered parts in VRAM with VMC;
then refined: compose a frontal pattern face from its unique rows plus runs of equal rows (a run = one row copied and
replicated downwards from the screen row above, `VMC dst,dst+80,w,n,80,80`), as a command list (VCL); then: pre-bake
all of it in the editor (DWG baker). Scripts (wire/proto/vmc/, all model / profiler based; timing assumptions: lib
cycles at 2 MHz from wire/test/prof_view.js (`--map FILE`, new), transfer = encodeVdc accesses x 15 us, one VMC row
136-200 us after docs/13-speed-and-limits.md of VDC-BASIC):

- `compare.mjs hall.toml [us] [--all]`: test hall (hall.toml, stairs down in the north wall). Approach (3 steps, 9
  frames) now 791 ms; with blocks for the 3 standing distances only −10 % (709 ms; the intermediate sizes are not
  covered); with all 9 sizes (`--all`) −28 % (567 ms; −31 % at 136 us per row). Strafe into the frontal position at
  distances 3 / 2 / 1 (9 frames, same sizes, 4 pixel phases): 809 -> 579 ms (−28 %; −32 % at 136 us). Per frame: the
  stairs lines cost 23-44 ms of render, the copy 4-16 ms (26-79 rows).
- `blockrows.mjs`: a stairs block has few distinct rows: distance 3: 6 x 26 bytes, 8 distinct rows (48 bytes VRAM, 8
  VCL commands); distance 2: 10 x 39, 11 (110 bytes); distance 1: 18 x 79, 20 (360 bytes). Rows equal to the row above
  only save VRAM, not time (the copy still runs row by row).
- `prebake.mjs`: pre-bake per pattern style every frontal face position of the non-turn poses (standing, forward and
  strafe frames) that lies fully on screen: 67 variants per style; VRAM of the distinct rows: grating 1.8 KB, window
  1.7 KB, arch 1.7 KB, stairs down 5.4 KB, stairs up 5.2 KB (total ≈ 16 KB of ≈ 26 KB free VRAM); 3-12 VCL commands, 17-28
  copied rows per face. Frequency in the demo-vector map (3 528 views: every walkable cell x 4 directions x 7 poses):
  14.1 % of the views show a fully visible frontal pattern face (windows 596, arch 29, stairs up 17, stairs down 4;
  gratings 0 is an artefact: non-occluding faces fail the idb test of the script). Estimated gain: window ≈ 8 ms,
  stairs ≈ 25 ms, arch ≈ 4 ms per face; ≈ 11 ms (≈ 12 %) in a frame with such a face; ≈ 1.5 ms (≈ 2 %) averaged over all
  views of this map.
- `equalrows.mjs`: generalised transfer variant (rows equal to the row above as a block copy, independent of patterns):
  34.7 % of the non-empty rows; transfer accesses 449 -> 376 per view (−16 %, ≈ 1 ms per frame); one copy per run −33 %
  but only with full 80-byte rows (it would overwrite anything right of the view).
- `patterncost.mjs`: transfer cost of the pattern lines per view (table in "Pattern line cost, copyable patterns, fast
  horizontal lines").
- Open points if it is ever built: runtime check per face (fully visible, all its columns idb = its id; non-occluding
  faces by W); sprites in front of a face would be overwritten (copy before the sprites or take the drawn path); the
  page clearing of the next frame must include the copied areas; shades / attributes pre-baked too; a new VRAM asset
  written by the editor; lib code space. Decision (user, 2026-11-30): results kept, not built; worthwhile only if the
  level design shows frontal pattern faces often (long corridors ending in doors, windows, stairs).

## Automap module dbew.am (2026-11-30)

User request: an automap module callable from BASIC that draws the map at a given size in tiles; one map cell = one
8 × 8 pixel block, the window centred on the player; which cells are shown is chosen at init (all or only seen); double
mode 320 × 200 (DCEX jam 2026 limit: < 100 000 logical pixels); own file, drawn straight into VRAM. Game logic stays in BASIC
(user rule): the module only draws and marks.

**File and call.** Fifth memory area of the lib build: `dbew.am` (`wire/amap.s`, `wlib.cfg` AMAP), bank 1 `$5800-$5FFF`
(1 095 bytes used; free in the demo memory map between goblin set `$4800-$53B1` and DWG `$6000`). Functions 17 / 18 of the
dispatcher go to `amcall` (XTRA, 25 bytes), which checks the signature (same 6 bytes as `entry+3`) and jumps through the
module's table; without the file A = 10 (`E_NOAM`). CODE +4 bytes (two functab entries). Not in the sim65 build (A = 10).
Model: `tools/js/core/amap.js` (byte-exact).

| F | Name | Input | Output |
|---|---|---|---|
| 17 | `AMINIT` | X = mode (0 whole map, 1 only cells with content bit 6 "seen"), Y = mark radius r (0 = none), P0 = glyph table in bank 1 (0 = built-in) | A = 0; 6 mode > 1 |
| 18 | `AMDRAW` | X = W cells (0 … 40; 0 = only mark), Y = H cells (0 … 25), P0 = VRAM address of the top left cell (bitmap), P1 = VRAM address of its attribute (`$FFFF` = attributes untouched) | A = 0; 5 without MAPINIT / AMINIT; 6 W > 40 or H > 25 |

**Drawing.** Window columns px − (W >> 1) …, rows py − (H >> 1) …; per cell a glyph of 8 rows × 8 logical pixels, every
pixel doubled (2 native bits: one cell = 2 VRAM bytes × 8 lines = two attribute cells, both written with the glyph's
colour). VRAM stride 80; per pixel line one address set (R18/R19) and 2 W data writes; `$FF00 = $7E` and interrupts off
inside. Glyph of a cell: outside the map, or mode 1 and bit 6 clear → 0 (blank); tile `automap_char` ≠ 0 → its low 4 bits;
else flag AUTOMAP → 1 (wall), otherwise 2 (floor). Content bit 7 (marker) ORs glyph 11 over it (colour of glyph 11). The
player's cell shows 12 + direction. Marking (mode 1, r > 0, every AMDRAW, also W = 0): bit 6 for all map cells within
Chebyshev distance r of the player (through walls; with r = 1 the walls around every visited cell). Without a working copy
(MAPINIT P1 = 0) the bits go into the loaded DMP, so a level loaded again starts unexplored.

**Glyph table** (144 bytes: 16 glyphs × 8 rows, bit 7 = left pixel, then 16 colours; built-in = `AM_GLYPHS` / `AM_COLORS`):
0 unknown, 1 wall (7 × 7 block), 2 floor (dot), 3 abyss (checker), 4 door, 5 window, 6 grating, 7 stairs down, 8 stairs up,
9 / 10 ladder down / up, 11 marker (×), 12-15 player N E S W. Colours: wall / window / grating light grey, floor / abyss dark
grey, the rest white.

**Demo (demo-vector).** AMINIT mode 1, r = 1 (line 207); AMDRAW 0 × 0 after every final view (231, 2140, 7065); key M
(6800-6820): saves the view area of both pages (bitmap 36 × 144 to VRAM 49152 …, attributes 36 × 18 to 59520 …), AMDRAW
18 × 18 over the view (bitmap +1282, attributes +162 of each page), waits for a key, copies back. Maps: `automap_char` 3-10
for abyss, door, window, grating, stairs, ladders.

**Test.** `node wire/test/vice_demo.js --game demo-vector --blitz --sprites --styles --tour automap`: the model marks like the
demo and draws the popup with `amap.js`; run 2026-11-30 (working tree on 0f91e3e): all 35 prompts equal, 5 of them with the
automap on screen. Times (VICE, Blitz): key M 648-661 ms (2 × save, 2 × AMDRAW 18 × 18), closing 89-92 ms. Marking
(AMDRAW 0 × 0 after every key): sprite tour 72/72 equal, mean 381 ms per animated key (baseline 378 ms, build 015 "Levels"):
≈ +3 ms per key. `--tour levels` 83/83 equal (mean 502 ms). Z64K shots after the keys 1, 26, 33 of the automap tour
checked by eye. Key hook builds: a `getkey` outside lines 2000 / 6950 now fails the build (the popup reads its key
through `gosub 6950`; a first version waited forever in Z64K).

**Test sim65 (2026-12-01).** `node wire/test/sim_amap.js` (≈ 5 s; finding T-major-1 of `docs/analysis/memory-review.md`): the lib is
built with `-DSIM -DSIM_AM` (`build/wire/sim/wsim-am.prg`): `amap.s` is included at `$5800` (segment `WAMAP`, `wsim.cfg`), `amcall` is the
real one with its signature check; only `vaddr` / `vput` differ in the SIM build (`.ifdef SIM` in amap.s): no VDC, the addresses go
into two lists (`$0D00` low, `$0E00` high bytes), the data bytes into a log (`$6000-$9F3F`, 16 192 bytes: bitmap of 40 × 25 cells, with
attributes at most 899 cells). The non-SIM files are byte-identical (md5 of dbew.am / .lib / .x / .lo / .ini and the -h variants
compared before / after). The map (demo-vector/map.toml with random markers and seen bits, 3 × 2, 255 × 1 / 10, 1 / 10 / 2 × 255,
254 × 11, random maps with random tile flags and automap characters) lies in place at `$4000` (6 KB). Per scene: MAPINIT, then
SETPOS / AMINIT / AMDRAW in turn; per AMDRAW the complete sequence of VRAM writes (address and 2 W bytes per line, attribute row
before the 8 bitmap lines of its cell row), the log counts, the content of the whole map (marking, bit 6) and the return code are compared
with `amapDraw` / `amapMark` (marking before drawing, W = 0 or H = 0: marking only). Cases: mode 0 / 1 × mark radius 0, 1, 2 (also 3, 255) ×
built-in / own table (`$5D00`, `$5E00`) × P1 normal / `$FFFF` at nine positions (corners, edge centres, centre) and 18 window sizes
(0 × 0, 0 × n, n × 0, 1 × 1, 40 × 25, 40 × 22, odd / even W and H), 4 directions, windows beyond all four edges of the 3 × 2 map,
marker cells, plus 120 random scenes (seed 20261201, 8-15 ops each). Errors: 5 without MAPINIT and without AMINIT, 6 for AMINIT mode > 1
(old settings kept, also with a custom table) and for W > 40 / H > 25 (nothing written, nothing marked). Result 2026-12-01: 189 scenes,
4 577 calls (2 206 AMDRAW), 7.7 MB of VRAM bytes compared, all equal; a mutated `amap.s` (marker row, loop end, range limit) is found. Not
covered: E_NOAM (10; module missing, the standard sim build returns it but is not checked), AMINIT with P0 < 256 as table address, maps
above about 2 800 cells.

## SETITEM keeps the automap bits (2026-12-01)

The memory review (docs/analysis/memory-review.md, A-minor-1) found that SETITEM stored X as the whole content byte,
so placing or removing an item cleared "seen" (bit 6) and the marker (bit 7). User decision: one behaviour for both
engines, the framework covers the common case: **content = old AND ($C0 EOR Y) OR X** (Y = automap bits to clear; 0 keeps
both). Spec and DBE side: P6-engine.md "SETITEM with automap mask". dbew assembles the same code into XTRA (the whole
SETCELL / SETITEM block, `.ifdef WIRE` only switches the segment): CODE 63 bytes free (was 4), XTRA 424 free (was 487).
Test: sim_view.js (both builds: $C0 then 5 -> $C5; 3 with Y = $40 -> $83; 7 with Y = $C0 -> 7; cell W·H -> A = 6).

## RUN/STOP ignored, RUN/STOP types ESC (2026-12-01)

The game uses the DBE keyboard helper `dbe0.2.keys` (spec P6-engine.md "Keyboard helper dbe0.2.keys"): demo.bas line 20
loads it to bank 0 `$0F90`, line 21 `sys 3984,3` (RUN/STOP does not break and types ESC), line 8995 `sys 3984,0` on
quit (8990) and in the error exits 9000 / 9100 (only after it was installed). The game ignores ESC so far. A first version
(2026-12-01, build 023) did the same with pokes in demo.bas; it moved into DBE so that every game can use it.
Tests: `vice_demo.js --esc` (one emulated press -> keyboard buffer `[27]`, interpreted and Blitz!), `--stop` (RUN/STOP
held, 72/72 prompts, interpreted and Blitz!, mean 381 ms per animated key).

## Build id over all segments (2026-12-01)

Memory review M-minor-5: the build signature (6 bytes "DBW", version, word at entry+7) used `code_end`, which only moves
when CODE changes; a stale dbew.x / dbew.am / dbew.ini after a change in pit.s, amap.s, LOW or WBSS passed the check,
and dbew.lo was checked by nothing. Now the word is **BUILD_ID** = 16-bit sum of the end addresses of every segment
(CODE, XTRA, LOW, XFER, XFERX, LDR, WBSS, WTAB, AMAP; defined at the end of wlib.s). All headers carry it (entry, dbew.x,
dbew.ini, dbew.am); dbew.lo carries it at `$1301` behind the version byte, and INIT returns **A = 11 (`E_NOLO`)** if it
differs (after the dbew.x check, A = 9). Build 025: double `$5CA5`, hires `$5C45`. LOW +2 bytes. A file of another
build whose segments all kept their lengths still passes (no checksum of the contents). Tests: sim_view
(`--full --no-cycles --only demo-styled-col-spr`) all ok; vice_wire `--mode full --plain` all equal; vice_demo
(demo-vector, Blitz!) 72/72.

## Memory plan phase 1: XTRA at $2000 (2026-12-01, build 026)

`docs/analysis/memory-plan.md` M3: the BASIC variables end at `$2000` (`poke 58,32`; measured use about 3 KB of the
7 168 bytes, see the plan), dbew.x is XTRA `$2000–$3FFF` (8 KB, header `$1FFE`, constant `XTRA_BASE` in wlib.s with a
link-time assert against wlib.cfg; the first attempt kept a hard-coded load address `$2C00` in the XTRAHDR segment and
INIT hung). Free in XTRA: 3 496 bytes (was 424). The sim65 layout is unchanged (WXTRA `$2C00`). Changed: wlib.cfg,
wlib.s, line 1 of demo-vector/demo.bas and demo/wire/demo.bas, vice_wire.js. Tests: vice_demo demo-vector Blitz! default
72/72 (mean 381 ms per animated key, unchanged), `--tour levels` 83/83 (502 ms, unchanged), `--tour automap` 35/35,
interpreted 72/72, reference demo demo/wire Blitz! 72/72; vice_wire `--mode full --plain` all equal.

## Memory plan phase 2: cold code to XTRA, MAPINIT resident (2026-12-01, build 027)

Memory plan M4 + M5. Segment switches only (no code changed), checked by a read-only analysis (no fall-through or short
branch across the boundaries): to `COLDSEG` (= XTRA in the real lib, LIBCODE in the sim65 build, whose WXTRA is only
5 KB) moved `rpose` + `neg8` (525 bytes) and `w2pose` (169) of render.s, the map functions of engine/map.s (`cell_range`
... `f_itemset`, `.ifdef WIRE` segment lines only; `dbe0.2.lib` md5 unchanged), `w_move`, `w_screenset`, `f_view`,
`animpose`, and from the loader MAPINIT with `mtiles` / `offtab`, the helpers `p0_zp0` ... `addtab`, `eqtab` and
`e_format`. `functab` entry 1 points to `f_mapinit` directly; the loader table entry 1 is 0. Double build: CODE
`$B400–$D8F4` (1 803 bytes free, was 63), XTRA `$2000–$3BED` (1 042 free), dbew.ini 1 257 bytes (was 1 946); hires CODE
`$24A9`, XTRA `$1BF0`. demo.bas line 7010 no longer loads dbew.ini at a level change (only the DMP). vice_demo.js:
the interpreted build now also counts the level question (line 6950) as a prompt, so `--tour levels` runs interpreted.
Tests: sim_view (`--full --no-cycles --only demo-styled-col-spr`, loader check now expects MAPINIT = 0 without the
loader) all ok; sim_amap all equal; vice_demo demo-vector Blitz! default 72/72 (mean 381 ms per animated key,
unchanged), levels 83/83 (502 ms, unchanged), automap 35/35, interpreted default 72/72 and levels 83/83, reference demo
72/72, `--esc` ok; vice_wire `--mode full --plain` all equal. Level change (key Y of the question to the next prompt:
DMP load, MAPINIT, SETPOS, VIEW) in VICE now 233–384 ms (8 changes, Blitz!); the recorded 400–550 ms (a3af4c9) were
taken before the question popup existed and measured the move key, so they are not directly comparable.

## Memory plan phase 3: packed data area (2026-12-01, build 029)

Memory plan M1. dbew.am moves to `$4000` (AM_BASE; wlib.cfg AMAP `$4000–$45FF`, 1.5 KB: module 1 095 bytes + room for
the view-based reveal; the sim65 layout keeps `$5800`). demo-vector/build.js packs the rest from `$4600` in order: DWG
(`view.toml` `load` is overridden), one DMP slot of the largest level (all levels load there), the sprite set
(`goblin.toml` `load` overridden; SW and DWG contents hold no absolute addresses, only the load address moves); it stops
with an error if the data pass `$8000` and prints the layout. demo.bas gets the addresses in the generated line 16
(`md` DMP, `mg` DWG, `ms` sprite set) for MAPINIT, GEOMSET, SPRITESET. Today: DWG `$4600`, DMP slot `$5D8C` (788), goblin
set `$60A0`, end `$6C50`: **5 040 bytes free** in one block (one more 2 992-byte set fits, 2 048 bytes left; three
goblin-sized sets do not fit next to this DWG). Found while testing: line 206 read the start direction at the fixed
DMP address (`peek(16394)`); a level change without its own target direction then took a wrong value; now `peek(md+10)`.
Tests: vice_demo demo-vector Blitz! default 72/72 (381 ms), levels 83/83 (503 ms; level changes 235–385 ms), automap
35/35, interpreted levels 83/83, `--esc` ok, reference demo 72/72; vice_wire all equal; sim_amap all equal.

## Memory plan phase 4: clean-up (2026-12-01, build 030)

The hires build no longer builds `dbew-h.am` (memory review M-minor-6: the module draws double-width glyphs): amap.s is
not included with `-DHIRES`, AMHDR / AMAP are optional segments, AMINIT / AMDRAW return `E_NOAM` (10) in the hires
lib; build.sh renames the `.am` file only if it exists. The double build is byte-identical (md5 of dbew.lib, .x, .am, .lo,
.ini before / after). wlib.cfg comments: XFER also holds W4 render code without I/O; dbew.x holds the COLDSEG code; the
fifth file and BUILD_ID. Tests: sim_view `--full --no-cycles --only hires-styled-col-spr` all ok; vice_wire `--mode
full --plain` (hires, double, small) all equal; Z64K shots of demo-vector after 0, 11, 22 keys checked by eye.

## Review 2 follow-up: dbew.am behind dbew.x, rpose / w2pose back, weighted build id (2026-12-01, build 032)

Second memory review (`docs/analysis/memory-review2.md`, Fable) and user decisions S2 + S3: three goblin-sized sprite
sets did not fit (944 bytes short) while the free tails of XTRA and AMAP lay unused in front of the data. **S2:** wlib.cfg
links AMAP directly behind XTRA (`start = __XTRA_LAST__`; XTRA area up to `$7FFF`), `AM_BASE = am_hdr` (sim65 keeps
`$5800`, hires has no module); demo-vector/build.js starts the data at the end of dbew.am (load address + length of the
file) instead of a fixed `$4600`. **S3:** `rpose` / `neg8` and `w2pose` (694 bytes, once per frame) are back in CODE.
**Build id:** weighted sum of the segment ends (odd weights 1 ... 17), so code moved between two segments changes it (the
plain sum stayed `$50A5` / `$50AB` over phase 1 / 2 although 2.4 KB moved); double `$053B`, hires `$EE5C`.
Double build: CODE `$B400–$DBAA` (1 109 bytes free), XTRA `$2000–$3937`, dbew.am `$3938–$3D7E`; demo-vector data: DWG
`$3D7F`, DMP slot `$550B` (788), goblin set `$581F`, end `$63CF`, **7 217 bytes free** (two more 2 992-byte sets fit,
1 233 left). The reference demo `demo/wire` keeps its fixed data at `$4000` and needs XTRA to end below it (today `$3937`).
Tests: sim_view all ok, sim_amap all equal, vice_demo demo-vector Blitz! default 72/72 (381 ms), levels 83/83 (503 ms),
automap 35/35, interpreted levels 83/83, `--esc` ok, reference demo 72/72, vice_wire all equal; dbe0.2.lib md5 unchanged.

## VCOPY: block copy bank 1 <-> VRAM (prototype, 2026-12-01, on top of b9100c7, not used by the game)

Option K3 of `docs/analysis/memory-review2.md` (keep the levels' DMPs with their seen bits in free VRAM). F 19, code in
XTRA (178 bytes incl. the function table entry; not implemented in the SIM build): `sys 3331,19,X,0` with
X = 0: bank 1 `P0` -> VRAM `P1`; X = 1: VRAM `P1` -> bank 1 `P0`; `P2` = byte count. A = 0 ok (count 0 copies nothing),
6 = E_RANGE (X > 1, bank 1 address < `$2000`, bank 1 range beyond `$CFFF`, VRAM range beyond `$FFFF`; nothing is copied).
I/O on (`CR_LIBIO`) and interrupts off (`php` / `sei` ... `plp`) only inside, VDC address R18/R19 via `wrreg`, then R31 with
the ready bit waited for before every access (read: also before the first byte). Zero page `$FA-$FD` only (ZP0, ZP1).
Test: `node wire/test/vice_vcopy.js --emu vice|z64k --speed fast|slow` (own BASIC program, helper `wire/test/vt.s`, results
read from the disk image; the model compares VRAM `$9000-$9FFF` and bank 1 `$4000-$5FFF` byte for byte, 14 range cases).
Results (identical in VICE 3.10 and Z64K, both speeds; lengths 1, 255, 256, 257, 513, 788, blocks crossing VRAM and bank 1
page boundaries): time for 788 bytes, CIA 2 (real time): VICE FAST 16.8-18.8 ms, slow 30.0-31.2 ms; Z64K FAST 17.4-19.3 ms,
slow 33.1-35.6 ms (about 22 / 40 us per byte, i.e. 44 cycles per byte at 2 MHz: the VDC ready wait dominates, not the loop;
single calls vary between 13 and 41 us per byte with the phase of the ready bit).

## Levels kept in VRAM with VCOPY (2026-12-01, build 033)

User decision after the K3 prototype (section "VCOPY", F 19, range checks kept): demo-vector keeps every visited level in
VRAM, so seen cells, items and SETCELL changes survive a level change and a level visited before needs no disk load.
Game logic in BASIC: demo.bas 7010 copies the DMP slot of the level left to its VRAM slot (`vb + mi * vl`, flag
`sv(mi)`), 7012-7016 copy the target back from VRAM if it was visited, else `bload` it; 9520 sets P2. build.js writes
`vb` = 36864 (`$9000`, behind the area line 100 fills) and `vl` = DMP slot size into line 16 and stops if the slots
pass 40960 (font): today 3 x 788 = 2 364 bytes. Lib and layout: XTRA `$2000–$39E7` (VCOPY 176 bytes), dbew.am
`$39E8–$3E2E`, CODE `$B400–$DBAC` (1 107 free); data: DWG `$3E2F`, DMP slot `$55BB`, goblin set `$58CF`, end `$647F`,
**7 041 bytes free** (two more goblin-sized sets fit, 1 057 left). Tests: new `vice_demo.js --tour levelmap` (automap,
down, back, automap: the main level's seen cells survive; down again: the lower level comes back from VRAM; automap)
21/21 Blitz! and interpreted; levels 83/83 Blitz! and interpreted, default 72/72, automap 35/35, reference demo 72/72,
`vice_vcopy.js` PASS. Level change in VICE 277–390 ms (the VCOPY save adds about 18 ms; VICE's trapped disk loads take
almost nothing, so the gain of skipping the disk shows only on a real drive or with true drive emulation, not measured).
`--esc` was flaky (the game sometimes took the ESC before the test looked): it now catches the key with a watchpoint on
NDX `$D0`; 5 runs ok.

**All levels in VRAM from the start (2026-12-01, build 040).** User request: no disk loads inside the game. demo.bas
190-197 (after line 100 cleared VRAM to 40959, before MAPINIT) loads every level once through the DMP slot and copies it
to its VRAM slot (VCOPY save, `sv(i) = 1`), the main level last (it stays in the DMP slot); a level change is then always
a VRAM copy (7014), the `bload` in 7016 is only a fallback. Lib unchanged; line 40 no longer loads `demo.dmp`. Start
takes the two extra small loads (about 0.8 KB each) longer. Capacity of `$9000–$9FFF`: 5 slots of today's 788 bytes
(build.js stops if the levels do not fit). Tests: levels tour 83/83 Blitz! (with `--sound`) and interpreted.

## Automap: view-based reveal (2026-12-01, build 034)

User request: every move reveals as many cells as the viewport shows, "4 ahead, 2 left, 2 right" (example: at X6 Y12
looking E the view reaches X10), but only what is really seen: no view behind walls; windows and gratings are
transparent. AMINIT Y = 255 (`AM_REVEAL`; 1 ... 254 stay the Chebyshev radius) makes AMDRAW mark the cells of the
frustum f = 0 (own row) ... 4 ahead, s = -2 ... +2 that the player sees. Normative model `amapReveal` (tools/js/core/amap.js):
transparent = inside the map and no BLOCKSIGHT (tile flag 2; in the demo maps walls and stairs block, windows, gratings,
the open door and the abyss do not); a cell is seen if its ray (table `AM_RAYS`: the cells the segment from the centre of
the player's cell to the target's centre crosses, exact grid traversal; a pass exactly through a corner is blocked only if
both side cells block) is clear; an opaque cell is also seen if it shares a side with a seen transparent cell of the
frustum (its face is in view; centre rays alone would hide corridor side walls). A first "reachable through open cells"
rule was rejected: it saw around corners (X10 Y10 from X6 Y12 E through the wall at X8 Y11). asm `am_reveal` in wire/amap.s
with the same table (137 bytes, generated from AM_RAYS); the module grew from 1 095 to 1 931 bytes (code, table, 125
bytes of per-call arrays). demo.bas 207: AMINIT Y = 255; vice_demo.js model `mark()` uses amapReveal.
Tests: sim_amap.js (new "reveal" scenes: the three demo-vector maps, every cell x 4 directions, mark only, content compared
after every call; synthetic maps with random BLOCKSIGHT including 3 x 2, 255 x 9, 9 x 255 and corner positions):
202 scenes all equal (the custom glyph tables of the sim layout moved to `$5600` / `$5700`, DMP area `$1600`); vice_demo
demo-vector automap 35/35 (Blitz! and interpreted), levelmap 21/21, default 72/72, levels 83/83; Z64K shots of the popup
after 1, 7, 15 keys checked. Cost: mean per animated key 381 -> 394 ms (default tour), 503 -> 514 ms (levels): about
12 ms per key in FAST (25 x am_mul and tileflags per call); not optimised yet. Data area: dbew.am `$39E8–$4175`, DWG
`$4176`, DMP slot `$5902`, goblin set `$5C16`, end `$67C6`, 6 202 bytes free (two more goblin-sized sets fit, 218 left).

## Automap reveal made specific (2026-12-01, build 035)

User request: the automap calculations may be specific and use concrete instead of general arithmetic and lookup tables.
Measured in sim65 (`node wire/proto/bench_amap.mjs`: 200 AMDRAW 0 x 0 calls on the demo map, minus the same scene without them; the
harness overhead of one call is about 6 800 cycles, measured with mark radius 0): the generic `am_reveal` cost 28 100
cycles per call, i.e. about 21 300 net (25 x `am_mul`, 25 x `tileflags`, a table walk for the rays, 16-bit helper
calls). The specific version: one multiplication per call, the cell pointer walks by the forward / right steps (-W, +1,
+W, -1 by direction), "inside the map" from 5 + 5 checks (in every direction x depends only on f or only on s), the
tile's flags through t * 8 by shifts, the rays as unrolled code without branches (`wire/amap_reveal.inc`, generated by
`node wire/proto/gen_amap_reveal.mjs` from AM_RAYS), the wall rule and the marking as short loops; the work arrays
(205 bytes) moved from the module into LIBSEG (CODE, used with I/O off only). Result: **14 700 cycles per call, about
7 900 net** (2.7 x faster). vice_demo demo-vector Blitz! mean per animated key 394 -> 386 ms (381 ms before the view
reveal, with radius 1), levels 514 -> 507 ms. Sizes (double build): dbew.am 2 064 bytes (`$39E8–$41F7`, AMAP area now
`$0A00`), CODE `$B400–$DC68` (919 free); demo data: DWG `$41F8`, DMP slot `$5984`, goblin set `$5C98`, end `$6848`, 6 072
bytes free (two more goblin-sized sets still fit, 88 left). sim65 layout: the module moved to `$5600` (AM_BASE in SIM),
custom glyph tables `$5400` / `$5500`, DMP area `$1400` (test maps capped at about 2 400 cells). Tests: sim_amap 202
scenes all equal, sim_view all ok, vice_demo automap 35/35 (Blitz! and interpreted), levelmap 21/21, default 72/72,
levels 83/83.

## No animation while keys wait (2026-12-01, build 036)

User request: with several keys in the buffer, one frame per move, no animation. demo-vector/demo.bas 2120: `if
peek(208) then n=0` (NDX: keys typed ahead) skips the intermediate frames, only the final view of the move is drawn; the
last key in the buffer is animated again. 2130 now guards its loop (`if n>0 then for ...`): a Commodore BASIC FOR loop
runs once even for `for k=1 to 0` (the test sits at NEXT), so n = 0 still drew VIEW 1; found by counting the real VIEW
calls per prompt. Game logic in BASIC, no lib change; the lib's halved turn frames while keys wait (`an_fast`, section
"Turns in 3 steps, fast turns while keys wait") no longer show in demo-vector but stay for other programs. vice_demo.js:
for demo-vector a move with keys waiting has no intermediate frames. Tests: `--burst 3` (Blitz!) 25/25, `--burst 2`
(interpreted) 37/37, default 72/72, automap 35/35. `--tour levels --burst 2` fails as before the change (the model does
not handle level questions inside a key group; before: from prompt 3, now from 41).

## Step and turn sound, F 20 SNDSET (2026-12-01, build 037)

User request: a bright "tock" per step, a lighter sound per turn, played by the lib (not BASIC) when the drawing of a new
step starts, not for the intermediate frames. MOVE sets `snd_pend` (1 step, 2 turn) after a successful move; the next
VIEW (the first intermediate frame, or the final view when BASIC skips the frames while keys wait) plays it once and
clears it. Blocked moves, further frames, the level change view and VIEWs without a MOVE are silent. The game switches it
on: **20 SNDSET** X = 0 off (default) / 1 on (sets the SID volume `$D418` to 15, filters off), Y = SID voice 1 ... 3 (0 = 3),
P0 = sound table in bank 1 below `$D000` (0 = built-in; 2 x 7 bytes, step then turn: frequency lo / hi, pulse width lo /
hi, control without gate, AD, SR); A = 6 for X > 1 or Y > 3. Notes without sustain that die away; each sound restarts the
voice (gate off, envelope, gate on). Built-in (revised after listening: less ringing, steps not tones, the turn a swish
without a hard onset): step noise, frequency `$0800`, AD `$00` (attack 2 ms, decay 6 ms: a short dark thump); turn noise,
frequency `$6000`, AD `$20` (attack 16 ms, decay 6 ms: a bright swish that swells and fades; 24 ms was too long). First version: triangle
900 Hz / 2 kHz. Code and data in XFER (below `$D000`, I/O on for the SID writes, interrupts
off): XFER `$B000–$B3D6` (41 bytes free); MOVE / VIEW hooks in XTRA (+20 bytes); CODE +2 (functab). demo.bas 208 switches
it on (voice 3). Test: `vice_demo.js --sound` watches the stores to `$D40F` (voice 3 frequency hi: `$08` step, `$60`
turn) and compares the sounds per prompt with the model's successful moves (WSAD step, QET turn): default 72/72 (Blitz!
and interpreted), `--burst 3` 25/25 (one sound per move also without frames), levels 83/83, levelmap 21/21; reference
demo 72/72, sim_view all ok, vice_wire all equal. How it sounds is for the user to judge (not measured).

## RESFILL and game.res (E2, 2026-12-01, commit ca73b74)

Phase E2 of `docs/specs/E1-dbew-editor.md` (5.1, 10.3): texts, flags and events of the game reach BASIC as pre-filled
arrays with fixed names (U12, U16 variant C of `docs/analysis/array-loader-prototype.md`). The builder writes them
into **`game.res`** (`tools/js/core/dbewres.js`), packed into the bank 1 data area behind the sprite set (demo: `$6878`,
830 bytes; `mr` in line 16); it stays there while the game runs (the string elements point into it, outside the string
heap `FRETOP .. MEMSIZ` = below `$2000`).

**Format** (PRG, load address from the builder; position independent): `+0` "DR", `+2` version 1, `+3` n arrays,
`+4` n entries of 5 bytes: BASIC 7 name (integer: both bytes bit 7, string: the second), number of dimensions, max
index 1, max index 2 (0 for one dimension); then the data of every array in entry order: integer elements hi, lo in BASIC
order (first index fastest), string elements as length, text bytes, **2 spare bytes** (BASIC 7 adds the move distance
to the back-link word there when the array area moves; Blitz! marks an overwritten element's old string there). The
template's fixed DIM line reads the max indices with PEEK (`mr + 7 + 5 i`, `mr + 8 + 5 i`).

**21 RESFILL** (`wire/wlib.s`, segment LDR): P0 = `game.res`. For every entry the array of that name is searched between
ARYTAB (`$31`) and STREND (`$33`) in bank 1; type, number of dimensions and element counts (BASIC header: counts hi /
lo, last dimension first) must match; integer elements are copied, string elements get (length, address of the text)
descriptors; the data pointer moves over the texts. The BASIC variables (bank 1 `$0400-$1FFF`) lie under the lib's
8 KB common RAM: RESFILL switches the common RAM to 1 KB (`$D506`, I/O on, interrupts off) for the fill and restores it.
Zero page `ZP0` / `ZP1` only. Interpreted BASIC 7 and Blitz! (Blitz! keeps the BASIC 7 array layout; its compiled DIM
sets the array slots, RESFILL never touches them). Rules for the program: the DIM line runs once after line 1's `CLR`
and before RESFILL; no `CLR` / `RUN` afterwards; the names `tx$ fl% ev% eo% ch% ma$` are reserved.

Size: `dbew.ini` 1 259 → 1 758 bytes (LDR `$8000-$86DB`; double build; hires `$8000-$86AC`): the loader table + 18 bytes
(entries up to F 21), RESFILL ≈ 480 bytes; CODE + 2 bytes (functab entry 21 → `ldrcall`; CODE `$B400-$DC6C`, hires
`$DB64`); XTRA, AMAP, XFER, XFERX, LOW unchanged (dbew.am stays at `$39FC`). `dbe0.2.lib` byte-identical.

Tests: `node wire/test/vice_resfill.js [--blitz]` (real lib, `game.res` of `demo-vector/game.toml`, the template DIM line,
every element checked against DATA generated from the compiled arrays, string operations and garbage collection, new
scalars after the fill (interpreted: the array area moves), assignment to an element, error codes 1 / 12 / 13, only the
spare bytes of `game.res` changed): PASS both modes (2026-12-01). The game uses it in every `vice_demo.js` tour of
`demo-vector` (`--tour events` plays every event kind). `sim_view.js --full --no-cycles --only demo-styled-col-spr` all
ok, `vice_wire.js --mode full --plain` all equal.

**E3 (2026-12-03): items and sprite sets.** `game.res` keeps version 1 and gets five more entries (11 arrays): `in$`
item names, `it%(i, k)` item fields, `ix$(i, j)` (the first 2-dimensional string array: elements in BASIC order, first
index fastest; RESFILL fills it like any other array, no lib change), `sa%(s)` / `sf$(s)` bank 1 address and disk file of
sprite set s (E1 spec 6.1). The builder packs every sprite set of the project behind the DMP slot (set s = order of
`[sprites]`, at most 8); the template loads and sets them from these arrays and sets ITEMSET per item. RESFILL, `dbew.ini`
and all lib files unchanged; `dbe0.2.lib` byte-identical (md5 `57dad504…`). `vice_resfill.js` checks the new arrays (both
modes PASS; under Blitz! `ev%` is checked by a positional checksum: DATA for every element made the Blitz! compiler stop
with `?ILLEGAL QUANTITY (int 328xx)`, a limit of its DATA area).
