; dbew render core (W1b): WVIEW -> frame buffer FB (docs/specs/W1-wireframe.md 5.1-5.4; normative: render(),
; zpass(), edges() in tools/js/core/wire.js, byte for byte).
;
; Input: rb_x, rb_y (base cell), rb_v (direction), rb_pose; DWG via d_* and dwg; map via map.s (map_cells, map_w,
; map_h, map_out, tile tables tpl/tph/tsm). Output: frame buffer rows rowl/rowh (FB must be zero on entry) and the row
; group masks rgm_l/rgm_h (bit g = bytes 8 g ... 8 g + 7 may be nonzero; zero on entry, exact).
; Runs with I/O off (WTAB tables). Self-modifying code (the lib runs in RAM). Zero page: ZPB ($63-$72), ZP0
; ($FA/$FB, neighbour cell) and ZP1 ($FC/$FD, tile record).
;
; Steps: rclear (wl/wh/idb/bmn = 0), rpose (pose header, directions, map stepping), rfaces (rows with the in-map
; range of cells; faces without a blocked neighbour beyond them -> zpass: whole face skipped if it lies behind the
; lower bounds bmn of its 16-column blocks; constant w (dW = 0) has its own loop), redges (edge pass: runs of
; columns with the same id and depth class / top and bottom are drawn as horizontal byte spans, the pair actions of
; edges() at the run ends), rdeco (W2: outlines and pattern lines of the collected faces, only with a DWG style
; table; most of it in LOWSEG = bank 0 $1300-$1BFF, quarter-square tables $F500-$F8FF built by GEOMSET/qsinit).
; SIM_* switches: measurement builds of wire/test/sim_view.js (--phases, --defs; SIM_NODECO, SIM_NOLINE: W2). Column loops run in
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
zgm     = zn0           ; vrun: group bit, end row (em0, em1 are free then)
zlac0   = ZPB+0         ; W2 x-major line loop: faceW acc, row, remainder, count, group bit
zlac1   = ZPB+1
zlac2   = ZPB+2
zly     = ZPB+3
zlyh    = ZPB+6
zlr0    = ZPB+7
zlr1    = ZPB+8
zlr2    = ZPB+9
zlcnt   = ZPB+10
zfl     = ZPB+12
zpend   = ZPB+15            ; (= zt) pending pixels of the current byte
QP1     = ZPB+0         ; W2 arithmetic: quarter-square pointers QSLO + b / QSHI + b, factor b, partial product
QP2     = ZPB+2
qb      = ZPB+6
qt0     = ZPB+7
QSLO    = $F500         ; f(n) = n^2 / 4 (floor), n = 0 ... 511, low / high bytes (qsinit, bank 1 RAM)
QSHI    = $F700

; QPART: Y = a -> qt0 = low, A = high byte of a * qb (a * b = f(a + b) - f(|a - b|)); after qset
.macro  QPART
        jsr     qpart
.endmacro
cid     = zc            ; edge pass: id, top, bottom of column x and of x + 1
ct      = zc+1
cb      = za1
nid     = za2
nt      = zrh
nb      = zdl
ccl     = zdh           ; edge pass: class of the run (bits 0-7; bit 8 in ccl8)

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

; psites: inline list after the jsr, groups: .word table, .byte n, .word site 1 ... n; end .word 0.
; Every site operand = table + (sgh:sgl), as SITE. Keeps X and Y (cold paths: rclear, redges); uses ZP0, ZP1.
psites: stx     psx
        sty     psy
        pla
        sta     ZP0
        pla
        sta     ZP0+1
        ldy     #1
psites_g:
        lda     (ZP0),y         ; table (0: end)
        iny
        ora     (ZP0),y
        beq     psites_e
        dey
        clc
        lda     (ZP0),y
        adc     sgl
        sta     psl
        iny
        lda     (ZP0),y
        adc     sgh
        sta     psh
        iny
        lda     (ZP0),y         ; n
        tax
psites_s:
        iny
        lda     (ZP0),y
        sta     ZP1
        iny
        lda     (ZP0),y
        sta     ZP1+1
        sty     psz
        ldy     #1
        lda     psl
        sta     (ZP1),y
        iny
        lda     psh
        sta     (ZP1),y
        ldy     psz
        dex
        bne     psites_s
        iny
        jmp     psites_g
psites_e:
        tya                     ; return behind the list
        clc
        adc     ZP0
        tax
        lda     ZP0+1
        adc     #0
        pha
        txa
        pha
        ldx     psx
        ldy     psy
        rts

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
        jsr     redges
        jmp     rdeco
.endif

; ---------------------------------------------------------------- 5.1 clear W buffer and id buffer
rclear: lda     #0
        ldx     #MAXNC/16-1
:       sta     bmn,x
        dex
        bpl     :-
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
        jsr     psites
        .word   wl
        .byte   1
        .word   rc1, wh
        .byte   1
        .word   rc2, idb
        .byte   1
        .word   rc3, 0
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
        lda     fx              ; neighbour beyond the face: near -forward, far +forward, left -right, right +right
        sta     ndx+1
        jsr     neg8
        sta     ndx+0
        lda     fy
        sta     ndy+1
        jsr     neg8
        sta     ndy+0
        lda     rx
        sta     ndx+3
        jsr     neg8
        sta     ndx+2
        lda     ry
        sta     ndy+3
        jsr     neg8
        sta     ndy+2
        lda     dpj
        sta     ndpl+1
        lda     dpj+1
        sta     ndph+1
        sec
        lda     #0
        sbc     dpj
        sta     ndpl+0
        lda     #0
        sbc     dpj+1
        sta     ndph+0
        lda     dpi
        sta     ndpl+3
        lda     dpi+1
        sta     ndph+3
        sec
        lda     #0
        sbc     dpi
        sta     ndpl+2
        lda     #0
        sbc     dpi+1
        sta     ndph+2
        jmp     w2pose

neg8:   eor     #$FF
        clc
        adc     #1
        rts

; neighbour cell beyond side fside of the current cell (xc, yc, celld): Z = 0 if it is blocked (tsm bit 6:
; OCCLUDING and all four walls)
nbtest: ldx     fside
        ldy     #0
        lda     ndx,x
        bpl     :+
        dey
:       clc
        adc     xc
        sta     zdl
        tya
        adc     xc+1
        bne     nbtest_out
        lda     zdl
        cmp     map_w
        bcs     nbtest_out
        ldy     #0
        lda     ndy,x
        bpl     :+
        dey
:       clc
        adc     yc
        sta     zdl
        tya
        adc     yc+1
        bne     nbtest_out
        lda     zdl
        cmp     map_h
        bcs     nbtest_out
        clc
        lda     celld+1
        adc     ndpl,x
        sta     ZP0
        lda     celld+2
        adc     ndph,x
        sta     ZP0+1
        ldy     #0
        lda     (ZP0),y
        jmp     nbtest_t
nbtest_out:
        lda     map_out
nbtest_t:
        tax
        lda     tsm,x
        and     #$40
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
        lda     ph+0
        eor     #$80
        sta     ib0
        ldx     map_out         ; outer tile with faces?
        lda     tsm,x
        and     rmk
        cmp     rmk
        lda     #0
        rol
        sta     orel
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
        jsr     rrange          ; ka, kb: cells k = ka ... kb - 1 of the row lie inside the map
        lda     pr
        sta     celld+1
        lda     pr+1
        sta     celld+2
        lda     zcr
        sta     zc
        lda     zcr+1
        sta     zc+1
        lda     ib0
        sta     ib
        lda     ka              ; k < ka: outer tile
        beq     rfaces_in
        sta     ci
        lda     orel
        bne     :+
        jsr     cskip           ; outer tile without faces: skip the cells
        jmp     rfaces_in
:       jsr     cout
rfaces_in:
        sec                     ; ka <= k < kb: tile layer
        lda     kb
        sbc     ka
        beq     rfaces_o2
        sta     ci
rfaces_cell:
celld = *
        lda     $FFFF
        tax
        lda     tsm,x           ; OCCLUDING ($04) and one wall <> 0 ($80); with styles (W2) any wall
rmk1 = *
        and     #$84
rmk2 = *
        cmp     #$84
        bne     rfaces_next
        jsr     cellfaces
rfaces_next:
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
        bne     rfaces_cell
rfaces_o2:
        lda     orel            ; k >= kb: outer tile (only if it has faces)
        beq     rfaces_nr
        sec
        lda     ni
        sbc     kb
        beq     rfaces_nr
        sta     ci
        jsr     cout
rfaces_nr:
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

