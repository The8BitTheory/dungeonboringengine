; dbew render core (W1b): WVIEW -> frame buffer FB (docs/specs/W1-wireframe.md 5.1-5.4; normative: render(),
; zpass(), edges() in tools/js/core/wire.js, byte for byte).
;
; Input: rb_x, rb_y (base cell), rb_v (direction), rb_pose; DWG via d_* and dwg; map via map.s (map_cells, map_w,
; map_h, map_out, tile tables tpl/tph/tsm). Output: frame buffer rows rowl/rowh (FB must be zero on entry).
; Runs with I/O off (WTAB tables). Self-modifying code (the lib runs in RAM). Zero page: ZPB ($63-$72) and ZP1
; ($FC/$FD, tile record); ZP0 is not used.
;
; Steps: rclear (wl/wh/idb = 0 for NC columns), rpose (pose header, directions, map stepping), rfaces (cells ->
; faces -> zpass; constant w (dW = 0) has its own loop), redges (edge pass: runs of columns with the same id, top
; and bottom are drawn as horizontal byte spans, the pair actions of edges() at the run ends). Column loops run in
; segments of at most 256 columns: the table operands are patched to base = table + x_start + n - 256 and Y runs
; from 256 - n up to 0 (iny / bne). Measurements and rejected attempts: docs/specs/W1-wireframe.md, Result W1b.

        .segment LIBSEG

zc      = ZPB+0         ; corner pointer of cell (i, j) (2)
za1     = ZPB+2         ; z pass: acc bits 8-15 (acc bits 0-7 in X)
za2     = ZPB+3         ; acc bits 16-23
zpp     = ZPB+4         ; plot pointer (low byte stays 0) (2)
zn0     = ZPB+6         ; division: dividend -> quotient (3); multiply: multiplicand
zn1     = ZPB+7
zn2     = ZPB+8
zrl     = ZPB+9         ; division: remainder (2); multiply: multiplier; near table pointer
zrh     = ZPB+10
zdl     = ZPB+11        ; division: divisor (2)
zdh     = ZPB+12
zmsk    = ZPB+13        ; edge pass: pixel mask of column x
zxb     = ZPB+14        ; edge pass: byte column of x
zt      = ZPB+15        ; temp
zrec    = ZP1           ; tile record of the current cell
em0     = zn0           ; edge pass: span masks first / last byte, first byte, middle bytes + 1
em1     = zn1
eb0v    = zn2
en      = zrl
cid     = zc            ; edge pass: id, top, bottom of column x and of x + 1
ct      = zc+1
cb      = za1
nid     = za2
nt      = zrh
nb      = zdl

; SITE site, tab: operand of the abs,x/abs,y instruction at site = tab + (sgh:sgl)
.macro  SITE site, tab
        clc
        lda     #<(tab)
        adc     sgl
        sta     site+1
        lda     #>(tab)
        adc     sgh
        sta     site+2
.endmacro

; SEGN: segment of n = min(cnt, 256) columns from sx: sgh:sgl = sx + n - 256, Y = 256 - n, sn = n (0 = 256)
.macro  SEGN
        lda     cnt+1
        bne     :+
        lda     cnt
        sta     sn
        clc
        adc     sx
        sta     sgl
        lda     sx+1
        adc     #$FF            ; + carry - 1
        sta     sgh
        sec
        lda     #0
        sbc     cnt
        tay
        jmp     :++
:       lda     #0
        sta     sn
        lda     sx
        sta     sgl
        lda     sx+1
        sta     sgh
        ldy     #0
:
.endmacro

; SEGADV: sx += n, cnt -= n
.macro  SEGADV
        lda     sn
        beq     :++
        clc
        adc     sx
        sta     sx
        bcc     :+
        inc     sx+1
:       sec
        lda     cnt
        sbc     sn
        sta     cnt
        bcs     :++
        dec     cnt+1
        bcc     :++
:       inc     sx+1
        dec     cnt+1
:
.endmacro

wv_render:
        jsr     rclear
        jsr     rpose
.ifndef SIM_NOFACES             ; SIM_NOFACES / SIM_NOEDGES: phase measurement builds of wire/test/sim_view.js
        jsr     rfaces
.endif
.ifdef SIM_NOEDGES
        rts
.else
        jmp     redges
.endif

; ---------------------------------------------------------------- 5.1 clear W buffer and id buffer
rclear: lda     #0
        sta     sx
        sta     sx+1
        lda     d_nc
        sta     cnt
        lda     d_nc+1
        sta     cnt+1
rclear_seg:   lda     cnt
        ora     cnt+1
        jeq     rclear_e
        SEGN
        SITE    rc1, wl
        SITE    rc2, wh
        SITE    rc3, idb
        lda     #0
