# B5. More events

As of build 045 / E3 / B1c.

Step 5 gives the dispatcher the other event kinds of one level: the dart trap and the fountain change the hit points,
the pressure plate switches a flag, the magic barrier is a door lock on that flag, a secret wall slides aside, a
teleport moves you, and a BASIC event calls the program's own hook. A tour: the barrier blocks the doorway to the key
room; step on the plate in the south-east corner of the start room, and it lets you through; in the key room, use the
east wall (**SPACE**) and it opens into the yard; the far corner of the yard teleports you back to the corridor, where
the trap, the fountain (use the south wall) and the BASIC event wait.

```
node tutorial/build.js --step 5
x128 -80col -VDC64KB -autostart build/manual/tutorial-s5.d81
```

(Collection disk: `RUN"STEP5"`.) Full listing: [tutorial/steps/05-events.bas](../../tutorial/steps/05-events.bas).

![Step 5: the dart trap, hit points down](img/c128-b5-trap.png)

## What is new

<!-- diff: 05-events.bas -->
```diff
+ 2105 lb=0:if ac<4 and nk>0 then gosub 7150
- 2110 dmove ac:mx=drx(0):if mx<>0 then poke 208,0
+ 2110 if lb then mx=1:poke 208,0:else dmove ac:mx=drx(0):if mx<>0 then poke 208,0
+ 7150 s=(dr+asc(mid$("0231",ac+1,1))-48)and3:c=pc+dx(s)+dy(s)*w
+ 7155 for i=0 to nk-1:if kc(i)=c then e=ke(i):if ev%(e,0) then gosub 7170
+ 7160 next:return
+ 7170 if ev%(e,9)=0 then if fl%(ev%(e,7))=0 then lb=1:t=ev%(e,8):goto 7450
+ 7172 if ev%(e,9)=0 then return
+ 7174 lb=1:t=ev%(e,8):goto 7450
- 7304 on k gosub 7310
+ 7304 on k gosub 7310,7320,7330,7340,7350,7360,7370,7380,7390
+ 7320 d=ev%(e,7)+int(rnd(1)*(ev%(e,8)-ev%(e,7)+1)):hp=hp-d:if hp<1 then hp=1
+ 7322 gosub 9650:t=ev%(e,9):goto 7450
+ 7330 tm=ev%(e,7):c=ev%(e,8):d=ev%(e,9):if d=255 then d=dr
+ 7332 q=nq:poke 208,0:if tm<>mi then lj=1:return
+ 7334 dsetpos c,d:pc=c:dr=d:rd=1:return
+ 7340 lk=e:q=nq:return
+ 7350 g=ev%(e,4):fl%(g)=1-fl%(g):if ev%(e,8)=0 then 7358
+ 7352 for cc=ev%(e,7) to ev%(e,7)+ev%(e,8)-1:tt=ch%(cc,2+fl%(g)):gosub 7550:next
+ 7358 t=ev%(e,9):goto 7450
+ 7360 if ev%(e,8)=0 then 7368
+ 7362 for cc=ev%(e,7) to ev%(e,7)+ev%(e,8)-1:tt=ch%(cc,3):gosub 7550:next
+ 7368 t=ev%(e,9):goto 7450
+ 7370 return
+ 7380 hp=hp+ev%(e,7):if hp>hm then hp=hm
+ 7382 gosub 9650:t=ev%(e,8):goto 7450
+ 7390 bn=ev%(e,7):goto 8500
+ 7505 nk=0:if eo%(mi+1)=eo%(mi) then 7520
+ 7510 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,0)=7 and nk<8 then kc(nk)=ev%(e,6):ke(nk)=e:nk=nk+1
+ 7515 next
+ 7520 for cc=0 to nc-1:if cq%(cc) then if ch%(cc,0)=mi then dsetcell ch%(cc,1),cq%(cc)-1:cq%(cc)=0
- 7525 return
+ 7525 next:return
+ 7550 if ch%(cc,0)<>mi then cq%(cc)=tt+1:return
+ 7555 dsetcell ch%(cc,1),tt:rd=1:return
+ 8500 if bn=1 then t$="a cold draught. (basic hook 1)":gosub 7455
+ 8510 return
```