; ci cells of the outer tile (with faces); keeps the steps like the tile-layer loop
cout:   ldx     map_out
        jsr     cellfaces
        jsr     cstep
        dec     ci
        bne     cout
        rts

; skip ci cells
cskip:  jsr     cstep
        dec     ci
        bne     cskip
        rts

; next cell: cell pointer, corner pointer, i
cstep:  clc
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
        rts

; ka, kb of the row (xr, yr): the varying coordinate v = v0 + k s (s = +-1) lies in [0, L) for ka <= k < kb;
; the fixed coordinate outside the map: ka = kb = ni
rrange: lda     dxi
        ora     dxi+1
        beq     rrange_y
        lda     yr+1            ; i varies x: fixed y
        jne     rrange_no
        lda     yr
        cmp     map_h
        jcs     rrange_no
        lda     xr
        sta     zn0
        lda     xr+1
        sta     zn1
        lda     map_w
        ldx     dxi+1
        jmp     rrange_k
rrange_y:
        lda     xr+1            ; i varies y: fixed x
        bne     rrange_no
        lda     xr
        cmp     map_w
        bcs     rrange_no
        lda     yr
        sta     zn0
        lda     yr+1
        sta     zn1
        lda     map_h
        ldx     dyi+1
rrange_k:
        sta     zn2             ; L
        cpx     #0
        bne     rrange_m
        sec                     ; s = +1: ka = -v0, kb = L - v0
        lda     #0
        sbc     zn0
        tay
        lda     #0
        sbc     zn1
        tax
        tya
        jsr     clampk
        sta     ka
        sec
        lda     zn2
        sbc     zn0
        tay
        lda     #0
        sbc     zn1
        tax
        tya
        jmp     rrange_b
rrange_m:
        sec                     ; s = -1: ka = v0 - L + 1, kb = v0 + 1
        lda     zn0
        sbc     zn2
        tay
        lda     zn1
        sbc     #0
        tax
        tya
        clc
        adc     #1
        bcc     :+
        inx
:       jsr     clampk
        sta     ka
        lda     zn0
        ldx     zn1
        clc
        adc     #1
        bcc     rrange_b
        inx
rrange_b:
        jsr     clampk
        cmp     ka
        bcs     :+
        lda     ka
:       sta     kb
        rts
rrange_no:
        lda     ni
        sta     ka
        sta     kb
        rts

; A/X = signed 16-bit value -> A = value clamped to 0 ... ni
clampk: cpx     #0
        bmi     clampk_0
        bne     clampk_n
        cmp     ni
        bcc     clampk_e
clampk_n:
        lda     ni
clampk_e:
        rts
clampk_0:
        lda     #0
        rts

; xc, yc of the current cell k = ib - ib0: (xr, yr) + k (rx, ry)
setxy:  sec
        lda     ib
        sbc     ib0
        sta     zt
        lda     xr
        sta     xc
        lda     xr+1
        sta     xc+1
        lda     yr
        sta     yc
        lda     yr+1
        sta     yc+1
        ldx     #0
        lda     rx
        jsr     setxy_a
        ldx     #yc-xc
        lda     ry
setxy_a:
        beq     setxy_e
        bmi     :+
        clc
        lda     xc,x
        adc     zt
        sta     xc,x
        bcc     setxy_e
        inc     xc+1,x
        rts
:       sec
        lda     xc,x
        sbc     zt
        sta     xc,x
        bcs     setxy_e
        dec     xc+1,x
setxy_e:
        rts

; X = tile: the sides of cell (i, j) in the order near, far, left, right
cellfaces:
        stx     zrec
        lda     tsm,x           ; W2: OCCLUDING of the cell
        and     #$04
        sta     cocc
        jsr     setxy
        ldx     zrec
        lda     tpl,x
        sta     zrec
        lda     tph,x
        sta     zrec+1
        lda     nok             ; near: corners (i, j), (i+1, j); id $40 | j
        beq     cellfaces_f
        ldy     wsn
        lda     (zrec),y
        beq     cellfaces_f
        sta     fsty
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
        sta     fsty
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
        sta     fsty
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
        sta     fsty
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
        sta     fo0
        stx     zt
        jsr     nbtest          ; inner face (neighbour beyond it blocked): skip
        jne     face_skip
        ldy     fo0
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
        jeq     face_skip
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
face_in:
        lda     w2on            ; W2: collect faces with outline / pattern (before zpass clips e1)
        beq     face_z
        lda     cocc
        beq     face_d          ; non-occluding: outline, no depth pass
        lda     fsty
        jsr     haspat
        beq     face_z
face_d: jsr     dpush
        lda     cocc
        bne     face_z
        rts
face_z: jmp     zpass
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
        lda     e0+1            ; columns fx0 = max(sx0, 0), fx1 = min(sx1, NC)
        bmi     :+
        lda     e0
        sta     fx0
        lda     e0+1
        sta     fx0+1
        jmp     :++
:       lda     #0
        sta     fx0
        sta     fx0+1
:       lda     e1
        cmp     d_nc
        lda     e1+1
        sbc     d_nc+1
        bcc     :+
        lda     d_nc
        sta     fx1
        lda     d_nc+1
        sta     fx1+1
        jmp     :++
:       lda     e1
        sta     fx1
        lda     e1+1
        sta     fx1+1
:       lda     e0+3            ; whole face hidden: its largest W (high byte) lies below the lower bound
        cmp     e1+3            ; bmn of every 16-column block it touches
        bcs     :+
        lda     e1+3
:       sta     zwm
        sec
        lda     fx1
        sbc     #1
        sta     zt
        lda     fx1+1
        sbc     #0
        jsr     blk16
        sta     zbl
        lda     fx0
        sta     zt
        lda     fx0+1
        jsr     blk16
        tax
:       lda     zwm
        cmp     bmn,x
        bcs     zpass_vis
        cpx     zbl
        beq     zpass_hid
        inx
        bne     :-
zpass_hid:
        rts
zpass_vis:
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
        sta     fk
        lda     #0
        sbc     e0+1
        sta     fk+1
        lda     zd0+1           ; (x0 - sx0) * dW (low 24 bit) by quarter squares; zc is live (cell corners)
        sta     fdw
        lda     zd1+1
        sta     fdw+1
        lda     zd2+1
        sta     fdw+2
        lda     zc
        pha
        lda     zc+1
        pha
        jsr     kmul
        pla
        sta     zc+1
        pla
        sta     zc
        lda     lac
        sta     acc0
        clc
        lda     lac+1
        adc     e0+2
        sta     za1
        lda     lac+2
        adc     e0+3
        sta     za2
zpass_x1:    lda     za2             ; W high byte at x0 (block bound update)
        sta     zsa
        lda     e1              ; x1 = min(sx1, NC); cnt = x1 - x0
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
zpass_e:     lda     za2             ; lower bound min(w(x0), w(x1)) >> 8 for the blocks inside [fx0, fx1)
        cmp     zsa
        bcc     :+
        lda     zsa
:       sta     zwm
        lda     fx1
        sta     zt
        lda     fx1+1
        jsr     blk16
        sta     zbl
        clc
        lda     fx0
        adc     #15
        sta     zt
        lda     fx0+1
        adc     #0
        jsr     blk16
        tax
:       cpx     zbl
        bcs     :++
        lda     zwm
        cmp     bmn,x
        bcc     :+
        sta     bmn,x
:       inx
        bne     :--
:       rts

; zt/A = column (< 1024) -> A = column >> 4
blk16:  lsr
        ror     zt
        lsr
        ror     zt
        lsr
        ror     zt
        lsr
        ror     zt
        lda     zt
        rts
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
        sta     rb0
        lda     #$FF
        sta     rm0
        lda     #<pmh           ; column masks: hires $80 >> k; double $C0 >> k (start), by right pixel (end)
        ldx     #>pmh
        ldy     d_mode
        beq     :+
        lda     #<pmd
        ldx     #>pmd
:       sta     epms+1
        stx     epms+2
        lda     #<pmh
        ldx     #>pmh
        ldy     d_mode
        beq     :+
        lda     #<pmde
        ldx     #>pmde
:       sta     epme+1
        stx     epme+2
        lda     idb             ; column 0 starts the first run
        sta     cid
        beq     :+
        lda     wl
        asl
        lda     wh
        rol
        tax
        stx     ccl
        lda     #0
        rol
        sta     ccl8
        lsr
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
        jsr     psites
        .word   idb+1
        .byte   3
        .word   e01, e11, ez1, wl+1
        .byte   4
        .word   e02, e12, ewl1b, ewl1c, wh+1
        .byte   4
        .word   e03, e13, ewh1b, ewh1c, wl
        .byte   1
        .word   ewl0, wh
        .byte   1
        .word   ewh0, 0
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
escan:  lda     cid             ; loop by state: empty run, plane with class < 256, class >= 256
        beq     escan_z
        lda     ccl8
        bne     escan_1