rclear_l:
rc1 = *
        sta     $FFFF,y
rc2 = *
        sta     $FFFF,y
rc3 = *
        sta     $FFFF,y
        iny
        bne     rclear_l
        SEGADV
        jmp     rclear_seg
rclear_e:     rts

; ---------------------------------------------------------------- pose header, directions, map stepping
rpose:  lda     rb_pose         ; pose block = dwg + directory[pose]
        asl
        tay
        lda     d_pdir
        sta     zc
        lda     d_pdir+1
        sta     zc+1
        clc
        lda     (zc),y
        adc     dwg
        sta     zrec
        iny
        lda     (zc),y
        adc     dwg+1
        sta     zrec+1
        ldy     #15
rpose_c:     lda     (zrec),y
        sta     ph,y
        dey
        bpl     rpose_c
        clc                     ; corners, near table
        lda     zrec
        adc     ph+10
        sta     zcr
        lda     zrec+1
        adc     ph+11
        sta     zcr+1
        clc
        lda     zrec
        adc     ph+12
        sta     nrt
        lda     zrec+1
        adc     ph+13
        sta     nrt+1
        lda     ph+9            ; corner offsets: (i+1, j) 4, (i, j+1) 4 na, (i+1, j+1) 4 na + 4
        asl
        asl
        sta     o01
        clc
        adc     #4
        sta     o11
        lda     ph+4            ; cull bounds, biased by $80 for unsigned compares
        eor     #$80
        sta     jnb
        lda     ph+5
        eor     #$80
        sta     jfb
        lda     ph+6
        eor     #$80
        sta     ilb
        lda     ph+7
        eor     #$80
        sta     irb
        lda     rb_v            ; wall index: near (v+2)&3, far v, left (v+3)&3, right (v+1)&3
        and     #3
        sta     wsf
        tax
        clc
        adc     #1
        and     #3
        sta     wsr
        tay
        clc
        adc     #1
        and     #3
        sta     wsn
        clc
        adc     #1
        and     #3
        sta     wsl
        lda     dxt,x           ; forward (fx, fy) = direction v, right (rx, ry) = direction v + 1
        sta     fx
        lda     dyt,x
        sta     fy
        lda     dxt,y
        sta     rx
        lda     dyt,y
        sta     ry
        lda     fx              ; 16-bit map steps
        jsr     sext
        sta     dxj
        stx     dxj+1
        lda     fy
        jsr     sext
        sta     dyj
        stx     dyj+1
        lda     rx
        jsr     sext
        sta     dxi
        stx     dxi+1
        lda     ry
        jsr     sext
        sta     dyi
        stx     dyi+1
        lda     ry              ; cell pointer steps: dpi = ry W + rx, dpj = fy W + fx
        jsr     dirw
        clc
        adc     dxi
        sta     dpi
        txa
        adc     dxi+1
        sta     dpi+1
        lda     fy
        jsr     dirw
        clc
        adc     dxj
        sta     dpj
        txa
        adc     dxj+1
        sta     dpj+1
        lda     rb_x            ; xr = rb_x + amin rx + bmin fx, yr likewise
        sta     xr
        lda     rb_y
        sta     yr
        lda     #0
        sta     xr+1
        sta     yr+1
        lda     ph+0
        ldx     rx
        ldy     #0
        jsr     smuladd
        lda     ph+2
        ldx     fx
        ldy     #0
        jsr     smuladd
        lda     ph+0
        ldx     ry
        ldy     #yr-xr
        jsr     smuladd
        lda     ph+2
        ldx     fy
        ldy     #yr-xr
        jsr     smuladd
        lda     yr              ; pr = map_cells + yr W + xr (mod 65536)
        sta     zn0
        lda     yr+1
        sta     zn1
        lda     map_w
        sta     zt
        lda     map_cells
        sta     pr
        lda     map_cells+1
        sta     pr+1
        ldx     #8
rpose_m:     lsr     zt
        bcc     rpose_mn
        clc
        lda     pr
        adc     zn0
        sta     pr
        lda     pr+1
        adc     zn1
        sta     pr+1
rpose_mn:    asl     zn0
        rol     zn1
        dex
        bne     rpose_m
        clc
        lda     pr
        adc     xr
        sta     pr
        lda     pr+1
        adc     xr+1
        sta     pr+1
        rts

; A = signed byte -> A = low, X = high
sext:   ldx     #0
        cmp     #$80
        bcc     :+
        dex
:       rts

; A = 0 / 1 / $FF -> A/X = A * map_w (16 bit)
dirw:   cmp     #0
        beq     dirw_z
        cmp     #1
        beq     dirw_p
        sec
        lda     #0
        sbc     map_w
        ldx     #$FF
        rts