The parameters p1–p4 (`ev%(e,7)` … `ev%(e,10)`) of every kind are listed in
[docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 5.1; chapter [A6](a6-events.md) shows the editor forms that set them.

## Trap and heal (lines 7320–7322, 7380–7382)

A trap (kind 2) takes a random number of hit points between p1 and p2 and shows text p3; a heal (kind 8) gives p1 hit
points, at most `hm`, and shows text p2. Both rewrite the HP field (9650). The tutorial never lets the hit points fall
below 1: what happens at 0 is a rule your game decides (chapter [B10](b10-to-the-template.md)). The editor stores only
the numbers; damage, healing and dying are BASIC.

## Switch and secret wall (lines 7350–7368, 7550–7555)

A switch (kind 5; a lever is used, a pressure plate is entered: the trigger decides) toggles its flag ("sets flag" of the
event) and gives each of its tile changes tile A (flag off) or tile B (flag on). Its changes are entries p1 … p1 + p2 − 1
of `ch%()`. A secret wall (kind 6) gives its changes tile B once. Both show text p3.

**Lines 7550–7555** change one tile: `DSETCELL cell,tile` writes the tile into the level in bank 1 (the lib reads the
same copy for the view, the moves and the automap), and `rd=1` asks the dispatcher to draw the view again (7214 → 7590).
A change for another level is kept in `cq%()` until that level is entered (step 6, line 7520). The plate of the tutorial
has no tile changes; it only switches the flag `plate` that the barrier needs.

## Door locks (lines 2105–2110, 7150–7174, 7505–7515)

A lock (kind 7) does nothing in the dispatcher (**7370**): it has to stop a step before `DMOVE` moves. At the level entry
**7505–7515** collect the locks of the level in `kc()` (cell) and `ke()` (event), at most 8. Before every step, **line
2105** checks the cell the step goes to (**7150**: the direction of the step from the view direction and the action);
**7170** blocks it (`lb=1`) while the flag p1 of a flag lock is off and shows text p2. **Line 2110** then treats the step
as blocked, like a wall. A lock whose flag is on lets the step through; the lock event stays active, so pressing the
plate again closes the barrier again.

A lock by item (p3 = the item) stays locked in this step (**7174**): the party has no inventory yet. Step 8 opens it with
the key.

## Teleport (lines 7330–7334)

A teleport (kind 3) to p2 on map p1, facing p3 (255: keep the direction). On the same level **7334** `DSETPOS cell,dir`
sets the lib's position, the program keeps its copy (`pc`, `dr`) and the view is drawn again. A teleport to another level
sets `lj` for the level change of step 6. `q=nq` ends the event loop: after a teleport the other events of the old cell no
longer apply. `POKE 208,0` drops keys typed ahead.

## Link and BASIC events (lines 7340, 7390, 8500)

A link (kind 4: stairs, ladders) prepares the level change of step 6 (`lk`); nothing uses it yet.

A BASIC event (kind 9) calls the program's hook at **line 8500** with `bn` = its number p1. This is the place for rules
the editor has no form for. The tutorial's hook shows a text for number 1; yours can heal, open a door by `DSETCELL`,
count something, or start a fight.

## The level entry (lines 7505–7525)

With the door locks the level entry is complete: event records (7500), door locks (7505–7515), and the tile changes that
waited for this level (7520–7525, used from step 6 on).

## Try it

- Make the trap deadly: at `hp<1` show a text and end the game, or send the party back to the start with `DSETPOS`.
- Give the plate a tile change in the editor (`changes` of the switch): it opens a wall while the flag is on.
- Write your own hook: a BASIC event with number 2 and `8505 if bn=2 then hp=hm:gosub 9650:t$="you feel refreshed.":gosub 7455`.
