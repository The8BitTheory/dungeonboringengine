# dbew tutorial, step 8: the inventory (docs/manual/b8-*.md). Build: node tutorial/build.js --step 8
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
42 bload"game.res",b1,u8:if ds<>0 then 9100
44 bank 1:dim tx$(peek(mr+7)),fl%(peek(mr+12)),ev%(peek(mr+17),10),eo%(peek(mr+22)),ch%(peek(mr+27),3),ma$(peek(mr+32)):bank 0
45 bank 1:dim in$(peek(mr+37)),it%(peek(mr+42),peek(mr+43)),ix$(peek(mr+47),peek(mr+48)),sa%(peek(mr+52)),sf$(peek(mr+57)):bank 0
46 dres mr:if derr(0) then 9100
47 bank 1:nm=peek(mr+22):nc=peek(mr+27)+1:bank 0:dim sv(nm-1),cq%(nc-1),eq(7),kc(7),ke(7):hm=20:hp=hm:oh=-1:mf=0
49 bank 1:for i=0 to peek(mr+52):bank 0:bload(sf$(i)),b1,u8:if ds<>0 then 9100
50 next
100 rgo 28,16:rst 2:for c=0 to 95:vmc dec("3200")+16*c,40960+8*c,8:next:vmf 0,0,40960:vmf 32768,15,4096
110 rgo 25,192:disp 0:attr 32768:rgw 26,dec("f0")
120 for pg=0 to 1:vdm 0,pg*16384,80:vdr 14,14,292,148,1:vdr 12,12,296,152,1:next
125 vcs 40960,1,8:vmp 14082,"x":vmp 30466,"x":vmp 14088,"y":vmp 30472,"y":vmp 14112,"hp":vmp 30496,"hp":ox=-1:oy=-1:od=-1
190 mi=0
195 for i=nm-1 to 0 step -1:bload(ma$(i)),b1,u8:if ds<>0 then 9100
196 if i>0 then dvcopy 0,md,vb+i*vl,vl:if derr(0) then 9100:else sv(i)=1
197 next
200 dmap md:if derr(0) then 9100
205 w=drx(0):mh=dry(0):pc=dpar(0):gosub 7500
206 bank 1:dr=peek(md+10):bank 0
207 daminit 1,255:if derr(0) then 9100
208 dsound 1,3:if derr(0) then 9100
210 dgeom mg:if derr(0) then 9100
220 dscreen 0,16384,0,32768,34816:if derr(0) then 9100
221 bank 1:for i=0 to peek(mr+52):bank 0:dsprites i,sa%(i):if derr(0)<>0 and derr(0)<>255 then 9100
222 next
224 bank 1:for i=1 to peek(mr+37):bank 0:ditem i,it%(i,1)+1:next
230 dview:if derr(0) then 9100
231 damdraw 0,0
235 gosub 9600:gosub 9650
238 dim dx(3),dy(3):dx(1)=1:dx(3)=-1:dy(0)=-1:dy(2)=1
239 restore 640:dim pa$(3),pb$(3):for i=0 to 3:read pa$(i),pb$(i):next
240 dim iv%(7)
640 data "a staircase leads down.","go down?  (y/n)","a staircase leads up.","go up?  (y/n)"
645 data "a ladder leads down.","climb down?  (y/n)","a ladder leads up.","climb up?  (y/n)"
2000 getkey k$
2010 if k$="X" then 8990
2015 if k$="M" then gosub 6800:goto 2000
2017 if k$=" " then lk=-1:lj=0:gosub 7400:goto 2144
2020 ac=instr("WSADQET",k$)-1
2100 if ac<0 then 2160
2105 lb=0:if ac<4 and nk>0 then gosub 7150
2110 if lb then mx=1:poke 208,0:else dmove ac:mx=drx(0):if mx<>0 then poke 208,0
2111 lk=-1:e1=dpar(2):ci=dpar(1)and63:if ac<4 and mx=1 and lb=0 then gosub 7100:if lk>=0 then gosub 6900:if py then 7000
2112 lk=-1
2113 if mx<>0 then 2000
2116 if mx=0 then pc=dpar(0):if ac>3 then dr=(dr+asc(mid$("312",ac-3,1))-48)and3
2117 if mx=0 and mf then gosub 7480
2120 n=dpar(3):if peek(208) or mx then n=0
2130 if n>0 then for k=1 to n:dview k:next
2140 dview:damdraw 0,0:gosub 9600:lj=0:if mx or ac>3 then 2144
2142 if ci then gosub 9820
2143 if e1<65535 then gosub 7200
2144 if lj then 7000
2145 if lk>=0 then gosub 6900:if py then 7000
2150 goto 2000
2160 if k$="G" then gosub 9800:goto 2000
2165 if k$="I" then gosub 9700
2170 goto 2000
6800 poke 208,0:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc mb,49152+pg*5184,36,144,36,80:vmc mt,59520+pg*648,36,18,36,80
6810 damdraw 18,18,mb,mt:if derr(0) then 9100
6820 next:gosub 6950:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc 49152+pg*5184,mb,36,144,80:vmc 59520+pg*648,mt,36,18,80:next:return
6900 poke 208,0:for pg=0 to 1:b=pg*16384+8966:a=32768+pg*2048+1126:s=45056+pg*1024:t=47104+pg*128
6910 vmc b,s,28,32,28,80:vmc a,t,28,4,28,80:vmf b,0,28,32,80:vmf a,15,28,4,80:vmf a+160,13,28
6920 vdm 0,pg*16384,80:vdr 50,114,219,27,1:vmp b+642,pa$(ev%(lk,10)):vmp b+1282,pb$(ev%(lk,10)):next
6930 gosub 6950:py=-(k$="Y")
6940 for pg=0 to 1:b=pg*16384+8966:a=32768+pg*2048+1126:vmc pg*1024+45056,b,28,32,80:vmc pg*128+47104,a,28,4,80:next:return
6950 getkey k$:return
7000 if lk>=0 then tm=ev%(lk,7):c=ev%(lk,8):d=ev%(lk,9)
7005 if d=255 then d=dr
7010 sv(mi)=1:dvcopy 0,md,vb+mi*vl,vl:if derr(0) then 9100
7012 mi=tm:if sv(mi)=0 then 7016
7014 dvcopy 1,md,vb+mi*vl,vl:if derr(0)=0 then 7020
7015 goto 9100
7016 bload(ma$(mi)),b1,u8:if ds<>0 then 9100
7020 dmap md:if derr(0) then 9100
7030 w=drx(0):mh=dry(0):dsetpos c,d:if derr(0) then 9100
7035 gosub 7500
7040 pc=c:dr=d:ox=-1:oy=-1:od=-1:poke 208,0
7060 dview:if derr(0) then 9100
7065 damdraw 0,0
7070 gosub 9600:goto 2000
7100 s=(dr+asc(mid$("0231",ac+1,1))-48)and3:c=pc+dx(s)+dy(s)*w:if eo%(mi+1)=eo%(mi) then return
7110 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,6)=c then if ev%(e,0)=4 then lk=e
7115 next:if lk<0 then return
7120 g=ev%(lk,3):if g>=0 then if fl%(g)=0 then lk=-1
7125 return
7150 s=(dr+asc(mid$("0231",ac+1,1))-48)and3:c=pc+dx(s)+dy(s)*w
7155 for i=0 to nk-1:if kc(i)=c then e=ke(i):if ev%(e,0) then gosub 7170
7160 next:return
7170 if ev%(e,9)=0 then if fl%(ev%(e,7))=0 then lb=1:t=ev%(e,8):goto 7450
7172 if ev%(e,9)=0 then return
7174 lb=1:ii=ev%(e,9):gosub 9850:if j<0 then t=ev%(e,8):goto 7450
7176 ev%(e,0)=0:if ev%(e,10) then iv%(j)=0
7178 t$="you unlock it with the "+in$(ii)+".":goto 7455
7200 nq=0:bank 1
7205 a=eb+4*e1:if peek(a)+256*peek(a+1)=pc and nq<8 then eq(nq)=eo%(mi)+peek(a+3):nq=nq+1:e1=e1+1:if e1<ne then 7205
7206 bank 0:tr=1
7210 rd=0:if nq=0 then return
7212 for q=0 to nq-1:e=eq(q):if ev%(e,1)=tr then gosub 7300
7214 next:if rd then gosub 7590
7216 return
7300 k=ev%(e,0):kp=0:if k=0 then return
7302 if ev%(e,3)>=0 then if fl%(ev%(e,3))=0 then return
7304 on k gosub 7310,7320,7330,7340,7350,7360,7370,7380,7390,7395
7306 if ev%(e,4)>=0 and k<>5 then fl%(ev%(e,4))=1
7308 if ev%(e,2) and kp=0 then ev%(e,0)=0
7309 return
7310 t=ev%(e,7):goto 7450
7320 d=ev%(e,7)+int(rnd(1)*(ev%(e,8)-ev%(e,7)+1)):hp=hp-d:if hp<1 then hp=1
7322 gosub 9650:t=ev%(e,9):goto 7450
7330 tm=ev%(e,7):c=ev%(e,8):d=ev%(e,9):if d=255 then d=dr
7332 q=nq:poke 208,0:if tm<>mi then lj=1:return
7334 dsetpos c,d:pc=c:dr=d:rd=1:return
7340 lk=e:q=nq:return
7350 g=ev%(e,4):fl%(g)=1-fl%(g):if ev%(e,8)=0 then 7358
7352 for cc=ev%(e,7) to ev%(e,7)+ev%(e,8)-1:tt=ch%(cc,2+fl%(g)):gosub 7550:next
7358 t=ev%(e,9):goto 7450
7360 if ev%(e,8)=0 then 7368
7362 for cc=ev%(e,7) to ev%(e,7)+ev%(e,8)-1:tt=ch%(cc,3):gosub 7550:next
7368 t=ev%(e,9):goto 7450
7370 return
7380 hp=hp+ev%(e,7):if hp>hm then hp=hm
7382 gosub 9650:t=ev%(e,8):goto 7450
7390 bn=ev%(e,7):goto 8500
7395 gosub 9840:if j<0 then kp=1:t$="your pack is full.":goto 7455
7397 iv%(j)=ev%(e,7):t=ev%(e,8):goto 7450
7400 x1=pc-int(pc/w)*w+dx(dr):y1=int(pc/w)+dy(dr):if x1<0 or y1<0 or x1>=w or y1>=mh then return
7405 c=y1*w+x1:nq=0:if eo%(mi+1)=eo%(mi) then return
7410 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,6)=c and nq<8 then eq(nq)=e:nq=nq+1
7415 next:tr=2:goto 7210
7450 if t<0 then return
7452 t$=tx$(t)
7455 u$="":if len(t$)>36 then j=37:gosub 7470:u$=mid$(t$,j+1):t$=left$(t$,j-1)
7460 gosub 7480:vmp 14722,t$:vmp 31106,t$:mf=1:if u$="" then return
7465 vmp 15362,u$:vmp 31746,u$:return
7470 if mid$(t$,j,1)<>" " then j=j-1:goto 7470
7475 return
7480 vmf 14722,0,36,16,80:vmf 31106,0,36,16,80:mf=0:return
7500 bank 1:eb=md+peek(md+18)+256*peek(md+19):ne=peek(md+6)+256*peek(md+7):bank 0
7505 nk=0:if eo%(mi+1)=eo%(mi) then 7520
7510 for e=eo%(mi) to eo%(mi+1)-1:if ev%(e,0)=7 and nk<8 then kc(nk)=ev%(e,6):ke(nk)=e:nk=nk+1
7515 next
7520 for cc=0 to nc-1:if cq%(cc) then if ch%(cc,0)=mi then dsetcell ch%(cc,1),cq%(cc)-1:cq%(cc)=0
7525 next:return
7550 if ch%(cc,0)<>mi then cq%(cc)=tt+1:return
7555 dsetcell ch%(cc,1),tt:rd=1:return
7590 dview:damdraw 0,0:gosub 9600:return
8500 if bn=1 then t$="a cold draught. (basic hook 1)":gosub 7455
8510 return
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
9650 if hp=oh then return
9655 t$=right$(str$(hp),2):vmp 14115,t$:vmp 30499,t$:oh=hp:return
9700 poke 208,0:for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc mb,49152+pg*5184,36,144,36,80:vmc mt,59520+pg*648,36,18,36,80
9705 vmf mb,0,36,144,80:vmf mt,15,36,18,80:vmp mb+1,"inventory":for s=0 to 7:t$=chr$(49+s)+" -":if iv%(s) then t$=chr$(49+s)+" "+in$(iv%(s))
9710 vmp mb+1281+s*640,left$(t$,34):next:t$="-":if ew then t$=in$(ew)+" (dmg"+str$(it%(ew,2))+")"
9715 vmp mb+7041,left$("weapon: "+t$,34):t$="-":if ea then t$=in$(ea)+" (arm"+str$(it%(ea,3))+")"
9720 vmp mb+7681,left$("armour: "+t$,34):vmp mb+8961,"1-8: use / equip":vmp mb+9601,"other key: close":next
9730 gosub 6950:k=asc(k$)-49
9735 for pg=0 to 1:mb=pg*16384+1282:mt=32768+pg*2048+162:vmc 49152+pg*5184,mb,36,144,80:vmc 59520+pg*648,mt,36,18,80:next
9740 if k<0 or k>7 then return
9745 i=iv%(k):if i=0 then return
9750 on it%(i,0) gosub 9760,9770,9780,9790,9790,9790:return
9760 iv%(k)=ew:ew=i:t$="weapon: "+in$(i):goto 7455
9770 iv%(k)=ea:ea=i:t$="armour: "+in$(i):goto 7455
9780 iv%(k)=0:hp=hp+it%(i,4):if hp>hm then hp=hm
9782 gosub 9650:t$="you use the "+in$(i)+".":goto 7455
9790 t$="you cannot use the "+in$(i)+" here.":goto 7455
9800 u=dcell(pc):ci=dry(0)and63:if ci=0 then t$="there is nothing to take here.":goto 7455
9805 gosub 9840:if j<0 then t$="your pack is full.":goto 7455
9810 iv%(j)=ci:dsetitem pc,0:gosub 7590:t$="you take the "+in$(ci)+".":goto 7455
9820 t$="you see: "+in$(ci)+". (g: take)":goto 7455
9840 j=-1:for s=7 to 0 step -1:if iv%(s)=0 then j=s
9845 next:return
9850 j=-1:for s=7 to 0 step -1:if iv%(s)=ii then j=s
9855 next:return