dirw_p:     lda     map_w
        ldx     #0
        rts
dirw_z:     tax
        rts

; (xr + Y) += A (signed) * X (0 / 1 / $FF), 16 bit
smuladd:
        cpx     #0
        beq     smuladd_e
        cpx     #1
        beq     smuladd_p
        eor     #$FF
        clc
        adc     #1
smuladd_p:     jsr     sext
        stx     zt
        clc
        adc     xr,y
        sta     xr,y
        lda     zt
        adc     xr+1,y
        sta     xr+1,y
smuladd_e:     rts

dxt:    .byte   0, 1, 0, $FF    ; N E S W
dyt:    .byte   $FF, 0, 1, 0

; ---------------------------------------------------------------- 5.2 faces
rfaces: sec                     ; ni = amax - amin, nj = bmax - bmin (both > 0)
        lda     ph+1
        sbc     ph+0
        jeq     rfaces_e
        jmi     rfaces_e
        sta     ni
        sec
        lda     ph+3
        sbc     ph+2
        jeq     rfaces_e
        jmi     rfaces_e
        sta     cj
        lda     ph+2
        eor     #$80
        sta     jb
rfaces_row:   lda     #0              ; near faces visible if j >= jn, far faces if j <= jf
        ldx     jb
        cpx     jnb
        rol
        sta     nok
        lda     jfb
        cmp     jb
        lda     #0
        rol
        sta     fok
        lda     xr
        sta     xc
        lda     xr+1
        sta     xc+1
        lda     yr
        sta     yc
        lda     yr+1
        sta     yc+1
        lda     pr
        sta     celld+1
        lda     pr+1
        sta     celld+2
        lda     zcr
        sta     zc
        lda     zcr+1
        sta     zc+1
        lda     ph+0
        eor     #$80
        sta     ib
        lda     ni
        sta     ci
rfaces_cell:  lda     xc+1            ; inside the map: tile layer, otherwise the outer tile
        bne     rfaces_out
        lda     xc
        cmp     map_w
        bcs     rfaces_out
        lda     yc+1
        bne     rfaces_out
        lda     yc
        cmp     map_h
        bcs     rfaces_out
celld = *
        lda     $FFFF
        jmp     rfaces_got
rfaces_out:   lda     map_out
rfaces_got:   tax
        lda     tsm,x           ; OCCLUDING ($04) and one wall <> 0 ($80)
        and     #$84
        cmp     #$84
        bne     rfaces_next
        jsr     cellfaces
rfaces_next:  clc
        lda     xc
        adc     dxi
        sta     xc
        lda     xc+1
        adc     dxi+1
        sta     xc+1
        clc
        lda     yc
        adc     dyi
        sta     yc
        lda     yc+1
        adc     dyi+1
        sta     yc+1
        clc
        lda     celld+1
        adc     dpi
        sta     celld+1
        lda     celld+2
        adc     dpi+1
        sta     celld+2
        clc
        lda     zc
        adc     #4
        sta     zc
        bcc     :+
        inc     zc+1
:       inc     ib
        dec     ci
        jne     rfaces_cell
        clc                     ; next row
        lda     xr
        adc     dxj
        sta     xr
        lda     xr+1
        adc     dxj+1
        sta     xr+1
        clc
        lda     yr
        adc     dyj
        sta     yr
        lda     yr+1
        adc     dyj+1
        sta     yr+1
        clc
        lda     pr
        adc     dpj
        sta     pr
        lda     pr+1
        adc     dpj+1
        sta     pr+1
        clc
        lda     zcr
        adc     o01
        sta     zcr
        bcc     :+
        inc     zcr+1
:       inc     jb
        dec     cj
        jne     rfaces_row
rfaces_e:     rts

; X = tile: the sides of cell (i, j) in the order near, far, left, right
cellfaces:
        lda     tpl,x
        sta     zrec
        lda     tph,x
        sta     zrec+1
        lda     nok             ; near: corners (i, j), (i+1, j); id $40 | j
        beq     cellfaces_f
        ldy     wsn
        lda     (zrec),y
        beq     cellfaces_f
        lda     jb
        and     #$3F
        ora     #$40
        sta     fid
        lda     #0
        sta     fside
        ldx     #4
        jsr     face
cellfaces_f:     lda     fok             ; far: (i+1, j+1), (i, j+1); id $40 | (j+1)
        beq     cellfaces_l
        ldy     wsf
        lda     (zrec),y
        beq     cellfaces_l
        ldx     jb
        inx
        txa
        and     #$3F
        ora     #$40
        sta     fid
        lda     #1
        sta     fside
        lda     o11
        ldx     o01
        jsr     face
