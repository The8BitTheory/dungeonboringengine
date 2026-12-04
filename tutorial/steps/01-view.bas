# dbew tutorial, step 1: the first view (docs/manual/b1-*.md). Build: node tutorial/build.js --step 1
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
195 bload"main.dmp",b1,u8:if ds<>0 then 9100
200 dmap md:if derr(0) then 9100
205 w=drx(0):mh=dry(0):pc=dpar(0)
210 dgeom mg:if derr(0) then 9100
220 dscreen 0,16384,0,32768,34816:if derr(0) then 9100
230 dview:if derr(0) then 9100
2000 getkey k$
2010 if k$="X" then 8990
2150 goto 2000
8990 gosub 8995:slow:rst 3:print chr$(147);:end
8995 if ky then sys 3984,0:ky=0
8996 return
9000 trap:gosub 8995:slow:print"?error";er;"in line";el:end
9100 trap:gosub 8995:slow:print"load or setup error, ds=";ds;" a=";derr(0):end