escan_0:
e01 = *
        lda     $FFFF,y         ; id of x + 1
        cmp     cid
        bne     escan_dj
e02 = *
        lda     $FFFF,y         ; class (w >> 7) of x + 1 = class of the run?
        asl
e03 = *
        lda     $FFFF,y
        rol
        bcs     escan_c1
        cmp     ccl
        bne     escan_c0
        iny
        bne     escan_0
        rts
escan_1:
e11 = *
        lda     $FFFF,y
        cmp     cid
        bne     escan_dj
e12 = *
        lda     $FFFF,y
        asl
e13 = *
        lda     $FFFF,y
        rol
        bcc     escan_c0
        cmp     ccl
        bne     escan_c1
        iny
        bne     escan_1
        rts
escan_z:
ez1 = *
        lda     $FFFF,y         ; empty run: up to the next plane
        bne     escan_dj
        iny
        bne     escan_z
        rts
escan_n:
        iny
        bne     escan
        rts
escan_dj:
        jmp     escan_diff
escan_c0:                       ; other class (A; class < 256 / >= 256): same top and bottom continue the run
        tax
et0b = *
        lda     $FFFF,x
        cmp     ct
        bne     escan_same
eb0b = *
        lda     $FFFF,x
        cmp     cb
        bne     escan_same
        stx     ccl
        lda     #0
        sta     ccl8
        beq     escan_n
escan_c1:
        tax
et1b = *
        lda     $FFFF,x
        cmp     ct
        bne     escan_same
eb1b = *
        lda     $FFFF,x
        cmp     cb
        bne     escan_same
        stx     ccl
        lda     #1
        sta     ccl8
        bne     escan_n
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
        lda     ncl
        sta     ccl
        lda     ncl8
        sta     ccl8
        lda     nid
        sta     cid
        lda     nt
        sta     ct
        lda     nb
        sta     cb
        lda     nb0
        sta     rb0
        lda     nm0
        sta     rm0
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
        stx     ncl
        lda     #0
        rol
        sta     ncl8
        lsr
        sty     zys
        jsr     eclass
        sta     nt
        sty     nb
        ldy     zys
        rts

; ex = x = sgh:sgl + Y; then the end of the run at ex (keeps Y)
erunx:
        clc
        tya
        adc     sgl
        sta     ex
        lda     sgh
        adc     #0
        sta     ex+1
; end of the run at column ex: pixel px1 = ex (double 2 ex + 1) -> last byte, mask em1, column ex (ecb, ecm),
; next run start (rb0, rm0, column ex + 1: ncm); plane cid <> 0: top and bottom rows as horizontal spans from rb0/rm0
erun:
.ifdef SIM_NOERUN
        rts
.endif
        sty     zys
        lda     ex
        sta     zt
        lda     ex+1
        ldx     d_mode
        beq     :+
        sec
        rol     zt
        rol
:       ldx     zt
        stx     eplo
        lsr
        ror     zt
        lsr
        ror     zt
        lsr
        ror     zt
        lda     eplo
        and     #7
        tax
        lda     lmask,x
        sta     em1
epme = *
        lda     pmh,x
        sta     ecm
        cpx     #7
        bne     :+
        ldy     zt              ; px1 & 7 = 7: next run starts in the next byte
        iny
        sty     nb0
        lda     #$FF
        sta     nm0
        ldx     #0
        beq     :++
:       lda     zt
        sta     nb0
        inx
        lda     rmask,x
        sta     nm0
:
epms = *
        lda     pmh,x
        sta     ncm
        lda     cid
        beq     erun_e
        lda     rb0             ; span bytes rb0 ... zt
        sta     eb0v
        lda     rm0
        sta     em0
        sec
        lda     zt
        sbc     rb0
        bne     :+
        lda     em0
        and     em1
        sta     em0
        lda     #0
:       sta     en
.ifndef SIM_NOMASK               ; SIM_NOMASK: timing build without row group masks
        lda     rb0             ; group mask of the bytes rb0 ... zt: groups rb0 >> 3 ... zt >> 3
        lsr
        lsr
        lsr
        tax
        lda     zt
        lsr
        lsr
        lsr
        tay
        lda     gfrl,x
        and     gtol,y
        sta     gm_l
        lda     gfrh,x
        and     gtoh,y
        sta     gm_h
.endif
        ldx     ct
        cpx     #255
        beq     :+
        jsr     hspan
:       ldx     cb
        cpx     #255
        beq     erun_e
        jsr     hspan
erun_e: lda     zt
        sta     ecb
        ldy     zys
        rts

; X = row: horizontal span eb0v (mask em0), en - 1 bytes $FF, then mask em1 (en = 0: only em0)
hspan:
.ifndef SIM_NOMASK
        lda     rgm_l,x         ; row groups
        ora     gm_l
        sta     rgm_l,x
        lda     rgm_h,x
        ora     gm_h
        sta     rgm_h,x
.endif
        lda     rowh,x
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

; zxb/zmsk of column ex (ecolx) or ex + 1 (ecolx1), after erun
ecolx1: lda     nb0
        sta     zxb
        lda     ncm
        sta     zmsk
        rts
ecolx:  lda     ecb
        sta     zxb
        lda     ecm
        sta     zmsk
        rts

gbit:   .byte   $01, $02, $04, $08, $10, $20, $40, $80, $01, $02, $04, $08, $10, $20, $40, $80
gfrl:   .byte   $FF, $FE, $FC, $F8, $F0, $E0, $C0, $80, 0, 0, 0, 0, 0, 0, 0, 0     ; groups >= g
gfrh:   .byte   $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FE, $FC, $F8, $F0, $E0, $C0, $80
gtol:   .byte   $01, $03, $07, $0F, $1F, $3F, $7F, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF ; groups <= g
gtoh:   .byte   0, 0, 0, 0, 0, 0, 0, 0, $01, $03, $07, $0F, $1F, $3F, $7F, $FF
pmh:    .byte   $80, $40, $20, $10, $08, $04, $02, $01
pmd:    .byte   $C0, $60, $30, $18, $0C, $06, $03, $01
pmde:   .byte   $C0, $C0, $30, $30, $0C, $0C, $03, $03  ; double: column mask by its right pixel (odd index)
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
vrun:
.ifdef SIM_NOVRUN
        rts
.endif
        sty     zys
        sta     zt              ; zt = first row, zn1 = end row
        stx     zn1
        clc
        adc     zn1
        sta     zn1
.ifndef SIM_NOMASK
        lda     zxb             ; row groups: bit of byte column zxb (array rgm_l / rgm_h patched)
        lsr
        lsr
        lsr
        tax
        lda     gbit,x
        sta     zgm
        cpx     #8
        bcs     :+
        lda     #<rgm_l
        ldx     #>rgm_l
        jmp     :++
:       lda     #<rgm_h
        ldx     #>rgm_h
:       sta     vg1+1
        stx     vg1+2
        sta     vg2+1
        stx     vg2+2
.endif
        ldx     zt
        lda     rowh,x
        sta     zpp+1
        lda     rowl,x
        clc
        adc     zxb
        tay
        bcc     vrun_l
        inc     zpp+1
vrun_l: lda     (zpp),y
        ora     zmsk
        sta     (zpp),y
.ifndef SIM_NOMASK
vg1 = *
        lda     rgm_l,x
        ora     zgm
vg2 = *
        sta     rgm_l,x
.endif
        tya
        clc
evw = *
        adc     #0
        tay
        bcc     :+
        inc     zpp+1
:       inx
        cpx     zn1
        bne     vrun_l
        ldy     zys
        rts

; ================================================================ W2: outlines and patterns per wall style
; (docs/specs/W1-wireframe.md "W2"; normative: decorate, line, faceW, colOf, rowOf and the deco list in render()).
; DWG header 26-27 = style table (0: none -> W1 behaviour), 28-29 = hz256. Faces with outline / pattern are
; collected in face order (dpush, at most MAXDECO) and drawn after the edge pass (rdeco); pixels are ORed, so the
; order does not matter. All products / quotients are exact (see the value ranges in Result W2).
MAXDECO = 24