cellfaces_l:     lda     ib              ; left if i >= il: (i, j+1), (i, j); id $80 | i
        cmp     ilb
        bcc     cellfaces_r
        ldy     wsl
        lda     (zrec),y
        beq     cellfaces_r
        lda     ib
        and     #$3F
        ora     #$80
        sta     fid
        lda     #2
        sta     fside
        lda     o01
        ldx     #0
        jsr     face
cellfaces_r:     lda     irb             ; right if i <= ir: (i+1, j), (i+1, j+1); id $80 | (i+1)
        cmp     ib
        bcc     cellfaces_e
        ldy     wsr
        lda     (zrec),y
        beq     cellfaces_e
        ldx     ib
        inx
        txa
        and     #$3F
        ora     #$80
        sta     fid
        lda     #3
        sta     fside
        lda     #4
        ldx     o11
        jmp     face
cellfaces_e:     rts

; A = corner offset of e0, X = of e1 (relative to zc); fside, fid set
face:
        tay
        stx     zt
        lda     (zc),y
        sta     e0
        iny
        lda     (zc),y
        sta     e0+1
        iny
        lda     (zc),y
        sta     e0+2
        iny
        lda     (zc),y
        sta     e0+3
        ldy     zt
        lda     (zc),y
        sta     e1
        iny
        lda     (zc),y
        sta     e1+1
        iny
        lda     (zc),y
        sta     e1+2
        iny
        lda     (zc),y
        sta     e1+3
        lda     e0+2            ; W = 0: behind the near plane
        ora     e0+3
        bne     face_a
        lda     e1+2
        ora     e1+3
        beq     face_skip
        bne     face_near
face_a:     lda     e1+2
        ora     e1+3
        bne     face_ord
face_near:  jsr     nearfind
        bcs     face_skip
face_ord:   sec                     ; sx0 > sx1 (signed): swap
        lda     e1
        sbc     e0
        lda     e1+1
        sbc     e0+1
        bvc     :+
        eor     #$80
:       bpl     face_ns
        ldx     #3
face_sw:    lda     e0,x
        ldy     e1,x
        sta     e1,x
        tya
        sta     e0,x
        dex
        bpl     face_sw
face_ns:    lda     e0              ; sx0 = sx1
        cmp     e1
        bne     :+
        lda     e0+1
        cmp     e1+1
        beq     face_skip
:       lda     e1+1            ; sx1 <= 0
        bmi     face_skip
        bne     :+
        lda     e1
        beq     face_skip
:       lda     e0+1            ; sx0 >= NC
        bmi     face_in
        lda     e0
        cmp     d_nc
        lda     e0+1
        sbc     d_nc+1
        bcs     face_skip
face_in:    jmp     zpass
face_skip:  rts

; near table entry (i, j, fside) -> e0, e1 (C = 0); none: C = 1
nearfind:
        ldx     ph+8
        beq     nearfind_no
        lda     nrt
        sta     zrl
        lda     nrt+1
        sta     zrh
        lda     ib
        eor     #$80
        sta     zdl
        lda     jb
        eor     #$80
        sta     zdh
nearfind_l:     ldy     #0
        lda     (zrl),y
        cmp     zdl
        bne     nearfind_n
        iny
        lda     (zrl),y
        cmp     zdh
        bne     nearfind_n
        iny
        lda     (zrl),y
        cmp     fside
        beq     nearfind_f
nearfind_n:     clc
        lda     zrl
        adc     #12
        sta     zrl
        bcc     :+
        inc     zrh
:       dex
        bne     nearfind_l
nearfind_no:    sec
        rts
nearfind_f:     ldx     #0
        ldy     #4
nearfind_c:     lda     (zrl),y
        sta     e0,x
        iny
        inx
        cpx     #8
        bne     nearfind_c
        clc
        rts

; ---------------------------------------------------------------- 5.3 depth pass of face e0 -> e1 (sx0 < sx1)
zpass:
.ifdef SIM_NOZ
        rts
.endif
        lda     fid
        sta     zid+1
        sec                     ; divisor dx = sx1 - sx0
        lda     e1
        sbc     e0
        sta     zdl
        lda     e1+1
        sbc     e0+1
        sta     zdh
        lda     #0              ; |W1 - W0| * 256 in zn2:zn1:zn0, sign in zsg
        sta     zn0
        sta     zsg
        sta     zflat
        sec
        lda     e1+2
        sbc     e0+2
        sta     zn1
        lda     e1+3
        sbc     e0+3
        sta     zn2
        bcs     zpass_pos
        lda     #0
        sec
        sbc     zn1
        sta     zn1
        lda     #0
        sbc     zn2
        sta     zn2
        inc     zsg
        bne     zpass_div
