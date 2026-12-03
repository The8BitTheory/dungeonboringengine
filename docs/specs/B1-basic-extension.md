# B1: DBE BASIC extension (keywords instead of SYS)

As of: 2026-12-03. Spec agreed (B1-5 to B1-10 decided 2026-12-03 on the open points of section 10). **B1a done** (2026-12-03,
section "Result B1a": `engine/dbebasic.s`, 956 bytes at `$3800`, two deviations: functions take a bracket,
`DERR(0)`; function tokens `$CE21`, `$CE23`–`$CE26`). **B1b done** (2026-12-03, section "Result B1b" at the end: converter
`tools/js/core/dbebasic.js`, step in `dbew-build.js --blitz`, all DBE listings tokenised with `--tokens`). **B1c done**
(2026-12-03, section "Result B1c": `demo-vector/demo.bas` on the keywords, B1-11 `DAMDRAW` vram / attr optional). **B1c
follow-up done** (2026-12-03, section "Result B1c follow-up": converter keeps only the RREG results that may be read,
B1-12 empty optional parameters, `dbebasic` v1.1; compiled template back to E2 + 1 ms).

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
| B1-11 | (2026-12-03, "A") `DAMDRAW w, h [,vram [,attr]]`: vram and attr are optional and, when left out, keep their P0 / P1 value (as `DLIB`), so `damdraw 0,0` converts to the cheap `sys3331,18,0,0:rregza,zx,zy` of the main step. |
| B1-12 | (2026-12-03, user approval of the B1c follow-up) An optional parameter may be left **empty**: it counts as not given (its default; D_KEEP slots and DOBJ fields keep their value), for every keyword, in the extension (v1.1) and the converter; e.g. `dobj g,c,,,ph` writes only cell and phase. A required parameter must not be empty, a statement must not end with a comma (`?SYNTAX ERROR`; the converter refuses both). |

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