; style table, hz256, relevance mask of the cell loop (W1: OCCLUDING + wall, W2: any wall)
w2pose: lda     #0
        sta     ndeco
        sta     w2on
        lda     dwg
        sta     ZP0
        lda     dwg+1
        sta     ZP0+1
        ldy     #26
        lda     (ZP0),y
        sta     zt
        iny
        lda     (ZP0),y
        tax
        ora     zt
        beq     w2pose_no
        clc
        lda     zt
        adc     dwg
        sta     stab
        sta     ZP1
        txa
        adc     dwg+1
        sta     stab+1
        sta     ZP1+1
        ldy     #28
        lda     (ZP0),y
        sta     hzl
        iny
        lda     (ZP0),y
        sta     hzh
        ldy     #0
        lda     (ZP1),y
        sta     nsty
        ldy     #2
        lda     (ZP1),y
        sta     ctop
        iny
        lda     (ZP1),y
        sta     ctop+1
        iny
        lda     (ZP1),y
        sta     cbot
        iny
        lda     (ZP1),y
        sta     cbot+1
        lda     #1
        sta     w2on
        lda     #$80
        bne     w2pose_m
w2pose_no:
        lda     #$84
w2pose_m:
        sta     rmk
        sta     rmk1+1
        sta     rmk2+1
        rts

; A = style -> Z = 0 and ZP0 = pattern (byte 0 = number of lines) if the style has lines, else Z = 1
haspat: beq     haspat_no
        cmp     nsty
        beq     :+
        bcs     haspat_no
:       asl                     ; offset 6 + 2 (style - 1)
        clc
        adc     #4
        tay
        lda     stab
        sta     ZP0
        lda     stab+1
        sta     ZP0+1
        lda     (ZP0),y
        sta     zt
        iny
        lda     (ZP0),y
        tax
        ora     zt
        beq     haspat_no
        clc
        lda     zt
        adc     stab
        sta     ZP0
        txa
        adc     stab+1
        sta     ZP0+1
        ldy     #0
        lda     (ZP0),y
        rts
haspat_no:
        lda     #0
        rts

; append the face e0, e1, fid, cocc, fsty to the deco list
dpush:  ldx     ndeco
        cpx     #MAXDECO
        bcs     dpush_e
        lda     e0
        sta     dsx0l,x
        lda     e0+1
        sta     dsx0h,x
        lda     e0+2
        sta     dw0l,x
        lda     e0+3
        sta     dw0h,x
        lda     e1
        sta     dsx1l,x
        lda     e1+1
        sta     dsx1h,x
        lda     e1+2
        sta     dw1l,x
        lda     e1+3
        sta     dw1h,x
        lda     fid
        sta     did,x
        lda     cocc
        sta     docc,x
        lda     fsty
        sta     dsty,x
        inc     ndeco
dpush_e:
        rts

; ---------------------------------------------------------------- decorate all collected faces
; rdeco ... lstart and lrstep ... plot lie in bank 0 $1300-$1BFF (dbew.lo, LOWSEG): common RAM during every lib call
        .segment LOWSEG
rdeco:
.ifdef SIM_NODECO
        rts
.endif
        lda     w2on
        bne     :+
        rts
:       lda     #0
        sta     dk
rdeco_l:
        ldx     dk
        cpx     ndeco
        bcc     :+
        rts
:       lda     dsx0l,x
        sta     e0
        lda     dsx0h,x
        sta     e0+1
        lda     dw0l,x
        sta     e0+2
        lda     dw0h,x
        sta     e0+3
        lda     dsx1l,x
        sta     e1
        lda     dsx1h,x
        sta     e1+1
        lda     dw1l,x
        sta     e1+2
        lda     dw1h,x
        sta     e1+3
        lda     did,x
        sta     fid
        lda     docc,x
        sta     focc
        lda     dsty,x
        sta     fsty
        jsr     ddw
        lda     focc
        bne     rdeco_p
        ldx     #0              ; outline: top, bottom, left, right
        jsr     outh
        ldx     #2
        jsr     outh
        lda     e0
        sta     vx
        lda     e0+1
        sta     vx+1
        jsr     outv
        sec
        lda     e1
        sbc     #1
        sta     vx
        lda     e1+1
        sbc     #0
        sta     vx+1
        jsr     outv
rdeco_p:
        lda     fsty            ; pattern lines
        jsr     haspat
        jeq     rdeco_n
        sta     dn
        lda     ZP0
        sta     dpat
        lda     ZP0+1
        sta     dpat+1
        lda     #1
        sta     dq
        jsr     colpre
rdeco_pl:
        lda     dpat
        sta     ZP0
        lda     dpat+1
        sta     ZP0+1
        ldy     dq
        ldx     #0
:       lda     (ZP0),y         ; entry: type, then 5 bytes
        sta     pent,x
        iny
        inx
        cpx     #6
        bne     :-
        lda     pent
        bne     rdeco_h
        lda     pent+1          ; vertical: u, ca, cb
        jsr     colof
        lda     cx
        sta     vx
        lda     cx+1
        sta     vx+1
        lda     pent+2
        sta     vca
        lda     pent+3
        sta     vca+1
        lda     pent+4
        sta     vcb
        lda     pent+5
        sta     vcb+1
        jsr     vline
        jmp     rdeco_pn
rdeco_h:
        lda     pent+1          ; horizontal: u0, u1, c
        jsr     colof
        lda     cx
        sta     hxa
        lda     cx+1
        sta     hxa+1
        lda     pent+2
        jsr     colof
        lda     cx
        sta     hxb
        lda     cx+1
        sta     hxb+1
        lda     pent+3
        sta     hc
        lda     pent+4
        sta     hc+1
        jsr     hline
rdeco_pn:
        clc
        lda     dq
        adc     #6
        sta     dq
        dec     dn
        jne     rdeco_pl
rdeco_n:
        inc     dk
        jmp     rdeco_l

; outline: horizontal line X = 0 (c_top) / 2 (c_bot) from sx0 to sx1 - 1
outh:   lda     ctop,x
        sta     hc
        lda     ctop+1,x
        sta     hc+1
        lda     e0
        sta     hxa
        lda     e0+1
        sta     hxa+1
        sec
        lda     e1
        sbc     #1
        sta     hxb
        lda     e1+1
        sbc     #0
        sta     hxb+1
        jmp     hline

; outline: vertical line at vx from c_top to c_bot
outv:   lda     ctop
        sta     vca
        lda     ctop+1
        sta     vca+1
        lda     cbot
        sta     vcb
        lda     cbot+1
        sta     vcb+1
        jmp     vline

; fdw = trunc((W1 - W0) * 256 / (sx1 - sx0)) (24 bit), as in the depth pass
ddw:    sec
        lda     e1
        sbc     e0
        sta     zdl
        lda     e1+1
        sbc     e0+1
        sta     zdh
        lda     #0
        sta     zn0
        sta     zsg
        sec
        lda     e1+2
        sbc     e0+2
        sta     zn1
        lda     e1+3
        sbc     e0+3
        sta     zn2
        bcs     ddw_p
        lda     #0
        sec
        sbc     zn1
        sta     zn1
        lda     #0
        sbc     zn2
        sta     zn2
        inc     zsg
        bne     ddw_d
ddw_p:  ora     zn1
        bne     ddw_d
        sta     fdw
        sta     fdw+1
        sta     fdw+2
        rts
ddw_d:  jsr     div24
        lda     zsg
        beq     :+
        sec
        lda     #0
        sbc     zn0
        sta     zn0
        lda     #0
        sbc     zn1
        sta     zn1
        lda     #0
        sbc     zn2
        sta     zn2
:       lda     zn0
        sta     fdw
        lda     zn1
        sta     fdw+1
        lda     zn2
        sta     fdw+2
        rts

; lac (24 bit) = W0 * 256 + (ax - sx0) * fdw (exact mod 2^24; ax lies in [sx0, sx1)); w = lac+1 / lac+2
facc:   sec                     ; k = ax - sx0
        lda     ax
        sbc     e0
        sta     fk
        lda     ax+1
        sbc     e0+1
        sta     fk+1
        jsr     kmul
        clc                     ; + W0 * 256
        lda     lac+1
        adc     e0+2
        sta     lac+1
        lda     lac+2
        adc     e0+3
        sta     lac+2
        rts

; lac (24 bit) = fk (16 bit) * fdw (24 bit), low 24 bits, by quarter squares
kmul:   lda     fk              ; k0 * dW: bytes 0 ... 2
        jsr     qset
        ldy     fdw
        QPART
        sta     lac+1
        lda     qt0
        sta     lac
        ldy     fdw+1
        QPART
        sta     lac+2
        clc
        lda     qt0
        adc     lac+1
        sta     lac+1
        bcc     :+
        inc     lac+2
