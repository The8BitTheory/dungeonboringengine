# Vector demo game (demo-vector/README.md), started 2026-11-29 as a copy of the wireframe demo demo/wire/demo.bas (tag dbew-0.1).
# Needs VDC-BASIC v3 (BOOT) for the frame around the view and dbe0.2.stub / dbew.lo (bank 0 $1300) / dbew.lib (bank 1 $9F40) /
# dbew.ini (set-up loader, bank 1 $8000: INIT, GEOMSET, SPRITESET; the first VIEW clears it, a later set-up loads it again; MAPINIT is resident, a level change needs no loader).
# dbew.x (bank 1 from $2000, about 6.5 KB: resident code incl. map functions; dbew.am and then the data DWG / DMP slot / sprite set follow directly behind it, addresses in line 16) lies above the BASIC variables: line 1 ends them at $2000 (was $4000; $3800 until the ladders, $2C00 until 2026-12-01).
# Runs in FAST (2 MHz) all the time (80 columns only). W3 sprites: lines marked @S: exist only in the build with goblins (build.js default, --nosprites removes them), lines marked @N:
# only without. RUN/STOP does not break and types ESC (27, so VICE can keep its PC ESC -> RUN/STOP mapping): DBE keyboard
# helper dbe0.2.keys (bank 0 $0F90, engine/keys.s), line 21 sys 3984,3; 8995 restores the Kernal vectors (sys 3984,0) on quit
# and errors. Keys: W forward, S back, A/D sideways, Q/E turn, T turn around, M automap, X quit. Every move is animated (MOVE P3 frames).
# Bank 1: dbew.am $4000-$45FF, then DWG, DMP slot, sprite set packed from $4600 (build.js writes the addresses into line 16:
# md DMP, mg DWG, ms sprite set), frame buffer $8000 (holds dbew.ini until the first VIEW). VRAM: page 0 at 0, page 1 at 16384 (640 x 200 bitmap each), attributes
# (W5 depth colours, cell = 8 x 8 native pixels) of page 0 at 32768, of page 1 at 34816 (80 x 25 bytes each).
1 poke 57,0:poke 58,32:clr:trap 9000
2 if peek(dec("1c03"))<>dec("30") then print"needs vdc-basic v3 (run boot)":end
10 print"wireframe demo ...":bank 0:fast:poke 2592,10
16 @mem
20 bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.ini",b1,u8:bload"dbew.x",b1,u8:bload"dbew.am",b1,u8:bload"dbe0.2.keys",b0,u8:if ds<>0 then 9100
21 sys 3984,3:ky=1
30 sys 3328:rreg a,x,y:if a<>0 or x<>1 then 9100
40 bload"wire.dwg",b1,u8:if ds<>0 then 9100
@S:41 bload"goblin.sw",b1,u8:if ds<>0 then 9100
# 640 x 200 bitmap with attributes (R25 bits 7, 6), 64 KB VRAM, both pages cleared, attributes white on black (the lib writes
# those of the view), frame around the view (native x 16-303, y 16-159)
# RST 2 reloads the VDC character set ($2000-$3FFF) after the 64 KB switch; its 96 characters from code 32 ($3200, 16 bytes
# each: 8 pattern rows) go packed to 8 bytes to VRAM 40960 as the font of the position line (VCS 1 x 8), before the bitmap
# area is cleared
100 rgo 28,16:rst 2:for c=0 to 95:vmc dec("3200")+16*c,40960+8*c,8:next:vmf 0,0,40960:vmf 32768,15,4096
110 rgo 25,192:disp 0:attr 32768:rgw 26,dec("f0")
120 for pg=0 to 1:vdm 0,pg*16384,80:vdr 14,14,292,148,1:vdr 12,12,296,152,1:next
125 vcs 40960,1,8:vmp 14082,"x":vmp 30466,"x":vmp 14088,"y":vmp 30472,"y":ox=-1:oy=-1:od=-1
# MAPINIT (no working copy), GEOMSET (origin from the DWG), SCREENSET (pages 0 / 16384, attributes 32768 / 34816 in P2 / P3,
# page 0 shown)
# All levels to VRAM at the start (user request 2026-12-01: no disk loads in the game): each DMP once through the DMP slot
# md to its VRAM slot vb + i * vl (VCOPY F 19, after line 100 cleared VRAM up to 40959), the main level (i = 0) last, it
# stays in md. The data pointer goes back to the start for lines 223 ff.; line 236 reads the names again.
190 restore 650:read nm:dim m$(nm-1),sv(nm-1):for i=0 to nm-1:read m$(i):next:mi=0:restore
195 for i=nm-1 to 0 step -1:bload(m$(i)),b1,u8:if ds<>0 then 9100
196 if i>0 then f=19:x=0:y=0:p0=md:p1=vb+i*vl:p2=vl:gosub 9520:if a<>0 then 9100:else sv(i)=1
197 next
200 f=1:x=0:y=0:p0=md:p1=0:gosub 9500:if a<>0 then 9100
205 w=x:pc=peek(3072)+256*peek(3073)
# start direction from the DMP header (byte 10 of the DMP at md); the program keeps it (turns of MOVE)
206 bank 1:dr=peek(md+10):bank 0
# AMINIT (automap module dbew.am): mode 1 = only cells seen, mark 255 = what the player sees (own row + 4 ahead, 2 left and right, no view through walls; AMDRAW 0 x 0 after every move marks them)
207 f=17:x=1:y=255:p0=0:p1=0:gosub 9500:if a<>0 then 9100
# SNDSET (2026-12-01): the lib plays a step / turn sound with the first view of every move (SID voice 3, built-in sounds)
208 f=20:x=1:y=3:p0=0:p1=0:gosub 9500:if a<>0 then 9100
210 f=12:x=0:y=0:p0=mg:p1=65535:gosub 9500:if a<>0 then 9100
220 poke 3076,0:poke 3077,128:poke 3078,0:poke 3079,136:f=15:x=0:y=0:p0=0:p1=16384:gosub 9500:if a<>0 then 9100
# SPRITESET (set 0 = goblin at ms; 255 = not in the lib yet: go on), 2 goblins (design: at most 2 monsters) with fixed routes (data 620-640) and the object
# list ($0C50: count, $0C51: 6 bytes each: cell, set 0, direction $FF, phase (fc + g) and 3, sub-position centre) as in demo/demo.bas
@S:221 f=9:x=0:y=0:p0=ms:p1=0:gosub 9500:if a<>0 and a<>255 then 9100
@S:222 ng=2:dim rl(1),rt(1,15),gi(1)
@S:223 for g=0 to ng-1:read rl(g):for i=0 to rl(g)-1:read x,y:rt(g,i)=y*w+x:next:next
# route cells as low / high bytes once (rv, rh), the constant fields of the object list (set 0, direction $FF, sub-position 4)
# once; per step only cell and phase change
@S:224 dim rv(1,15),rh(1,15):for g=0 to ng-1:for i=0 to rl(g)-1:t=rt(g,i):rh(g,i)=int(t/256):rv(g,i)=t-256*rh(g,i):next
@S:225 b=3153+6*g:poke b+2,0:poke b+3,255:poke b+5,4:next:poke 3152,ng:fc=0:gosub 3100
230 sys 3331,4,0,0:rreg a,x,y:if a<>0 then 9100
231 sys 3331,18,0,0
235 gosub 9600
# Levels and links (table from build.js, lines 650 ...): map file names m$(), per link end: map lm, cell lc, target map lt,
# target cell lp, target direction ld (255: keep), kind lq (0 stairs down, 1 stairs up, 2 ladder down, 3 ladder up).
# mi = current map; dx / dy = cell steps N E S W; pa$() / pb$() = the two lines of the level question per kind
236 restore 650:read nm:for i=0 to nm-1:read m$(i):next
237 read nl:dim lm(nl),lc(nl),lt(nl),lp(nl),ld(nl),lq(nl):for i=0 to nl-1:read lm(i),lc(i),lt(i),lp(i),ld(i),lq(i):next
238 dim dx(3),dy(3):dx(1)=1:dx(3)=-1:dy(0)=-1:dy(2)=1
239 restore 640:dim pa$(3),pb$(3):for i=0 to 3:read pa$(i),pb$(i):next
# Routes (closed paths of the goblins, one step per key)
620 data 10, 13,2, 13,3, 13,4, 13,5, 13,6, 13,7, 13,6, 13,5, 13,4, 13,3
630 data 6, 15,5, 16,5, 17,5, 18,5, 17,5, 16,5
640 data "a staircase leads down.","go down?  (y/n)","a staircase leads up.","go up?  (y/n)"
645 data "a ladder leads down.","climb down?  (y/n)","a ladder leads up.","climb up?  (y/n)"
# Level links (generated by build.js from the link events of map.toml, map-up.toml, map-down.toml)
650 data @links
# Main loop: one key = one move, intermediate frames K = 1 ... P3, then the final view (K = 0). Keys typed ahead stay in the
# Kernal keyboard buffer (10 keys, $0A20); a blocked move (X <> 0, e.g. against a wall) empties it; while keys wait, MOVE (the lib) makes a turn show every second frame
2000 getkey k$
2010 if k$="X" then 8990
2015 if k$="M" then gosub 6800:goto 2000
2020 ac=instr("WSADQET",k$)-1
2100 if ac<0 then 2000
# A step into stairs (blocked, X = 1: the cell in front) or onto a ladder (X = 0: the new cell) with a link: lk = link
# entry; stairs change the level at once, a ladder after the step's frames
2110 sys 3331,3,ac,0:rreg a,x,y:if x<>0 then poke 208,0
2111 lk=-1:if ac<4 and x<2 then gosub 7100:if lk>=0 and x=1 then gosub 6900:if py then 7000
@N:2112 if x<>0 then 2000
@S:2113 pc=peek(3072)+256*peek(3073):gosub 3000:gosub 3100
2115 if x=0 then pc=peek(3072)+256*peek(3073):if ac>3 then dr=(dr+asc(mid$("312",ac-3,1))-48)and3
# keys typed ahead (Kernal buffer, NDX 208 <> 0): no intermediate frames, only the final view of this move (2026-12-01)
2120 n=peek(3078):if peek(208) then n=0
2130 if n>0 then for k=1 to n:sys 3331,4,k,0:next
2140 sys 3331,4,0,0:sys 3331,18,0,0:gosub 9600:if lk>=0 and x=0 then gosub 6900:if py then 7000
2150 goto 2000
# Goblin step: next cell of the route; if the player is standing there, the goblin waits. Object list and phase (also before the
# intermediate frames: the goblins stay on their cell while the player animates)
@S:3000 fc=fc+1
@S:3010 for g=0 to ng-1:n=gi(g)+1:if n>=rl(g) then n=0
@S:3020 if rt(g,n)<>pc then gi(g)=n
@S:3030 next:return
@S:3100 b=3153:for g=0 to ng-1:i=gi(g):poke b,rv(g,i):poke b+1,rh(g,i):poke b+4,(fc+g) and 3:b=b+6:next:return
# Automap (2026-11-30): key M shows the map over the view on both pages (AMDRAW 18 x 18 cells = the view area 144 x 144,
# bitmap 1282, attributes 162 of the page); the covered area is saved to free VRAM (49152 ... / 59520 ...) first and copied
# back after any key; keys typed ahead are dropped
6800 poke 208,0:for pg=0 to 1:mb=pg*16384+1282:ma=32768+pg*2048+162:vmc mb,49152+pg*5184,36,144,36,80:vmc ma,59520+pg*648,36,18,36,80
6810 f=18:x=18:y=18:p0=mb:p1=ma:gosub 9500:if a<>0 then 9100
6820 next:gosub 6950:for pg=0 to 1:mb=pg*16384+1282:ma=32768+pg*2048+162:vmc 49152+pg*5184,mb,36,144,80:vmc 59520+pg*648,ma,36,18,80:next:return
# Level question (popup, 2026-11-30): keys typed ahead dropped; on both pages the covered area (bitmap lines 112-143,
# byte columns 6-33, and its attribute cells) is saved to free VRAM (45056 ... / 47104 ...) with block copies, cleared,
# framed and written; Y = yes (py = 1), any other key = no; then the saved area is copied back
6900 poke 208,0:for pg=0 to 1:b=pg*16384+8966:a=32768+pg*2048+1126:s=45056+pg*1024:t=47104+pg*128
6910 vmc b,s,28,32,28,80:vmc a,t,28,4,28,80:vmf b,0,28,32,80:vmf a,15,28,4,80:vmf a+160,13,28
6920 vdm 0,pg*16384,80:vdr 50,114,219,27,1:vmp b+642,pa$(lq(lk)):vmp b+1282,pb$(lq(lk)):next
6930 gosub 6950:py=-(k$="Y")
6940 for pg=0 to 1:b=pg*16384+8966:a=32768+pg*2048+1126:vmc pg*1024+45056,b,28,32,80:vmc pg*128+47104,a,28,4,80:next:return
6950 getkey k$:return
# Level change to link lk: load the map (MAPINIT is resident, no loader needed), MAPINIT, SETPOS at the target;
# goblins only on the main level (MAPINIT empties the object list); keys typed ahead are dropped
7000 c=lp(lk):d=ld(lk):if d=255 then d=dr
# levels kept in VRAM (VCOPY F 19, 2026-12-01): the DMP of the level left goes to its VRAM slot vb + mi * vl (line 16), a
# level visited before comes back from there (seen cells, items kept); since 2026-12-01 line 195 puts every level there at
# the start, the disk load (7016) is only the fallback
7010 sv(mi)=1:f=19:x=0:y=0:p0=md:p1=vb+mi*vl:p2=vl:gosub 9520:if a<>0 then 9100
7012 mi=lt(lk):if sv(mi)=0 then 7016
7014 f=19:x=1:y=0:p0=md:p1=vb+mi*vl:p2=vl:gosub 9520:if a=0 then 7020
7015 goto 9100
7016 bload(m$(mi)),b1,u8:if ds<>0 then 9100
7020 f=1:x=0:y=0:p0=md:p1=0:gosub 9500:if a<>0 then 9100
7030 w=x:f=2:x=d:y=0:p0=c:p1=0:gosub 9500:if a<>0 then 9100
7040 pc=c:dr=d:ox=-1:oy=-1:od=-1:poke 208,0
@S:7050 if mi=0 then poke 3152,ng:gosub 3100
7060 sys 3331,4,0,0:rreg a,x,y:if a<>0 then 9100
7065 sys 3331,18,0,0
7070 gosub 9600:goto 2000
# Link of the cell the step goes to: X = 0 the new position, X = 1 the blocked cell in front (direction of action ac)
7100 if x=0 then c=peek(3072)+256*peek(3073):else s=(dr+asc(mid$("0231",ac+1,1))-48)and3:c=pc+dx(s)+dy(s)*w
7110 for i=0 to nl-1:if lm(i)=mi then if lc(i)=c then lk=i:i=nl
7120 next:return
8990 gosub 8995:slow:rst 3:print chr$(147);:end
8995 if ky then sys 3984,0:ky=0
8996 return
9000 trap:gosub 8995:slow:print"?error";er;"in line";el:end
9100 trap:gosub 8995:slow:print"load or setup error, ds=";ds;" a=";a:end
9500 poke 3072,p0-256*int(p0/256):poke 3073,int(p0/256):poke 3074,p1-256*int(p1/256):poke 3075,int(p1/256)
9510 sys 3331,f,x,y:rreg a,x,y:return
9520 poke 3076,p2-256*int(p2/256):poke 3077,int(p2/256):goto 9500
# Position line below the view (both pages, line 176): "X xx  Y yy  D", only the fields that changed (a VMP character is
# a blit: the whole line on both pages cost 73 ms per key)
9600 yy=int(pc/w):xx=pc-yy*w
9610 if xx<>ox then t$=right$(str$(xx),2):vmp 14084,t$:vmp 30468,t$:ox=xx
9620 if yy<>oy then t$=right$(str$(yy),2):vmp 14090,t$:vmp 30474,t$:oy=yy
9630 if dr<>od then t$=mid$("nesw",dr+1,1):vmp 14094,t$:vmp 30478,t$:od=dr
9640 return
