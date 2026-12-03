# B1: DBE BASIC extension (keywords instead of SYS)

As of: 2026-12-03. Spec agreed (B1-5 to B1-10 decided 2026-12-03 on the open points of section 10); next: phase B1a.

`SYS 3331,F,X,Y` + `POKE 3072 …` + `RREG` is not usable for human programmers at the size of a game. The engine gets
real BASIC keywords; for Blitz! a converter turns them back into direct `SYS` / `POKE` / `RREG` (as the blitzc option
`vdcSys` does for VDC-BASIC: `~/git/blitz-compiler/blitz128/blitzc/README.md`, section "VDC-BASIC as USR/SYS").

| # | Decision (2026-12-01) |
|---|---|
| B1-1 | The extension lives in the **DBE project** (this repository), not in VDC-BASIC. It runs beside VDC-BASIC v3 (chained hooks). |
| B1-2 | Its tokens must **differ from VDC-BASIC's**: VDC-BASIC uses the statement tokens `$FE27–$FE42` and the function tokens `$CE0B–$CE0C` (`~/git/vdc-basic/BASIC V7.0 VDC.txt`; BASIC 7 itself `$FE02–$FE26`, `$CE02–$CE0A`). DBE takes a range above them with room left for VDC-BASIC to grow. |
| B1-3 | Keyword prefix **`D`** (e.g. `DMOVE`, `DVIEW`, `DSETCELL`). |
| B1-4 | Order: E2 first (still with `SYS`), then this spec, then the template is converted to the keywords. |
| B1-5 | Memory: bank 0 `$3800–$3FFF` (top of VDC-BASIC's reserve, which keeps `$2EEA–$37FF`; assertion in both projects). |
| B1-6 | Tokens: statements `$FE50–$FE6F`, functions `$CE20–$CE2F`. |
| B1-7 | Results through functions: `DERR`, `DRX`, `DRY`, `DPAR(n)`, `DCELL(cell)`. |
| B1-8 | Keyword names as section 4. |
| B1-9 | Lib error codes never raise a BASIC error; the program checks `DERR`. |
| B1-10 | Own DBE token file `engine/dbebasic.txt`; `bastok.py` (VDC-BASIC) gets an option `--tokens FILE`. |

## 1. Goals and non-goals

- One keyword per lib function the game programmer calls, named parameters in the order of the call, results readable
  without `PEEK` arithmetic.
- The same listing runs **interpreted** (extension installed) and **compiled** (the converter of section 7 turns every
  keyword into plain BASIC 7 before Blitz!; the compiled program does not need the extension at all).
- No game logic in the extension: it only parses parameters, fills the parameter block `$0C00`, calls the stub
  (`$0D03`) and keeps the results. All rules stay in BASIC (memory rule "ASM vs BASIC").
- Not in B1: new lib functions, error trapping beyond BASIC's `TRAP`, the DBE (textured) lib. The keyword set is
  dbew-first; DBE functions with the same number and parameters (MAPINIT, SETPOS, MOVE, CELL, SETCELL, ITEMSET,
  SETITEM) use the same keywords, so DBE games can use them later.

## 2. How the hooks chain (finding, `~/git/vdc-basic/src/vdcbasic.asm` 130-235)

BASIC 7 calls four vectors for unknown words and tokens: `$030C` tokenise, `$030E` list, `$0310` execute a `$FE`
token, `$02FC` evaluate a `$CE` function. VDC-BASIC v3 sets all four and **does not chain**: its list, execute and
function handlers treat every `$FE` / `$CE` token above BASIC 7's as its own (no range check); only tokenise falls back
to the ROM (`jmp $4321`).

So the DBE extension must install **after** VDC-BASIC and chain **in front** of it:

| Vector | DBE handler | not ours → |
|---|---|---|
| `$030C` tokenise | match the DBE keyword table (`$43E2`, same table format as VDC-BASIC) | old vector (VDC-BASIC, then the ROM) |
| `$030E` list | token in the DBE range → print its keyword (`$516A`) | old vector |
| `$0310` execute | token in the DBE range → handler | old vector |
| `$02FC` function | token in the DBE range → handler | old vector |

Consequences:

- Install order in the boot / template: VDC-BASIC (`sys 7168`) first, then DBE. Installing DBE twice must not chain it
  to itself: the installer checks whether `$0310` already points to the DBE handler and then only reports.
- DBE keywords are matched **before** VDC-BASIC's and BASIC 7's. A DBE keyword must therefore not be the beginning of
  a BASIC 7 or VDC-BASIC keyword (e.g. `DE` would break `DEF`, `DIS` would break `DISP`); a test checks the table
  against both keyword lists. The keywords of section 4 start with letters after `D` that no BASIC 7 / VDC-BASIC
  keyword uses in that position, or are long enough.
- Without VDC-BASIC the extension runs as well (the old vectors are then the ROM's).
- As with every BASIC keyword, a DBE keyword reserves the variable names that start with it (BASIC crunches keywords
  inside names too). That is why the result functions are not `DX` / `DY` / `DP`: the template uses the arrays `dx()`,
  `dy()` and the variable `dr`. Keywords are three letters or more; within the table a keyword that is the beginning of
  another comes after it (`DOBJN` before `DOBJ`), because the first match wins.

## 3. Tokens

Proposal: statements **`$FE50`–`$FE6F`** (32), functions **`$CE20`–`$CE2F`** (16). VDC-BASIC keeps `$FE43–$FE4F`
(13 more statements) and `$CE0D–$CE1F` (19 more functions) to grow. The second byte stays below `$80` (the handlers
mask bit 7, as VDC-BASIC's do) and avoids `$00`, `$22` and `$3A` (end of line, quote, colon: the ROM scans for them when
it skips statements); the proposed ranges contain none of them.

The tokens are an interface (programs on disk contain them): the table keeps every keyword at its number, new
keywords are appended, removed ones become placeholders (as VDC-BASIC's `zzZ` at `$FE3A`).

## 4. Keywords

Names: `D` + the lib function. Parameters in brackets are optional (default in the table). "→" = what the call leaves
for the result functions of section 5. Every statement calls the lib once (except `DOBJ`, `DOBJN`: parameter block
only) and stores A, X, Y and P0-P3 afterwards.

### Statements

| Keyword | F | Parameters | Lib input | Notes |
|---|---|---|---|---|
| `DINIT` | 0 | – | `SYS 3328` | → DRX = version (dbew 1) |
| `DMAP dmp [,copy [,automap]]` | 1 MAPINIT | address of the DMP (bank 1), working copy (0), automap bit (0) | P0, P1, X | → DRX = W, DRY = H, DPAR(0) = start cell, DPAR(1) = start direction |
| `DGEOM dwg [,origin]` | 12 GEOMSET | DWG address, origin (`$FFFF` = from the DWG) | P0, P1 | set-up loader only |
| `DSCREEN p0, p1, shown [,a0, a1]` | 15 SCREENSET | VRAM pages, page shown, attribute areas | P0, P1, X, P2, P3 | |
| `DSPRITES set, s2 [,vram]` | 9 SPRITESET | set 0-7, sprite set address (0 = delete), VRAM base | X, P0, P1 | set-up loader only |
| `DRES res` | 21 RESFILL | address of `game.res` | P0 | → DRX = number of arrays; set-up loader only |
| `DAMINIT mode [,r [,glyphs]]` | 17 AMINIT | 0 whole map / 1 seen only, mark radius (0), glyph table (0) | X, Y, P0 | |
| `DSOUND on [,voice]` | 20 SNDSET | 0 / 1, SID voice (3) | X, Y | |
| `DSETPOS cell, dir` | 2 SETPOS | | P0, X | |
| `DMOVE action` | 3 MOVE | 0 forward … 6 turn around | X | → DRX = 0 moved / 1 blocked / 2 object, DRY = tile or object, DPAR(0) = position, DPAR(1) = content byte, DPAR(2) = first event (65535 none), DPAR(3) = intermediate frames (P3) |
| `DVIEW [frame [,noflip]]` | 4 VIEW | frame 0 … P3 (0), no page flip (0) | X, Y | |
| `DAMDRAW w, h, vram [,attr]` | 18 AMDRAW | cells, VRAM of bitmap / attributes (`$FFFF`) | X, Y, P0, P1 | |
| `DSETCELL cell, tile` | 6 SETCELL | | P0, X | |
| `DSETITEM cell, content [,clear]` | 16 SETITEM | content byte, automap bits to clear (0) | P0, X, Y | |
| `DITEM item, set` | 10 ITEMSET | item 0-63, sprite set + 1 (0 = none) | X, Y | |
| `DVCOPY mode, ram, vram, len` | 19 VCOPY | 0 RAM → VRAM / 1 VRAM → RAM, bank 1 address, VRAM address, length | X, P0, P1, P2 | |
| `DOBJN n` | – | number of objects | `POKE 3152` | no lib call |
| `DOBJ i, cell [,set [,dir [,phase [,flags]]]]` | – | object i of the object list (`$0C51 + 6 i`) | POKEs | fields not given keep their value; no lib call |
| `DLIB f [,x [,y [,p0 [,p1 [,p2 [,p3]]]]]]` | any | raw call | P0-P3, X, Y | for functions without a keyword (BUFSET, POOLSET, TEXSET, BGSET, DBE) |

### Functions

| Function | Value |
|---|---|
| `DERR` | A of the last call (0 = ok; codes as `docs/formats.md`, plus 7, 8, 12, 13 of dbew) |
| `DRX`, `DRY` | X, Y of the last call |
| `DPAR(n)` | P0 … P3 after the last call (n = 0 … 3, 16 bit) |
| `DCELL(cell)` | calls CELL (F5): the tile index; → DRY = content byte, DPAR(1) = tile flags (DERR = 6 outside) |

Example (the template's main step, demo.bas 2110-2140 today):

```
2110 dmove ac:if drx=1 then poke 208,0
2111 e1=dpar(2):pc=dpar(0)
2130 for k=1 to dpar(3):dview k:next
2140 dview:damdraw 0,0,mb,mt
```

## 5. Results

The extension keeps A, X, Y of the last lib call and reads P0-P3 from the parameter block when `DPAR(n)` is evaluated.
`DERR`, `DRX`, `DRY` are functions without parameters: BASIC 7 has none of that kind (`POS(0)` takes a dummy), but the
function handler parses the rest of the expression itself, so it simply reads no bracket (checked in B1a; fallback: `DERR(0)`). Statements never raise a BASIC error for a lib error code: the program checks `DERR` (VIEW returns 2 and 3 as
warnings; the template's set-up checks stay as they are, `if derr then 9100`). Syntax and range errors of the
parameters (`?ILLEGAL QUANTITY`) are BASIC errors as usual.

## 6. Memory and install

The handlers run in BASIC's configuration (bank 15: BASIC ROM from `$4000`, Kernal, I/O), so the code must lie in bank
0 below `$4000` and outside what dbew uses (W1 section 8, bank 0 table). Size estimate: hooks and chaining ~150 bytes,
keyword table ~150, a table-driven parameter parser (per keyword: number of required / optional parameters, target
P0-P3 / X / Y, defaults) ~250 plus descriptors ~120, functions ~120: **about 800 bytes**.

| Place | Size | Assessment |
|---|---|---|
| `$0E00–$0F8F` | 400 | too small; also the test helper `zt.s` |
| `$0B00–$0BFF` + `$0E00` | 256 + 400 | split code, cassette buffer; possible but fragile |
| **`$3800–$3FFF`** (top of VDC-BASIC's reserve) | 2 048 | proposal: VDC-BASIC ends at `$2EE9`, its reserve shrinks from 4 374 to 2 326 bytes; both projects get an assertion (VDC-BASIC: code end < `$3800`) |

File `dbebasic` (bank 0, PRG at `$3800`), install `SYS 14336`: saves the four old vectors, sets its own, prints
nothing (the game's screen). Version byte at `$3803` (as VDC-BASIC's header). The template loads it after VDC-BASIC,
before `dbe0.2.stub`. Zero page: none of its own; parameter parsing uses the ROM routines (`$877B` string, the
integer / byte getters VDC-BASIC uses), results in its own variables.

## 7. Blitz! converter

Blitz! compiles BASIC 7 only; extension statements run in the interpreter when prefixed with `::` (slow) and extension
functions in a compiled expression are a syntax error. So the converter replaces every DBE keyword before the
compiler sees it. It works on the **listing text** (before `blitzprep.py` and `bastok.py`), as `tools/js/core/dbebasic.js`
(conversion) and a step in `dbew-build.js --blitz`; the result is plain BASIC 7 + VDC-BASIC, which goes on through the
existing pipeline (blitzprep, bastok, blitzc, optionally `vdcSys`).

| Source | Converted |
|---|---|
| `dmove ac` | `sys 3331,3,ac,0:rreg za,zx,zy` |
| `dmap md,0` | `poke 3072,(md)and255:poke 3073,(md)/256:poke 3074,0:poke 3075,0:sys 3331,1,0,0:rreg za,zx,zy` (constant parts folded: `poke 3074,0` …) |
| `derr`, `drx`, `dry` | `za`, `zx`, `zy` |
| `dpar(2)` | `(peek(3076)+256*peek(3077))` |
| `t=dcell(c)` | `poke 3072,…:sys 3331,5,0,0:rreg za,zx,zy:t=zx` (the call goes in front of the statement, as blitzprep does for `VMD`) |
| `dobj i,c` | `poke 3153+6*(i),(c)and255:poke 3154+6*(i),(c)/256` |

Reserved names: the converter refuses a listing that uses `za`, `zx`, `zy` itself (vdcSys reserves `YY`, `Y0`-`Y9`,
blitzprep `Q0`-`Q9`). A `dcell` in the THEN / ELSE part of an IF is refused with the line number (as blitzprep does).
Splitting 16-bit values uses integer division (`/256` in an integer context; exact form fixed in B1b against Blitz!'s
fast math).

The interpreted listing must be tokenised with the DBE keywords too: `bastok.py` (VDC-BASIC repository) reads only
`BASIC V7.0 VDC.txt`. Proposal: DBE keeps its own token file `engine/dbebasic.txt` (same CSV format) and `bastok.py`
gets an option `--tokens FILE` that adds it (one small change in VDC-BASIC, no DBE content there).

## 8. Tests

- Tokeniser / table: every keyword round-trips through tokenise and list (VICE, BASIC 7 + VDC-BASIC + DBE installed);
  no DBE keyword is a prefix of a BASIC 7 or VDC-BASIC keyword (node, from both token files); VDC-BASIC keywords still
  tokenise and list.
- Each keyword against its `SYS` form: a test listing calls every keyword and the equivalent `SYS`/`POKE` sequence on
  the same state and compares parameter block, A/X/Y and VRAM (VICE, debug cart exit code, event driven).
- Converter: node unit tests (source → converted text); the converted test listing compiled with Blitz! gives the same
  results as the interpreted one.
- Template: after B1c, `vice_demo.js` (all tours, interpreted and `--blitz`) as today: "all prompts equal to the model".

## 9. Phases

| Phase | Content |
|---|---|
| B1a | extension: hooks, chaining, keyword table, parser, all keywords and functions of section 4; token file; `bastok.py --tokens`; tests 1-2 of section 8 |
| B1b | converter `dbebasic.js` + `dbew-build.js` step; tests 3 |
| B1c | template `demo.bas` converted to the keywords (lines 9500-9520 go away); README / reference of the keywords; `vice_demo.js` all tours both modes; timing compared with build 042 (expected: interpreted a little faster, fewer POKE/arithmetic lines; compiled equal) |

## 10. Open points (user) – decided 2026-12-03 (B1-5 to B1-10), kept for the record

1. **Memory**: `$3800–$3FFF` out of VDC-BASIC's reserve (section 6), or another place?
2. **Token ranges**: `$FE50–$FE6F` / `$CE20–$CE2F` (section 3)?
3. **Results**: functions `DERR`, `DRX`, `DRY`, `DPAR(n)` (section 5), or statements with result variables (e.g.
   `DMOVE AC TO R,T`)?
4. **Keyword names**: the list of section 4 (e.g. `DMAP` for MAPINIT, `DRES` for RESFILL, `DOBJ` for the object list).
5. **Errors**: never a BASIC error for lib codes, the program checks `DERR` (section 5)?
6. **Token file and tokeniser**: own DBE token file + option `--tokens` in VDC-BASIC's `bastok.py` (section 7), or a
   tokeniser in DBE's JS library?