zpass_pos:   ora     zn1
        bne     zpass_div
        sta     zd0+1           ; dW = 0: constant w (loop zf)
        sta     zd1+1
        sta     zd2+1
        lda     #1
        sta     zflat
        lda     e0+1            ; x0 = max(sx0, 0), w = W0
        bpl     :+
        lda     #0
        sta     sx
        sta     sx+1
        beq     :++
:       sta     sx+1
        lda     e0
        sta     sx
:       lda     e0+2
        sta     za1
        sta     zfc2+1
        sta     zfv1+1
        lda     e0+3
        sta     za2
        sta     zfc1+1
        sta     zfv2+1
        lda     fid
        sta     zid2+1
.ifdef SIM_NOZL
        rts
.endif
        jmp     zpass_x1
zpass_div:   jsr     div24
        lda     zsg
        beq     zpass_st
        sec                     ; dW = -q (24 bit)
        lda     #0
        sbc     zn0
        sta     zn0
        lda     #0
        sbc     zn1
        sta     zn1
        lda     #0
        sbc     zn2
        sta     zn2
zpass_st:    lda     zn0
        sta     zd0+1
        lda     zn1
        sta     zd1+1
        lda     zn2
        sta     zd2+1
zpass_x0:    lda     e0+1            ; x0 = max(sx0, 0); acc = W0 * 256 + (x0 - sx0) * dW
        bmi     zpass_clip
        lda     e0
        sta     sx
        lda     e0+1
        sta     sx+1
        lda     e0+2
        sta     za1
        lda     e0+3
        sta     za2
        lda     #0
        sta     acc0
        beq     zpass_x1
zpass_clip:  sec
        lda     #0
        sta     sx
        sta     sx+1
        sbc     e0
        sta     zrl
        lda     #0
        sbc     e0+1
        sta     zrh
        jsr     mul24
        clc
        lda     acc0+1
        adc     e0+2
        sta     za1
        lda     acc0+2
        adc     e0+3
        sta     za2
zpass_x1:    lda     e1              ; x1 = min(sx1, NC); cnt = x1 - x0
        cmp     d_nc
        lda     e1+1
        sbc     d_nc+1
        bcc     :+
        lda     d_nc
        sta     e1
        lda     d_nc+1
        sta     e1+1
:       sec
        lda     e1
        sbc     sx
        sta     cnt
        lda     e1+1
        sbc     sx+1
        sta     cnt+1
        ldx     acc0
.ifdef SIM_NOZL
        rts
.endif
zpass_seg:   SEGN
        lda     zflat
        jne     zpass_flat
        SITE    zh1, wh
        SITE    zh2, wh
        SITE    zl1, wl
        SITE    zl2, wl
        SITE    zi1, idb
        lda     za2             ; w = acc >> 8 > wbuf[x]? (A = acc bits 16-23 at the loop head)
zpass_zl:
zh1 = *
        cmp     $FFFF,y
        bcc     zpass_zn
        bne     zpass_zt
        lda     za1
zl1 = *
        cmp     $FFFF,y
        bcc     zpass_zn
        beq     zpass_zn
zpass_zt:    lda     za1
zl2 = *
        sta     $FFFF,y
        lda     za2
zh2 = *
        sta     $FFFF,y
zid = *
        lda     #0
zi1 = *
        sta     $FFFF,y
zpass_zn:    txa                     ; acc += dW
        clc
zd0 = *
        adc     #0
        tax
        lda     za1
zd1 = *
        adc     #0
        sta     za1
        lda     za2
zd2 = *
        adc     #0
        sta     za2
        iny
        bne     zpass_zl
        SEGADV
        lda     cnt
        ora     cnt+1
        beq     zpass_e
        jmp     zpass_seg
zpass_e:     rts
zpass_flat:  SITE    zfh1, wh        ; constant w: wbuf[x] < w?
        SITE    zfl1, wl
        SITE    zfl2, wl
        SITE    zfh2, wh
        SITE    zfi1, idb
zpass_fl:
zfh1 = *
        lda     $FFFF,y
zfc1 = *
        cmp     #0
        bcc     zpass_ft
        bne     zpass_fn
zfl1 = *
        lda     $FFFF,y
zfc2 = *
        cmp     #0
        bcs     zpass_fn
zpass_ft:
zfv1 = *
        lda     #0
zfl2 = *
        sta     $FFFF,y
zfv2 = *
        lda     #0
zfh2 = *
        sta     $FFFF,y
zid2 = *
        lda     #0
zfi1 = *
        sta     $FFFF,y
zpass_fn:    iny
        bne     zpass_fl
        SEGADV
        lda     cnt
        ora     cnt+1
        jeq     zpass_e
        jmp     zpass_seg

