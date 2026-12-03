# dbebasic: BASIC keywords for the DBE / dbew lib

As of 2026-12-03 (phases B1a, B1b, B1c, decisions B1-11 and B1-12 and the B1c follow-up of `docs/specs/B1-basic-extension.md`). Source `engine/dbebasic.s`, token file
`engine/dbebasic.txt`, converter for Blitz! `tools/js/core/dbebasic.js`, tests `test/vice_dbebasic.js`,
`test/vice_dbebasic_blitz.js`.

`dbebasic` is a BASIC 7 extension that replaces `SYS 3331,F,X,Y` + `POKE 3072 …` + `RREG` with keywords. It only parses
the parameters, fills the parameter block `$0C00`, calls the stub (`$0D03`) and keeps A, X, Y of the call; all game rules
stay in the BASIC program. Lib error codes never raise a BASIC error: the program checks `DERR(0)`. Syntax and range
errors of the parameters are BASIC errors as usual (`?SYNTAX ERROR`, `?ILLEGAL QUANTITY`).

## Loading

```
BLOAD"DBEBASIC",B0,U8        : REM bank 0 $3800-$3BCA (load address in the file)
SYS 14336                    : REM install; RREG A: 0 = installed, 1 = was installed already (nothing changed)
```

Install it **after** VDC-BASIC v3 (`BOOT`, `SYS 7168`): it saves the four BASIC vectors it finds (`$030C` tokenise,
`$030E` list, `$0310` execute, `$02FC` function) and passes every token that is not its own to them. It works without
VDC-BASIC as well (the saved vectors are then the ROM's). A second `SYS 14336` does not chain the extension to itself.
It prints nothing. Load the stub and the lib as before; `DINIT` replaces `SYS 3328`.

Header (fixed addresses): `$3800` `JMP` install, `$3803` version (BCD, `$11` = v1.1: empty optional parameters; `$10` =
v1.0), `$3804` / `$3805` / `$3806` A / X / Y of the last lib call (what `DERR(0)`, `DRX(0)`, `DRY(0)` return). Memory: code,
tables and variables `$3800–$3BCA` (971 bytes); `$3BCB–$3FFF` (1 077 bytes) are free for it to grow. No zero page of its own.

As with every BASIC keyword, a variable name must not contain a keyword: `DMAP`, `DRX`, `DOBJ` … are reserved also
inside longer names (`ADRX` is `A` + `DRX`). The template's `dx()`, `dy()`, `dr` are fine.

## Statements

Parameters in brackets are optional (default after `=`). The lib input each parameter goes to is given as P0–P3 (words
of the parameter block), X, Y. Inputs a keyword does not list: X and Y are 0, P0–P3 keep their value. All parameters are
evaluated before anything is written, so an argument may use `DPAR` or `DCELL`.

**Empty parameters** (v1.1, B1-12): an optional parameter may be left empty between commas; it then counts as not given
(its default, or, where the table says "keep", the slot or field keeps its value). So later parameters can be given without
repeating earlier ones: `dobj g,c,,,ph` writes only cell and phase of object g, `dmap md,,1` = `dmap md,0,1`, `dview ,1` =
`dview 0,1`, `dlib 5,,,c` = `dlib 5,0,0,c`. A required parameter must not be empty, and a statement must not end with a comma
(`?SYNTAX ERROR`).

| Keyword | F | Parameters → lib input | Results (section "Functions") |
|---|---|---|---|
| `DINIT` | 0 | – (`SYS 3328`) | DRX = version (dbew 1) |
| `DMAP dmp [,copy=0 [,automap=0]]` | 1 MAPINIT | dmp → P0, copy → P1, automap → X | DRX = W, DRY = H, DPAR(0) start cell, DPAR(1) start direction |
| `DGEOM dwg [,origin=65535]` | 12 GEOMSET | dwg → P0, origin → P1 | set-up loader only |
| `DSCREEN p0, p1, shown [,a0=0 [,a1=0]]` | 15 SCREENSET | P0, P1, X, P2, P3 | |
| `DSPRITES set, s2 [,vram=0]` | 9 SPRITESET | set → X, s2 → P0, vram → P1 | set-up loader only |
| `DRES res` | 21 RESFILL | res → P0 | DRX = number of arrays; set-up loader only |
| `DAMINIT mode [,r=0 [,glyphs=0]]` | 17 AMINIT | mode → X, r → Y, glyphs → P0 | |
| `DSOUND on [,voice=3]` | 20 SNDSET | on → X, voice → Y | |
| `DSETPOS cell, dir` | 2 SETPOS | cell → P0, dir → X | |
| `DMOVE action` | 3 MOVE | action → X (0 forward … 6 turn around) | DRX 0 moved / 1 blocked / 2 object, DRY tile or object, DPAR(0) position, DPAR(1) content byte, DPAR(2) first event (65535 none), DPAR(3) intermediate frames |
| `DVIEW [frame=0 [,noflip=0]]` | 4 VIEW | frame → X, noflip → Y | |
| `DAMDRAW w, h [,vram [,attr]]` | 18 AMDRAW | w → X, h → Y, vram → P0, attr → P1 (not given: keep their value; attr 65535 = attributes untouched) | |
| `DSETCELL cell, tile` | 6 SETCELL | cell → P0, tile → X | |
| `DSETITEM cell, content [,clear=0]` | 16 SETITEM | cell → P0, content → X, clear → Y | |
| `DITEM item, set` | 10 ITEMSET | item (0 … 63) → X, set → Y (sprite set + 1, 0 = none) | |
| `DVCOPY mode, ram, vram, len` | 19 VCOPY | mode → X, ram → P0, vram → P1, len → P2 | |
| `DOBJN n` | – | n (0 … 16) → `$0C50` | no lib call |
| `DOBJ i, cell [,set [,dir [,phase [,flags]]]]` | – | object i (0 … 15) at `$0C51 + 6 i`: cell (word), set, direction, phase, flags | no lib call; fields not given or left empty keep their value (`dobj g,c,,,ph`) |
| `DLIB f [,x=0 [,y=0 [,p0 [,p1 [,p2 [,p3]]]]]]` | f | x → X, y → Y, p0 … p3 → P0 … P3 (not given: keep their value) | raw call of any function (BUFSET, POOLSET, …) |

Byte parameters (X, Y, the DOBJ fields set … flags, f of DLIB) take 0 … 255, words 0 … 65535; anything else is
`?ILLEGAL QUANTITY`.

## Functions

The BASIC 7 ROM reads `(` and an argument before it hands a function token to an extension, so every function takes an
argument in brackets; for `DERR`, `DRX`, `DRY` it is a dummy (as `POS(0)`).

| Function | Value |
|---|---|
| `DERR(0)` | A of the last lib call (0 = ok; codes `docs/formats.md`, plus 7, 8, 12, 13 of dbew) |
| `DRX(0)`, `DRY(0)` | X, Y of the last lib call |
| `DPAR(n)` | P0 … P3 (n = 0 … 3), read from the parameter block when evaluated |
| `DCELL(cell)` | calls CELL (F 5) with P0 = cell, returns the tile index (= DRX); DRY = content byte, DPAR(1) = tile flags, DERR = 6 outside the map |

`DOBJ` and `DOBJN` call no lib function and leave the results unchanged. The statements do not set BASIC's `RREG`
registers.

## Example (the template's main step, `demo-vector/demo.bas` since B1c, shortened)

```
2110 if lb then mx=1:poke 208,0:else dmove ac:mx=drx(0):if mx<>0 then poke 208,0
2111 lk=-1:e1=dpar(2):if ac<4 and mx=1 and lb=0 then gosub 7100:...
2116 if mx=0 then pc=dpar(0):...
2120 n=dpar(3):if peek(208) or mx then n=0
2130 if n>0 then for k=1 to n:dview k:next
2140 dview:damdraw 0,0:gosub 9600:...
3100 for g=0 to ng-1:dobj g,rt(g,gi(g)),,,(fc+g)and3:next:return
```

The result of `DMOVE` is kept in a variable (`mx`): the following `DVIEW` / `DAMDRAW` calls replace what `DRX(0)` returns.
The goblin step (3100) writes only cell and phase; set, direction and flags were written once at the set-up (line 225).
The template loads the extension only in its interpreted build (lines 12-13, marked `@I:`; `dbew-build.js --blitz` drops
them and converts the keywords).

## Tokens

Statements `$FE50`–`$FE62` in the order of the table above (`DINIT` `$FE50` … `DLIB` `$FE62`); functions `DERR` `$CE21`,
`DRX` `$CE23`, `DRY` `$CE24`, `DPAR` `$CE25`, `DCELL` `$CE26` (`$CE20` and `$CE22` are placeholders: a second byte `$20`
is skipped by CHRGET, `$22` is a quote for the ROM's statement skip). Tokens are an interface: new keywords are appended.
Tokenise a listing on the PC with VDC-BASIC's tokeniser:

```
python3 ~/git/vdc-basic/test/bastok.py --start 0x4001 --tokens engine/dbebasic.txt game.bas game.prg
```

All builds of this repository (`demo/build.js`, `dbew-build.js`, the test harnesses) pass `--tokens engine/dbebasic.txt`;
a listing without DBE keywords tokenises byte-identically.

## Compiling with Blitz!

Blitz! knows only BASIC 7, so the keywords are converted to plain BASIC before compiling; the compiled program does not
need the extension. `node tools/js/cli/dbew-build.js GAME.toml --blitz` does it automatically (prepared listing
`demo-prep.bas` → `demo-dbe.bas` → `blitzprep.py` → `bastok.py` → blitzc); by hand:

```
node tools/js/cli/dbebasic.js game.bas game-conv.bas      # exit code 2 + line number if a line cannot be converted
```

What the converter writes (same semantics as the extension: defaults, slots that keep their value, empty parameters, all
parameters evaluated before the first POKE; the forms with a complete `rregza,zx,zy` are those of a call whose results may
all be read, see "RREG" below):

| Source | Converted |
|---|---|
| `dmove ac` | `sys3331,3,ac,0:rregza,zx,zy` |
| `dsetcell c,t` | `poke3073,c*.00390625:poke3072,c-256*peek(3073):sys3331,6,t,0:rregza,zx,zy` |
| `dsetcell c+1,t` | `z0=c+1:poke3073,z0*.00390625:poke3072,z0-256*peek(3073):sys3331,6,t,0:rregza,zx,zy` |
| `dmap md` | `…P0 = md…:poke3074,0:poke3075,0:sys3331,1,0,0:rregza,zx,zy` (constants folded) |
| `damdraw 0,0` | `sys3331,18,0,0:rregza,zx,zy` (P0 / P1 kept) |
| `derr(0)`, `drx(0)`, `dry(0)` | `za`, `zx`, `zy` |
| `dpar(2)` | `(peek(3076)+256*peek(3077))` |
| `t=dcell(c)` | `poke3073,c*.00390625:poke3072,c-256*peek(3073):sys3331,5,0,0:rregza,zx,zy:t=zx` (in front of the statement) |
| `dobj 1,c,s` | `poke3160,c*.00390625:poke3159,c-256*peek(3160):poke3161,s` |
| `dobj g,c,,,ph` | `z0%=3153+6*g:pokez0%+1,c*.00390625:pokez0%,c-256*peek(z0%+1):pokez0%+4,ph` (empty fields: no POKE) |

`.00390625` is 1/256 exactly (faster than `/256` under Blitz!, the same bytes for 0 … 65535 and fractions, checked
exhaustively under Blitz!).

**RREG** (B1c follow-up): the converter analyses the flow of the whole program and writes after a lib call only the RREG
variables that a `DERR(0)` / `DRX(0)` / `DRY(0)` may read before the next lib call: none (`dview:damdraw 0,0` in the main
step: `sys3331,4,0,0:sys3331,18,0,0`), some (`dmove ac:mx=drx(0)`: `sys3331,3,ac,0:rreg,zx:mx=zx`; `dvcopy …:if derr(0) then
9100`: `…:rregza`) or all. The analysis is conservative: a read reachable through any jump, `GOSUB` / `RETURN`, `NEXT`, the
false branch of an `IF` or the `TRAP` target counts; a call inside a subroutine keeps what any return point may read; a
`DCELL` keeps all three (its value is `zx`); a program with `RESUME`, `COLLISION`, `BEGIN` / `BEND` or a result read in a
`DEF` keeps every RREG. `convert(…, {prune: false})` writes the complete RREG everywhere. The rule in detail: spec B1,
"Result B1c follow-up".

Rules for listings that are compiled:

- Do not use the variables `za`, `zx`, `zy`, `z0`–`z9` (nor longer names starting with them): the converter uses them.
  Blitz! itself reserves `Q0`–`Q9` (blitzprep) and, with `vdcSys`, `YY`, `Y0`–`Y9`.
- `DCELL` is called in front of its statement, so it must not stand in the THEN / ELSE part of an IF
  (`if a then t=dcell(c)`: write `t=dcell(c):if a then …`), nor in a `DO` / `DEF` statement, nor behind `DERR`, `DRX`,
  `DRY`, `DPAR` of the same statement (`a=drx(0)+dcell(c)`: the call would run first). A DCELL in the IF condition is fine.
- Converted lines are long (about 30 bytes per 16-bit parameter); a line over 250 bytes after conversion is refused: split it.
- With a variable, `DOBJN n` > 16, `DOBJ i` > 15 and `DPAR(n)` > 3 are not checked in the compiled program (constants are
  checked when converting).
- Empty parameters: only optional ones, and not at the end of the statement (refused with the line number, as the
  extension's `?SYNTAX ERROR`).
- A keyword rewrites all the parameters given on every call; where a loop calls the same function with unchanged P slots,
  leave the optional P parameters out or empty (`damdraw 0,0` = `sys3331,18,0,0`, B1-11; `dobj g,c,,,ph`, B1-12) or use
  `DLIB f,x,y` (P0–P3 kept).
