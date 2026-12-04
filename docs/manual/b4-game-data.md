# B4. Game data, messages and the first events

As of build 045 / E3 / B1c.

Step 4 brings the game data of the project into the program: the texts, flags and events you made in the editor
(chapters [A5](a5-texts-flags.md), [A6](a6-events.md)) and the items ([A7](a7-items.md)). It adds a message area below the position line, the hit points, and the event
dispatcher with its first event kind: the text. Walk to the sign on the west wall of the start room and press **SPACE**
(use); step into the corridor north of the room and the dripping water is mentioned, once.

```
node tutorial/build.js --step 4
x128 -80col -VDC64KB -autostart build/manual/tutorial-s4.d81
```

(Collection disk: `RUN"STEP4"`.) Full listing: [tutorial/steps/04-resources.bas](../../tutorial/steps/04-resources.bas).

![Step 4: the sign, read with SPACE](img/c128-b4-sign.png)

> **Presentation is the game's choice.** The HUD (position line and hit points), the message area, the HP rules, the
> keys and the popups are the tutorial's / demo's choice, written in BASIC; change them in your game. The engine and
> the editor know nothing about them: the editor stores a text and which event shows it, the program decides where and
> how it appears.

## What is new

<!-- diff: 04-resources.bas -->
```diff
+ 42 bload"game.res",b1,u8:if ds<>0 then 9100
+ 44 bank 1:dim tx$(peek(mr+7)),fl%(peek(mr+12)),ev%(peek(mr+17),10),eo%(peek(mr+22)),ch%(peek(mr+27),3),ma$(peek(mr+32)):bank 0
+ 45 bank 1:dim in$(peek(mr+37)),it%(peek(mr+42),peek(mr+43)),ix$(peek(mr+47),peek(mr+48)),sa%(peek(mr+52)),sf$(peek(mr+57)):bank 0
+ 46 dres mr:if derr(0) then 9100
+ 47 bank 1:nm=peek(mr+22):nc=peek(mr+27)+1:bank 0:dim sv(nm-1),cq%(nc-1),eq(7),kc(7),ke(7):hm=20:hp=hm:oh=-1:mf=0
- 125 vcs 40960,1,8:vmp 14082,"x":vmp 30466,"x":vmp 14088,"y":vmp 30472,"y":ox=-1:oy=-1:od=-1
+ 125 vcs 40960,1,8:vmp 14082,"x":vmp 30466,"x":vmp 14088,"y":vmp 30472,"y":vmp 14112,"hp":vmp 30496,"hp":ox=-1:oy=-1:od=-1
- 205 w=drx(0):mh=dry(0):pc=dpar(0)
+ 205 w=drx(0):mh=dry(0):pc=dpar(0):gosub 7500
- 235 gosub 9600
+ 235 gosub 9600:gosub 9650
+ 238 dim dx(3),dy(3):dx(1)=1:dx(3)=-1:dy(0)=-1:dy(2)=1
+ 2017 if k$=" " then lk=-1:lj=0:gosub 7400:goto 2144
+ 2111 e1=dpar(2)
+ 2117 if mx=0 and mf then gosub 7480
- 2140 dview:damdraw 0,0:gosub 9600
+ 2140 dview:damdraw 0,0:gosub 9600:lj=0:if mx or ac>3 then 2144
+ 2143 if e1<65535 then gosub 7200
+ 2144 rem the level change comes in step 6
+ 7200 nq=0:bank 1
+ 7205 a=eb+4*e1:if peek(a)+256*peek(a+1)=pc and nq<8 then eq(nq)=eo%(mi)+peek(a+3):nq=nq+1:e1=e1+1:if e1<ne then 7205
+ 7206 bank 0:tr=1
+ 7210 rd=0:if nq=0 then return
+ 7212 for q=0 to nq-1:e=eq(q):if ev%(e,1)=tr then gosub 7300
+ 7214 next:if rd then gosub 7590
+ 7216 return
+ 7300 k=ev%(e,0):kp=0:if k=0 then return
+ 7302 if ev%(e,3)>=0 then if fl%(ev%(e,3))=0 then return
+ 7304 on k gosub 7310
+ 7306 if ev%(e,4)>=0 and k<>5 then fl%(ev%(e,4))=1
+ 7308 if ev%(e,2) and kp=0 then ev%(e,0)=0
+ 7309 return
+ 7310 t=ev%(e,7):goto 7450
+ 7400 x1=pc-int(pc/w)*w+dx(dr):y1=int(pc/w)+dy(dr):if x1<0 or y1<0 or x1>=w or y1>=mh then return
+ 7405 c=y1*w+x1:nq=0:if eo%(mi+1)=eo%(mi) then return
+ 7410 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,6)=c and nq<8 then eq(nq)=e:nq=nq+1
+ 7415 next:tr=2:goto 7210
+ 7450 if t<0 then return
+ 7452 t$=tx$(t)
+ 7455 u$="":if len(t$)>36 then j=37:gosub 7470:u$=mid$(t$,j+1):t$=left$(t$,j-1)
+ 7460 gosub 7480:vmp 14722,t$:vmp 31106,t$:mf=1:if u$="" then return
+ 7465 vmp 15362,u$:vmp 31746,u$:return
+ 7470 if mid$(t$,j,1)<>" " then j=j-1:goto 7470
+ 7475 return
+ 7480 vmf 14722,0,36,16,80:vmf 31106,0,36,16,80:mf=0:return
+ 7500 bank 1:eb=md+peek(md+18)+256*peek(md+19):ne=peek(md+6)+256*peek(md+7):bank 0
+ 7525 return
+ 7590 dview:damdraw 0,0:gosub 9600:return
+ 9650 if hp=oh then return
+ 9655 t$=right$(str$(hp),2):vmp 14115,t$:vmp 30499,t$:oh=hp:return
```