; zn2:zn1:zn0 (zn0 = 0, zn2:zn1 > 0) / zdh:zdl (> 0) -> quotient zn2:zn1:zn0 (24 bit, unsigned)
div24:  lda     #0
        sta     zrh
        lda     zn1             ; zn2:zn1 < D: the first 16 steps subtract nothing
        cmp     zdl
        lda     zn2
        sbc     zdh
        bcs     div24_16
        lda     zn1
        sta     zrl
        lda     zn2
        sta     zrh
        lda     #0
        sta     zn1
        sta     zn2
        ldx     #8
        bne     div24_l
div24_16:    lda     zdh             ; zn2 < D: the first 8 steps subtract nothing
        bne     div24_s16
        lda     zn2
        cmp     zdl
        bcs     div24_24
        lda     #0              ; D < 256: 16 steps, remainder in C:A (< 2 D), quotient zn1:zn0
        sta     zn0
        lda     zn2
        ldx     #16
div24_b:     asl     zn0
        rol     zn1
        rol
        bcs     div24_bs
        cmp     zdl
        bcc     div24_bn
div24_bs:    sbc     zdl
        inc     zn0
div24_bn:    dex
        bne     div24_b
        stx     zn2
        rts
div24_s16:   lda     zn2
        sta     zrl
        lda     zn1
        sta     zn2
        lda     #0
        sta     zn1
        ldx     #16
        bne     div24_l
div24_24:    lda     #0
        sta     zrl
        ldx     #24
div24_l:     asl     zn0
        rol     zn1
        rol     zn2
        rol     zrl
        rol     zrh
        bcs     div24_f
        lda     zrl
        cmp     zdl
        lda     zrh
        sbc     zdh
        bcc     div24_n
        sta     zrh
        lda     zrl
        sbc     zdl
        sta     zrl
        inc     zn0
div24_n:     dex
        bne     div24_l
        rts
div24_f:     lda     zrl             ; remainder >= 65536 > D (C = 1)
        sbc     zdl
        sta     zrl
        lda     zrh
        sbc     zdh
        sta     zrh
        inc     zn0
        dex
        bne     div24_l
        rts

; acc0 (3 bytes) = zrh:zrl (> 0) * dW (operands of zd0 ... zd2), low 24 bits
mul24:  lda     #0
        sta     acc0
        sta     acc0+1
        sta     acc0+2
        lda     zd0+1
        sta     zn0
        lda     zd1+1
        sta     zn1
        lda     zd2+1
        sta     zn2
mul24_l:     lsr     zrh
        ror     zrl
        bcc     mul24_n
        clc
        lda     acc0
        adc     zn0
        sta     acc0
        lda     acc0+1
        adc     zn1
        sta     acc0+1
        lda     acc0+2
        adc     zn2
        sta     acc0+2
mul24_n:     lda     zrl
        ora     zrh
        beq     mul24_e
        asl     zn0
        rol     zn1
        rol     zn2
        jmp     mul24_l
mul24_e:     rts

; ---------------------------------------------------------------- 5.4 edge pass
; Runs of columns with the same (id, top, bottom) are scanned first and then drawn as horizontal byte spans (top
; and bottom row); at the end of a run the pair action of edges() (rows between the tops/bottoms of the same
; plane, or the vertical edge between different planes) is done for the pair (x, x+1).
redges: lda     d_yt            ; edge tables YT/YB: classes 0-255 and 256-511
        sta     et0+1
        sta     et1+1
        sta     et0b+1
        sta     et1b+1
        lda     d_yt+1
        sta     et0+2
        sta     et0b+2
        clc
        adc     #1
        sta     et1+2
        sta     et1b+2
        lda     d_yb
        sta     eb0+1
        sta     eb1+1
        sta     eb0b+1
        sta     eb1b+1
        lda     d_yb+1
        sta     eb0+2
        sta     eb0b+2
        clc
        adc     #1
        sta     eb1+2
        sta     eb1b+2
        lda     d_vw
        sta     evw+1
        lda     #0
        sta     zpp
        sta     rxs
        sta     rxs+1
        lda     #<pmh           ; pixel masks: hires $80 >> k, double $C0 >> k
        ldx     #>pmh
        ldy     d_mode
        beq     :+
        lda     #<pmd
        ldx     #>pmd
:       sta     epm+1
        stx     epm+2
        lda     idb             ; column 0 starts the first run
        sta     cid
        beq     :+
        lda     wl
        asl
        lda     wh
        rol
        tax
        jsr     eclass
        sta     ct
        sty     cb
