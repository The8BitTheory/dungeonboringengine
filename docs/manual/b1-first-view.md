# B1. The first view

As of build 045 / E3 / B1c.

Step 1 loads the engine, sets up the screen and draws one view of the main level: you stand in the start room, facing
north. Any key except **X** is ignored; **X** ends the program.

```
node tutorial/build.js --step 1
x128 -80col -VDC64KB -autostart build/manual/tutorial-s1.d81
```

(Collection disk: `RUN"STEP1"`.)

![Step 1: the first view](img/c128-b1-first-view.png)

## The listing

<!-- listing: 01-view.bas -->
```basic
# dbew tutorial, step 1: the first view (docs/manual/b1-*.md). Build: node tutorial/build.js --step 1
1 poke 57,0:poke 58,32:clr:trap 9000
2 if peek(dec("1c03"))<>dec("30") then print"needs vdc-basic v3 (run boot)":end
10 print"dbew tutorial ...":bank 0:fast:poke 2592,10
@I:12 bload"dbebasic",b0,u8:if ds<>0 or peek(dec("3803"))<dec("11") then slow:print"needs dbebasic v1.1, ds=";ds:end
@I:13 sys 14336
16 @mem
20 bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.ini",b1,u8:bload"dbew.x",b1,u8:bload"dbew.am",b1,u8:bload"dbe0.2.keys",b0,u8:if ds<>0 then 9100
21 sys 3984,3:ky=1
30 dinit:if derr(0) or drx(0)<>1 then 9100
40 bload"wire.dwg",b1,u8:if ds<>0 then 9100
100 rgo 28,16:rst 2:for c=0 to 95:vmc dec("3200")+16*c,40960+8*c,8:next:vmf 0,0,40960:vmf 32768,15,4096
110 rgo 25,192:disp 0:attr 32768:rgw 26,dec("f0")
120 for pg=0 to 1:vdm 0,pg*16384,80:vdr 14,14,292,148,1:vdr 12,12,296,152,1:next
195 bload"main.dmp",b1,u8:if ds<>0 then 9100
200 dmap md:if derr(0) then 9100
205 w=drx(0):mh=dry(0):pc=dpar(0)
210 dgeom mg:if derr(0) then 9100
220 dscreen 0,16384,0,32768,34816:if derr(0) then 9100
230 dview:if derr(0) then 9100
2000 getkey k$
2010 if k$="X" then 8990
2150 goto 2000
8990 gosub 8995:slow:rst 3:print chr$(147);:end
8995 if ky then sys 3984,0:ky=0
8996 return
9000 trap:gosub 8995:slow:print"?error";er;"in line";el:end
9100 trap:gosub 8995:slow:print"load or setup error, ds=";ds;" a=";derr(0):end
```

The line numbers are those of the demo's template (`demo-vector/demo.bas`); the steps grow into it, and the gaps are
where the later steps put their lines. Three lines of this step differ from the template; `tutorial/steps.json` names
them with the reason (line 10: the title; 195 and 205: the simpler forms of this step).

## Memory (lines 1–16)