## game.res and the fixed lines 42–46

The builder compiles the texts, flags, events, tile changes, map files and items of the project into one file,
`game.res`, and packs it into bank 1 at `mr` (line 16). The program does not parse it: the lib fills BASIC arrays from
it.

**Line 42** loads it. **Lines 44 and 45** dimension the arrays; the sizes are bytes in the header of `game.res` (the
`PEEK(mr+…)` values: one maximum index per array dimension). **Line 46** `DRES mr` (RESFILL) fills them by name. The
arrays of line 44 hold the events (E2), those of line 45 the items and sprite sets (E3):

| Array | Content |
|---|---|
| `tx$(n)` | the texts, n = order of `[texts.*]` in the project |
| `fl%(f)` | the flags (0 off, 1 on), with their start values |
| `ev%(e,k)` | the events: k 0 kind (0 = disabled), 1 trigger (1 enter, 2 use), 2 once, 3 needs flag, 4 sets flag (−1 none), 5 map, 6 cell, 7–10 the parameters p1–p4 of the kind |
| `eo%(m)` | the first event of map m (the events are sorted by map; `eo%(nm)` = number of events) |
| `ch%(c,k)` | the tile changes of switches and secret walls: k 0 map, 1 cell, 2 tile A, 3 tile B |
| `ma$(m)` | the disk file of map m |
| `in$(i)`, `it%(i,k)`, `ix$(i,j)`, `sa%(s)`, `sf$(s)` | the items and sprite sets (chapters [B7](b7-items.md), [B8](b8-inventory.md)) |