:       lda     #0              ; pairs x = 0 ... NC - 2
        sta     sx
        sta     sx+1
        sec
        lda     d_nc
        sbc     #1
        sta     cnt
        lda     d_nc+1
        sbc     #0
        sta     cnt+1
redges_seg:
        lda     cnt
        ora     cnt+1
        jeq     redges_last
        SEGN
        SITE    en1, idb+1
        SITE    ewl1, wl+1
        SITE    ewh1, wh+1
        SITE    ewl1b, wl+1
        SITE    ewh1b, wh+1
        SITE    ewl0, wl
        SITE    ewh0, wh
        SITE    ewl1c, wl+1
        SITE    ewh1c, wh+1
        jsr     escan
        SEGADV
        jmp     redges_seg
redges_last:                    ; last run ends at column NC - 1
        sec
        lda     d_nc
        sbc     #1
        sta     ex
        lda     d_nc+1
        sbc     #0
        sta     ex+1
        jmp     erun

; X = class, C = bit 8 -> A = YT, Y = YB
eclass: bcs     eclass_h
et0 = *
        lda     $FFFF,x
eb0 = *
        ldy     $FFFF,x
        rts
eclass_h:
et1 = *
        lda     $FFFF,x
eb1 = *
        ldy     $FFFF,x
        rts

; scan the pairs (x, x+1) of one segment (Y = 256 - n ... 255; x = sgh:sgl + Y)
escan:
en1 = *
        lda     $FFFF,y         ; id of x + 1
        cmp     cid
        bne     escan_dj
        tax
        beq     escan_n         ; both 0: run of empty columns
ewl1 = *
        lda     $FFFF,y         ; class (w >> 7) of x + 1
        asl
ewh1 = *
        lda     $FFFF,y
        rol
        tax
        bcs     escan_h
et0b = *
        lda     $FFFF,x
        cmp     ct
        bne     escan_same
eb0b = *
        lda     $FFFF,x
        cmp     cb
        bne     escan_same
escan_n:
        iny
        bne     escan
        rts
escan_dj:
        jmp     escan_diff
escan_h:
et1b = *
        lda     $FFFF,x
        cmp     ct
        bne     escan_same
eb1b = *
        lda     $FFFF,x
        cmp     cb
        beq     escan_n
escan_same:                     ; same plane, other top or bottom: end of the run, rows between in column x
        lda     cid
        sta     nid
        jsr     erunx
        jsr     enext
        jsr     ecolx
        ldx     ct              ; tops (255 -> -1; biased by +1)
        inx
        stx     zt
        ldx     nt
        inx
        txa
        cmp     zt
        bcs     :+
        ldx     zt
        sta     zt
        txa
:       sec                     ; A = hi', zt = lo'
        sbc     zt
        cmp     #2
        bcc     :+
        sbc     #1
        tax
        lda     zt
        jsr     vrun
:       lda     cb              ; bottoms (255 -> VH)
        cmp     #255
        bne     :+
        lda     d_vh
:       sta     zt
        lda     nb
        cmp     #255
        bne     :+
        lda     d_vh
:       cmp     zt
        bcs     :+
        ldx     zt
        sta     zt
        txa
:       sec
        sbc     zt
        cmp     #2
        bcc     escan_new
        sbc     #1
        tax
        lda     zt
        clc
        adc     #1
        jsr     vrun
        jmp     escan_new
escan_diff:                     ; other plane: end of the run, vertical edge in the column with the larger w
        sta     nid
        jsr     erunx
        lda     nid
        beq     :+
        jsr     enext
:       lda     cid
        beq     escan_xe1
        lda     nid
        beq     escan_xe0
ewl0 = *
        lda     $FFFF,y
ewl1b = *
        cmp     $FFFF,y
ewh0 = *
        lda     $FFFF,y
ewh1b = *
        sbc     $FFFF,y
        bcc     escan_xe1
escan_xe0:
        jsr     ecolx
        lda     ct
        ldx     cb
        jsr     vedge
        jmp     escan_new
escan_xe1:
        jsr     ecolx1
        lda     nt
        ldx     nb
        jsr     vedge
escan_new:                      ; the next run starts at x + 1
        lda     nid
        sta     cid
        lda     nt
        sta     ct
        lda     nb
        sta     cb
        sec
        lda     ex
        adc     #0
        sta     rxs
        lda     ex+1
        adc     #0
        sta     rxs+1
        jmp     escan_n

; nt, nb = top and bottom of column x + 1 (nid <> 0); keeps Y
enext:
ewl1c = *
        lda     $FFFF,y
        asl
ewh1c = *
        lda     $FFFF,y
        rol
        tax
        sty     zys
        jsr     eclass
        sta     nt
        sty     nb
        ldy     zys
        rts

