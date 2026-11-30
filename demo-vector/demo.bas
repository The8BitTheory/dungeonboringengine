# Vector demo game (demo-vector/README.md), started 2026-11-29 as a copy of the wireframe demo demo/wire/demo.bas (tag dbew-0.1).
# Needs VDC-BASIC v3 (BOOT) for the frame around the view and dbe0.2.stub / dbew.lo (bank 0 $1300) / dbew.lib (bank 1 $9F40) /
# dbew.ini (set-up loader, bank 1 $8000: INIT, MAPINIT, GEOMSET, SPRITESET; the first VIEW clears it, a later set-up loads it again).
# dbew.x (bank 1 $3800-$3FFF, resident code: abyss) lies below the BASIC variables: line 1 ends them at $3800 (was $4000).
# Runs in FAST (2 MHz) all the time (80 columns only). W3 sprites: lines marked @S: exist only in the build with goblins (build.js default, --nosprites removes them), lines marked @N:
# only without. Keys: W forward, S back, A/D sideways, Q/E turn, T turn around, X quit. Every move is animated (MOVE P3 frames).
# Bank 1: DMP $4000, DWG $6000, frame buffer $8000 (holds dbew.ini until the first VIEW). VRAM: page 0 at 0, page 1 at 16384 (640 x 200 bitmap each), attributes
# (W5 depth colours, cell = 8 x 8 native pixels) of page 0 at 32768, of page 1 at 34816 (80 x 25 bytes each).
1 poke 57,0:poke 58,56:clr:trap 9000
2 if peek(dec("1c03"))<>dec("30") then print"needs vdc-basic v3 (run boot)":end
10 print"wireframe demo ...":bank 0:fast:poke 2592,10
20 bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.ini",b1,u8:bload"dbew.x",b1,u8:if ds<>0 then 9100
30 sys 3328:rreg a,x,y:if a<>0 or x<>1 then 9100
40 bload"demo.dmp",b1,u8:bload"wire.dwg",b1,u8:if ds<>0 then 9100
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
200 f=1:x=0:y=0:p0=16384:p1=0:gosub 9500:if a<>0 then 9100
205 w=x:pc=peek(3072)+256*peek(3073)
# start direction from the DMP header (byte 10, bank 1 $4000); the program keeps it (turns of MOVE)
206 bank 1:dr=peek(16394):bank 0
210 f=12:x=0:y=0:p0=24576:p1=65535:gosub 9500:if a<>0 then 9100
220 poke 3076,0:poke 3077,128:poke 3078,0:poke 3079,136:f=15:x=0:y=0:p0=0:p1=16384:gosub 9500:if a<>0 then 9100
# SPRITESET (set 0 = goblin at $4800; 255 = not in the lib yet: go on), 2 goblins (design: at most 2 monsters) with fixed routes (data 620-640) and the object
# list ($0C50: count, $0C51: 6 bytes each: cell, set 0, direction $FF, phase (fc + g) and 3, sub-position centre) as in demo/demo.bas
@S:221 f=9:x=0:y=0:p0=18432:p1=0:gosub 9500:if a<>0 and a<>255 then 9100
@S:222 ng=2:dim rl(1),rt(1,15),gi(1)
@S:223 for g=0 to ng-1:read rl(g):for i=0 to rl(g)-1:read x,y:rt(g,i)=y*w+x:next:next
# route cells as low / high bytes once (rv, rh), the constant fields of the object list (set 0, direction $FF, sub-position 4)
# once; per step only cell and phase change
@S:224 dim rv(1,15),rh(1,15):for g=0 to ng-1:for i=0 to rl(g)-1:t=rt(g,i):rh(g,i)=int(t/256):rv(g,i)=t-256*rh(g,i):next
@S:225 b=3153+6*g:poke b+2,0:poke b+3,255:poke b+5,4:next:poke 3152,ng:fc=0:gosub 3100
230 sys 3331,4,0,0:rreg a,x,y:if a<>0 then 9100
235 gosub 9600
# Routes (closed paths of the goblins, one step per key)
620 data 10, 13,2, 13,3, 13,4, 13,5, 13,6, 13,7, 13,6, 13,5, 13,4, 13,3
630 data 6, 15,5, 16,5, 17,5, 18,5, 17,5, 16,5
# Main loop: one key = one move, intermediate frames K = 1 ... P3, then the final view (K = 0). Keys typed ahead stay in the
# Kernal keyboard buffer (10 keys, $0A20); a blocked move (X <> 0, e.g. against a wall) empties it; while keys wait, MOVE (the lib) makes a turn show every second frame
2000 getkey k$
2010 if k$="X" then 8990
2020 ac=instr("WSADQET",k$)-1
2100 if ac<0 then 2000
2110 sys 3331,3,ac,0:rreg a,x,y:if x<>0 then poke 208,0
@N:2111 if x<>0 then 2000
@S:2112 pc=peek(3072)+256*peek(3073):gosub 3000:gosub 3100
2115 if x=0 then pc=peek(3072)+256*peek(3073):if ac>3 then dr=(dr+asc(mid$("312",ac-3,1))-48)and3
2120 n=peek(3078)
2130 for k=1 to n:sys 3331,4,k,0:next
2140 sys 3331,4,0,0:gosub 9600:goto 2000
# Goblin step: next cell of the route; if the player is standing there, the goblin waits. Object list and phase (also before the
# intermediate frames: the goblins stay on their cell while the player animates)
@S:3000 fc=fc+1
@S:3010 for g=0 to ng-1:n=gi(g)+1:if n>=rl(g) then n=0
@S:3020 if rt(g,n)<>pc then gi(g)=n
@S:3030 next:return
@S:3100 b=3153:for g=0 to ng-1:i=gi(g):poke b,rv(g,i):poke b+1,rh(g,i):poke b+4,(fc+g) and 3:b=b+6:next:return
8990 slow:rst 3:print chr$(147);:end
9000 trap:slow:print"?error";er;"in line";el:end
9100 trap:slow:print"load or setup error, ds=";ds;" a=";a:end
9500 poke 3072,p0-256*int(p0/256):poke 3073,int(p0/256):poke 3074,p1-256*int(p1/256):poke 3075,int(p1/256)
9510 sys 3331,f,x,y:rreg a,x,y:return
# Position line below the view (both pages, line 176): "X xx  Y yy  D", only the fields that changed (a VMP character is
# a blit: the whole line on both pages cost 73 ms per key)
9600 yy=int(pc/w):xx=pc-yy*w
9610 if xx<>ox then t$=right$(str$(xx),2):vmp 14084,t$:vmp 30468,t$:ox=xx
9620 if yy<>oy then t$=right$(str$(yy),2):vmp 14090,t$:vmp 30474,t$:oy=yy
9630 if dr<>od then t$=mid$("nesw",dr+1,1):vmp 14094,t$:vmp 30478,t$:od=dr
9640 return