The meaning of p1–p4 per kind: [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 5.1, items 6.1. The
template rules for these arrays are in [demo-vector/README.md](../../demo-vector/README.md) ("Template rules"); the three
that matter most:

- **Never edit lines 44 and 45** (nor 1, 16 and 46). They run once, before anything else is dimensioned.
- **No `CLR` and no `RUN` after line 1**: they delete the filled arrays. A second `DIM` of the same array is `?REDIM'D
  ARRAY`.
- **The names are reserved**: do not `DIM` them elsewhere or use them for other data. Changing values is fine: the game
  sets flags, disables events, and may even assign new texts to `tx$()`.

`DRES` belongs to the set-up loader, so it must come before the first `DVIEW` (line 230).

**Line 47** takes the number of maps `nm` and of tile changes `nc` from the header and dimensions the program's own
arrays: `sv()` levels kept in VRAM and `cq%()` tile changes waiting for their level (both step 6), `eq()` the events of
one cell (this step), `kc()` / `ke()` the door locks of the level (step 5). `hm` / `hp` are the hit points (maximum 20),
`oh` the value shown, `mf` "a message is shown". **Line 238** makes the step tables `dx()` / `dy()` of the four
directions (north, east, south, west), used to find the cell in front.

## The message area (lines 7450–7480, 2117)

Two lines of 36 characters below the position line (pixel rows 184–199), on both pages. **Line 7450** shows text `t` of
`tx$()` (−1: none), **7455** any string in `t$`. A text longer than 36 characters is broken at the last space within the
first 37 (7470). The editor does not know this layout: its Texts tab counts the characters (chapter
[A5](a5-texts-flags.md)); keep a text short enough for your own message area.
**7480** clears the area. **Line 2117** clears the message with the next successful move.

## Hit points (lines 125, 235, 9650)

The label `hp` on the position line and the value (9650, rewritten only when it changed). Nothing changes them in this
step; traps and fountains come in step 5. 20 hit points and "never below 1" are the tutorial's example rule.

## Events of the new cell (lines 205, 7500, 2111, 2143, 7200–7206)

The builder writes one record per event into the level file (DMP), sorted by cell: cell (2 bytes), kind, and the local
index of the event within its map. **Line 7500** (called from **205** at the start: the level entry) finds them in the
level header: `eb` the address of the first record, `ne` the number. **Line 7525** ends the level entry for now; step 5
adds the door locks and step 6 the waiting tile changes.

After a step, `DPAR(2)` of `DMOVE` is the number of the first record of the new cell (65535: the cell has none); **line
2111** keeps it in `e1`. **Line 2140** draws the final view as before and skips the events after a blocked move or a turn;
**line 2143** collects the events of the cell (**7200–7206**): the records from `e1` on while their cell is `pc`, at
most 8, each as its global event number `eo%(mi) + local index` in `eq()`. `tr=1`: the trigger "enter". (`mi`, the
current map, is 0 until step 6 sets it.)

## Use (lines 2017, 7400–7415)

**SPACE** uses the cell in front (**line 2017**): **7400** computes it from the position and the direction (nothing
outside the map), **7410** collects the events of that cell from the arrays (no DMP records needed), and **7415** runs
them with `tr=2`, the trigger "use". The sign on the west wall is such an event: a text with trigger "use" on a wall
cell.

## The dispatcher (lines 7210–7310)

**7210–7216** run the collected events in order; only those whose trigger matches. `rd` is set by an event that changed a
tile (step 5); then the view is drawn again (**7590**).

**7300** takes one event `e`: kind 0 means disabled (a `once` event that ran, or one the game switched off), and **7302**
skips it while its "needs flag" is off. **7304** jumps to the code of its kind; this step knows only kind 1, the text,
whose parameter p1 is the text number (**7310**). `ON … GOSUB` with a kind it has no target for does nothing, so the
other events of the tutorial project are already collected but silent. After the event, **7306** sets its "sets flag",
and **7308** disables a `once` event.

`lk`, `lj` (line 2017, 2140) and **line 2144** belong to the level change of step 6; until then 2144 is a placeholder.

## Try it

- Add a text event to a cell in the editor (or in [tutorial/game.toml](../../tutorial/game.toml)), build, and walk onto
  it. Give it `needs_flag = "plate"`: it stays silent (the plate is pressed in step 5).
- Change line 7460 so the message appears in the top line of the view instead; the editor does not care.