; ex = x = sgh:sgl + Y; then the run rxs ... ex (keeps Y)
erunx:  clc
        tya
        adc     sgl
        sta     ex
        lda     sgh
        adc     #0
        sta     ex+1
; run rxs ... ex of plane cid: top and bottom rows as horizontal spans
erun:   lda     cid
        bne     :+
        rts
:
        sty     zys
        lda     rxs             ; pixels px0 = rxs, px1 = ex (double: 2 rxs, 2 ex + 1)
        sta     zt
        lda     rxs+1
        ldx     d_mode
        beq     :+
        asl     zt
        rol
:       lsr                     ; b0 = px0 >> 3, m0 = $FF >> (px0 & 7)
        ror     zt
        lsr
        ror     zt
        lsr
        ror     zt
        lda     zt
        sta     eb0v
        lda     rxs
        cpx     #0
        beq     :+
        asl
:       and     #7
        tax
        lda     rmask,x
        sta     em0
        lda     ex
        sta     zt
        lda     ex+1
        ldx     d_mode
        beq     :+
        sec
        rol     zt
        rol
:       lsr
        ror     zt
        lsr
        ror     zt
        lsr
        ror     zt
        lda     ex              ; m1 = lmask[px1 & 7]
        cpx     #0
        beq     :+
        sec
        rol
:       and     #7
        tax
        lda     lmask,x
        sta     em1
        sec                     ; middle bytes b1 - b0 - 1 (b0 = b1: m0 & m1, en = $FF)
        lda     zt
        sbc     eb0v
        bne     :+
        lda     em0
        and     em1
        sta     em0
        lda     #0
:       sta     en
        ldx     ct
        cpx     #255
        beq     :+
        jsr     hspan
:       ldx     cb
        cpx     #255
        beq     :+
        jsr     hspan
:       ldy     zys
erun_e: rts

; X = row: horizontal span eb0v (mask em0), en - 1 bytes $FF, then mask em1 (en = 0: only em0)
hspan:  lda     rowh,x
        sta     zpp+1
        lda     rowl,x
        clc
        adc     eb0v
        tay
        bcc     :+
        inc     zpp+1
:       lda     (zpp),y
        ora     em0
        sta     (zpp),y
        ldx     en
        beq     hspan_e
        dex
        beq     hspan_l
        lda     #$FF
hspan_m:
        iny
        bne     :+
        inc     zpp+1
:       sta     (zpp),y
        dex
        bne     hspan_m
hspan_l:
        iny
        bne     :+
        inc     zpp+1
:       lda     (zpp),y
        ora     em1
        sta     (zpp),y
hspan_e:
        rts

; zxb/zmsk of column ex (ecolx) or ex + 1 (ecolx1)
ecolx1: clc
        lda     ex
        adc     #1
        sta     zt
        lda     ex+1
        adc     #0
        jmp     ecol
ecolx:  lda     ex
        sta     zt
        lda     ex+1
ecol:   ldx     d_mode          ; zt/A = column -> pixel (double: 2 x)
        beq     :+
        asl     zt
        rol
:       ldx     zt
        stx     eplo
        lsr
        ror     zt
        lsr
        ror     zt
        lsr
        ror     zt
        lda     zt
        sta     zxb
        lda     eplo
        and     #7
        tax
epm = *
        lda     $FFFF,x
        sta     zmsk
        rts

pmh:    .byte   $80, $40, $20, $10, $08, $04, $02, $01
pmd:    .byte   $C0, $60, $30, $18, $0C, $06, $03, $01
rmask:  .byte   $FF, $7F, $3F, $1F, $0F, $07, $03, $01
lmask:  .byte   $80, $C0, $E0, $F0, $F8, $FC, $FE, $FF

; A = top te, X = bottom be: rows te (255: 0) ... be (255: VH - 1)
vedge:  cmp     #255
        bne     :+
        lda     #0
:       sta     zt
        txa
        cmp     #255
        bne     :+
        ldx     d_vh
        dex
        txa
:       sec
        sbc     zt
        bcc     vedge_e
        tax
        inx
        lda     zt
        jmp     vrun
vedge_e:     rts

; A = first row, X = count (>= 1): vertical run in column zxb/zmsk. Keeps Y.
vrun:   sty     zys
        tay
        lda     rowh,y
        sta     zpp+1
        lda     rowl,y
        clc
        adc     zxb
        tay
        bcc     vrun_l
        inc     zpp+1
vrun_l:     lda     (zpp),y
        ora     zmsk
        sta     (zpp),y
        tya
        clc
evw = *
        adc     #0
        tay
        bcc     :+
        inc     zpp+1
:       dex
        bne     vrun_l
        ldy     zys
        rts