:       ldy     fdw+2
        QPART
        clc
        lda     qt0
        adc     lac+2
        sta     lac+2
        lda     fk+1            ; k1 * dW: bytes 1 ... 2
        beq     facc_w
        jsr     qset
        ldy     fdw
        QPART
        tax
        clc
        lda     qt0
        adc     lac+1
        sta     lac+1
        txa
        adc     lac+2
        sta     lac+2
        ldy     fdw+1
        QPART
        clc
        lda     qt0
        adc     lac+2
        sta     lac+2
facc_w: rts

; Y = a -> qt0 = low, A = high byte of a * qb
qpart:  lda     (QP1),y
        sta     qt0
        lda     (QP2),y
        pha
        tya
        sec
        sbc     qb
        bcs     :+
        eor     #$FF
        adc     #1
:       tax
        sec
        lda     qt0
        sbc     QSLO,x
        sta     qt0
        pla
        sbc     QSHI,x
        rts

; mp (32 bit; mp+4 = 0) = ma (16 bit) * mb (16 bit) by quarter squares
qmul16: lda     mb
        jsr     qset
        ldy     ma
        jsr     qpart
        sta     mp+1
        lda     qt0
        sta     mp
        ldy     ma+1
        jsr     qpart
        tax
        clc
        lda     qt0
        adc     mp+1
        sta     mp+1
        txa
        adc     #0
        sta     mp+2
        lda     #0
        sta     mp+3
        sta     mp+4
        lda     mb+1
        beq     qmul16_e
        jsr     qset
        ldy     ma
        jsr     qpart
        tax
        clc
        lda     qt0
        adc     mp+1
        sta     mp+1
        txa
        adc     mp+2
        sta     mp+2
        bcc     :+
        inc     mp+3
:       ldy     ma+1
        jsr     qpart
        tax
        clc
        lda     qt0
        adc     mp+2
        sta     mp+2
        txa
        adc     mp+3
        sta     mp+3
qmul16_e:
        rts

; A = b: quarter-square pointers for the factor b
qset:   sta     qb
        sta     QP1
        sta     QP2
        lda     #>QSLO
        sta     QP1+1
        lda     #>QSHI
        sta     QP2+1
        rts

; quarter-square tables f(2k) = k^2, f(2k + 1) = k^2 + k (called by GEOMSET)
qsinit: lda     #<QSLO
        sta     ZP0
        sta     ZP1
        lda     #>QSLO
        sta     ZP0+1
        lda     #>QSHI
        sta     ZP1+1
        lda     #0
        sta     qt0             ; k^2 (16 bit: qt0, qb)
        sta     qb
        tax                     ; k
        tay
qsinit_l:
        lda     qt0
        sta     (ZP0),y
        lda     qb
        sta     (ZP1),y
        iny
        txa
        clc
        adc     qt0
        sta     (ZP0),y
        lda     qb
        adc     #0
        sta     (ZP1),y
        iny
        bne     :+
        inc     ZP0+1
        inc     ZP1+1
:       txa                     ; k^2 += 2k + 1
        clc
        adc     qt0
        sta     qt0
        bcc     :+
        inc     qb
:       txa
        sec
        adc     qt0
        sta     qt0
        bcc     :+
        inc     qb
:       inx
        bne     qsinit_l
        rts

; rwy = (hz256 + floor(w * c / 4096)) >> 8, w = lac+1/lac+2 (unsigned), c = rc (signed); 32-bit product
rowof:  lda     rc+1            ; |c| -> mb
        bpl     :+
        sec
        lda     #0
        sbc     rc
        sta     mb
        lda     #0
        sbc     rc+1
        sta     mb+1
        jmp     :++
:       lda     rc
        sta     mb
        lda     rc+1
        sta     mb+1
:       lda     lac+1           ; p = w |c| (32 bit) by quarter squares
        sta     ma
        lda     lac+2
        sta     ma+1
        jsr     qmul16
rowof_p:
        lda     rc+1
        bpl     :++
        sec                     ; negative c: p = -p (32 bit)
        ldx     #0
        ldy     #4
:       lda     #0
        sbc     mp,x
        sta     mp,x
        inx
        dey
        bne     :-
:       ldx     #4              ; (p >> 8) >> 4, arithmetic: bytes mp+1 ... mp+3
:       lda     mp+3
        cmp     #$80
        ror     mp+3
        ror     mp+2
        ror     mp+1
        dex
        bne     :-
rowof_h:
        clc                     ; + hz256 (sign-extended)
        lda     mp+1
        adc     hzl
        sta     mp+1
        lda     mp+2
        adc     hzh
        sta     mp+2
        lda     hzh
        and     #$80
        beq     :+
        lda     #$FF
:       adc     mp+3
        sta     rwy+1
        lda     mp+2
        sta     rwy
        rts

; per face for colof: cP = (sx1 - sx0) W0 (32 bit), cB = 255 W1, cDW = W0 - W1 (24 bit signed), cw8 = dx < 256
colpre: sec
        lda     e1
        sbc     e0
        sta     ma
        lda     e1+1
        sbc     e0+1
        sta     ma+1
        sta     cw8             ; 0: dx < 256
        lda     #0
        sta     ma+2
        lda     e0+2
        sta     mb
        lda     e0+3
        sta     mb+1
        jsr     qmul16
        ldx     #3
:       lda     mp,x
        sta     cP,x
        dex
        bpl     :-
        sec                     ; 255 W1 = 256 W1 - W1
        lda     #0
        sbc     e1+2
        sta     cB
        lda     e1+2
        sbc     e1+3
        sta     cB+1
        lda     e1+3
        sbc     #0
        sta     cB+2
        sec
        lda     e0+2
        sbc     e1+2
        sta     cDW
        lda     e0+3
        sbc     e1+3
        sta     cDW+1
        lda     #0
        sbc     #0
        sta     cDW+2
        rts

; cx = min(sx0 + floor(cP u / (cB + u cDW)), sx1 - 1), A = u (spec: (sx1 - sx0) u W0 / ((255 - u) W1 + u W0))
colof:  sta     cu
        cmp     #0
        bne     :+
        lda     e0
        sta     cx
        lda     e0+1
        sta     cx+1
        rts
:       lda     cu              ; numerator cP * u (40 bit) by quarter squares
        jsr     qset
        ldy     cP
        QPART
        sta     un+1
        lda     qt0
        sta     un
        ldy     cP+1
        QPART
        sta     un+2
        clc
        lda     qt0
        adc     un+1
        sta     un+1
        bcc     :+
        inc     un+2
:       ldy     cP+2
        QPART
        sta     un+3
        clc
        lda     qt0
        adc     un+2
        sta     un+2
        bcc     :+
        inc     un+3
:       ldy     cP+3
        QPART
        sta     un+4
        clc
        lda     qt0
        adc     un+3
        sta     un+3
        bcc     :+
        inc     un+4
:       lda     cDW+2           ; |cDW| * u (same factor u)
        bpl     :+
        sec
        lda     #0
        sbc     cDW
        sta     ma
        lda     #0
        sbc     cDW+1
        sta     ma+1
        lda     #0
        sbc     cDW+2
        sta     ma+2
        jmp     :++
:       lda     cDW
        sta     ma
        lda     cDW+1
        sta     ma+1
        lda     cDW+2
        sta     ma+2
:       ldy     ma
        QPART
        sta     mp+1
        lda     qt0
        sta     mp
        ldy     ma+1
        QPART
        sta     mp+2
        clc
        lda     qt0
        adc     mp+1
        sta     mp+1
        bcc     :+
        inc     mp+2
:       ldy     ma+2
        QPART
        clc
        lda     qt0
        adc     mp+2
        sta     mp+2
        lda     cDW+2
        bmi     :+
        clc
        lda     cB
        adc     mp
        sta     ud
        lda     cB+1
        adc     mp+1
        sta     ud+1
        lda     cB+2
        adc     mp+2
        sta     ud+2
        jmp     :++
:       sec
        lda     cB
        sbc     mp
        sta     ud
        lda     cB+1
        sbc     mp+1
        sta     ud+1
        lda     cB+2
        sbc     mp+2
        sta     ud+2
:       lda     cw8
        bne     :+
        jsr     udiv8           ; dx < 256: quotient < 256
        jmp     :++
:       jsr     udiv
:       clc
        lda     e0
        adc     uq
        sta     cx
        lda     e0+1
        adc     uq+1
        sta     cx+1
        cmp     e1+1            ; cx <= sx1; cx = sx1 -> sx1 - 1
        bne     :+
        lda     cx
        cmp     e1
        bne     :+
        sec
        sbc     #1
        sta     cx
        bcs     :+
        dec     cx+1