**Line 1** ends the BASIC variables at bank 1 `$2000` (`POKE 57,0:POKE 58,32` sets the top of the variable memory) and
clears them with `CLR`: the engine's resident code and data start at `$2000` (chapter [B0](b0-toolchain.md)). `TRAP
9000` sends any BASIC error to line 9000. Keep this line exactly as it is.

**Line 2** checks the version byte of VDC-BASIC: the program needs v3, installed by `BOOT`.

**Line 10** selects bank 0 for `BLOAD`, `SYS` and `PEEK`, switches to 2 MHz (`FAST`: the game draws only on the
80-column screen, where FAST is allowed) and allows 10 keys in the keyboard buffer (`POKE 2592,10`).

**Lines 12–13** (`@I:`) load and install the keyword extension `dbebasic` behind VDC-BASIC; line 12 also checks its
version (v1.1 or newer). From here on the program can use `DINIT`, `DMAP`, `DVIEW` and the other DBE keywords. The
compiled program does not need them (chapter [B9](b9-compiling.md)).

**Line 16** is the placeholder `@mem`; the builder writes the data addresses there (`md` the map slot, `mg` the view
geometry, and more that later steps use).

## Loading the lib (lines 20–40)

**Line 20** loads the engine files: the stub and the low part into bank 0, the lib, the set-up loader `dbew.ini`, the
resident code `dbew.x` and the automap module `dbew.am` into bank 1, and the keyboard helper. `ds` is the disk status;
anything but 0 goes to the error line 9100. The automap module is used from step 3 on; loading everything in one line
keeps the line equal to the template.

**Line 21** switches the keyboard helper on (`SYS 3984,3`): RUN/STOP no longer breaks the program but types ESC (27).
`ky=1` remembers to switch it off again (line 8995).

**Line 30** `DINIT` initialises the lib. Every keyword leaves the results of its call behind: `DERR(0)` is the error
code (0 = fine), `DRX(0)` and `DRY(0)` two result values, `DPAR(n)` four more. After `DINIT`, `DRX(0)` is the lib version
(1 for `dbew`). A lib error never raises a BASIC error; the program asks `DERR(0)`. Every keyword with its parameters and
results: [docs/dbebasic.md](../dbebasic.md).

**Line 40** loads `wire.dwg`, the view geometry. The builder makes it from the `[view]` section of the project (size of
the viewport, field of view, depth, wall styles; chapter [A8](a8-by-hand.md)) and packs it into bank 1 at `mg`.

## The screen (lines 100–120)

These lines are plain VDC-BASIC; the engine does not care how you set up the screen around the view, only where its
pages are (line 220). Command reference: `~/git/vdc-basic/docs/reference/commands.md`.

**Line 100**: `RGO 28,16` switches the VDC to 64 KB of video memory; `RST 2` reloads the character set into it. The loop
copies the 96 characters from code 32 on, packed to 8 bytes each, to VRAM 40960: the font for the text below the view
(step 2). `VMF 0,0,40960` clears both bitmap pages and the attributes; `VMF 32768,15,4096` sets the attributes of both
pages to white on black.

**Line 110**: bitmap mode with attributes (`RGO 25,192`), page 0 shown (`DISP 0`), its attributes at 32768 (`ATTR`),
white on black (`RGW 26,…`).

**Line 120** draws a double frame around the view on both pages (`VDM` selects the page, `VDR` draws a rectangle). The
view itself is 288 × 144 pixels at pixel 16, 16 of the 640 × 200 bitmap.

## The level and the view (lines 195–230)

**Line 195** loads the main level (`main.dmp`, made by the builder from `[maps.main]` of the project) into the map slot
`md`.

**Line 200** `DMAP md` hands the level to the lib (MAPINIT). Its results: `DRX(0)` the width, `DRY(0)` the height,
`DPAR(0)` the start cell. **Line 205** keeps them in `w`, `mh` and `pc`: the following calls overwrite the results, so a
value the program needs later goes into a variable at once. A cell number is `y * w + x`.

**Line 210** `DGEOM mg` sets the view geometry, **line 220** `DSCREEN` the two pages (bitmaps at 0 and 16384, page 0
shown, attributes at 32768 and 34816).

**Line 230** `DVIEW` draws the view of the current position into the hidden page and shows it. The first `DVIEW` also
clears the set-up loader from bank 1: the set-up keywords (`DGEOM`, `DSPRITES`, `DRES`) belong before it.

## The wait and the end (lines 2000–9100)

**Line 2000** waits for a key, **2010** ends on **X**, **2150** waits again. This is the skeleton of the main loop of
step 2.

**Line 8990** ends the program: the keyboard helper off (8995), 1 MHz, `RST 3` (the normal text screen back), clear the
screen.

**Line 9000** reports a BASIC error (through `TRAP 9000` of line 1), **line 9100** a disk or lib error: `ds` the disk
status, `DERR(0)` the error code of the last lib call (codes: [docs/formats.md](../formats.md)). Both switch the keyboard
helper off first, so RUN/STOP works again at the prompt.

Try it: change the start in the editor (or `start = [3, 7]` and `dir = "N"` of `[maps.main]` in
[tutorial/game.toml](../../tutorial/game.toml)), build again, and the first view changes; the program reads the start
from the level.
