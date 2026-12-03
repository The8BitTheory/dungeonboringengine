# Vector demo game (demo-vector/README.md), started 2026-11-29 as a copy of the wireframe demo demo/wire/demo.bas (tag dbew-0.1).
# Needs VDC-BASIC v3 (BOOT) for the frame around the view and dbe0.2.stub / dbew.lo (bank 0 $1300) / dbew.lib (bank 1 $9F40) /
# dbew.ini (set-up loader, bank 1 $8000: INIT, GEOMSET, SPRITESET; the first VIEW clears it, a later set-up loads it again; MAPINIT is resident, a level change needs no loader).
# dbew.x (bank 1 from $2000, about 6.5 KB: resident code incl. map functions; dbew.am and then the data DWG / DMP slot / sprite set follow directly behind it, addresses in line 16) lies above the BASIC variables: line 1 ends them at $2000 (was $4000; $3800 until the ladders, $2C00 until 2026-12-01).
# Runs in FAST (2 MHz) all the time (80 columns only). W3 sprites: lines marked @S: exist only in the build with goblins (build.js default, --nosprites removes them), lines marked @N:
# only without; lines marked @I: only in the interpreted build (--blitz removes them).
# The lib is called with the DBE keywords (B1, docs/dbebasic.md): DINIT, DMAP, DMOVE, DVIEW ... set the parameter block and
# call the lib; DERR(0), DRX(0), DRY(0) give A, X, Y of the last call, DPAR(n) its P0 ... P3, DOBJ / DOBJN fill the object
# list. Interpreted, the extension dbebasic (bank 0 $3800, lines 12-13) runs them; for Blitz! the builder converts them to
# POKE / SYS / RREG first (tools/js/core/dbebasic.js), so the compiled program needs no extension. Keyword names are
# reserved inside variable names too (no variable may start with DRX, DPAR, DOBJ ...), and za, zx, zy, z0 ... z9 belong to
# the converter. RUN/STOP does not break and types ESC (27, so VICE can keep its PC ESC -> RUN/STOP mapping): DBE keyboard
# helper dbe0.2.keys (bank 0 $0F90, engine/keys.s), line 21 sys 3984,3; 8995 restores the Kernal vectors (sys 3984,0) on quit
# and errors. Every move is animated (MOVE P3 frames).
# Bank 1: dbew.am right behind dbew.x, then DWG, DMP slot, sprite set, game.res packed (the builder writes the addresses into
# line 16: md DMP, mg DWG, ms sprite set, mr game.res, vb / vl VRAM level slots), frame buffer $8000 (holds dbew.ini until the first VIEW).
# Events (E2, docs/specs/E1-dbew-editor.md 5.1, demo-vector/README.md "Template rules"): texts, flags, events, tile changes
# and the map files come from game.res (tools/js/core/dbewres.js) as pre-filled arrays with FIXED NAMES (reserved: do not
# use them for anything else, never DIM them elsewhere): tx$(n) texts, fl%(f) flags (0 off, 1 on), ev%(e,k) events
# (k: 0 kind (0 disabled), 1 trigger (1 enter, 2 use), 2 once, 3 needs flag, 4 sets flag (-1 none), 5 map, 6 cell,
# 7 ... 10 p1 ... p4), eo%(m) first event of map m (eo%(nm) = all), ch%(c,k) tile changes (0 map, 1 cell, 2 tile A, 3 tile B),
# ma$(m) disk file of map m. Items (E3, spec 6.1): in$(i) item names (i = 1 ... ni, in$(0) = ""), it%(i,k) (k: 0 kind
# 1 weapon 2 armour 3 consumable 4 key 5 quest 6 misc, 1 floor sprite set (-1 none), 2 ... the int extra fields of game.toml
# [game] item_fields in their order: here 2 damage, 3 armour, 4 heal), ix$(i,j) the text extra fields (here 0 info),
# sa%(s) / sf$(s) bank 1 address / disk file of sprite set s. Engine init order: line 1 CLR, bload game.res (42), the fixed
# DIM lines (44 E2, 45 E3; never edit, run once), RESFILL (DRES, 46, in dbew.ini: before the first VIEW). After that NO CLR and NO
# RUN (they delete the arrays). Assigning to tx$() elements is allowed. Keys: W forward, S back, A/D sideways, Q/E turn,
# T turn around, SPACE use (the cell in front), G take the item of the own cell, I inventory, M automap, X quit. VRAM: page 0 at 0, page 1 at 16384 (640 x 200 bitmap each), attributes
# (W5 depth colours, cell = 8 x 8 native pixels) of page 0 at 32768, of page 1 at 34816 (80 x 25 bytes each).
1 poke 57,0:poke 58,32:clr:trap 9000
2 if peek(dec("1c03"))<>dec("30") then print"needs vdc-basic v3 (run boot)":end
10 print"wireframe demo ...":bank 0:fast:poke 2592,10
# The DBE keywords (interpreted build only): load dbebasic after VDC-BASIC (it chains its hooks in front of VDC-BASIC's),
# check its version byte ($3803: at least v1.1, which knows empty parameters; not through 9100, which reads DERR(0)) and install it (SYS 14336; RREG A 1 = it was
# installed already, also fine)
@I:12 bload"dbebasic",b0,u8:if ds<>0 or peek(dec("3803"))<dec("11") then slow:print"needs dbebasic v1.1, ds=";ds:end
@I:13 sys 14336
16 @mem
20 bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.ini",b1,u8:bload"dbew.x",b1,u8:bload"dbew.am",b1,u8:bload"dbe0.2.keys",b0,u8:if ds<>0 then 9100
21 sys 3984,3:ky=1
# DINIT: DRX(0) = lib version (dbew 1)
30 dinit:if derr(0) or drx(0)<>1 then 9100
40 bload"wire.dwg",b1,u8:if ds<>0 then 9100
42 bload"game.res",b1,u8:if ds<>0 then 9100
# The fixed DIM lines of the template (E1 U16, variant C; 44 E2, 45 E3 items and sprite sets): max indices from the header of game.res (entry i at mr + 4 + 5 i,
# max index 1 at + 3, max index 2 at + 4); then RESFILL (DRES mr, F 21) fills the arrays by name (DERR(0) = 12 / 13: an
# array is missing / has another shape). nm maps, nc tile changes; sv() levels in VRAM, cq%() tile changes waiting for their level,
# eq() events of one cell, kc() / ke() door locks of the level (cell / event); hp / hm party hit points (example rule);
# E3 (items, sprite sets): line 45 after line 44 and the inventory iv%() last (line 240), the scalars of E3 are created
# when first used: interpreted BASIC finds variables and arrays in the order they were made (the main loop's stay in front)
44 bank 1:dim tx$(peek(mr+7)),fl%(peek(mr+12)),ev%(peek(mr+17),10),eo%(peek(mr+22)),ch%(peek(mr+27),3),ma$(peek(mr+32)):bank 0
45 bank 1:dim in$(peek(mr+37)),it%(peek(mr+42),peek(mr+43)),ix$(peek(mr+47),peek(mr+48)),sa%(peek(mr+52)),sf$(peek(mr+57)):bank 0
46 dres mr:if derr(0) then 9100
47 bank 1:nm=peek(mr+22):nc=peek(mr+27)+1:bank 0:dim sv(nm-1),cq%(nc-1),eq(7),kc(7),ke(7):hm=20:hp=hm:oh=-1:mf=0
# the sprite sets (set s = order of [sprites] in game.toml, max index of sa% at mr + 52) from their files sf$() to their
# addresses sa%() (game.res)
@S:49 bank 1:for i=0 to peek(mr+52):bank 0:bload(sf$(i)),b1,u8:if ds<>0 then 9100
@S:50 next
# 640 x 200 bitmap with attributes (R25 bits 7, 6), 64 KB VRAM, both pages cleared, attributes white on black (the lib writes
# those of the view), frame around the view (native x 16-303, y 16-159)
# RST 2 reloads the VDC character set ($2000-$3FFF) after the 64 KB switch; its 96 characters from code 32 ($3200, 16 bytes
# each: 8 pattern rows) go packed to 8 bytes to VRAM 40960 as the font of the position line (VCS 1 x 8), before the bitmap
# area is cleared
100 rgo 28,16:rst 2:for c=0 to 95:vmc dec("3200")+16*c,40960+8*c,8:next:vmf 0,0,40960:vmf 32768,15,4096
110 rgo 25,192:disp 0:attr 32768:rgw 26,dec("f0")
120 for pg=0 to 1:vdm 0,pg*16384,80:vdr 14,14,292,148,1:vdr 12,12,296,152,1:next
125 vcs 40960,1,8:vmp 14082,"x":vmp 30466,"x":vmp 14088,"y":vmp 30472,"y":vmp 14112,"hp":vmp 30496,"hp":ox=-1:oy=-1:od=-1
# DMAP = MAPINIT (no working copy), DGEOM = GEOMSET (origin from the DWG), DSCREEN = SCREENSET (pages 0 / 16384, page 0
# shown, attributes 32768 / 34816)
# All levels to VRAM at the start (user request 2026-12-01: no disk loads in the game): each DMP once through the DMP slot
# md to its VRAM slot vb + i * vl (DVCOPY 0 = RAM to VRAM, after line 100 cleared VRAM up to 40959), the main level (i = 0) last, it
# stays in md. The map files ma$() come from game.res (RESFILL, line 46).
190 mi=0
195 for i=nm-1 to 0 step -1:bload(ma$(i)),b1,u8:if ds<>0 then 9100
196 if i>0 then dvcopy 0,md,vb+i*vl,vl:if derr(0) then 9100:else sv(i)=1
197 next
# DMAP: DRX(0) = width, DRY(0) = height, DPAR(0) = start cell
200 dmap md:if derr(0) then 9100
205 w=drx(0):mh=dry(0):pc=dpar(0):gosub 7500
# start direction from the DMP header (byte 10 of the DMP at md); the program keeps it (turns of MOVE)
206 bank 1:dr=peek(md+10):bank 0
# DAMINIT (automap module dbew.am): mode 1 = only cells seen, mark 255 = what the player sees (own row + 4 ahead, 2 left and right, no view through walls; AMDRAW 0 x 0 after every move marks them)
207 daminit 1,255:if derr(0) then 9100
# DSOUND (SNDSET, 2026-12-01): the lib plays a step / turn sound with the first view of every move (SID voice 3, built-in sounds)
208 dsound 1,3:if derr(0) then 9100
210 dgeom mg:if derr(0) then 9100
220 dscreen 0,16384,0,32768,34816:if derr(0) then 9100
# DSPRITES (SPRITESET: every set s at sa%(s); set 0 = goblin; 255 = not in the lib yet: go on), 2 goblins (design: at most 2
# monsters) with fixed routes (data 620-640) and the object list (DOBJN count; DOBJ g, cell, set 0, direction 255, phase
# (fc + g) and 3, flags 4 = sub-position centre) as in demo/demo.bas
@S:221 bank 1:for i=0 to peek(mr+52):bank 0:dsprites i,sa%(i):if derr(0)<>0 and derr(0)<>255 then 9100
@S:222 next:ng=2:dim rl(1),rt(1,15),gi(1)
@S:223 for g=0 to ng-1:read rl(g):for i=0 to rl(g)-1:read x,y:rt(g,i)=y*w+x:next:next
# items on the floor (E3): DITEM (ITEMSET) item i (1 ... max index of in$ at mr + 37) -> its floor sprite set + 1 (0 =
# none: not drawn)
@S:224 bank 1:for i=1 to peek(mr+37):bank 0:ditem i,it%(i,1)+1:next
# all fields of the objects once (flags 4 = sub-position centre; DOBJ leaves the fields it is not given or left empty as
# they are); per step line 3100 sets only cell and phase
@S:225 for g=0 to ng-1:dobj g,rt(g,0),0,255,0,4:next:dobjn ng:fc=0:gosub 3100
# first view, automap marks (DAMDRAW 0 x 0)
230 dview:if derr(0) then 9100
231 damdraw 0,0
235 gosub 9600:gosub 9650
# Levels and links: link events (kind 4: p1 target map, p2 cell, p3 direction (255: keep), p4 kind 0 stairs down, 1 stairs
# up, 2 ladder down, 3 ladder up). mi = current map; dx / dy = cell steps N E S W; pa$() / pb$() = the two lines of the
# level question per link kind
238 dim dx(3),dy(3):dx(1)=1:dx(3)=-1:dy(0)=-1:dy(2)=1
239 restore 640:dim pa$(3),pb$(3):for i=0 to 3:read pa$(i),pb$(i):next
# E3: the inventory: 8 slots iv%() (item numbers, 0 = empty); ew / ea = equipped weapon / armour (0 = none)
240 dim iv%(7)
# Routes (closed paths of the goblins, one step per key)
620 data 10, 13,2, 13,3, 13,4, 13,5, 13,6, 13,7, 13,6, 13,5, 13,4, 13,3
630 data 6, 15,5, 16,5, 17,5, 18,5, 17,5, 16,5
640 data "a staircase leads down.","go down?  (y/n)","a staircase leads up.","go up?  (y/n)"
645 data "a ladder leads down.","climb down?  (y/n)","a ladder leads up.","climb up?  (y/n)"
# Main loop: one key = one move, intermediate frames K = 1 ... DPAR(3), then the final view (K = 0). Keys typed ahead stay in the
# Kernal keyboard buffer (10 keys, $0A20); a blocked move (mx <> 0, e.g. against a wall) empties it; while keys wait, MOVE (the lib) makes a turn show every second frame
2000 getkey k$
2010 if k$="X" then 8990
2015 if k$="M" then gosub 6800:goto 2000
# SPACE: use the cell in front (events with trigger use, line 7400)
2017 if k$=" " then lk=-1:lj=0:gosub 7400:goto 2144
2020 ac=instr("WSADQET",k$)-1
2100 if ac<0 then 2160
# A step into a locked cell (door lock, kind 7: its flag is off) is blocked before MOVE like a wall (lb = 1, line 7150)
2105 lb=0:if ac<4 and nk>0 then gosub 7150
# DMOVE: mx = DRX(0) = 0 moved / 1 blocked / 2 object (the later calls change DRX, so the program keeps it); DPAR(0) = new
# position, DPAR(1) = content byte of the new position (ci = its item, bits 0-5), DPAR(2) = first DMP event record of the
# new position, DPAR(3) = number of intermediate frames
# A step into stairs (blocked, mx = 1: the cell in front) with a link event: lk = event, the level changes at once (after
# the question); e1 = DPAR(2): the enter events of the new position run after the step's frames
2110 if lb then mx=1:poke 208,0:else dmove ac:mx=drx(0):if mx<>0 then poke 208,0
2111 lk=-1:e1=dpar(2):ci=dpar(1)and63:if ac<4 and mx=1 and lb=0 then gosub 7100:if lk>=0 then gosub 6900:if py then 7000
2112 lk=-1
@N:2113 if mx<>0 then 2000
@S:2114 if mx=0 then pc=dpar(0)
@S:2115 gosub 3000:gosub 3100
2116 if mx=0 then pc=dpar(0):if ac>3 then dr=(dr+asc(mid$("312",ac-3,1))-48)and3
# a message stays until the next successful move
2117 if mx=0 and mf then gosub 7480
# keys typed ahead (Kernal buffer, NDX 208 <> 0): no intermediate frames, only the final view of this move (2026-12-01)
2120 n=dpar(3):if peek(208) or mx then n=0
2130 if n>0 then for k=1 to n:dview k:next
# after the final view and the automap marks (DAMDRAW 0 x 0: VRAM addresses kept, not needed for 0 x 0): an item on the new
# cell is named (9820), then the enter events of the new cell (line 7200); a link asks first (6900), a teleport to another
# level (lj) changes the level without a question
2140 dview:damdraw 0,0:gosub 9600:lj=0:if mx or ac>3 then 2144
2142 if ci then gosub 9820
2143 if e1<65535 then gosub 7200
2144 if lj then 7000
2145 if lk>=0 then gosub 6900:if py then 7000
2150 goto 2000
# other keys (E3): G takes the item of the own cell (9800), I opens the inventory (9700); the movement keys never get here
2160 if k$="G" then gosub 9800:goto 2000
2165 if k$="I" then gosub 9700
2170 goto 2000
# Goblin step: next cell of the route; if the player is standing there, the goblin waits. Object list and phase (also before the
# intermediate frames: the goblins stay on their cell while the player animates)
@S:3000 fc=fc+1
@S:3010 for g=0 to ng-1:n=gi(g)+1:if n>=rl(g) then n=0
@S:3020 if rt(g,n)<>pc then gi(g)=n
@S:3030 next:return
@S:3100 for g=0 to ng-1:dobj g,rt(g,gi(g)),,,(fc+g)and3:next:return
# Automap (2026-11-30): key M shows the map over the view on both pages (DAMDRAW 18 x 18 cells = the view area 144 x 144,
# bitmap 1282, attributes 162 of the page); the covered area is saved to free VRAM (49152 ... / 59520 ...) first and copied
# back after any key; keys typed ahead are dropped
6800 poke 208,0:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc mb,49152+pg*5184,36,144,36,80:vmc mt,59520+pg*648,36,18,36,80
6810 damdraw 18,18,mb,mt:if derr(0) then 9100
6820 next:gosub 6950:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc 49152+pg*5184,mb,36,144,80:vmc 59520+pg*648,mt,36,18,80:next:return
# Level question (popup, 2026-11-30): keys typed ahead dropped; on both pages the covered area (bitmap lines 112-143,
# byte columns 6-33, and its attribute cells) is saved to free VRAM (45056 ... / 47104 ...) with block copies, cleared,
# framed and written; Y = yes (py = 1), any other key = no; then the saved area is copied back
6900 poke 208,0:for pg=0 to 1:b=pg*16384+8966:a=32768+pg*2048+1126:s=45056+pg*1024:t=47104+pg*128
6910 vmc b,s,28,32,28,80:vmc a,t,28,4,28,80:vmf b,0,28,32,80:vmf a,15,28,4,80:vmf a+160,13,28
6920 vdm 0,pg*16384,80:vdr 50,114,219,27,1:vmp b+642,pa$(ev%(lk,10)):vmp b+1282,pb$(ev%(lk,10)):next
6930 gosub 6950:py=-(k$="Y")
6940 for pg=0 to 1:b=pg*16384+8966:a=32768+pg*2048+1126:vmc pg*1024+45056,b,28,32,80:vmc pg*128+47104,a,28,4,80:next:return
6950 getkey k$:return
# Level change to link event lk (or, lk < 0, to level tm, cell c, direction d of a teleport): load the map (MAPINIT is
# resident, no loader needed), DMAP, DSETPOS at the target; goblins only on the main level (MAPINIT empties the object
# list); keys typed ahead are dropped
7000 if lk>=0 then tm=ev%(lk,7):c=ev%(lk,8):d=ev%(lk,9)
7005 if d=255 then d=dr
# levels kept in VRAM (DVCOPY, 2026-12-01; 0 = RAM to VRAM, 1 = VRAM to RAM): the DMP of the level left goes to its VRAM slot vb + mi * vl (line 16), a
# level visited before comes back from there (seen cells, items kept); since 2026-12-01 line 195 puts every level there at
# the start, the disk load (7016) is only the fallback
7010 sv(mi)=1:dvcopy 0,md,vb+mi*vl,vl:if derr(0) then 9100
7012 mi=tm:if sv(mi)=0 then 7016
7014 dvcopy 1,md,vb+mi*vl,vl:if derr(0)=0 then 7020
7015 goto 9100
7016 bload(ma$(mi)),b1,u8:if ds<>0 then 9100
7020 dmap md:if derr(0) then 9100
7030 w=drx(0):mh=dry(0):dsetpos c,d:if derr(0) then 9100
7035 gosub 7500
7040 pc=c:dr=d:ox=-1:oy=-1:od=-1:poke 208,0
@S:7050 if mi=0 then dobjn ng:gosub 3100
7060 dview:if derr(0) then 9100
7065 damdraw 0,0
7070 gosub 9600:goto 2000
# Link event (kind 4) of the blocked cell in front (stairs: direction of action ac): lk = event, -1 none
7100 s=(dr+asc(mid$("0231",ac+1,1))-48)and3:c=pc+dx(s)+dy(s)*w:if eo%(mi+1)=eo%(mi) then return
7110 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,6)=c then if ev%(e,0)=4 then lk=e
7115 next:if lk<0 then return
7120 g=ev%(lk,3):if g>=0 then if fl%(g)=0 then lk=-1
7125 return
# Door locks of this level (kc / ke, line 7500): the cell the step goes to is locked while the lock's flag (p1) is off;
# then lb = 1 (blocked like a wall) and its text (p2) shows. A lock by item (E3: p3 item, p4 consume) blocks while the
# party does not carry the item (text p2); with the item this step unlocks it (the event is disabled, the item is used
# up if p4) and shows a message, the next step passes
7150 s=(dr+asc(mid$("0231",ac+1,1))-48)and3:c=pc+dx(s)+dy(s)*w
7155 for i=0 to nk-1:if kc(i)=c then e=ke(i):if ev%(e,0) then gosub 7170
7160 next:return
7170 if ev%(e,9)=0 then if fl%(ev%(e,7))=0 then lb=1:t=ev%(e,8):goto 7450
7172 if ev%(e,9)=0 then return
7174 lb=1:ii=ev%(e,9):gosub 9850:if j<0 then t=ev%(e,8):goto 7450
7176 ev%(e,0)=0:if ev%(e,10) then iv%(j)=0
7178 t$="you unlock it with the "+in$(ii)+".":goto 7455
# Enter events of the new position: the DMP event records from e1 (DPAR(2) of DMOVE: cell lo / hi, kind, local index) while the
# cell is this one (records sorted by cell); global event = eo%(mi) + local index
7200 nq=0:bank 1
7205 a=eb+4*e1:if peek(a)+256*peek(a+1)=pc and nq<8 then eq(nq)=eo%(mi)+peek(a+3):nq=nq+1:e1=e1+1:if e1<ne then 7205
7206 bank 0:tr=1
# Dispatcher of the events eq(0 ... nq - 1) with trigger tr: rd = a tile of this level changed (the view is drawn again);
# a teleport / link ends the list (q = nq)
7210 rd=0:if nq=0 then return
7212 for q=0 to nq-1:e=eq(q):if ev%(e,1)=tr then gosub 7300
7214 next:if rd then gosub 7590
7216 return
# One event e: disabled (kind 0) or its needs flag off: nothing; else its kind; then sets flag (not a switch: it toggles)
# and once (disable)
7300 k=ev%(e,0):kp=0:if k=0 then return
7302 if ev%(e,3)>=0 then if fl%(ev%(e,3))=0 then return
7304 on k gosub 7310,7320,7330,7340,7350,7360,7370,7380,7390,7395
7306 if ev%(e,4)>=0 and k<>5 then fl%(ev%(e,4))=1
# kp = 1: the event keeps itself although once (give with a full pack)
7308 if ev%(e,2) and kp=0 then ev%(e,0)=0
7309 return
# 1 text: p1 text
7310 t=ev%(e,7):goto 7450
# 2 trap: damage p1 ... p2 (random), text p3; example rule: the party's hit points hp (never below 1 in the demo)
7320 d=ev%(e,7)+int(rnd(1)*(ev%(e,8)-ev%(e,7)+1)):hp=hp-d:if hp<1 then hp=1
7322 gosub 9650:t=ev%(e,9):goto 7450
# 3 teleport: map p1, cell p2, direction p3 (255 keep); another level: the level change of line 7000 (lj), no question;
# this level: DSETPOS
7330 tm=ev%(e,7):c=ev%(e,8):d=ev%(e,9):if d=255 then d=dr
7332 q=nq:poke 208,0:if tm<>mi then lj=1:return
7334 dsetpos c,d:pc=c:dr=d:rd=1:return
# 4 link: the question and the level change at the main level (lines 2145, 6900, 7000)
7340 lk=e:q=nq:return
# 5 switch (lever: use, pressure plate: enter): toggles its sets flag; the changes p1 ... p1 + p2 - 1 get tile A (flag
# off) or B (on); text p3
7350 g=ev%(e,4):fl%(g)=1-fl%(g):if ev%(e,8)=0 then 7358
7352 for cc=ev%(e,7) to ev%(e,7)+ev%(e,8)-1:tt=ch%(cc,2+fl%(g)):gosub 7550:next
7358 t=ev%(e,9):goto 7450
# 6 secret wall (use): the changes p1 ... p1 + p2 - 1 get tile B; text p3
7360 if ev%(e,8)=0 then 7368
7362 for cc=ev%(e,7) to ev%(e,7)+ev%(e,8)-1:tt=ch%(cc,3):gosub 7550:next
7368 t=ev%(e,9):goto 7450
# 7 door lock: checked before the step (line 7150)
7370 return
# 8 heal: p1 hit points (at most hm), text p2
7380 hp=hp+ev%(e,7):if hp>hm then hp=hm
7382 gosub 9650:t=ev%(e,8):goto 7450
# 9 BASIC: the game's hook (line 8500) with bn = p1
7390 bn=ev%(e,7):goto 8500
# 10 give (E3): item p1 into the first free slot, text p2; a full pack keeps the event
7395 gosub 9840:if j<0 then kp=1:t$="your pack is full.":goto 7455
7397 iv%(j)=ev%(e,7):t=ev%(e,8):goto 7450
# Use (SPACE): the events with trigger use of the cell in front
7400 x1=pc-int(pc/w)*w+dx(dr):y1=int(pc/w)+dy(dr):if x1<0 or y1<0 or x1>=w or y1>=mh then return
7405 c=y1*w+x1:nq=0:if eo%(mi+1)=eo%(mi) then return
7410 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,6)=c and nq<8 then eq(nq)=e:nq=nq+1
7415 next:tr=2:goto 7210
# Message area: 2 lines of 36 characters below the position line (bitmap lines 184-199, both pages), text t of tx$ (-1:
# none) or t$ (line 7455), broken at the last space within the first 37 characters (the editor checks that it fits,
# tools/js/core/dbewres.js wrap); mf = a message is shown (cleared by the next successful move, line 2117)
7450 if t<0 then return
7452 t$=tx$(t)
7455 u$="":if len(t$)>36 then j=37:gosub 7470:u$=mid$(t$,j+1):t$=left$(t$,j-1)
7460 gosub 7480:vmp 14722,t$:vmp 31106,t$:mf=1:if u$="" then return
7465 vmp 15362,u$:vmp 31746,u$:return
7470 if mid$(t$,j,1)<>" " then j=j-1:goto 7470
7475 return
7480 vmf 14722,0,36,16,80:vmf 31106,0,36,16,80:mf=0:return
# Level entry (start, line 7035): the event records of the DMP (eb, ne: DMP header bytes 18-19, 6-7), the door locks of
# the level (kc / ke, at most 8), the tile changes made for this level while it was left (cq%: tile + 1)
7500 bank 1:eb=md+peek(md+18)+256*peek(md+19):ne=peek(md+6)+256*peek(md+7):bank 0
7505 nk=0:if eo%(mi+1)=eo%(mi) then 7520
7510 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,0)=7 and nk<8 then kc(nk)=ev%(e,6):ke(nk)=e:nk=nk+1
7515 next
7520 for cc=0 to nc-1:if cq%(cc) then if ch%(cc,0)=mi then dsetcell ch%(cc,1),cq%(cc)-1:cq%(cc)=0
7525 next:return
# Tile change cc to tile tt: on this level DSETCELL now (rd: draw the view again), else when its level is entered (cq%)
7550 if ch%(cc,0)<>mi then cq%(cc)=tt+1:return
7555 dsetcell ch%(cc,1),tt:rd=1:return
# View again after a tile change or a teleport (no MOVE: no frames, no sound), automap marks, position line
7590 dview:damdraw 0,0:gosub 9600:return
# BASIC hook (event kind basic, U3): bn = the event's number. The game's own rules go here (U10); example: number 1
# shows a short text
8500 if bn=1 then t$="a cold draught. (basic hook 1)":gosub 7455
8510 return
8990 gosub 8995:slow:rst 3:print chr$(147);:end
8995 if ky then sys 3984,0:ky=0
8996 return
9000 trap:gosub 8995:slow:print"?error";er;"in line";el:end
9100 trap:gosub 8995:slow:print"load or setup error, ds=";ds;" a=";derr(0):end
# Position line below the view (both pages, line 176): "X xx  Y yy  D", only the fields that changed (a VMP character is
# a blit: the whole line on both pages cost 73 ms per key)
9600 yy=int(pc/w):xx=pc-yy*w
9610 if xx<>ox then t$=right$(str$(xx),2):vmp 14084,t$:vmp 30468,t$:ox=xx
9620 if yy<>oy then t$=right$(str$(yy),2):vmp 14090,t$:vmp 30474,t$:oy=yy
9630 if dr<>od then t$=mid$("nesw",dr+1,1):vmp 14094,t$:vmp 30478,t$:od=dr
9640 return
# Hit points on the position line ("hp nn", only when they changed)
9650 if hp=oh then return
9655 t$=right$(str$(hp),2):vmp 14115,t$:vmp 30499,t$:oh=hp:return
# Inventory (E3, key I): popup over the view on both pages (the covered area is saved to free VRAM first and copied back,
# as the automap does in 6800): slots 1-8 (iv%()), weapon ew and armour ea with their damage / armour (it%(i,2), it%(i,3));
# a digit 1-8 uses / equips that slot after the popup is closed (9750), any other key only closes it
9700 poke 208,0:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc mb,49152+pg*5184,36,144,36,80:vmc mt,59520+pg*648,36,18,36,80
9705 vmf mb,0,36,144,80:vmf mt,15,36,18,80:vmp mb+1,"inventory":for s=0 to 7:t$=chr$(49+s)+" -":if iv%(s) then t$=chr$(49+s)+" "+in$(iv%(s))
9710 vmp mb+1281+s*640,left$(t$,34):next:t$="-":if ew then t$=in$(ew)+" (dmg"+str$(it%(ew,2))+")"
9715 vmp mb+7041,left$("weapon: "+t$,34):t$="-":if ea then t$=in$(ea)+" (arm"+str$(it%(ea,3))+")"
9720 vmp mb+7681,left$("armour: "+t$,34):vmp mb+8961,"1-8: use / equip":vmp mb+9601,"other key: close":next
9730 gosub 6950:k=asc(k$)-49
9735 for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc 49152+pg*5184,mb,36,144,80:vmc 59520+pg*648,mt,36,18,80:next
9740 if k<0 or k>7 then return
9745 i=iv%(k):if i=0 then return
# use / equip slot k (item i) by its kind: weapon / armour swap with the equipped one, a consumable heals by its heal field
# (it%(i,4)) and is used up, the other kinds cannot be used here (keys open their locks when the party carries them)
9750 on it%(i,0) gosub 9760,9770,9780,9790,9790,9790:return
9760 iv%(k)=ew:ew=i:t$="weapon: "+in$(i):goto 7455
9770 iv%(k)=ea:ea=i:t$="armour: "+in$(i):goto 7455
9780 iv%(k)=0:hp=hp+it%(i,4):if hp>hm then hp=hm
9782 gosub 9650:t$="you use the "+in$(i)+".":goto 7455
9790 t$="you cannot use the "+in$(i)+" here.":goto 7455
# Take (key G, E3): the item of the own cell (DCELL: DRY = content byte, bits 0-5 the item) into the first free slot;
# DSETITEM clears it (automap bits kept); it stays taken in the level's DMP (and its VRAM copy, 7010); the view is drawn
# again (an item on the own cell is in view)
9800 u=dcell(pc):ci=dry(0)and63:if ci=0 then t$="there is nothing to take here.":goto 7455
9805 gosub 9840:if j<0 then t$="your pack is full.":goto 7455
9810 iv%(j)=ci:dsetitem pc,0:gosub 7590:t$="you take the "+in$(ci)+".":goto 7455
# a step onto an item names it (2140)
9820 t$="you see: "+in$(ci)+". (g: take)":goto 7455
# j = first free inventory slot (-1: pack full); 9850: j = slot that holds item ii (-1: not carried)
9840 j=-1:for s=7 to 0 step -1:if iv%(s)=0 then j=s
9845 next:return
9850 j=-1:for s=7 to 0 step -1:if iv%(s)=ii then j=s
9855 next:return
