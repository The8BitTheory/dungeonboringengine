# B7. Items on the floor

As of build 045 / E3 / B1c.

Step 7 draws the items in the view and lets the party pick them up. The healing potion lies in the start room, one step
to the left; walk onto it and it is named; **G** takes it. The rusty key lies in the key room behind the barrier, the
short sword in the yard, and the blue gem behind the grating that the cellar lever opens.

```
node tutorial/build.js --step 7
x128 -80col -VDC64KB -autostart build/manual/tutorial-s7.d81
```

(Collection disk: `RUN"STEP7"`.) Full listing: [tutorial/steps/07-items.bas](../../tutorial/steps/07-items.bas).

![Step 7: the rusty key on the floor of the key room](img/c128-b7-key.png)

## What is new

<!-- diff: 07-items.bas -->
```diff
+ 49 bank 1:for i=0 to peek(mr+52):bank 0:bload(sf$(i)),b1,u8:if ds<>0 then 9100
+ 50 next
+ 221 bank 1:for i=0 to peek(mr+52):bank 0:dsprites i,sa%(i):if derr(0)<>0 and derr(0)<>255 then 9100
+ 222 next
+ 224 bank 1:for i=1 to peek(mr+37):bank 0:ditem i,it%(i,1)+1:next
+ 240 dim iv%(7)
- 2100 if ac<0 then 2000
+ 2100 if ac<0 then 2160
- 2111 lk=-1:e1=dpar(2):if ac<4 and mx=1 and lb=0 then gosub 7100:if lk>=0 then gosub 6900:if py then 7000
+ 2111 lk=-1:e1=dpar(2):ci=dpar(1)and63:if ac<4 and mx=1 and lb=0 then gosub 7100:if lk>=0 then gosub 6900:if py then 7000
+ 2142 if ci then gosub 9820
+ 2160 if k$="G" then gosub 9800:goto 2000
+ 2170 goto 2000
+ 9800 u=dcell(pc):ci=dry(0)and63:if ci=0 then t$="there is nothing to take here.":goto 7455
+ 9805 gosub 9840:if j<0 then t$="your pack is full.":goto 7455
+ 9810 iv%(j)=ci:dsetitem pc,0:gosub 7590:t$="you take the "+in$(ci)+".":goto 7455
+ 9820 t$="you see: "+in$(ci)+". (g: take)":goto 7455
+ 9840 j=-1:for s=7 to 0 step -1:if iv%(s)=0 then j=s
+ 9845 next:return
```

## Items in the data

An item is an `[items.ID]` entry of the project (name, kind, floor sprite, the extra fields; chapter [A7](a7-items.md)). Its number is
its place in the project (1, 2, …), and a map cell that holds an item has that number in bits 0–5 of its content byte
(the builder writes it from the legend of the map). The arrays of line 45 (step 4) describe the items:

| Array | Content |
|---|---|
| `in$(i)` | the name of item i (`in$(0)` = "", so `in$(content and 63)` works on an empty cell too) |
| `it%(i,k)` | k 0 kind (1 weapon, 2 armour, 3 consumable, 4 key, 5 quest, 6 misc), 1 floor sprite set (−1 none), 2 … the `int` extra fields |
| `ix$(i,j)` | the `text` extra fields |
| `sa%(s)`, `sf$(s)` | bank 1 address and disk file of sprite set s (s = order of `[sprites.*]` in the project) |

The extra fields are whatever `[game] item_fields` of the project declares; the tutorial has `damage`, `armour`, `heal`
(`it%(i,2)` … `it%(i,4)`) and the text `info` (`ix$(i,0)`). What they mean is decided by the program (step 8).

## Sprite sets (lines 49–50, 221–224)

A sprite set is a picture pre-scaled for every distance the view can show it at; the builder makes it from a PNG and the
`[sprites.*]` entry of the project (chapter [A8](a8-by-hand.md)). **Lines 49–50** load every set from its file `sf$(i)` to its address
`sa%(i)` in bank 1 (the number of sets is in the header of `game.res`). **Lines 221–222** `DSPRITES s,address` tell the
lib where set s is; this is a set-up keyword, so it comes before the first `DVIEW`. (Error 255 means a set the lib cannot
use; the template goes on without it.) **Line 224** `DITEM i,set` gives item i its floor sprite: the set number + 1, 0 =
none (the leather armour has no floor picture: it is only ever given by the chest).

From now on `DVIEW` draws the item of every cell in view, from the content bytes of the level.

## "You see" (lines 2111, 2142, 9820)

After a step, `DPAR(1)` of `DMOVE` is the content byte of the new cell; **line 2111** keeps its item number (bits 0–5) in
`ci`. **Line 2142** names the item (**9820**) before the events of the cell run: no extra lib call is needed.

## Take (lines 2100, 2160, 9800–9845, 240)

**Line 2100** now sends the keys that are not moves to **2160**, and **G** goes to **9800**. `DCELL(pc)` reads the own
cell: its value is the tile, and `DRY(0)` afterwards the content byte. With an item there, **9805** looks for a free slot
of the inventory (**9840**: the first slot that holds 0, or −1), **9810** puts the item number into it, clears the item
from the cell with `DSETITEM pc,0`, and draws the view again (the item at the own cell is in view). `DSETITEM` keeps the
automap bits of the content byte; its third parameter clears them too. The change stays in the level's copy in bank 1, and
the level change of step 6 carries it into the VRAM slot: an item taken stays taken.

The inventory is `iv%()`, 8 slots of item numbers (**line 240**; dimensioned last, so the variables of the main loop
stay in front: BASIC finds variables in the order they were made). Eight slots, one item per cell, no dropping: these
are the tutorial's rules.

`DCELL` must not stand in the THEN part of an IF (the Blitz! converter calls it in front of its statement; chapter
[B9](b9-compiling.md)), which is why line 9800 reads the cell first and tests afterwards.

## Try it

- Put a second potion into the start room in the editor (a legend entry with `item = "potion"`, or the inspector's item
  dropdown): no BASIC change is needed.
- Let **G** also pick up the item in front instead of the own cell: the cell number is in line 7400.
