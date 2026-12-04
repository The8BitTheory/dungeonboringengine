# B8. The inventory

As of build 045 / E3 / B1c.

Step 8 completes the tutorial game. **I** shows the inventory over the view; a digit **1**–**8** uses or equips that
slot. The rusty key opens the cellar door (and stays in the lock), and the chest behind it gives the leather armour.
This is the whole game of the tutorial project: plate, key, secret wall, sword, the trap and the potion, the cellar with
the lever, the door and the chest, and the gem upstairs.

```
node tutorial/build.js --step 8
x128 -80col -VDC64KB -autostart build/manual/tutorial-s8.d81
```

(Collection disk: `RUN"STEP8"`.) Full listing: [tutorial/steps/08-inventory.bas](../../tutorial/steps/08-inventory.bas).

![Step 8: the inventory popup with the potion](img/c128-b8-inventory.png)

## What is new

<!-- diff: 08-inventory.bas -->
```diff
+ 2165 if k$="I" then gosub 9700
- 7174 lb=1:t=ev%(e,8):goto 7450
+ 7174 lb=1:ii=ev%(e,9):gosub 9850:if j<0 then t=ev%(e,8):goto 7450
+ 7176 ev%(e,0)=0:if ev%(e,10) then iv%(j)=0
+ 7178 t$="you unlock it with the "+in$(ii)+".":goto 7455
- 7304 on k gosub 7310,7320,7330,7340,7350,7360,7370,7380,7390
+ 7304 on k gosub 7310,7320,7330,7340,7350,7360,7370,7380,7390,7395
+ 7395 gosub 9840:if j<0 then kp=1:t$="your pack is full.":goto 7455
+ 7397 iv%(j)=ev%(e,7):t=ev%(e,8):goto 7450
+ 9700 poke 208,0:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc mb,49152+pg*5184,36,144,36,80:vmc mt,59520+pg*648,36,18,36,80
+ 9705 vmf mb,0,36,144,80:vmf mt,15,36,18,80:vmp mb+1,"inventory":for s=0 to 7:t$=chr$(49+s)+" -":if iv%(s) then t$=chr$(49+s)+" "+in$(iv%(s))
+ 9710 vmp mb+1281+s*640,left$(t$,34):next:t$="-":if ew then t$=in$(ew)+" (dmg"+str$(it%(ew,2))+")"
+ 9715 vmp mb+7041,left$("weapon: "+t$,34):t$="-":if ea then t$=in$(ea)+" (arm"+str$(it%(ea,3))+")"
+ 9720 vmp mb+7681,left$("armour: "+t$,34):vmp mb+8961,"1-8: use / equip":vmp mb+9601,"other key: close":next
+ 9730 gosub 6950:k=asc(k$)-49
+ 9735 for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc 49152+pg*5184,mb,36,144,80:vmc 59520+pg*648,mt,36,18,80:next
+ 9740 if k<0 or k>7 then return
+ 9745 i=iv%(k):if i=0 then return
+ 9750 on it%(i,0) gosub 9760,9770,9780,9790,9790,9790:return
+ 9760 iv%(k)=ew:ew=i:t$="weapon: "+in$(i):goto 7455
+ 9770 iv%(k)=ea:ea=i:t$="armour: "+in$(i):goto 7455
+ 9780 iv%(k)=0:hp=hp+it%(i,4):if hp>hm then hp=hm
+ 9782 gosub 9650:t$="you use the "+in$(i)+".":goto 7455
+ 9790 t$="you cannot use the "+in$(i)+" here.":goto 7455
+ 9850 j=-1:for s=7 to 0 step -1:if iv%(s)=ii then j=s
+ 9855 next:return
```

## The popup (lines 2165, 9700–9735)

**I** (line 2165) opens the popup at **9700**. It covers the view like the automap popup (same area, same save areas in
VRAM, both pages): **9705** clears it and writes the title and the eight slots (`in$()` of the item number, or `-`),
**9710–9720** the equipped weapon `ew` and armour `ea` with their damage and armour fields and the two help lines.
`LEFT$(…,34)` keeps a long name inside the popup. **9730** waits for a key (through 6950), **9735** restores the view.

## Use and equip (lines 9740–9790)

A digit 1–8 picks a slot (**9740–9745**; any other key only closes the popup), and **9750** acts by the kind of its item,
`it%(i,0)`:

- weapon (1) and armour (2) swap with the one equipped (**9760**, **9770**);
- a consumable (3) heals by its `heal` field `it%(i,4)` and is gone (**9780**);
- keys, quest items and the rest (4–6) cannot be used here (**9790**): a key opens its lock when the party walks into
  it.

What the extra fields mean is the program's decision: the tutorial shows damage and armour in the popup and heals by
`heal`; combat (E4) will read them. The text field `info` (`ix$(i,0)`) is not shown anywhere yet: a "look at" key would
be the place.

## Lock by item (lines 7174–7178, 9850)

A door lock with an item (p3, `ev%(e,9)`) now asks whether the party carries it (**9850**: the slot that holds item
`ii`, or −1). Without it the step stays blocked with the lock's text. With it, **7176** disables the lock event and, if
the lock consumes the item (p4), empties its slot; **7178** says so. This step is still blocked (`lb=1`); the next one
passes. That pause is the tutorial's choice: the message has a moment to be read.

## Give (lines 7304, 7395–7397)

A give event (kind 10) puts item p1 into the first free slot and shows text p2 (**7397**). With a full pack it says so
and sets `kp=1`: line 7308 then keeps a `once` event active, so the chest can be emptied later. The chest of the
tutorial is a give event with trigger "use" on the east wall of the closet.

## The finished game

Steps 1–8 are the template of the demo game without its goblins: the next chapters compile it ([B9](b9-compiling.md))
and compare it line by line with `demo-vector/demo.bas` ([B10](b10-to-the-template.md)).

## Try it

- Show `ix$(i,0)` when an item is taken: `9810 … :t$="you take the "+in$(ci)+". "+ix$(ci,0):goto 7455`.
- Make armour count: let the trap of line 7320 subtract `it%(ea,3)` from the damage when `ea` is set.
