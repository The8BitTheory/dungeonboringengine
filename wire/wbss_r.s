; variables of render.s (segment WBSS)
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
zflat:  .res 1                  ; dW = 0 (constant w)
acc0:   .res 3                  ; start acc of the z pass (clipped faces)
sx:     .res 2                  ; segment loops: start column, columns left, n, base offset
cnt:    .res 2
sn:     .res 1
sgl:    .res 1
sgh:    .res 1
zys:    .res 1                  ; saved Y (plot)
rxs:    .res 2                  ; edge pass: first column of the run, column x
ex:     .res 2
eplo:   .res 1                  ; pixel index (low byte)
