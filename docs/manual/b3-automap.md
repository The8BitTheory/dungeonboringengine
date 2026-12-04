# B3. The automap

As of build 045 / E3 / B1c.

Step 3 adds the automap: every move marks the cells the player has seen, and **M** shows the explored part of the level
as a popup over the view; any key closes it.

```
node tutorial/build.js --step 3
x128 -80col -VDC64KB -autostart build/manual/tutorial-s3.d81
```

(Collection disk: `RUN"STEP3"`.) Full listing: [tutorial/steps/03-automap.bas](../../tutorial/steps/03-automap.bas).

![Step 3: the automap popup in the doorway to the key room](img/c128-b3-automap.png)

## What is new

<!-- diff: 03-automap.bas -->
```diff
+ 207 daminit 1,255:if derr(0) then 9100
+ 231 damdraw 0,0
+ 2015 if k$="M" then gosub 6800:goto 2000
- 2140 dview:gosub 9600
+ 2140 dview:damdraw 0,0:gosub 9600
+ 6800 poke 208,0:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc mb,49152+pg*5184,36,144,36,80:vmc mt,59520+pg*648,36,18,36,80
+ 6810 damdraw 18,18,mb,mt:if derr(0) then 9100
+ 6820 next:gosub 6950:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc 49152+pg*5184,mb,36,144,80:vmc 59520+pg*648,mt,36,18,80:next:return
+ 6950 getkey k$:return
```

## Seen cells (lines 207, 231, 2140)

The automap module `dbew.am` (loaded in line 20 since step 1) keeps a "seen" bit per cell in the content layer of the
level (bit 6 of the content byte; bit 7 is the automap marker you can set in the editor, bits 0–5 the item of the cell,
step 7). **Line 207** `DAMINIT 1,255` sets it up: mode 1 draws only the cells seen so far (mode 0 would show the
whole level), and 255 makes every mark reveal what the player sees from the cell: the own row and four cells ahead, two
to the left and right, never through a wall.

`DAMDRAW 0,0` draws nothing; with a size of 0 × 0 it only marks. **Line 231** marks after the first view, **line 2140**
after every move. Which cells count as seen is the module's rule, but when to mark is the program's: a game that wants
a dark level just leaves the marks out, or marks only where a torch burns.

Which tiles show up on the automap, and with which glyph, is set per tile in the editor (flag `automap`, the automap
glyph; chapter [A3](a3-tiles.md)).

## The popup (lines 2015, 6800–6950)

**Line 2015** sends **M** to the subroutine at 6800 and back to the wait.

The popup covers the view (36 bytes × 144 rows from bitmap address 1282, and the 36 × 18 attribute cells behind it), on
both pages, because either page may be shown when the popup closes. **Line 6800** first saves the covered area of each
page to free VRAM (49152 … for the bitmap, 59520 … for the attributes) with `VMC`, the VDC's block copy. **Line 6810**
`DAMDRAW 18,18,mb,mt` draws the map: 18 × 18 cells of 2 bytes × 8 rows each, centred on the player, into bitmap address
`mb` and attribute address `mt`. **Line 6820** waits for a key and copies the saved areas back.

`POKE 208,0` drops keys typed ahead: the popup should not close on a key that was meant for walking.

**Line 6950** is the second (and last) place where the program reads a key. Every key read outside the main loop goes
through `GOSUB 6950`; the test builds replace exactly the `getkey`s of lines 2000 and 6950 (chapter
[B0](b0-toolchain.md)).

The popup, its size and the key **M** are the tutorial's choice. The automap module only draws cells into the VRAM
addresses it is given; a game can draw a smaller map in a corner of the screen and keep it there.

## Try it

- Change `daminit 1,255` to `daminit 0,255`: the popup shows the whole level from the start.
- Draw a 9 × 9 map into the lower right corner of the view instead: `damdraw 9,9,mb+…,mt+…`, and leave out the save and
  restore.
