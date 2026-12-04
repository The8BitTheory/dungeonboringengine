# B6. Levels

As of build 045 / E3 / B1c.

Step 6 adds the second level. At the east end of the corridor stairs lead down into the cellar; a popup asks first. In
the cellar, the lever in the north wall opens the grating in front of the gem niche on the main level. The change waits
until you are back upstairs. The door east of the lever needs a key (step 8).

```
node tutorial/build.js --step 6
x128 -80col -VDC64KB -autostart build/manual/tutorial-s6.d81
```

(Collection disk: `RUN"STEP6"`.) Full listing: [tutorial/steps/06-levels.bas](../../tutorial/steps/06-levels.bas).

![Step 6: the question in front of the stairs](img/c128-b6-question.png)

## What is new

<!-- diff: 06-levels.bas -->
```diff
+ 190 mi=0
- 195 bload"main.dmp",b1,u8:if ds<>0 then 9100
+ 195 for i=nm-1 to 0 step -1:bload(ma$(i)),b1,u8:if ds<>0 then 9100
+ 196 if i>0 then dvcopy 0,md,vb+i*vl,vl:if derr(0) then 9100:else sv(i)=1
+ 197 next
+ 239 restore 640:dim pa$(3),pb$(3):for i=0 to 3:read pa$(i),pb$(i):next
+ 640 data "a staircase leads down.","go down?  (y/n)","a staircase leads up.","go up?  (y/n)"
+ 645 data "a ladder leads down.","climb down?  (y/n)","a ladder leads up.","climb up?  (y/n)"
- 2111 e1=dpar(2)
+ 2111 lk=-1:e1=dpar(2):if ac<4 and mx=1 and lb=0 then gosub 7100:if lk>=0 then gosub 6900:if py then 7000
+ 2112 lk=-1
- 2144 rem the level change comes in step 6
+ 2144 if lj then 7000
+ 2145 if lk>=0 then gosub 6900:if py then 7000
+ 6900 poke 208,0:for pg=0 to 1:b=pg*16384+8966:a=32768+pg*2048+1126:s=45056+pg*1024:t=47104+pg*128
+ 6910 vmc b,s,28,32,28,80:vmc a,t,28,4,28,80:vmf b,0,28,32,80:vmf a,15,28,4,80:vmf a+160,13,28
+ 6920 vdm 0,pg*16384,80:vdr 50,114,219,27,1:vmp b+642,pa$(ev%(lk,10)):vmp b+1282,pb$(ev%(lk,10)):next
+ 6930 gosub 6950:py=-(k$="Y")
+ 6940 for pg=0 to 1:b=pg*16384+8966:a=32768+pg*2048+1126:vmc pg*1024+45056,b,28,32,80:vmc pg*128+47104,a,28,4,80:next:return
+ 7000 if lk>=0 then tm=ev%(lk,7):c=ev%(lk,8):d=ev%(lk,9)
+ 7005 if d=255 then d=dr
+ 7010 sv(mi)=1:dvcopy 0,md,vb+mi*vl,vl:if derr(0) then 9100
+ 7012 mi=tm:if sv(mi)=0 then 7016
+ 7014 dvcopy 1,md,vb+mi*vl,vl:if derr(0)=0 then 7020
+ 7015 goto 9100
+ 7016 bload(ma$(mi)),b1,u8:if ds<>0 then 9100
+ 7020 dmap md:if derr(0) then 9100
+ 7030 w=drx(0):mh=dry(0):dsetpos c,d:if derr(0) then 9100
+ 7035 gosub 7500
+ 7040 pc=c:dr=d:ox=-1:oy=-1:od=-1:poke 208,0
+ 7060 dview:if derr(0) then 9100
+ 7065 damdraw 0,0
+ 7070 gosub 9600:goto 2000
+ 7100 s=(dr+asc(mid$("0231",ac+1,1))-48)and3:c=pc+dx(s)+dy(s)*w:if eo%(mi+1)=eo%(mi) then return
+ 7110 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,6)=c then if ev%(e,0)=4 then lk=e
+ 7115 next:if lk<0 then return
+ 7120 g=ev%(lk,3):if g>=0 then if fl%(g)=0 then lk=-1
+ 7125 return
```

## All levels into VRAM (lines 190–197)

The engine has one map slot in bank 1 (`md`); the level the player is on lives there. Bank 1 has no room for more, but
the VDC's 64 KB have: the builder reserves one slot per level from VRAM `vb` on, `vl` bytes each (line 16).

**Line 195** loads every level from its file (`ma$()`, from `game.res`) into the map slot, from the last to the first,
and **196** copies it into its VRAM slot: `DVCOPY 0,ram,vram,len` copies bank 1 RAM to VRAM (`DVCOPY 1,…` back). The main
level (number 0, the first map of the project) comes last and stays in the slot. `sv(i)` remembers "level i is in VRAM";
`mi` is the current level. From now on the game never loads a level from disk.

## Stairs and the question (lines 2111–2112, 7100–7125, 6900–6950)

Stairs are wall tiles: a step into them is blocked (`mx=1`). **Line 2111** then looks for a link event on the cell in
front (**7100–7125**: kind 4 on that cell, its "needs flag" on). If there is one, `lk` is its number, the question popup
asks (**6900**), and Y (`py=1`) changes the level (**7000**). Any other key answers no, and the blocked step goes on as
usual.

A ladder is different: a walkable cell with a link event that triggers on "enter" after the step. The dispatcher's kind 4
(7340, step 5) sets `lk` then, and **line 2145** asks after the step's frames. **Line 2144** does the same for a teleport
to another level (`lj`, line 7332), without a question.

**Lines 6900–6940** are the popup: the area under it is saved to free VRAM on both pages (45056 …, 47104 …), cleared,
framed, written with the two lines of the link kind (p4 of the link event: 0 stairs down, 1 stairs up, 2 ladder down, 3
ladder up; the texts in `DATA` lines 640–645, read in **line 239**), and copied back after the answer. Like the automap
popup, its look and its texts are the tutorial's choice: a game without questions jumps straight to line 7000.

## The level change (lines 7000–7070)

**7000–7005** take the target from the link event (p1 map, p2 cell, p3 direction, 255 = keep) or, for a teleport, from
`tm`, `c`, `d`. **7010** copies the level the player leaves back into its VRAM slot: the tiles changed by `DSETCELL`, the
items taken (step 7) and the seen bits of the automap stay with it. **7012–7016** bring the target level into the map
slot from its VRAM slot (or, never in the tutorial, from disk). **7020–7030** hand it to the lib (`DMAP`), keep its size
and put the player on the target cell (`DSETPOS`). **7035** runs the level entry (7500: event records, door locks,
waiting tile changes). **7040** keeps the position, forgets the shown position line fields (they are rewritten) and
drops keys typed ahead. **7060–7070** draw the first view of the level, mark the automap, write the position line and go
back to the main loop.

## Tile changes for another level (lines 7520, 7550)

The lever in the cellar changes a tile of the main level. `DSETCELL` works only on the level in the map slot, so **line
7550** (step 5) keeps the change in `cq%()` (tile + 1; 0 = nothing waits), and **line 7520** of the level entry applies
the waiting changes of the level that is entered. Back on the main level, the grating at 8,5 has become a corridor cell
and the gem niche is open.

## Try it

- Add a ladder pair to the project (tile `ladderdown` on one level, `ladderup` on the other, a link event on each): no
  BASIC change is needed.
- Leave out the question: replace `gosub 6900:if py then 7000` by `goto 7000` in lines 2111 and 2145.