B1a finding: the second byte must not be `$20` either (CHRGET skips spaces, also when BASIC fetches the second byte of a
`$CE` / `$FE` token), and the function range does contain `$22`. So `$CE20` and `$CE22` are placeholders; the functions
are `DERR` `$CE21`, `DRX` `$CE23`, `DRY` `$CE24`, `DPAR` `$CE25`, `DCELL` `$CE26` (statements `$FE50`–`$FE62` as
planned; `engine/dbebasic.txt`).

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
| `DAMDRAW w, h [,vram [,attr]]` | 18 AMDRAW | cells, VRAM of bitmap / attributes (`$FFFF` = untouched) | X, Y, P0, P1 | vram / attr not given keep their P0 / P1 value (B1-11; `damdraw 0,0` after the set-up's AMDRAW) |
| `DSETCELL cell, tile` | 6 SETCELL | | P0, X | |
| `DSETITEM cell, content [,clear]` | 16 SETITEM | content byte, automap bits to clear (0) | P0, X, Y | |
| `DITEM item, set` | 10 ITEMSET | item 0-63, sprite set + 1 (0 = none) | X, Y | |
| `DVCOPY mode, ram, vram, len` | 19 VCOPY | 0 RAM → VRAM / 1 VRAM → RAM, bank 1 address, VRAM address, length | X, P0, P1, P2 | |
| `DOBJN n` | – | number of objects | `POKE 3152` | no lib call |
| `DOBJ i, cell [,set [,dir [,phase [,flags]]]]` | – | object i of the object list (`$0C51 + 6 i`) | POKEs | fields not given or left empty (B1-12: `dobj g,c,,,ph`) keep their value; no lib call |
| `DLIB f [,x [,y [,p0 [,p1 [,p2 [,p3]]]]]]` | any | raw call | P0-P3, X, Y | for functions without a keyword (BUFSET, POOLSET, TEXSET, BGSET, DBE) |

### Functions

| Function | Value |
|---|---|
| `DERR(0)` | A of the last call (0 = ok; codes as `docs/formats.md`, plus 7, 8, 12, 13 of dbew); B1a: dummy bracket, section 5 |
| `DRX(0)`, `DRY(0)` | X, Y of the last call |
| `DPAR(n)` | P0 … P3 after the last call (n = 0 … 3, 16 bit) |
| `DCELL(cell)` | calls CELL (F5): the tile index; → DRY = content byte, DPAR(1) = tile flags (DERR = 6 outside) |

Example (the template's main step, demo.bas 2110-2140 today):

```
2110 dmove ac:if drx(0)=1 then poke 208,0
2111 e1=dpar(2):pc=dpar(0)
2130 for k=1 to dpar(3):dview k:next
2140 dview:damdraw 0,0
```

## 5. Results

The extension keeps A, X, Y of the last lib call and reads P0-P3 from the parameter block when `DPAR(n)` is evaluated.
`DERR`, `DRX`, `DRY` are functions without parameters: BASIC 7 has none of that kind (`POS(0)` takes a dummy), but the
function handler parses the rest of the expression itself, so it simply reads no bracket (checked in B1a; fallback: `DERR(0)`).
**B1a result: not possible through `$02FC`.** BASIC reads `(` and evaluates the argument before it calls the function
vector (`$4C5D`–`$4C67`: CHRGET, check `(`, FRMEVL), so a function token without a bracket is `?SYNTAX ERROR` before the
extension sees it. The fallback applies: `DERR(0)`, `DRX(0)`, `DRY(0)` (dummy argument, as `POS(0)`). The form without
brackets would need a fifth hook, `IEVAL` (`$030A`, every operand of every expression), at the cost of a few dozen cycles
per operand in all of BASIC; not built (user decision if wanted). Statements never raise a BASIC error for a lib error code: the program checks `DERR` (VIEW returns 2 and 3 as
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
| `derr(0)`, `drx(0)`, `dry(0)` | `za`, `zx`, `zy` |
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

## Result B1a (2026-12-03, on top of d438605)

Built: `engine/dbebasic.s` + `dbebasic.cfg` (ca65 / ld65, in `engine/build.sh`) → `build/dbebasic`, PRG at `$3800`;
token file `engine/dbebasic.txt`; reference `docs/dbebasic.md`. VDC-BASIC (branch `fixed`): `test/bastok.py --tokens FILE`
(repeatable; a keyword redefined with other bytes is an error; without the option all 77 listings of `test/` and
`docs/listings/` tokenise as before) and the assertion "code ends below `$3800`" in `src/vdcbasic.asm` (`vdcbasic3.bin`
byte-identical).

**Size:** `$3800–$3BBB` = 956 bytes (code 681, keyword tables 135, descriptors 110, variables 30); 1 092 bytes free to
`$4000` (ld65 memory area `$3800–$3FFF` and an assertion in the source). The estimate of section 6 was about 800.

**How it works.** Header `$3800` `JMP` install, `$3803` version `$10`, `$3804`–`$3806` A / X / Y of the last call. The
installer saves `$030C`/`$030E`/`$0310`/`$02FC` and sets its own handlers unless `$0310` already points to its execute
handler (then RREG A = 1, else 0). Tokenise: ROM keyword search `$43E2` over the statement table, then the function table,
token written with `$43B2`; not found → saved vector (A and C as on entry). List: token in the DBE range → `$516A`, else
saved vector. Execute: token in the range → table-driven parser: per statement a descriptor (function number, required /
total parameters, one slot byte per parameter: P0–P3 / X / Y / F plus the default 0, 65535, 3 or "keep"); all parameters
are evaluated into a 7-word buffer first (ROM `$8812`, so an argument may call `DCELL` or read `DPAR` without seeing a
half-written block), then the given / defaulted P slots go to `$0C00`, X / Y (0 if not a parameter) and F to the stub
`$0D03`; A, X, Y stored. Function: the ROM has evaluated the argument; `$7956` reads `)`, `$8815` converts it, the result
goes back through `$84C9` (unsigned 16 bit); `$16`/`$17` are saved around it (`POKE A,DPAR(0)`). Tokens of the DBE ranges
beyond the tables go to the saved vectors.

**Choices within the spec** (not fixed by section 4): P0–P3 that a keyword does not list keep their value (as with a
`SYS` that pokes only what it needs); X and Y not listed are 0; `DSCREEN` a0, a1 default to 0 and a1 may be left out
alone; `DSPRITES` vram defaults to 0; `DLIB` p0 … p3 not given keep their value (raw call, the program may POKE them);
`DOBJN` n > 16 and `DOBJ` i > 15 are `?ILLEGAL QUANTITY`; the statements do not set BASIC's `RREG` registers.

**Deviations from the spec:** (1) functions with a dummy bracket `DERR(0)`, `DRX(0)`, `DRY(0)` (section 5 fallback; the
`IEVAL` alternative is described there); (2) function tokens `$CE21`, `$CE23`–`$CE26` with placeholders at `$CE20`
(space) and `$CE22` (quote) (section 3); (3) the installer returns 0 / 1 in A instead of printing.

**Tests** (2026-12-03):
- `cd tools/js && node --test test/dbebasic.test.js`: 5 tests pass (token file = source tables, ranges and second bytes,
  names, table order, no DBE keyword is the beginning of one of the 198 BASIC 7 / VDC-BASIC keywords of `BASIC V7.0 VDC.txt`).
- `node test/vice_dbebasic.js`: PASS in about 9 s (x128, VDC-BASIC v3 + dbebasic + dbew double build + demo-vector
  data). 58 steps per pass, SYS / POKE / RREG form against the keyword form from the same state: parameter block, A / X /
  Y (keyword pass: `DERR(0)`, `DRX(0)`, `DRY(0)`, `DPAR(0 … 3)` checked against the block), object list `$0C50`–`$0C5C`
  all equal; whole VRAM after both passes identical (13 876 bytes written). Covered: every statement incl. defaults,
  `DOBJ` partial fields, `DCELL` and `DPAR` inside parameters, lib error codes 6 and 255 without BASIC error, `DLIB`
  keeping P1–P3. Error cases: `a=derr` → `?SYNTAX ERROR`; out-of-range parameters → `?ILLEGAL QUANTITY`; missing /
  extra parameters → `?SYNTAX ERROR`. Double install answers 1 and keeps everything working. Round trip: `LIST` of 15
  lines with every keyword, VDC-BASIC and BASIC 7 keywords (`DO`, `DRAW`, `DSAVE`, `DLOAD`, `DOPEN`, `DEF FN`, …) to a SEQ
  file equals the source; the same lines typed again on the C128 (VICE `keybuf`) give a program text byte-identical to
  `bastok.py --tokens`. A mutated default (DGEOM origin 0) is found. Not in the permanent test, checked once by hand:
  without VDC-BASIC (ROM vectors) the keywords tokenise, list and run, and a VDC-BASIC token gives `?SYNTAX ERROR`.
- Not run: sim65 / demo tours (no lib or template change; `dbe0.2.lib` md5 `57dad504…` and `dbew.lib` unchanged).

**Open:** speed per keyword against the `SYS` form is not measured yet (B1c compares the template with build 042);
`demo.bas` contains no DBE keyword by accident today (`bastok.py` output identical with and without `--tokens`), B1c converts it.


## Result B1b (2026-12-03, on top of 980a95b)

Built: `tools/js/core/dbebasic.js` (converter, no fs), `tools/js/cli/dbebasic.js` (`node tools/js/cli/dbebasic.js in.bas
out.bas`; `loadTokens()` = BASIC 7 + VDC-BASIC keywords of `BASIC V7.0 VDC.txt` + `engine/dbebasic.txt`). `dbew-build.js
--blitz` converts the prepared listing (`demo-prep.bas` → `demo-dbe.bas`) before `blitzprep.py`; a refused listing stops the
build with the line number. `tok()` of `demo/build.js` (all demo builds) and of `test/lib/vice.js` always passes
`--tokens engine/dbebasic.txt`. Interpreted builds: `build({dbebasic})`, default `'auto'`, writes `build/dbebasic` to the disk
when the program uses a DBE keyword (`uses()`), `true` always; the template does not load it yet (B1c: `BLOAD"DBEBASIC",B0` +
`SYS 14336` after VDC-BASIC). `demo.bas` is unchanged.

**How it works.** The listing text is tokenised line by line with the same longest-match rule as `bastok.py` (so keywords in
strings, after `REM` and in `DATA` are never touched, and a variable name is what the C128 will see). Per statement (split at
the colons): (1) every `DCELL(c)` is moved in front of the statement, innermost and leftmost first (= evaluation order): P0
write, `sys3331,5,0,0:rregza,zx,zy`; the last one of the statement is read as `zx`, earlier ones are saved in `z0`…; (2)
`DERR(…)`, `DRX(…)`, `DRY(…)` become `za`, `zx`, `zy` (the dummy argument is dropped), `DPAR(n)` `(peek(3072+2n)+256*peek(3073+2n))`
(constant n folded, else `peek(3072+2*n)…`); (3) a statement keyword at the start of the statement or right behind `THEN` /
`ELSE` becomes POKEs + `sys3331,f,x,y:rregza,zx,zy` (`DINIT`: `sys3328:rregza,zx,zy`; `DOBJN` / `DOBJ`: POKEs only; `DLIB`:
raw call). The semantics are those of the descriptors of `dbebasic.s` (the node test compares the two tables): defaults
(`DGEOM` origin and `DAMDRAW` attr 65535, `DSOUND` voice 3, others 0), P slots not listed and `DLIB` p0–p3 / `DOBJ` fields not
given are not written, X / Y not parameters are 0. "All parameters before the first POKE": an argument that is not a constant or a
plain variable goes to a helper `z0`… first if it is a P word (it is used twice), or if it reads memory (`PEEK`, also from
`DPAR`, `FN`, `USR`) and a POKE comes before its use (X / Y / F, `DOBJ` fields).

Converted forms (generated text has no blanks behind the keywords: the converted lines are long, see "Limits"):

| Source | Converted |
|---|---|
| `dmove ac` | `sys3331,3,ac,0:rregza,zx,zy` |
| `dsetcell c,t` | `poke3073,c/256:poke3072,c-256*peek(3073):sys3331,6,t,0:rregza,zx,zy` |
| `dmap md` | `poke3073,md/256:poke3072,md-256*peek(3073):poke3074,0:poke3075,0:sys3331,1,0,0:rregza,zx,zy` |
| `dsetpos c0+1,d0` | `z0=c0+1:poke3073,z0/256:poke3072,z0-256*peek(3073):sys3331,2,d0,0:rregza,zx,zy` |
| `dsetpos dpar(0),dpar(1)` | `z0=(peek(3072)+256*peek(3073)):z1=(peek(3074)+256*peek(3075)):poke3073,z0/256:poke3072,z0-256*peek(3073):sys3331,2,z1,0:rregza,zx,zy` |
| `dscreen 0,16384,1` | `poke3072,0:poke3073,0:poke3074,0:poke3075,64:poke3076,0:poke3077,0:poke3078,0:poke3079,0:sys3331,15,1,0:rregza,zx,zy` |
| `if derr(0) then 9100` | `if za then 9100` |
| `e1=dpar(2)` | `e1=(peek(3076)+256*peek(3077))` |
| `t=dcell(c)` | `poke3073,c/256:poke3072,c-256*peek(3073):sys3331,5,0,0:rregza,zx,zy:t=zx` |
| `u=dcell(a)+dcell(b)` | `…a…:z0=zx:…b…:u=z0+zx` |
| `dobj 0,c,0,255` / `dobj i,c` | `poke3154,c/256:poke3153,c-256*peek(3154):poke3155,0:poke3156,255` / `z0=3153+6*i:pokez0+1,c/256:pokez0,c-256*peek(z0+1)` |
| `x=drx(0)or 1` | `x=zx or 1` (a blank where a replacement would merge with a neighbour into another word, here `XOR`) |

**16-bit split (measured, Blitz! improved runtime + fast math, 2026-12-03, prototype in the session scratchpad).** `AND`
is no option: `40000 AND 255` is `?ILLEGAL QUANTITY` interpreted and under Blitz! (signed 16-bit operands; checked with TRAP),
so the spec's `(v)and255` would fail for P values above 32767. POKE truncates its value (ROM and Blitz!), so the high byte
needs no `INT`, and the low byte is computed from the high byte already in memory: `poke a+1,v/256:poke a,v-256*peek(a+1)`.
Exhaustively checked under Blitz! for v = 0 … 65535 (P bytes read back = v), against `int(v/256)` / `v-256*int(v/256)` for
every 7th v, and for fractions (300.7, 0.9, 255.99, 256.5, 65535.9, 511.5: truncated as the extension's `$8812` does);
interpreted every 97th v. Cycles per 16-bit write (1 MHz, loop overhead subtracted):

| Form | Blitz! | interpreted |
|---|---|---|
| `poke a+1,v/256:poke a,v-256*peek(a+1)` (chosen) | 5 878 | 32 188 |
| `poke a,v-256*int(v/256):poke a+1,int(v/256)` (template 9500) | 8 623 | 35 158 |
| `poke a,v and 255:poke a+1,v/256` (v ≤ 32767 only) | 4 446 | 25 004 |
| constant, folded (`poke a,lo:poke a+1,hi`) | 986 | 18 172 |
| expression: `z0=v+1` + chosen form / `(v+1)` twice | 7 467 / 8 162 | 38 006 / 37 142 |

Helpers are used for expressions (faster under Blitz!, and an expression is evaluated once, as in the extension).

**Template forms against the converted keywords** (Blitz!, cycles per execution, 1 MHz, the lib call replaced by an `RTS`
so only the BASIC side is measured; empty loop subtracted; 2026-12-03):

| Old form (template, build 042) | cycles | Keyword, converted | cycles |
|---|---|---|---|
| `sys 3331,3,ac,0:rreg a,x,y` | 2 349 | `dmove ac` | 2 349 (same code) |
| `f=6:x=t:y=0:p0=c:gosub 9500` (P0 and P1 with `INT`) | 16 239 | `dsetcell c,t` | 7 694 |
| `p0=c:f=5:x=0:y=0:gosub 9500:t=x` | 16 431 | `t=dcell(c)` | 7 801 |
| `e1=peek(3076)+256*peek(3077)` | 2 350 | `e1=dpar(2)` | 2 351 |
| `sys 3331,18,0,0` (P0 / P1 kept from the set-up) | 1 055 | `damdraw 0,0,mb,mt` | 12 986 |
| (after B1-11) | | `damdraw 0,0` | 1 055 (same code as the old form) |

So the converted keywords are as fast as or faster than the template's forms, except where the template relies on P slots
kept from an earlier call (`AMDRAW` in the main step): the keyword writes its parameters every time (B1c: `dlib 18` gives the
old `sys3331,18,0,0`; decision for B1c). Decided 2026-12-03 as B1-11: `DAMDRAW` vram / attr optional and kept, so
`damdraw 0,0` converts to exactly the old form.

**Tests** (2026-12-03):
- `cd tools/js && node --test test/dbebasic-convert.test.js`: 7 tests pass (keyword table = descriptors and tables of
  `dbebasic.s`; converted text of every statement incl. defaults / kept slots / folding; helpers and memory readers;
  result functions; DCELL hoisting; strings / REM / DATA / lines without keywords unchanged; 26 refusals with the line number).
  `test/dbebasic.test.js` (B1a) passes unchanged.
- `node test/vice_dbebasic_blitz.js`: PASS in about 14 s. The keyword pass of `vice_dbebasic.js` (`CASES`, 58 steps) runs as
  key (interpreted, dbebasic installed), conv (converted, interpreted, no extension) and blitz (converted, blitzprep, bastok,
  blitzc improved + fast math, image 2 at `$4001`, as `dbew-build.js --blitz`): log of every step (parameter block, DERR /
  DRX / DRY, object list; DPAR(0…3) checked against the block in the program) and the whole VRAM (13 876 bytes written) equal
  in all three. A mutated default (DGEOM origin 0 in the converter) is found (conv: step 5 differs).
- `node test/vice_dbebasic.js` (B1a; `CASES` now exported): PASS.
- Pipeline unchanged for listings without keywords: `demo-vector` built with `--no-index`: `demo.prg` byte-identical to
  `bastok.py` without `--tokens`, `demo-dbe.bas` = `demo-prep.bas`, `demo-blitz-src.prg` byte-identical to blitzprep + bastok
  without the converter; `demo/demo.bas`, `demo/wire/demo.bas`, `test/vice/*.bas` tokenise byte-identically with and without
  `--tokens`. `node wire/test/vice_demo.js` and `--blitz` (demo/wire, default tour): all 63 prompts equal to the model;
  `--game demo-vector --sprites --styles` and `--blitz`: all 72 prompts equal.

**Limits and deviations:**
1. Spec section 7 proposed `(v)and255` / `(v)/256`: replaced by the `PEEK` form above (`AND` fails above 32767).
2. Run-time range checks the extension makes but plain BASIC does not: `DOBJN n` > 16, `DOBJ i` > 15 and `DPAR(n)` > 3 are
   refused for constants at conversion time; with a variable they are not checked (POKE / PEEK reach other bytes instead
   of `?ILLEGAL QUANTITY`). Byte and word ranges are checked by `POKE` / `SYS` as in the extension.
3. An error inside a statement (e.g. `?ILLEGAL QUANTITY` of the third parameter) can leave earlier POKEs done; the extension
   checks all parameters first. Only error paths are affected.
4. The dummy argument of `DERR` / `DRX` / `DRY` is not evaluated.
5. Refused besides the spec's cases: `DCELL` in a `DO` (its condition is evaluated at every loop) or `DEF` statement; a
   result function textually in front of a `DCELL` of the same statement (`a=drx(0)+dcell(c)`: the hoisted call would
   change the order); a DBE statement not at the start of a statement or with `ELSE` / `REM` without a colon in front (a
   `?SYNTAX ERROR` in the extension, too); string arguments; empty parameters; more than ten helpers in a statement.
   Reserved names: za, zx, zy, z0–z9 (also as the first two characters of a longer name, and with `$` / `%`).
6. Converted lines are much longer (a 16-bit write is about 30 bytes); a converted line over 250 bytes is refused with the
   line number (split the line in the source). B1c has to keep the template's lines short enough.
7. `za`, `zx`, `zy` start at 0 after `CLR` / `RUN`; the extension keeps its last values across `RUN`. No program can tell
   the difference before its first DBE call.

**Open:** B1c (template, `dlib 18` vs `damdraw` in the main step, loading `dbebasic` in the interpreted template, timing
against build 042). The DBE textured demo (`demo/build.js`) and `demo/wire/build.js` compile without the converter (no DBE
keywords in their listings); they need the same step when they get keywords.


## Result B1c (2026-12-03, commits 2327e42 B1-11, 5d0dc55 template)

**B1-11 first** (user decision "A"): `DAMDRAW w, h [,vram [,attr]]`, vram and attr not given keep P0 / P1 (descriptor
`S_P0 | D_KEEP, S_P1 | D_KEEP`, converter table, node test; `vice_dbebasic.js` gets `damdraw 0,0`, `damdraw 18,18,1282`,
`damdraw 18,18` and `damdraw 0,0,0,65535`: 61 steps, PASS; `vice_dbebasic_blitz.js` 61/61 PASS). `damdraw 0,0` converts to
`sys3331,18,0,0:rregza,zx,zy`. `dbebasic` stays 956 bytes.

**Template** (`demo-vector/demo.bas`): every lib call is a keyword, every result read a function, the object list goes
through `DOBJ` / `DOBJN`; lines 9500-9520 (and `f`, `p0`-`p2`, the route byte arrays `rv()` / `rh()`) are gone. The
interpreted program loads and installs the extension after VDC-BASIC (line 12 `bload"dbebasic",b0,u8` + version byte
check, line 13 `sys 14336`; both marked **`@I:`**, a new line marker of `dbew-build.js`: interpreted build only, `--blitz`
drops them, so the compiled program neither loads nor installs the extension and keeps VDC-BASIC's vectors as before).
`dbew-build.js` 'auto' puts `dbebasic` on the interpreted disk (it is not on the Blitz! disk). The key hook (lines 1 and
2000), line 16 `@mem`, the `@S:` / `@N:` lines and the fixed DIM line 45 are unchanged. Samples (before → after):

| Line | Before (build 042) | After |
|---|---|---|
| 30 | `sys 3328:rreg a,x,y:if a<>0 or x<>1 then 9100` | `dinit:if derr(0) or drx(0)<>1 then 9100` |
| 46 | `f=21:x=0:y=0:p0=mr:p1=0:gosub 9500:if a<>0 then 9100` | `dres mr:if derr(0) then 9100` |
| 196 | `if i>0 then f=19:x=0:y=0:p0=md:p1=vb+i*vl:p2=vl:gosub 9520:if a<>0 then 9100:else sv(i)=1` | `if i>0 then dvcopy 0,md,vb+i*vl,vl:if derr(0) then 9100:else sv(i)=1` |
| 205 | `w=x:mh=y:pc=peek(3072)+256*peek(3073):gosub 7500` | `w=drx(0):mh=dry(0):pc=dpar(0):gosub 7500` |
| 220 | `poke 3076,0:poke 3077,128:poke 3078,0:poke 3079,136:f=15:x=0:y=0:p0=0:p1=16384:gosub 9500:if a<>0 then 9100` | `dscreen 0,16384,0,32768,34816:if derr(0) then 9100` |
| 2110 | `if lb then x=1:poke 208,0:else sys 3331,3,ac,0:rreg a,x,y:if x<>0 then poke 208,0` | `if lb then mx=1:poke 208,0:else dmove ac:mx=drx(0):if mx<>0 then poke 208,0` |
| 2120 / 2130 | `n=peek(3078):…` / `…sys 3331,4,k,0:next` | `n=dpar(3):…` / `…dview k:next` |
| 2140 | `sys 3331,4,0,0:sys 3331,18,0,0:gosub 9600:…` | `dview:damdraw 0,0:gosub 9600:…` |
| 3100 | `b=3153:for g=0 to ng-1:i=gi(g):poke b,rv(g,i):poke b+1,rh(g,i):poke b+4,(fc+g) and 3:b=b+6:next:return` | `for g=0 to ng-1:dobj g,rt(g,gi(g)),0,255,(fc+g)and3:next:return` |
| 7520 | `…then f=6:x=cq%(cc)-1:y=0:p0=ch%(cc,1):p1=0:gosub 9500:cq%(cc)=0` | `…then dsetcell ch%(cc,1),cq%(cc)-1:cq%(cc)=0` |

Choices: MOVE's X is kept in `mx` (the later `DVIEW` / `DAMDRAW` replace `DRX(0)`; the old code used the variable `x` of
`RREG`); P slots a keyword does not list keep their value where the old `gosub 9500` wrote 0 into P1 (RESFILL, SETPOS,
SETCELL, AMINIT, SNDSET read only their own inputs, W1 table); `DOBJ` writes set and direction with every step (its fields
are positional; same values); line 225 writes all six fields once, phase 0 being overwritten by `gosub 3100` before the
first view; line 12 reports a missing extension itself (9100 reads `DERR(0)`, which needs it). The longest converted
lines are 196 / 7010 / 7014 (DVCOPY with a helper), all below 250 bytes.

**Tests** (2026-12-03, 5d0dc55): `node wire/test/vice_demo.js --game demo-vector --styles` with `--sprites`, interpreted
and `--blitz` each: default 72/72, `--tour levels` 83/83, `--tour automap` 35/35, `--tour levelmap` 21/21, `--tour events`
178/178 (also with `--sound`), `--burst 3` 25/25, `--sound` 72/72, `--stop` 72/72, `--esc` ok; without `--sprites` (the `@N:`
lines) 63/63: **all prompts equal to the model** in all 22 runs. Builder: the old template built with the new
`dbew-build.js` gives byte-identical `demo-prep.bas`, `demo.prg`, d81 (interpreted) and `demo-prep.bas`, `demo-dbe.bas`,
`demo-blitz-src.prg` (Blitz!) as before; a `--keys` build applies the key hook. `node --test test/dbebasic.test.js
test/dbebasic-convert.test.js` 12/12. Not run: sim65 (no lib change; `dbe0.2.lib` md5 `57dad504…`), editor smoke test
(editor untouched), Z64K (no VDC visual change; VRAM compared in VICE). Not tested: the error message of line 12 with
`dbebasic` missing.

**Time per animated key** (VICE, `--sprites --styles`; "before": recorded at build 042 / E2 (E1 spec 10.3) where a value
exists, else measured on 2327e42 = the template before B1c, 2026-12-03):

| Tour | Blitz! before | Blitz! after | interpreted before | interpreted after |
|---|---|---|---|---|
| default (sprite tour) | 421 (E2) | 427 | 806 (2327e42) | **720** (−11 %) |
| `--tour levels` | 514 (E2) | 520 | 878 (2327e42) | **786** (−10 %) |
| `--tour events` | 508 (E2) | 514 | 887 (E2) | **794** (−10 %) |
| `--tour automap` / `levelmap` | – | 362 / 569 | – | 680 / 865 |
| `--burst 3` / without sprites | – | 682 / 429 | – | 1 283 / 599 |

Interpreted: as expected faster (one keyword parse instead of BASIC assignments + `gosub 9500` + `INT` arithmetic).
**Compiled: +6 ms per animated key (+1.4 %), not equal** as section 9 expected: with line 3100 put back to the old
byte-array POKEs (and all other keywords kept) the default tour is 423 ms, so `DOBJ` in the goblin step costs ≈ 4 ms per
key (16-bit split and helper per object, set / direction rewritten) and the rest ≈ 2 ms (`rreg za,zx,zy` after every
`DVIEW` frame and `DAMDRAW`, `DPAR(3)` reading two bytes). Kept as is (readability is the point of B1; the converter could
drop an `rreg` whose results are never read, or a `DOBJ` variant without the constant fields, if the 6 ms matter).

**Sizes:** program `demo.prg` interpreted 7 514 → **6 764 bytes** (−750; program text `$4001`–`$5A6A`), compiled
(Blitz! `c.prg`) 19 314 → **19 908 bytes** (+594; the converted 16-bit splits are longer than `gosub 9500`; `Z/` 1 920 →
1 873 bytes). BASIC variables (interpreted): the arrays `rv()` / `rh()` (338 bytes) and the scalars `f`, `p0`-`p2` are
gone, `mx` is new. Bank 0: `dbebasic` `$3800`–`$3BBB` in the interpreted build only. Bank 1 unchanged: dbew.am `$39FC`,
DWG `$420C`, DMP slot `$5998` (816 bytes), sprite set `$5CC8`, game.res `$6878` (830 bytes, arrays 533 bytes of BASIC
variables), end `$6BB6`, 5 194 bytes free to `$8000`. Demo disk: build 043, `build/demo-vector/vector-demo-blitz-043.d81`.

**Deviations:** (1) compiled +6 ms per animated key instead of "equal" (above); (2) new line marker `@I:` in
`dbew-build.js` (the spec said only "the template loads it"; without the marker the compiled program would need the
file on its disk and would chain the hooks in front of the VDC-BASIC statements it hands to the interpreter);
(3) line 12 checks the version byte `$3803` instead of the installer's RREG A (A = 0 / 1 are both fine).

## Result B1c follow-up (2026-12-03, commit b0867c1; user approval 2026-12-03)

Goal: win back the ≈ 6 ms per animated key the compiled template lost in B1c (`DOBJ` in the goblin step ≈ 4 ms, `rreg
za,zx,zy` after every `DVIEW` / `DAMDRAW` and the word `DPAR(3)` ≈ 2 ms), without making the template less readable.

**1. RREG rule (converter, `prunable()` in `tools/js/core/dbebasic.js`).** A backward liveness analysis of the three
results za / zx / zy over the statements of the whole program (a statement = a segment between colons). Behind a lib call
the converter writes only the RREG variables that a `DERR(0)` / `DRX(0)` / `DRY(0)` may read before the next lib call is
executed: none, some (`rreg,zx`, `rregza`, `rreg,,zy` …; BASIC 7 and Blitz! take empty RREG fields) or all. Correctness
argument: a read R is reachable from the last call C executed before it without another call in between, so R's register
is live behind C and C keeps that RREG variable; calls with a shortened RREG in between leave the variable as C set it. So
every read sees what the extension would return. The analysis is conservative (it may keep more, never less):
- flow: the next statement, except behind `GOTO`, `RETURN`, `END`, `STOP`, `RUN`, `RESUME` at the start of a statement;
  `GOTO` / `THEN n` / `ELSE n` / `ON … GOTO` / `RUN n` targets; an `IF` also reaches every `ELSE` part behind it in its line
  and the next line; a statement that starts with `ELSE` runs only when its IF jumps to it, reached in any other way it skips
  to the next line (BASIC 7); every `TRAP` target is reachable from every statement; `DO` / `LOOP` / `EXIT` reach behind
  every `LOOP` / `DO`;
- `NEXT`: loops back behind the FORs it can belong to, from a forward analysis of the possible FOR stacks (per subroutine
  level: a NEXT never searches below a GOSUB frame and a RETURN drops the frames above it, so a GOSUB passes the stack on
  unchanged and a subroutine starts with an empty one; a FOR replaces an open loop of the same variable; a TRAP target,
  any `DO` in the program or more than 64 stacks / depth 8: behind every FOR);
- `GOSUB`: the reads of the subroutine up to its RETURN (summary computed with RETURN reaching nothing) plus the statement
  behind the GOSUB; a `RETURN` reaches behind every GOSUB of the program (so a call inside a subroutine keeps what any return
  point may read);
- a statement that starts with a DBE lib call (also behind its leading ELSE) ends the results' life (its arguments are read
  first); one behind THEN / ELSE does not; a `DCELL` always keeps the whole RREG (its value is zx) and ends their life;
- give up (keep every RREG): `RESUME`, `COLLISION`, `BEGIN` / `BEND`, a `GOTO` / `GOSUB` without a line number, a result read
  inside a `DEF` statement.

`convert(text, {prune: false})` keeps every RREG (the B1b output, byte-identical; the node tests of the single forms use it).
In the template: `dmove ac:mx=drx(0)` → `sys3331,3,ac,0:rreg,zx:mx=zx`; `dview k` (2130), `dview:damdraw 0,0` (2140), `damdraw
0,0` (231, 7065) → no RREG; the set-up calls followed by `if derr(0)` → `rregza`; `DVIEW` / `DAMDRAW` in the subroutine 7590
and the calls in the event subroutines keep `rregza` (line 9100, behind a `gosub 8995`, reads `DERR(0)`).

**2. Empty optional parameters (B1-12, `dbebasic` v1.1).** Parser of `engine/dbebasic.s`: for an optional parameter a comma
followed by another comma (or a comma as the first character, `dview ,1`) is an empty parameter; it gets the default of its
slot as if it were not given (shared routine `dflt`: D_0, D_FFFF, D_3, D_KEEP). A required parameter and the end of the
statement after a comma go to `$8812`, which reports `?SYNTAX ERROR`. Version byte `$3803` = `$11`; size 956 → 971 bytes
(`$3800`–`$3BCA`, 1 077 bytes free below `$4000`). Converter: an empty optional parameter is not given (no POKE for kept DOBJ
fields, the default for the others); empty required parameters and a trailing comma are refused with the line number.
Template line 3100: `for g=0 to ng-1:dobj g,rt(g,gi(g)),,,(fc+g)and3:next:return` (set, direction, flags written once by line
225, as before B1c; MAPINIT only zeroes the object count); line 12 needs v1.1 (`peek($3803) < $11`: message).

**3. Two cheaper converter forms** (measured before they were taken, prototype in the session scratchpad: Blitz! improved
runtime + fast math, 1 MHz cycles per execution, loop overhead subtracted, values initialised as in the template):

| Form | cycles |
|---|---|
| goblin step, 2 objects: template before B1c (byte arrays `rv()` / `rh()`, `b=b+6`) | 22 243 |
| B1c: `dobj g,rt(g,gi(g)),0,255,…` (`z0=3153+6*g`, split with `/256`, set / direction written) | 31 239 |
| cell + phase only (`,,,`), `z0`, `/256` | 27 603 |
| … with the integer address helper `z0%` | 25 825 |
| … with `*.00390625` instead of `/256` | 26 329 |
| … with both (**taken**) | **24 551** |
| `poke z0+1,z1/256` / `poke z0+1,z1*.00390625` / the same with `z0%` | 3 977 / 3 424 / 3 791 / 3 238 |
| `z0=3153+6*g` / `z0%=3153+6*g` | 1 442 / 1 252 |
| `rreg za,zx,zy` / `rreg ,zx` / `rreg za` | 1 160 / 379 / 431 |
| `n=peek(3078)` / `n=(peek(3078)+256*peek(3079))` (= `dpar(3)`) | 560 / 1 544 |

`.00390625` = 2^-8 exactly. Checked as in B1b: `poke a+1,v*.00390625:poke a,v-256*peek(a+1)` read back = v for every v = 0
… 65535 under Blitz! (and every 7th v with the address `z0%`), for the fractions 300.7, 0.9, 255.99, 256.5, 65535.9, 511.5
(truncated), interpreted every 97th v: 0 errors; the mutated constant `.0039062` is found. The DOBJ address helper `z0%`
holds 3 153 … 3 243 (an integer variable is safe; the cell helper stays a float, cells go up to 65 535). Every 16-bit write
of every keyword uses the new split (6 bytes longer per write; the longest template lines 196 / 7010 / 7014 still convert
below 250 bytes).

**Time per animated key** (VICE, `--sprites --styles`, b0867c1, 2026-12-03; E2 = build 042 values of E1 spec 10.3, B1c
from "Result B1c"):

| Tour | Blitz! E2 | Blitz! B1c | Blitz! follow-up | interpreted B1c | interpreted follow-up |
|---|---|---|---|---|---|
| default (sprite tour) | 421 | 427 | **422** | 720 | 715 |
| `--tour levels` | 514 | 520 | **515** | 786 | 781 |
| `--tour events` | 508 | 514 | **509** | 794 | 789 |
| `--tour automap` / `levelmap` | – | 362 / 569 | 358 / 563 | 680 / 865 | – |
| without sprites (default tour) | – | 429 | 426 | 599 | – |

Intermediate state (RREG dropped only when no result is read, `dobj g,c,,,ph`, still `/256` and `z0`): Blitz! 424 / 516 /
510. So 5 of the 6 ms are back; the rest (≈ 1 ms) is the 16-bit split of the goblin cells (24 551 against 22 243 cycles per
step for 2 goblins, ≈ 1.1 ms at 2 MHz) and `DPAR(3)` reading a word (≈ 0.5 ms), minus the RREG savings. Interpreted: −5 ms
(the extension parses `,,,` faster than `0,255,`).

**Tests** (2026-12-03, b0867c1):
- `cd tools/js && node --test test/dbebasic-convert.test.js test/dbebasic.test.js`: 14/14 (new: empty parameters of every
  kind and their refusals; the RREG analysis on small programs: template main step, TRAP target, next line, GOSUB, GOTO,
  subroutines, NEXT of inner / outer loops, IF false branch, ELSE parts, ON GOTO, RUN, DO, the give-up keywords, DCELL).
- `node test/vice_dbebasic.js`: PASS, 72 steps (new: `dmap md,,0`, `dobj 1,c0+5,,,3`, `dobj 0,c0+1,,7,,132`, `dobj
  0,c0+1,0,255,,4`, `damdraw 0,0,,65535`, `dview ,1`, `dview:damdraw 0,0`, `dlib 5,,,c0+1` and three steps that read only DRX /
  DERR / DRY between two calls), 19 error cases (new: `dobj 1,0,`, `dobj 1,,3`, `dsetcell ,1`, `dview ,`, `dmap md,,`: `?SYNTAX
  ERROR`), LIST and keyboard round trip with a line of empty parameters; log area enlarged to 96 steps. Mutation: empty
  parameter written as 0 instead of the default → steps 21-30 differ.
- `node test/vice_dbebasic_blitz.js`: PASS, conv and blitz 72/72 against key, VRAM identical (the converted listing has
  dropped RREGs behind `dview k`, `dview` + `damdraw` and `rreg,zx` / `rregza` / `rreg,,zy` in the three new steps). Mutation:
  partial RREGs left out → steps 42-44 differ (glue `t=dcell(c0+w*h)` in front leaves A = 6, X = 7).
- `node wire/test/vice_demo.js --game demo-vector --styles --sprites`, interpreted and `--blitz`: default 72/72, `--tour levels`
  83/83, `--tour events` 178/178; `--blitz` also `--tour automap` 35/35, `--tour levelmap` 21/21 and without `--sprites` 63/63:
  all prompts equal to the model.
- Not run: sim65 (no lib change: `dbe0.2.lib` md5 `57dad504…` unchanged, dbew lib unchanged), Z64K (no VDC visual change),
  editor smoke test, the other tours (`--burst`, `--sound`, `--stop`, `--esc`: no path of theirs differs from the runs above
  in the converted code).

**Sizes:** `dbebasic` 971 bytes (+15). Program `demo.prg` interpreted 6 795 → 6 790 bytes (both built with today's builder;
B1c recorded 6 764), compiled `c.prg` 19 908 → 19 810 bytes. Demo disk: build 044,
`build/demo-vector/vector-demo-blitz-044.d81`.

**Deviations:** (1) the compiled template is 1 ms per key slower than E2 (not equal); (2) besides the requested RREG rule
and empty parameters the converter got the partial RREG (offered in the request), the `*.00390625` split and the integer
DOBJ address helper `z0%` (measured above; they change every converted 16-bit write); (3) empty parameters work for every
optional parameter of every keyword, not only DOBJ, and the extension's version byte is `$11` (template line 12 asks for at
least v1.1); (4) `test/vice_dbebasic.js` log area `$7000`–`$87FF` (was `$7000`–`$7FFF`).