:       rts

; uq (< 256), ur = un (32 bit) / ud (24 bit), with un < ud * 256
udiv8:  lda     un+1
        sta     ur
        lda     un+2
        sta     ur+1
        lda     un+3
        sta     ur+2
        lda     un
        sta     uq+1
        lda     #0
        sta     uq
        ldx     #8
        bne     udiv_l
; uq (16 bit), ur (24 bit) = un (40 bit) / ud (24 bit), with un < ud * 65536
udiv:   lda     un+2
        sta     ur
        lda     un+3
        sta     ur+1
        lda     un+4
        sta     ur+2
        lda     un
        sta     uq
        lda     un+1
        sta     uq+1
        ldx     #16
udiv_l: asl     uq
        rol     uq+1
        rol     ur
        rol     ur+1
        rol     ur+2
        bcs     udiv_s
        lda     ur
        cmp     ud
        lda     ur+1
        sbc     ud+1
        lda     ur+2
        sbc     ud+2
        bcc     udiv_n
udiv_s: lda     ur
        sbc     ud
        sta     ur
        lda     ur+1
        sbc     ud+1
        sta     ur+1
        lda     ur+2
        sbc     ud+2
        sta     ur+2
        inc     uq
udiv_n: dex
        bne     udiv_l
        rts

; ---------------------------------------------------------------- lines of a face
; vertical line at vx from class vca to vcb (line() with x0 = x1: one column, visibility tested once)
vline:  lda     vx
        sta     ax
        lda     vx+1
        sta     ax+1
        jsr     facc
        lda     vca
        sta     rc
        lda     vca+1
        sta     rc+1
        jsr     rowof
        lda     rwy
        sta     ly0
        lda     rwy+1
        sta     ly0+1
        lda     vcb
        sta     rc
        lda     vcb+1
        sta     rc+1
        jsr     rowof
        lda     rwy
        sta     ly1
        lda     rwy+1
        sta     ly1+1
        lda     ly0             ; one point: line()
        cmp     ly1
        bne     :+
        lda     ly0+1
        cmp     ly1+1
        bne     :+
        lda     vx
        sta     lx0
        sta     lx1
        lda     vx+1
        sta     lx0+1
        sta     lx1+1
        jsr     savlac0
        jmp     line
:       lda     ly0             ; lo = ly0, hi = ly1 (swap if ly0 > ly1)
        cmp     ly1
        lda     ly0+1
        sbc     ly1+1
        bvc     :+
        eor     #$80
:       bmi     vline_c
        ldx     #1
:       lda     ly0,x
        ldy     ly1,x
        sta     ly1,x
        tya
        sta     ly0,x
        dex
        bpl     :-
vline_c:
        lda     ly1+1           ; hi < 0 or lo >= VH: nothing
        bmi     vline_e
        lda     ly0+1
        bmi     :+
        bne     vline_e
        lda     ly0
        cmp     d_vh
        bcs     vline_e
        bcc     :++
:       lda     #0              ; lo = max(lo, 0)
        sta     ly0
        sta     ly0+1
:       lda     ly1+1           ; hi = min(hi, VH - 1)
        bne     :+
        lda     ly1
        cmp     d_vh
        bcc     :++
:       ldx     d_vh
        dex
        stx     ly1
:       lda     ax+1            ; column inside, visible
        bmi     vline_e
        lda     ax
        cmp     d_nc
        lda     ax+1
        sbc     d_nc+1
        bcs     vline_e
        jsr     vis
        bcc     vline_e
        jsr     pxcol
        sec
        lda     ly1
        sbc     ly0
        tax
        inx
        lda     ly0
.ifdef SIM_NOLINE
        rts
.endif
        jmp     vrun
vline_e:
        rts

; horizontal line from hxa to hxb at class hc
hline:  lda     hxa
        sta     ax
        sta     lx0
        lda     hxa+1
        sta     ax+1
        sta     lx0+1
        lda     hc
        sta     rc
        lda     hc+1
        sta     rc+1
        jsr     facc
        jsr     savlac0
        jsr     rowof
        lda     rwy
        sta     ly0
        lda     rwy+1
        sta     ly0+1
        lda     hxb
        sta     ax
        sta     lx1
        lda     hxb+1
        sta     ax+1
        sta     lx1+1
        jsr     facc
        ldx     #2
:       lda     lac,x
        sta     llac1,x
        dex
        bpl     :-
        jsr     rowof
        lda     rwy
        sta     ly1
        lda     rwy+1
        sta     ly1+1
        jmp     line

; llac0 = lac (faceW acc at lx0, reused at the line start)
savlac0:
        ldx     #2
:       lda     lac,x
        sta     llac0,x
        dex
        bpl     :-
        rts

; lac at the start column ax: the end point lx0 (llac0) or computed
lstart: lda     focc
        bne     lstart_e
        lda     ax
        cmp     lx0
        bne     :++
        lda     ax+1
        cmp     lx0+1
        bne     :++
        ldx     #2
:       lda     llac0,x
        sta     lac,x
        dex
        bpl     :-
lstart_e:
        rts
:       jmp     facc

        .segment LIBSEG
; line (lx0, ly0) - (lx1, ly1) as line() in wire.js: DDA along the longer axis, started at the first visible
; column / row with the exact remainder
line:
.ifdef SIM_NOLINE
        rts
.endif
        sec                     ; |dx| -> tdx, |dy| -> tdy
        lda     lx1
        sbc     lx0
        sta     tdx
        lda     lx1+1
        sbc     lx0+1
        sta     tdx+1
        bpl     :+
        jsr     neg_tdx
:       sec
        lda     ly1
        sbc     ly0
        sta     tdy
        lda     ly1+1
        sbc     ly0+1
        sta     tdy+1
        bpl     :+
        jsr     neg_tdy
:       lda     tdx
        cmp     tdy
        lda     tdx+1
        sbc     tdy+1
        jcc     ly_maj
        ; ---- x-major: x0 <= x1
        lda     lx1
        cmp     lx0
        lda     lx1+1
        sbc     lx0+1
        bvc     :+
        eor     #$80
:       bpl     :+
        jsr     lswap
:       sec                     ; n = x1 - x0, d = y1 - y0
        lda     lx1
        sbc     lx0
        sta     ln
        lda     lx1+1
        sbc     lx0+1
        sta     ln+1
        sec
        lda     ly1
        sbc     ly0
        sta     ldd
        lda     ly1+1
        sbc     ly0+1
        sta     ldd+1
        lda     lx0+1           ; xs = max(x0, 0)
        bpl     :+
        lda     #0
        sta     ax
        sta     ax+1
        beq     :++
:       lda     lx0
        sta     ax
        lda     lx0+1
        sta     ax+1
:       lda     lx1+1           ; xe = min(x1, NC - 1)
        jmi     lx_e
        lda     lx1
        cmp     d_nc
        lda     lx1+1
        sbc     d_nc+1
        bcc     :+
        sec
        lda     d_nc
        sbc     #1
        sta     lxe
        lda     d_nc+1
        sbc     #0
        sta     lxe+1
        jmp     :++
:       lda     lx1
        sta     lxe
        lda     lx1+1
        sta     lxe+1
:       lda     lxe             ; xs > xe: nothing (xs >= 0, xe >= 0 here)
        cmp     ax
        lda     lxe+1
        sbc     ax+1
        jcc     lx_e
        sec                     ; count = xe - xs + 1
        lda     lxe
        sbc     ax
        sta     lcnt
        lda     lxe+1
        sbc     ax+1
        sta     lcnt+1
        inc     lcnt
        bne     :+
        inc     lcnt+1
:       lda     ln
        ora     ln+1
        bne     :+
        lda     ly0             ; n = 0: y = y0
        sta     ay
        lda     ly0+1
        sta     ay+1
        jmp     :++
:       sec                     ; t = xs - x0
        lda     ax
        sbc     lx0
        sta     lt
        lda     ax+1
        sbc     lx0+1
        sta     lt+1
        jsr     dsetup
        clc                     ; y = y0 + q
        lda     ly0
        adc     uq
        sta     ay
        lda     ly0+1
        adc     uq+1
        sta     ay+1
:       jsr     lstart
        jsr     lxsetup
lx_l:
lxv1 = *
        lda     zlac1           ; visible? (patched: w >= wbuf[x] / occluding: idb[x] = fid); Y = column offset
lxv2 = *
        cmp     (ZP0),y
