# Dungeon Boring Engine, wireframe view (dbew, docs/specs/W1-wireframe.md): demo on the demo map.
# Needs VDC-BASIC v3 (BOOT) for the frame around the view and dbe0.2.stub / dbew.lo (bank 0 $1300) / dbew.lib (bank 1 $B000).
# Keys: W forward, S back, A/D sideways, Q/E turn, T turn around, X quit. Every move is animated (MOVE P3 frames).
# Bank 1: DMP $4000, DWG $6000, frame buffer $8000. VRAM: page 0 at 0, page 1 at 16384 (640 x 200 bitmap each).
1 poke 57,0:poke 58,64:clr:trap 9000
2 if peek(dec("1c03"))<>dec("30") then print"needs vdc-basic v3 (run boot)":end
10 print"wireframe demo ...":bank 0
20 bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:if ds<>0 then 9100
30 sys 3328:rreg a,x,y:if a<>0 or x<>1 then 9100
40 bload"demo.dmp",b1,u8:bload"wire.dwg",b1,u8:if ds<>0 then 9100
# 640 x 200 bitmap without attributes, 64 KB VRAM, both pages cleared, frame around the view (x 64-575, y 20-163)
100 rgo 28,16:vmf 0,0,65535:vmw 65535,0
110 rga 25,191:rgo 25,128:disp 0:rgw 26,dec("f0")
120 for pg=0 to 1:vdm 0,pg*16384,80:vdr 62,18,516,148,1:vdr 60,16,520,152,1:next
# MAPINIT (no working copy), GEOMSET (origin from the DWG), SCREENSET (pages 0 / 16384, page 0 shown)
200 f=1:x=0:y=0:p0=16384:p1=0:gosub 9500:if a<>0 then 9100
210 f=12:x=0:y=0:p0=24576:p1=65535:gosub 9500:if a<>0 then 9100
220 f=15:x=0:y=0:p0=0:p1=16384:gosub 9500:if a<>0 then 9100
230 fast:sys 3331,4,0,0:rreg a,x,y:slow:if a<>0 then 9100
# Main loop: one key = one move, intermediate frames K = 1 ... P3, then the final view (K = 0)
2000 poke 208,0:getkey k$
2010 ac=-1
2020 if k$="W" then ac=0
2030 if k$="S" then ac=1
2040 if k$="A" then ac=2
2050 if k$="D" then ac=3
2060 if k$="Q" then ac=4
2070 if k$="E" then ac=5
2080 if k$="T" then ac=6
2090 if k$="X" then 8990
2100 if ac<0 then 2000
2110 sys 3331,3,ac,0:rreg a,x,y:if x<>0 then 2000
2120 n=peek(3078):fast
2130 for k=1 to n:sys 3331,4,k,0:next
2140 sys 3331,4,0,0:slow:goto 2000
8990 slow:rst 3:print chr$(147);:end
9000 trap:slow:print"?error";er;"in line";el:end
9100 trap:slow:print"load or setup error, ds=";ds;" a=";a:end
9500 poke 3072,p0-256*int(p0/256):poke 3073,int(p0/256):poke 3074,p1-256*int(p1/256):poke 3075,int(p1/256)
9510 sys 3331,f,x,y:rreg a,x,y:return
