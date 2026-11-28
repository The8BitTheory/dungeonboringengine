; variables of render.s (segment WBSS)
        .export rgm_l, rgm_h
rgm_l:  .res MAXVH              ; per frame buffer row: bit g = bytes 8 g ... 8 g + 7 may be nonzero (groups 0-7 /
rgm_h:  .res MAXVH              ; 8-15); render sets them, the transfer clears them (zero when wv_render starts)
gm_l:   .res 1                  ; group mask of the current horizontal span
gm_h:   .res 1
ph:     .res 16                 ; pose header: amin amax bmin bmax jn jf il ir nnear na oc(2) on(2) 0(2)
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