lxv3 = *
        lda     zlac2
lxv4 = *
        sbc     (ZP1),y
lxv5 = *
        bcc     lx_s
        lda     zpend           ; pixel into the pending byte (row zly, byte zxb)
        ora     zmsk
        sta     zpend
lx_s:   dec     zlcnt           ; next column
        bne     :+
        lda     zlcnt+1
        jeq     lx_q
        dec     zlcnt+1
:       lsr     zmsk
lxm2 = *
        lsr     zmsk            ; hires: nop nop
        bne     :+
        jsr     lxbyte
:       iny
        bne     :+
        inc     ZP0+1
        inc     ZP1+1
:       bit     zfl             ; bit 7: dW = 0 (constant w)
        bmi     lx_r
        clc                     ; lac += dW
        lda     zlac0
lxf0 = *
        adc     #0
        sta     zlac0
        lda     zlac1
lxf1 = *
        adc     #0
        sta     zlac1
        lda     zlac2
lxf2 = *
        adc     #0
        sta     zlac2
lx_r:   bit     zfl             ; bit 6: d = 0 (no row steps)
        bvs     lx_l
        clc                     ; remainder += 2d
        lda     zlr0
lxs0 = *
        adc     #0
        sta     zlr0
        lda     zlr1
lxs1 = *
        adc     #0
        sta     zlr1
        lda     zlr2
lxs2 = *
        adc     #0
        sta     zlr2
        bit     ldd+1
        bmi     lx_n
        lda     zlr0            ; d >= 0: remainder >= 2n -> -2n, y + 1
lxd0 = *
        cmp     #0
        lda     zlr1
lxd1 = *
        sbc     #0
        lda     zlr2
lxd2 = *
        sbc     #0
        bcc     lx_l
        sta     zlr2
        lda     zlr0
        sbc     lD
        sta     zlr0
        lda     zlr1
        sbc     lD+1
        sta     zlr1
        jsr     lxflush
        inc     zly
        jne     lx_l
        inc     zlyh
        jmp     lx_l
lx_n:   lda     zlr2            ; d < 0: remainder < 0 -> +2n, y - 1
        jpl     lx_l
        clc
        lda     zlr0
        adc     lD
        sta     zlr0
        lda     zlr1
        adc     lD+1
        sta     zlr1
        lda     zlr2
        adc     lD+2
        sta     zlr2
        jsr     lxflush
        lda     zly
        bne     :+
        dec     zlyh
:       dec     zly
        jmp     lx_l
lx_q:   jmp     lxflush         ; end of the loop: write the pending byte
lx_e:   rts

; next byte column: flush, mask $80 / $C0, zxb + 1
lxbyte: jsr     lxflush
lxm0 = *
        lda     #$80
        sta     zmsk
        inc     zxb
        rts

; pending byte zpend -> frame buffer (row zly if 0 <= zly < VH, byte zxb) and its row group bit. Keeps Y.
lxflush:
        lda     zpend
        beq     lxflush_e
        lda     zlyh
        bne     lxflush_z
        ldx     zly
lxvh = *
        cpx     #0
        bcs     lxflush_z
        sty     zys
        lda     rowh,x
        sta     zpp+1
        lda     rowl,x
        clc
        adc     zxb
        tay
        bcc     :+
        inc     zpp+1
:       lda     (zpp),y
        ora     zpend
        sta     (zpp),y
        lda     zxb
        lsr
        lsr
        lsr
        tay
        lda     gbit,y
        cpy     #8
        bcs     :+
        ora     rgm_l,x
        sta     rgm_l,x
        bcc     :++
:       ora     rgm_h,x
        sta     rgm_h,x
:       ldy     zys
lxflush_z:
        lda     #0
        sta     zpend
lxflush_e:
        rts

lxtpl:  .byte   $A5, zlac1, $D1, ZP0, $A5, zlac2, $F1, ZP1, $90  ; lda zlac1 / cmp (ZP0),y / lda zlac2 / sbc (ZP1),y / bcc
        .byte   $B1, ZP0, $C9, 0, $EA, $EA, $EA, $EA, $D0          ; lda (ZP0),y / cmp #fid / nop x 4 / bne

; x-major loop setup: pointers at column ax (Y = 0), pixel column, patched constants, zero page state
lxsetup:
        ldx     #8              ; visibility test: template (occluding: idb[x] = fid / w >= wbuf[x])
        ldy     #8
        lda     focc
        beq     :+
        ldy     #17
:       lda     lxtpl,y
        sta     lxv1,x
        dey
        dex
        bpl     :-
        lda     focc
        beq     :+
        lda     fid
        sta     lxv2+1
        clc
        lda     #<idb
        adc     ax
        sta     ZP0
        lda     #>idb
        adc     ax+1
        sta     ZP0+1
        jmp     :++
:       clc
        lda     #<wl
        adc     ax
        sta     ZP0
        lda     #>wl
        adc     ax+1
        sta     ZP0+1
        clc
        lda     #<wh
        adc     ax
        sta     ZP1
        lda     #>wh
        adc     ax+1
        sta     ZP1+1
:       jsr     pxcol
        lda     d_vh
        sta     lxvh+1
        ldx     #$EA            ; mode: second lsr only in double mode, mask reset $80 / $C0
        ldy     #$80
        lda     d_mode
        beq     :+
        ldx     #$46
        ldy     #$C0
:       stx     lxm2
        sty     lxm0+1
        lda     #zmsk
        cpx     #$EA
        bne     :+
        lda     #$EA
:       sta     lxm2+1
        lda     fdw
        sta     lxf0+1
        lda     fdw+1
        sta     lxf1+1
        lda     fdw+2
        sta     lxf2+1
        lda     lst
        sta     lxs0+1
        lda     lst+1
        sta     lxs1+1
        lda     lst+2
        sta     lxs2+1
        lda     lD
        sta     lxd0+1
        lda     lD+1
        sta     lxd1+1
        lda     lD+2
        sta     lxd2+1
        lda     #0              ; flags: bit 7 dW = 0, bit 6 d = 0
        sta     zpend
        sta     zfl
        lda     fdw
        ora     fdw+1
        ora     fdw+2
        bne     :+
        lda     #$80
        sta     zfl
        lda     ldd
        ora     ldd+1
        bne     :+
        lda     zfl
        ora     #$40
        sta     zfl
:       lda     lac
        sta     zlac0
        lda     lac+1
        sta     zlac1
        lda     lac+2
        sta     zlac2
        lda     lr
        sta     zlr0
        lda     lr+1
        sta     zlr1
        lda     lr+2
        sta     zlr2
        lda     ay
        sta     zly
        lda     ay+1
        sta     zlyh
        lda     lcnt            ; count: low byte 0 = 256
        sta     zlcnt
        lda     lcnt+1
        sta     zlcnt+1
        lda     zlcnt
        bne     :+
        dec     zlcnt+1
:       ldy     #0
        rts

        ; ---- y-major: y0 <= y1
ly_maj: lda     ly1
        cmp     ly0
        lda     ly1+1
        sbc     ly0+1
        bvc     :+
        eor     #$80
:       bpl     :+
        jsr     lswap
:       sec                     ; n = y1 - y0, d = x1 - x0
        lda     ly1
        sbc     ly0
        sta     ln
        lda     ly1+1
        sbc     ly0+1
        sta     ln+1
        sec
        lda     lx1
        sbc     lx0
        sta     ldd
        lda     lx1+1
        sbc     lx0+1
        sta     ldd+1
        lda     ly0+1           ; ys = max(y0, 0)
        bpl     :+
        lda     #0
        sta     ay
        sta     ay+1
        beq     :++
:       lda     ly0
        sta     ay
        lda     ly0+1
        sta     ay+1
:       lda     ly1+1           ; ye = min(y1, VH - 1)
        jmi     lx_e
        bne     :+
        lda     ly1
        cmp     d_vh
        bcc     :++
:       ldx     d_vh
        dex
        stx     lxe
        lda     #0
        sta     lxe+1
        beq     :++
:       lda     ly1
        sta     lxe
        lda     #0
        sta     lxe+1
:       lda     ay+1            ; ys >= VH: nothing
        jne     lx_e
        lda     lxe
        cmp     ay
        jcc     lx_e
        sec
        sbc     ay
        sta     lcnt
        inc     lcnt
        lda     #0
        sta     lcnt+1
        sec                     ; t = ys - y0
        lda     ay
        sbc     ly0
        sta     lt
        lda     ay+1
        sbc     ly0+1
        sta     lt+1
        jsr     dsetup
        clc                     ; x = x0 + q
        lda     lx0
        adc     uq
        sta     ax
        lda     lx0+1
        adc     uq+1
        sta     ax+1
        jsr     lstart
