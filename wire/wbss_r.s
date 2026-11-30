; variables of render.s (segment WBSS)
        .export rgm_l, rgm_h
rgm_l:  .res MAXVH              ; per frame buffer row: bit g = bytes 8 g ... 8 g + 7 may be nonzero (groups 0-7 /
rgm_h:  .res MAXVH              ; 8-15); render sets them, the transfer clears them (zero when wv_render starts)
gm_l:   .res 1                  ; group mask of the current horizontal span
gm_h:   .res 1
ph:     .res 24                 ; pose header: amin amax bmin bmax jn jf il ir nnear na oc(2) on(2) 0(2)
                                ; W3: cos * 16384 (2), sin * 16384 (2), ox * 256, oz * 256, 0(2)
swl:    .res 8                  ; W3: SW address per sprite set (SPRITESET, 0 = none)
swh:    .res 8
zcr:    .res 2                  ; corner pointer of the row start (i = amin, j)
nrt:    .res 2                  ; near table
o01:    .res 1                  ; corner offsets (i, j+1) = 4 na, (i+1, j+1) = 4 na + 4
o11:    .res 1
jnb:    .res 1                  ; cull bounds jn, jf, il, ir (biased by $80)
jfb:    .res 1
ilb:    .res 1
irb:    .res 1
wsn:    .res 1                  ; wall index of the sides near, far, left, right
wsf:    .res 1
wsl:    .res 1
wsr:    .res 1
fx:     .res 1                  ; forward and right direction (0, 1, $FF)
fy:     .res 1
rx:     .res 1
ry:     .res 1
dxi:    .res 2                  ; map steps per i and per j (16 bit)
dyi:    .res 2
dxj:    .res 2
dyj:    .res 2
dpi:    .res 2                  ; cell pointer steps
dpj:    .res 2
xr:     .res 2                  ; map x, y and cell pointer of the row start
yr:     .res 2
pr:     .res 2
xc:     .res 2                  ; map x, y of the cell
yc:     .res 2
ni:     .res 1                  ; cells per row
ci:     .res 1                  ; counters
ka:     .res 1                  ; cells ka ... kb - 1 of the row inside the map
kb:     .res 1
ib0:    .res 1                  ; i = amin (biased)
orel:   .res 1                  ; outer tile has faces
cj:     .res 1
ib:     .res 1                  ; i, j biased by $80
jb:     .res 1
nok:    .res 1                  ; near / far faces of this row visible
fok:    .res 1
fid:    .res 1                  ; face: plane id, side, corners (sx, W) e0 and e1
fside:  .res 1
e0:     .res 4
e1:     .res 4
zsg:    .res 1                  ; sign of W1 - W0
zflat:  .res 1
fx0:    .res 2                  ; z pass: columns [fx0, fx1) of the face
fx1:    .res 2
zwm:    .res 1                  ; W high byte: largest of the face / lower bound after it
zsa:    .res 1                  ; W high byte at fx0
zbl:    .res 1                  ; block index
bmn:    .res MAXNC/16           ; per 16 columns: lower bound of wbuf >> 8 (faces covering the whole block)                  ; dW = 0 (constant w)
acc0:   .res 3                  ; start acc of the z pass (clipped faces)
sx:     .res 2                  ; segment loops: start column, columns left, n, base offset
cnt:    .res 2
sn:     .res 1
sgl:    .res 1
sgh:    .res 1
ndx:    .res 4                  ; neighbour beyond the face per side: map step x, y, cell pointer step
ndy:    .res 4
ndpl:   .res 4
ndph:   .res 4
ccl8:   .res 1                  ; edge pass: class bit 8 of the run, class of x + 1
ncl:    .res 1
ncl8:   .res 1
fo0:    .res 1                  ; face: corner offset of e0
zys:    .res 1                  ; saved Y (plot)
rb0:    .res 1                  ; edge pass: first byte and mask of the run, of the next run, column masks
rm0:    .res 1
nb0:    .res 1
nm0:    .res 1
ecb:    .res 1
ecm:    .res 1
ncm:    .res 1
ex:     .res 2
eplo:   .res 1                  ; pixel index (low byte)
cint:   .res 1                  ; bit 7: current cell not on the map border (nbtest)
; W4 (openings, w4.s)
w4on:   .res 1                  ; style table has openings
w4f:    .res 1                  ; this frame has clip columns
nzf:    .res 1                  ; kept faces
cellN:  .res 1                  ; cells with opening faces so far
ccell:  .res 1                  ; cell number of the current cell (0: none yet)
zocc:   .res 1                  ; face: cocc | opst[style] ($80 = opening)
opst:   .res 32                 ; $80 if style s has an opening
cmin:   .res 1                  ; clip columns cmin ... cmax
cmax:   .res 1
gyt:    .res 1                  ; largest OYT / smallest OYB over all clip columns of the frame (odda; blit: sprite lines
gyb:    .res 1                  ; all inside every opening's rows -> VM2 merged once)
o_k:    .res 1
o_cel:  .res 1
o_u0:   .res 1                  ; opening record: u0, u1, c(v1), c(v0) (order as in the DWG)
o_u1:   .res 1
o_ct:   .res 2
o_cb:   .res 2
o_xa:   .res 2
o_xb:   .res 2
o_ta:   .res 2                  ; rows: top at xa, xb, bottom at xa, xb (order: odda indexes o_ta + 0 / 4)
o_tb:   .res 2
o_ba:   .res 2
o_bb:   .res 2
o_ya:   .res 2
o_y:    .res 2
o_x0:   .res 1
o_x1:   .res 1
o_pass: .res 1
c2x:    .res 1                  ; column whose YT / YB are in o_t / o_b (cls2; redges2 reuses them for the next column)
o_t:    .res 1
o_b:    .res 1
o_x:    .res 1
o_xe:   .res 1
o_id:   .res 1
o_id1:  .res 1
o_tc:   .res 1
o_bc:   .res 1
o_a:    .res 1
o_bv:   .res 1
ob_r:   .res 3                  ; bottom line DDA: remainder, 2d, row, sign of d
ob_s:   .res 3
ob_y:   .res 2
ob_d:   .res 1
; W2 (decorations)
w2on:   .res 1                  ; style table present
rmk:    .res 1                  ; relevance mask of the cell loop ($84 W1, $80 W2)
stab:   .res 2                  ; style table
nsty:   .res 1
ctop:   .res 2                  ; c_top, c_bot (order: outh indexes ctop + 0 / 2)
cbot:   .res 2
hzl:    .res 1                  ; hz256
hzh:    .res 1
hz4:    .res 4                  ; hz256 << 12 (rowof; byte 0 unused)
ndeco:  .res 1                  ; deco list (MAXDECO entries)
dsx0l:  .res 24
dsx0h:  .res 24
dw0l:   .res 24
dw0h:   .res 24
dsx1l:  .res 24
dsx1h:  .res 24
dw1l:   .res 24
dw1h:   .res 24
did:    .res 24
docc:   .res 24
dsty:   .res 24
dk:     .res 1
dlim:   .res 1                  ; end of the deco range drawn by rdeco_l
xr0:    .res 6                  ; W3: xr, yr, pr at the row start (bmin) of the cell loop                  ; current deco entry, its occluding flag and style; cell: OCCLUDING, side style
focc:   .res 1
cocc:   .res 1
fsty:   .res 1
dpat:   .res 2                  ; pattern, entries left, offset, current entry
dn:     .res 1
dq:     .res 1
pent:   .res 8
fdw:    .res 3
fk:     .res 2                  ; facc: x - sx0                  ; dW of the face
ax:     .res 2                  ; current column / row of a line
ay:     .res 2
lac:    .res 3                  ; acc of faceW at ax
ma:     .res 3                  ; umul: ma * mb -> mp
mb:     .res 2
mp:     .res 5
lx0:    .res 2                  ; line end points (order: lswap swaps lx0/ly0 with lx1/ly1)
ly0:    .res 2
lx1:    .res 2
ly1:    .res 2
llac0:  .res 3                  ; faceW acc at lx0 / lx1
llac1:  .res 3
tdx:    .res 2
tdy:    .res 2
ln:     .res 2                  ; DDA: n, d, t, 2n, 2d, remainder, end, count
ldd:    .res 2
lt:     .res 2
lD:     .res 3
lst:    .res 3
lr:     .res 3
lxe:    .res 2
lcnt:   .res 2
fn:     .res 2                  ; flat faces (spec "Flat faces"): sx1 - sx0, W1 - W0
fdw2:   .res 2
fsv:    .res 2                  ; fcls: W of the point
fr:     .res 2                  ; fmul result
ftt:    .res 1                  ; t of the point
ffh:    .res 1                  ; fmul: high byte of the factor
fsx:    .res 1                  ; fmul: saved X
fcn:    .res 1                  ; class cache of the face: entries (fpre: 0)
fxt:    .res 1                  ; rflat: cache offsets of c_top, c_bot
fxb:    .res 1
fdws:   .res 1                  ; sign of W1 - W0 ($FF: negative; fdw2 = |W1 - W0|)
fb0:    .res 1                  ; fmulu: low byte of the product
rc:     .res 2                  ; rowof: class, result
rwy:    .res 2
vx:     .res 2                  ; vline: column
fccl:   .res 3                  ; class cache: classes (rows in frt, 4 bytes per entry)
fcch:   .res 3
