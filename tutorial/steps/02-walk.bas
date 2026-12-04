# dbew tutorial, step 2: walking (docs/manual/b2-*.md). Build: node tutorial/build.js --step 2
1 poke 57,0:poke 58,32:clr:trap 9000
2 if peek(dec("1c03"))<>dec("30") then print"needs vdc-basic v3 (run boot)":end
10 print"dbew tutorial ...":bank 0:fast:poke 2592,10
@I:12 bload"dbebasic",b0,u8:if ds<>0 or peek(dec("3803"))<dec("11") then slow:print"needs dbebasic v1.1, ds=";ds:end
@I:13 sys 14336
16 @mem
20 bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.ini",b1,u8:bload"dbew.x",b1,u8:bload"dbew.am",b1,u8:bload"dbe0.2.keys",b0,u8:if ds<>0 then 9100
21 sys 3984,3:ky=1
30 dinit:if derr(0) or drx(0)<>1 then 9100
40 bload"wire.dwg",b1,u8:if ds<>0 then 9100
100 rgo 28,16:rst 2:for c=0 to 95:vmc dec("3200")+16*c,40960+8*c,8:next:vmf 0,0,40960:vmf 32768,15,4096
110 rgo 25,192:disp 0:attr 32768:rgw 26,dec("f0")
120 for pg=0 to 1:vdm 0,pg*16384,80:vdr 14,14,292,148,1:vdr 12,12,296,152,1:next
125 vcs 40960,1,8:vmp 14082,"x":vmp 30466,"x":vmp 14088,"y":vmp 30472,"y":ox=-1:oy=-1:od=-1
195 bload"main.dmp",b1,u8:if ds<>0 then 9100
200 dmap md:if derr(0) then 9100
205 w=drx(0):mh=dry(0):pc=dpar(0)
206 bank 1:dr=peek(md+10):bank 0
208 dsound 1,3:if derr(0) then 9100
210 dgeom mg:if derr(0) then 9100
220 dscreen 0,16384,0,32768,34816:if derr(0) then 9100
230 dview:if derr(0) then 9100
235 gosub 9600
2000 getkey k$
2010 if k$="X" then 8990
2020 ac=instr("WSADQET",k$)-1
2100 if ac<0 then 2000
2110 dmove ac:mx=drx(0):if mx<>0 then poke 208,0
2113 if mx<>0 then 2000
2116 if mx=0 then pc=dpar(0):if ac>3 then dr=(dr+asc(mid$("312",ac-3,1))-48)and3
2120 n=dpar(3):if peek(208) or mx then n=0
2130 if n>0 then for k=1 to n:dview k:next
2140 dview:gosub 9600
2150 goto 2000
8990 gosub 8995:slow:rst 3:print chr$(147);:end
8995 if ky then sys 3984,0:ky=0
8996 return
9000 trap:gosub 8995:slow:print"?error";er;"in line";el:end
9100 trap:gosub 8995:slow:print"load or setup error, ds=";ds;" a=";derr(0):end
9600 yy=int(pc/w):xx=pc-yy*w
9610 if xx<>ox then t$=right$(str$(xx),2):vmp 14084,t$:vmp 30468,t$:ox=xx
9620 if yy<>oy then t$=right$(str$(yy),2):vmp 14090,t$:vmp 30474,t$:oy=yy
9630 if dr<>od then t$=mid$("nesw",dr+1,1):vmp 14094,t$:vmp 30478,t$:od=dr
9640 return