ly_l:   lda     ax+1            ; 0 <= x < NC and visible: plot
        bmi     ly_s
        lda     ax
        cmp     d_nc
        lda     ax+1
        sbc     d_nc+1
        bcs     ly_s
        jsr     vis
        bcc     ly_s
        jsr     plot
ly_s:   dec     lcnt
        beq     ly_e
        inc     ay
        jsr     lrstep
        bcc     ly_l
        lda     ldd+1           ; x +- 1, lac +- dW
        bmi     :++
        inc     ax
        bne     :+
        inc     ax+1
:       jsr     lacadd
        jmp     ly_l
:       lda     ax
        bne     :+
        dec     ax+1
:       dec     ax
        jsr     lacsub
        jmp     ly_l
ly_e:   rts

; swap the end points
lswap:  ldx     #3
:       lda     lx0,x
        ldy     lx1,x
        sta     lx1,x
        tya
        sta     lx0,x
        dex
        bpl     :-
        ldx     #2
:       lda     llac0,x
        ldy     llac1,x
        sta     llac1,x
        tya
        sta     llac0,x
        dex
        bpl     :-
        rts

neg_tdx:
        sec
        lda     #0
        sbc     tdx
        sta     tdx
        lda     #0
        sbc     tdx+1
        sta     tdx+1
        rts
neg_tdy:
        sec
        lda     #0
        sbc     tdy
        sta     tdy
        lda     #0
        sbc     tdy+1
        sta     tdy+1
        rts

; lac +- fdw
lacadd: clc
        lda     lac
        adc     fdw
        sta     lac
        lda     lac+1
        adc     fdw+1
        sta     lac+1
        lda     lac+2
        adc     fdw+2
        sta     lac+2
        rts
lacsub: sec
        lda     lac
        sbc     fdw
        sta     lac
        lda     lac+1
        sbc     fdw+1
        sta     lac+1
        lda     lac+2
        sbc     fdw+2
        sta     lac+2
        rts

; DDA start: q = floor((2 t d + n) / 2n) -> uq (signed), remainder lr in [0, 2n); lD = 2n, lst = 2d (24 bit)
dsetup: lda     ln              ; lD = 2n
        asl
        sta     lD
        sta     ud
        lda     ln+1
        rol
        sta     lD+1
        sta     ud+1
        lda     #0
        rol
        sta     lD+2
        sta     ud+2
        lda     ldd             ; lst = 2d (sign-extended)
        asl
        sta     lst
        lda     ldd+1
        rol
        sta     lst+1
        lda     ldd+1
        and     #$80
        beq     :+
        lda     #$FF
:       sta     lst+2
        lda     lt              ; t = 0 (start not clipped): q = 0, r = n
        ora     lt+1
        bne     :+
        sta     uq
        sta     uq+1
        sta     lr+2
        lda     ln
        sta     lr
        lda     ln+1
        sta     lr+1
        rts
:       lda     lt              ; P = t * |d|
        sta     ma
        lda     lt+1
        sta     ma+1
        lda     #0
        sta     ma+2
        lda     ldd+1
        bpl     :+
        sec
        lda     #0
        sbc     ldd
        sta     mb
        lda     #0
        sbc     ldd+1
        sta     mb+1
        jmp     :++
:       lda     ldd
        sta     mb
        lda     ldd+1
        sta     mb+1
:       jsr     qmul16
        asl     mp              ; 2 P (32 bit)
        rol     mp+1
        rol     mp+2
        rol     mp+3
        lda     ldd+1
        bmi     dsetup_n
        clc                     ; N = n + 2P >= 0
        lda     mp
        adc     ln
        sta     un
        lda     mp+1
        adc     ln+1
        sta     un+1
        lda     mp+2
        adc     #0
        sta     un+2
        lda     mp+3
        adc     #0
        sta     un+3
        lda     #0
        sta     un+4
        jsr     udiv
        jmp     dsetup_r
dsetup_n:
        sec                     ; N = n - 2P: sign?
        lda     ln
        sbc     mp
        sta     un
        lda     ln+1
        sbc     mp+1
        sta     un+1
        lda     #0
        sbc     mp+2
        sta     un+2
        lda     #0
        sbc     mp+3
        sta     un+3
        bmi     :+
        lda     #0
        sta     un+4
        jsr     udiv
        jmp     dsetup_r
:       ldx     #0              ; N < 0: |N| / D = q', r'; q = -q' (r' = 0) or -q' - 1, r = D - r'
        ldy     #4
        sec
:       lda     #0
        sbc     un,x
        sta     un,x
        inx
        dey
        bne     :-
        lda     #0
        sta     un+4
        jsr     udiv
        lda     ur
        ora     ur+1
        ora     ur+2
        beq     :+
        inc     uq              ; q' + 1
        bne     :+
        inc     uq+1
:       sec                     ; uq = -uq
        lda     #0
        sbc     uq
        sta     uq
        lda     #0
        sbc     uq+1
        sta     uq+1
        lda     ur
        ora     ur+1
        ora     ur+2
        beq     dsetup_r
        sec                     ; r = D - r'
        lda     lD
        sbc     ur
        sta     ur
        lda     lD+1
        sbc     ur+1
        sta     ur+1
        lda     lD+2
        sbc     ur+2
        sta     ur+2
dsetup_r:
        lda     ur
        sta     lr
        lda     ur+1
        sta     lr+1
        lda     ur+2
        sta     lr+2
        rts

        .segment LOWSEG
; lr += lst; d >= 0: lr >= lD -> lr -= lD, C = 1; d < 0: lr < 0 -> lr += lD, C = 1; else C = 0
lrstep: clc
        lda     lr
        adc     lst
        sta     lr
        lda     lr+1
        adc     lst+1
        sta     lr+1
        lda     lr+2
        adc     lst+2
        sta     lr+2
        bit     ldd+1
        bmi     lrstep_n
        lda     lr
        cmp     lD
        lda     lr+1
        sbc     lD+1
        lda     lr+2
        sbc     lD+2
        bcc     lrstep_e
        lda     lr
        sbc     lD
        sta     lr
        lda     lr+1
        sbc     lD+1
        sta     lr+1
        lda     lr+2
        sbc     lD+2
        sta     lr+2
        sec
lrstep_e:
        rts
lrstep_n:
        lda     lr+2
        bpl     lrstep_c
        clc
        lda     lr
        adc     lD
        sta     lr
        lda     lr+1
        adc     lD+1
        sta     lr+1
        lda     lr+2
        adc     lD+2
        sta     lr+2
        sec
        rts
lrstep_c:
        clc
        rts

; visibility of column ax (0 ... NC - 1): occluding face idb[x] = fid; otherwise w (lac) >= wbuf[x]. C = 1 visible
vis:    lda     focc
        beq     vis_w
        clc
        lda     #<idb
        adc     ax
        sta     ZP0
        lda     #>idb
        adc     ax+1
        sta     ZP0+1
        ldy     #0
        lda     (ZP0),y
        cmp     fid
        beq     :+
        clc
        rts
:       sec
        rts
vis_w:  clc
        lda     #<wl
        adc     ax
        sta     ZP0
        lda     #>wl
        adc     ax+1
        sta     ZP0+1
        clc
        lda     #<wh
        adc     ax
        sta     ZP1
        lda     #>wh
        adc     ax+1
        sta     ZP1+1
        ldy     #0
        lda     lac+1
        cmp     (ZP0),y
        lda     lac+2
        sbc     (ZP1),y
        rts

; zxb, zmsk of column ax; zt = byte column (pixel px = ax, double 2 ax)
pxcol:  lda     ax
        sta     zt
        lda     ax+1
        ldx     d_mode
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
        lda     pmh,x
        ldy     d_mode
        beq     :+
        lda     pmd,x
:       sta     zmsk
        rts

; pixel (ax, ay) with its row group bit
plot:   jsr     pxcol
        ldx     ay
        lda     rowh,x
        sta     zpp+1
        lda     rowl,x
        clc
        adc     zxb
        tay
        bcc     :+
        inc     zpp+1
:       lda     (zpp),y
        ora     zmsk
        sta     (zpp),y
        lda     zxb
        lsr
        lsr
        lsr
        tay
        lda     gbit,y
        cpy     #8
        bcs     :+
        ora     rgm_l,x
        sta     rgm_l,x
        rts
:       ora     rgm_h,x
        sta     rgm_h,x
        rts
        .segment LIBSEG
