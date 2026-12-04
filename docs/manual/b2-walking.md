# B2. Walking

As of build 045 / E3 / B1c.

Step 2 adds the main loop: one key, one move. **W** forward, **S** back, **A** / **D** a step to the side, **Q** / **E**
turn left / right, **T** turn around, **X** quit. Every move is animated, a step makes a soft sound, and a position line
below the view shows the cell and the direction.

```
node tutorial/build.js --step 2
x128 -80col -VDC64KB -autostart build/manual/tutorial-s2.d81
```

(Collection disk: `RUN"STEP2"`.) Full listing: [tutorial/steps/02-walk.bas](../../tutorial/steps/02-walk.bas).

![Step 2: after a short walk, facing south](img/c128-b2-walking.png)

## What is new

The lines of step 2 that are new (`+`) or changed (`-` old, `+` new) against step 1:

<!-- diff: 02-walk.bas -->
```diff
+ 125 vcs 40960,1,8:vmp 14082,"x":vmp 30466,"x":vmp 14088,"y":vmp 30472,"y":ox=-1:oy=-1:od=-1
+ 206 bank 1:dr=peek(md+10):bank 0
+ 208 dsound 1,3:if derr(0) then 9100
+ 235 gosub 9600
+ 2020 ac=instr("WSADQET",k$)-1
+ 2100 if ac<0 then 2000
+ 2110 dmove ac:mx=drx(0):if mx<>0 then poke 208,0
+ 2113 if mx<>0 then 2000
+ 2116 if mx=0 then pc=dpar(0):if ac>3 then dr=(dr+asc(mid$("312",ac-3,1))-48)and3
+ 2120 n=dpar(3):if peek(208) or mx then n=0
+ 2130 if n>0 then for k=1 to n:dview k:next
+ 2140 dview:gosub 9600
+ 9600 yy=int(pc/w):xx=pc-yy*w
+ 9610 if xx<>ox then t$=right$(str$(xx),2):vmp 14084,t$:vmp 30468,t$:ox=xx
+ 9620 if yy<>oy then t$=right$(str$(yy),2):vmp 14090,t$:vmp 30474,t$:oy=yy
+ 9630 if dr<>od then t$=mid$("nesw",dr+1,1):vmp 14094,t$:vmp 30478,t$:od=dr
+ 9640 return
```

## One key, one move (lines 2000–2140)

**Line 2020** turns the key into an action number: `W S A D Q E T` are 0 … 6, the numbers `DMOVE` takes. Any other key
gives −1, and **line 2100** goes back to the wait.

**Line 2110** `DMOVE ac` asks the lib to make the move. The lib checks the map (walls, solid tiles) and updates its
position; it does not draw yet. `DRX(0)` says what happened: 0 moved, 1 blocked (a wall), 2 an object in the way (E4).
The program keeps it in `mx` at once, because the next keyword call overwrites the results. A blocked move also empties
the keyboard buffer (`POKE 208,0`: 208 holds the number of keys waiting), so keys typed ahead against a wall do not
pile up. **Line 2113** goes back to the wait after a blocked move: nothing changed, nothing to draw.

**Line 2116** keeps the program's copy of the position: `DPAR(0)` is the new cell, and a turn changes the direction `dr`
(0 north, 1 east, 2 south, 3 west; **Q** adds 3, **E** 1, **T** 2). The start direction comes from byte 10 of the level
in bank 1 (**line 206**). The lib knows its position too; the program keeps its own copy because the game rules
(events, the position line) need it all the time.

**Lines 2120–2140** draw the move. `DPAR(3)` is the number of intermediate frames of this move (a step and a turn have
2, the turn around more, a step with items in view 1; set in `[view.anim]` of the project, the lib decides per move). `DVIEW k` draws intermediate frame k, `DVIEW` alone the
final view. While more keys wait in the buffer (`PEEK(208)`), the program skips the intermediate frames and shows only
the final view: keys typed ahead are played at once, the last one is animated. This is the tutorial's rule; the lib draws
whatever frames you ask for.

## The step sound (line 208)

`DSOUND 1,3` lets the lib play a short noise with the first frame of every step and every turn, on SID voice 3. `DSOUND
0` switches it off. The sounds are built in; a game that wants its own switches them off and plays its own in BASIC.

## The position line (lines 125, 235, 9600–9640)

Below the view the tutorial writes `X  3  Y  7  N`: the cell and the direction, a feedback aid while you walk. It is plain
VDC-BASIC text on the bitmap: **line 125** declares the font that line 100 copied to VRAM 40960 (`VCS 40960,1,8`: one
byte wide, eight rows) and writes the labels on both pages (`VMP` writes a string at a VRAM address; 14082 is pixel row
176, byte 2 of page 0, 30466 the same place on page 1 at 16384). The view flips between two pages, so the text has to be
on both.

**Lines 9600–9640** write the numbers. Every character `VMP` writes is a block copy in the VDC, so the subroutine
rewrites only the fields that changed (`ox`, `oy`, `od` hold the last values; line 125 sets them to −1 so the first call
writes everything). **Line 235** writes the line once after the first view, **line 2140** after every move.

The position line, its place and its look are the tutorial's choice; your game can show anything there, or nothing.

## Try it

- Walk into a wall: the move is blocked and nothing is drawn.
- Hold **W** down in a long corridor: the keys pile up in the buffer and the moves are shown without intermediate frames.
- Change `turn_steps` in `[view.anim]` of [tutorial/game.toml](../../tutorial/game.toml) to 2, build again: the turns
  have one intermediate frame less (`DPAR(3)` follows).
