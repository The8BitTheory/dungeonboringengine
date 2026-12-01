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
; W3: rspr (sprite list of objects and items), rdraw (painter merge with the W2 faces), blit (sprite table RAM
; $F900-$FBFF). SIM_* switches: measurement builds of wire/test/sim_view.js (--phases, --defs; SIM_NODECO, SIM_NOLINE). Column loops run in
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
un      = ZPB+8         ; udiv: un (5) / ud (3) -> uq (2), ur (3); ud, uq overlap QP1 / qb, qt0 (set after the
ud      = ZPB+0         ; quarter-square products are done)
uq      = ZPB+6
ur      = ZPB+13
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

.ifdef HIRES                    ; mode-dependent macros and routines (build-time mode, spec 8)
        .include "mode_h.inc"
.else
        .include "mode_d.inc"
.endif

; SITES tab, s1 [, s2 ... s4]: operands of the abs,x/abs,y instructions at s1 ... = tab + (sgh:sgl), inline (the
; former subroutine psites with inline lists cost ≈ 30 cycles more per site; the code space came with the build-time
; mode). Keeps X and Y.
.macro  SITES tab, s1, s2, s3, s4
        clc
        lda     #<(tab)
        adc     sgl
        sta     s1+1
.ifnblank s2
        sta     s2+1
.endif
.ifnblank s3
        sta     s3+1
.endif
.ifnblank s4
        sta     s4+1
.endif
        lda     #>(tab)
        adc     sgh
        sta     s1+2
.ifnblank s2
        sta     s2+2
.endif
.ifnblank s3
        sta     s3+2
.endif
.ifnblank s4
        sta     s4+2
.endif
.endmacro

; SEGN: segment of n = min(cnt, 256) columns from sx: sgh:sgl = sx + n - 256, Y = 256 - n, sn = n (0 = 256)
.macro  SEGN
        jsr     segn
.endmacro

; SEGADV: sx += n, cnt -= n
.macro  SEGADV
        jsr     segadv
.endmacro

segn:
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
        rts
segadv:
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
        rts

wv_render:
        lda     FB              ; the loader dbew.ini still in the frame buffer area ("DBW" at $8000)?
        bne     rfbclr
rfb_r:  jsr     rclear
        jsr     rpose
.ifndef SIM_NOFACES             ; SIM_NOFACES / SIM_NOEDGES: phase measurement builds of wire/test/sim_view.js
        jsr     rfaces
.endif
.ifdef SIM_NOEDGES
        rts
.else
        jsr     ropen           ; W4: clip columns of the openings, layer 2
        jsr     redges
        jsr     redges2         ; W4: edge pass of layer 2 (clip columns)
        jsr     rcol0           ; W5: colour of the cell columns, mark ranges (before the floor marks)
        jsr     rfloor          ; floor dots (pose floor block)
        jsr     rpits           ; abyss (pit.s)
        jsr     rspr            ; W3: sprite list (objects, items)
        jsr     rdraw
        jmp     rcol2s          ; W5: shade marks (shade.s), cells inside an opening
.endif

; first VIEW after the set-up: the loader lies in $8000-$9F3F -> clear the frame buffer and the W4 buffers ($9600-$9F0F,
; OCEL must be 0); replaces the frame buffer clear of GEOMSET (spec "Set-up loader"). Without the signature (a sim65
; cycle run that keeps the frames) nothing happens.
rfbclr: lda     FB+1
        cmp     #'B'
        bne     rfb_r
        lda     FB+2
        cmp     #'W'
        bne     rfb_r
        ldy     #0
        sty     ZP0
        lda     #>FB
        sta     ZP0+1
        tya
        ldx     #>(FB+FB_MAX)-(>FB)
:       sta     (ZP0),y
        iny
        bne     :-
        inc     ZP0+1
        dex
        bne     :-
        ldy     #<(FB+FB_MAX)-1
:       sta     (ZP0),y
        dey
        bpl     :-
        jmp     rfb_r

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
        SITES   wl, rc1
        SITES   wh, rc2
        SITES   idb, rc3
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
        .segment COLDSEG        ; once per frame (memory plan phase 2)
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
        ldy     #23
rpose_c:     lda     (zrec),y
        sta     ph,y
        dey
        bpl     rpose_c
        jsr     rflinit         ; floor dots: block pointer, row limit, cell masks cleared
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
        .segment LIBSEG

; neighbour cell beyond side fside of the current cell (xc, yc, celld): A <> 0 (skip the face) if it is blocked (tsm bit 6:
; OCCLUDING and all four walls) or the cell is occluding and the neighbour a panel
nbtest: ldx     fside
        bit     cint            ; interior cell: neighbour = cell pointer + step, no bounds
        bmi     nbtest_in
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
nbtest_in:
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
        jmp     nbpanel         ; (LOWSEG)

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
; W3: content byte of the cell (rfaces_cell, items recorded) -> list (i, j, set + 1), then the tile test
rfaces_it:
celli = *
        lda     $FFFF           ; content byte: item with a set -> list (i, j, set + 1)
        and     #$3F
        beq     rfaces_in2
        tay
        lda     itemtab,y
        beq     rfaces_in2
        ldy     nitm
        cpy     #MAXITM
        bcs     :+
        sta     itm_s,y
        lda     ib
        eor     #$80
        sta     itm_i,y
        lda     jb
        eor     #$80
        sta     itm_j,y
:       inc     nitm            ; (> MAXITM: rspr scans the cells itself)
rfaces_in2:
        clc
        lda     celli+1
        adc     dpi
        sta     celli+1
        lda     celli+2
        adc     dpi+1
        sta     celli+2
        jmp     rfaces_c2

rfaces: jsr     itmset          ; W3: items recorded by the cell loop?
        sec                     ; ni = amax - amin, nj = bmax - bmin (both > 0)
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
rfaces_row:   jsr     rflrow          ; floor dots: flrow, flr of this row
        lda     #0              ; near faces visible if j >= jn, far faces if j <= jf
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
        bit     itmon
        bpl     rfaces_cell
        clc                     ; W3: content pointer of cell ka
        lda     celld+1
        adc     s_dc
        sta     celli+1
        lda     celld+2
        adc     s_dc+1
        sta     celli+2
rfaces_cell:
celld = *
        ldx     $FFFF
rfj = *
        jmp     rfaces_c2       ; patched by itmset: rfaces_c2 / rfaces_it (W3: items in face-loop order)
rfaces_c2:
        lda     tsm,x           ; OCCLUDING ($04) and one wall <> 0 ($80); with styles (W2) any wall
rmk1 = *
        and     #$84
rmk2 = *
        cmp     #$84
        beq     rfaces_cf
        jmp     rpitc           ; abyss cell? then floor dots (pit.s)
rfaces_cf:
        jsr     rpwall          ; abyss: cell with walls, then cellfaces (pit.s)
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
; itmon bit 7 = items are recorded (ITEMSET entries and a loaded set); nitm = 0; s_dc = map_cont - map_cells
itmset: lda     #<rfaces_c2
        sta     rfj+1
        lda     #>rfaces_c2
        sta     rfj+2
        lda     #0
        sta     nitm
        sta     itmon
        lda     itemn
        beq     :++
        ldx     #7
        lda     #0
:       ora     swh,x
        dex
        bpl     :-
        cmp     #1
        ror     itmon
        bpl     :+
        lda     #<rfaces_it     ; cell loop: content byte first
        sta     rfj+1
        lda     #>rfaces_it
        sta     rfj+2
        sec
        lda     map_cont
        sbc     map_cells
        sta     s_dc
        lda     map_cont+1
        sbc     map_cells+1
        sta     s_dc+1
:       rts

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
        lda     #0              ; W4: cell number not assigned yet
        sta     ccell
        lda     tsm,x           ; W2: OCCLUDING of the cell
        and     #$04
        sta     cocc
        jsr     setxy
        lda     #0              ; cint bit 7: 1 <= xc <= W - 2 and 1 <= yc <= H - 2 (nbtest needs no bounds)
        sta     cint
        lda     xc+1
        ora     yc+1
        bne     :+
        ldx     xc
        beq     :+
        inx
        cpx     map_w
        bcs     :+
        ldx     yc
        beq     :+
        inx
        cpx     map_h
        bcs     :+
        lda     #$80
        sta     cint
:       ldx     zrec
        lda     tpl,x
        sta     zrec
        lda     tph,x
        sta     zrec+1
        lda     nok             ; near: corners (i, j), (i+1, j); id $40 | j (+ seam bit)
        beq     cellfaces_f
        ldy     wsn
        lda     (zrec),y
        beq     cellfaces_f
        sta     fsty
        lda     jb
        ldx     ib
        jsr     fidx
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
        ldx     ib
        jsr     fidx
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
        ldx     jb
        jsr     fidx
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
        ldx     jb
        jsr     fidx
        ora     #$80
        sta     fid
        lda     #3
        sta     fside
        lda     #4
        ldx     o11
        jmp     face
cellfaces_e:     rts

; plane id bits: A = plane coordinate (biased), X = cross cell coordinate (biased, $80 even) -> A = (A & $1F) | seam bit
; (DWG byte 38 = $20, patched into seamm by thgeo) if X is odd (model: render(), tile seams)
fidx:   and     #$1F
        pha
        txa
        lsr
        pla
        bcc     :+
seamm = * + 1
        ora     #0
:       rts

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
        jcs     face_skip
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
        lda     w4on            ; W4: a face whose style has an opening is occluding ($84)
        beq     :+
        ldx     fsty
        lda     opst,x
:       ora     cocc
        sta     zocc
        lda     w2on            ; W2: collect faces with outline / pattern (before zpass clips e1)
        beq     face_z
        lda     zocc
        beq     face_d          ; non-occluding: outline, no depth pass
        lda     fsty
        jsr     haspat
        beq     face_z
face_d: jsr     dpush
        lda     zocc
        bne     face_z
        rts
face_z: lda     w4on            ; W4: keep the face (layer 2, openings)
        beq     :+
        jsr     zfpush
:       jmp     zpass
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
        SITES   wh, zh1, zh2
        SITES   wl, zl1, zl2
        SITES   idb, zi1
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
zpass_flat:                     ; constant w: wbuf[x] < w?
        SITES   wh, zfh1, zfh2
        SITES   wl, zfl1, zfl2
        SITES   idb, zfi1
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
        SITES   idb+1, e01, e11, ez1
        SITES   wl+1, e02, e12, ewl1b, ewl1c
        SITES   wh+1, e03, e13, ewh1b, ewh1c
        SITES   wl, ewl0
        SITES   wh, ewh0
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
thj0 = *                        ; thick edges (thgeo, GEOMSET): jmp thk0; off (DWG byte 35 = 0): jmp escan_new
        jmp     escan_new
escan_xe1:
        jsr     ecolx1
        lda     nt
        ldx     nb
        jsr     vedge
thj1 = *                        ; thick edges: jmp thk1; off: jmp escan_new
        jmp     escan_new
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
        ERUNFAST                ; mode file: table path (double, ex < 256) -> erun_s
        lda     ex
        sta     zt
        lda     ex+1
        EPIX                    ; pixel px1 of column ex (mode file)
        ldx     zt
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
        lda     PMEND,x         ; column masks: hires $80 >> k; double by the right pixel (end) / $C0 >> k (start)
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
        lda     PMSTART,x
        sta     ncm
erun_s: lda     cid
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
        sta     zt              ; zt = first row; end row, mask and group bit as patched immediates
        stx     vrce+1
        clc
        adc     vrce+1
        sta     vrce+1
        lda     zmsk
        sta     vrm+1
.ifndef SIM_NOMASK
        lda     zxb             ; row groups: bit of byte column zxb (array rgm_l / rgm_h patched)
        lsr
        lsr
        lsr
        tax
        lda     gbit,x
        sta     vrg+1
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
        clc
vrun_l: lda     (zpp),y         ; C = 0 here
vrm = *
        ora     #0
        sta     (zpp),y
.ifndef SIM_NOMASK
vg1 = *
        lda     rgm_l,x
vrg = *
        ora     #0
vg2 = *
        sta     rgm_l,x
.endif
        tya
evw = *
        adc     #0
        tay
        bcc     :+
        inc     zpp+1
        clc
:       inx
vrce = *
        cpx     #0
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
        .segment COLDSEG        ; once per frame (memory plan phase 2)
w2pose: ldx     #5              ; W3: row start of the cell loop (rfaces advances xr, yr, pr)
:       lda     xr,x
        sta     xr0,x
        dex
        bpl     :-
        lda     #0
        sta     ndeco
        sta     w2on
        lda     dwg
        sta     ZP0
        lda     dwg+1
        sta     ZP0+1
        ldy     #28             ; hz256 (W2 rowOf, W3 foot row)
        lda     (ZP0),y
        sta     hzl
        iny
        lda     (ZP0),y
        sta     hzh
        sta     hz4+2           ; hz4 = hz256 << 12 (bytes 1 ... 3; byte 0 = 0) for rowof
        and     #$80
        beq     :+
        lda     #$FF
:       sta     hz4+3
        lda     hzl
        sta     hz4+1
        ldx     #4
:       asl     hz4+1
        rol     hz4+2
        rol     hz4+3
        dex
        bne     :-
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
        jsr     w4pose          ; W4: openings of the style table (opst), state of the frame
        lda     #$80
        bne     w2pose_m
w2pose_no:
        lda     #0
        sta     w4on
        lda     #$84
w2pose_m:
        sta     rmk
        sta     rmk1+1
        sta     rmk2+1
        rts

        .segment LIBSEG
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
        lda     zocc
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
        lda     ndeco
        sta     dlim
rdeco_l:                        ; entries dk ... dlim - 1 (W3: single entries from rdraw)
        ldx     dk
        cpx     dlim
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
        jsr     fpre            ; flat geometry of the face (spec "Flat faces")
        lda     focc
        bne     rdeco_p
        jsr     rflat           ; non-occluding: outline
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
        jsr     pdisp           ; type 0 v, 1 h, 2 d (+ shade marks; shade.s)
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

; quarter-square tables f(2k) = k^2, f(2k + 1) = k^2 + k (GEOMSET; loader)
        .segment LDRSEG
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
        .segment LOWSEG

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
rowof_p:                        ; y = (hz256 * 4096 + w c) >> 20: s = hz4 + p (c >= 0) / hz4 - p (c < 0)
        lda     rc+1
        bpl     :+
        sec
        lda     #0
        sbc     mp
        lda     hz4+1
        sbc     mp+1
        lda     hz4+2
        sbc     mp+2
        sta     mp+2
        lda     hz4+3
        sbc     mp+3
        jmp     rowof_h
:       clc
        lda     mp+1
        adc     hz4+1
        lda     mp+2
        adc     hz4+2
        sta     mp+2
        lda     mp+3
        adc     hz4+3
rowof_h:                        ; (A:mp+2) >> 4, arithmetic
        cmp     #$80
        ror
        ror     mp+2
        cmp     #$80
        ror
        ror     mp+2
        cmp     #$80
        ror
        ror     mp+2
        cmp     #$80
        ror
        ror     mp+2
        sta     rwy+1
        lda     mp+2
        sta     rwy
        rts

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
; vertical line in column ax = vx from row ly0 to ly1, W = lac+1/2 (line() with x0 = x1: one column, visibility tested
; once)
vline_r:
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
        jmi     vline_e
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
        bcs     vline_v
        jsr     vis2            ; W4: behind an opening only its rows
        bcc     vline_e
        lda     OYT,x
        cmp     ly0
        bcc     :+
        sta     ly0
:       ldy     OYB,x           ; ly1 = min(ly1, end - 1)
        dey
        cpy     ly1
        bcs     :+
        sty     ly1
:       lda     ly1
        cmp     ly0
        bcc     vline_e
        lda     OYB,x
        beq     vline_e
vline_v:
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
        jmp     vrunm           ; (shade marks of the run, shade.s)
vline_e:
        rts

; llac0 = lac (faceW acc at lx0, reused at the line start)
savlac0:
        ldx     #2
:       lda     lac,x
        sta     llac0,x
        dex
        bpl     :-
        rts

; lac at the start column ax: the end point lx0 (llac0) or computed
lstart: lda     focc            ; occluding ($04): visibility by id only; opening ($84, W4 layer 2) and
        beq     :+              ; non-occluding faces need faceW
        bpl     lstart_e
:       lda     ax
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
        jmp     lx_l
lx_t4:  jmp     lx_w4           ; W4: invisible pixel in a frame with clip columns (patched branch target)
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
lx_v:   lda     zpend           ; pixel into the pending byte (row zly, byte zxb)
        ora     zmsk
        sta     zpend
lx_s:   dec     zlcnt           ; next column
        bne     :+
        lda     zlcnt+1
        jeq     lx_q
        dec     zlcnt+1
:       lsr     zmsk
.if LIBMODE
        lsr     zmsk            ; double: 2 bits per column
.endif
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
        lda     #PMSTART0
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
:       jsr     lxmk            ; W5 floor marks (abyss, ladders) and shade marks (shade.s)
        ldy     zys
lxflush_z:
        lda     #0
        sta     zpend
lxflush_e:
        rts

lxtpl:  .byte   $A5, zlac1, $D1, ZP0, $A5, zlac2, $F1, ZP1, $90  ; lda zlac1 / cmp (ZP0),y / lda zlac2 / sbc (ZP1),y / bcc
        .byte   $B1, ZP0, $C9, 0, $EA, $EA, $EA, $EA, $D0          ; lda (ZP0),y / cmp #fid / nop x 4 / bne

; x-major loop setup: pointers at column ax (Y = 0), pixel column, patched constants, zero page state
lxsetup:
        lda     focc            ; abyss lines (focc $10 floor / $20 pit): own template (pit.s)
        and     #$30
        beq     :+
        jmp     plxset
:       lda     #<(lx_s-lxv5-2) ; W4: invisible pixels of a frame with clip columns go to lx_w4
        ldx     w4f
        beq     :+
        lda     #<(lx_t4-lxv5-2)
:       sta     lxv5+1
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
:
lxset_t:jsr     pxcol           ; (pit.s plxset continues here)
        lda     d_vh
        sta     lxvh+1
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
        bcs     ly_p
        jsr     vis2            ; W4: behind an opening only its rows
        bcc     ly_s
        lda     ay
        cmp     OYT,x
        bcc     ly_s
        cmp     OYB,x
        bcs     ly_s
ly_p:   jsr     plotm           ; (plot + shade mark, shade.s)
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
        lda     ln+1
        rol
        sta     lD+1
        lda     #0
        rol
        sta     lD+2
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
        jsr     udivd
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
        jsr     udivd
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
        jsr     udivd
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
; udiv with ud = lD (dsetup; ud lies in the zero page of the multiply)
udivd:  lda     lD
        sta     ud
        lda     lD+1
        sta     ud+1
        lda     lD+2
        sta     ud+2
        jmp     udiv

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
        and     #$30            ; abyss lines (pit.s)
        beq     :+
        jmp     pvis
:       lda     focc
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

; ================================================================ W3: monochrome sprites (spec "W3"; normative:
; sprites(), blit(), parseSw() and the painter merge in render() of wire.js)
; rspr: sprite list of the objects (OBJN/OBJL) and items (content layer, ITEMSET) in the pose rectangle; rdraw:
; without sprites rdeco as before, otherwise the W2 faces (key (W0 + W1) >> 1) and the sprites (key W) back to
; front (stable insertion sort: faces before sprites on equal keys); blit: byte-wise with a visibility mask per
; destination byte (W >= wbuf[x]) and a shift chain entered at 7 - sh.
MAXSPR  = 32
MAXITM  = 80                ; items recorded by rfaces (itm_i, itm_j, itm_s at $F410-$F4FF; more: rspr scans the cells)
itm_i   = $F410
itm_j   = itm_i+MAXITM
itm_s   = itm_j+MAXITM
SPRL    = $F900             ; sprite list (structure of arrays, MAXSPR each): W, x0, y0, image entry, SW base
SPWL    = SPRL
SPWH    = SPRL+MAXSPR
SPXL    = SPRL+2*MAXSPR
SPXH    = SPRL+3*MAXSPR
SPYL    = SPRL+4*MAXSPR
SPYH    = SPRL+5*MAXSPR
SPDL    = SPRL+6*MAXSPR
SPDH    = SPRL+7*MAXSPR
SPBL    = SPRL+8*MAXSPR
SPBH    = SPRL+9*MAXSPR
SPRVM   = SPRL+10*MAXSPR    ; blit: visibility mask per destination byte (256)
SPRORD  = SPRVM+256         ; draw order (deco k / $80 + sprite)
KYL     = $0400             ; rdraw: keys of the order entries (bank 0 common RAM, 64 + 64 bytes)
KYH     = $0440

zcm     = ZPB+0             ; blit: current mask / data byte, previous ones, shift temp, mask, data
zcd     = ZPB+1
zpm     = ZPB+2
zpd     = ZPB+3
zst     = ZPB+6
zmm     = ZPB+7
zdd     = ZPB+8

; scalars of W3 in table RAM after the draw order ($FB80 ...; not in WTAB so that wl stays page-aligned)
W3V     = SPRORD+64
nspr    = W3V+0
sfx64   = W3V+1              ; DWG: fx * 64, floor class, near * 256
scfl    = W3V+3
snear   = W3V+5
sobj    = W3V+6              ; objects left, OBJL offset
soff    = W3V+7
s_i     = W3V+8              ; one(): i, j, set, direction, phase, sub-position
s_j     = W3V+10
s_set   = W3V+12
s_dir   = W3V+13
s_ph    = W3V+14
s_q     = W3V+15
s_sw    = W3V+16              ; SW base
s_dx    = W3V+18
s_dz    = W3V+20
s_X     = W3V+22
s_Z     = W3V+24
s_W     = W3V+26
s_acc   = W3V+28
s_sa    = W3V+32              ; smul: sa * sb -> mp (signed 32)
s_sb    = W3V+34
s_sg    = W3V+36
s_tmp   = W3V+37
s_x     = W3V+39              ; item scan: map x, y, content pointer of the cell; row start
s_y     = W3V+41
s_p     = W3V+43
s_xr    = W3V+45
s_yr    = W3V+47
s_pr    = W3V+49
s_ci    = W3V+51
s_cj    = W3V+52
s_ib    = W3V+53
s_jb    = W3V+54
s_dc    = W3V+55              ; map_cont - map_cells
b_iw    = W3V+57              ; blit: image width (bytes), height, line counter, sh, first byte B0, rows
b_ih    = W3V+58
b_v     = W3V+59
b_sh    = W3V+60
b_B0    = W3V+61
b_y     = W3V+63
b_gl    = W3V+65
b_gh    = W3V+66
b_dl    = W3V+67              ; data of the current line
b_k     = W3V+69
o_n     = W3V+70              ; rdraw: entries, sort index
o_i     = W3V+71
o_e     = W3V+72
o_kl    = W3V+73
o_kh    = W3V+74
sns     = W3V+75              ; number of scales of the set
nitm    = W3V+81              ; items recorded by rfaces, bit 7 of itmon: recording on (mode_d.s uses W3V+76 ... 80)
itmon   = W3V+82
; (76 bytes, up to $FBFF)

        .segment LIBSEG
; ---------------------------------------------------------------- sprite list
rspr:   lda     #0
        sta     nspr
        ldx     #7              ; no set loaded: nothing
:       ora     swh,x
        dex
        bpl     :-
        tax
        bne     :+
        rts
:       lda     dwg             ; DWG constants
        sta     ZP0
        lda     dwg+1
        sta     ZP0+1
        ldy     #30
        lda     (ZP0),y
        sta     sfx64
        iny
        lda     (ZP0),y
        sta     sfx64+1
        iny
        lda     (ZP0),y
        sta     scfl
        iny
        lda     (ZP0),y
        sta     scfl+1
        iny
        lda     (ZP0),y
        sta     snear
        lda     OBJN            ; objects (at most 16)
        cmp     #MAXOBJ+1
        bcc     :+
        lda     #MAXOBJ
:       sta     sobj
        lda     #0
        sta     soff
rspr_o: lda     sobj
        beq     rspr_it
        dec     sobj
        ldx     soff
        lda     OBJL+5,x        ; invisible
        and     #$40
        bne     rspr_on
        lda     OBJL,x          ; cell inside the map?
        cmp     map_wh
        lda     OBJL+1,x
        sbc     map_wh+1
        bcs     rspr_on
        lda     OBJL+2,x
        sta     s_set
        lda     OBJL+3,x
        sta     s_dir
        lda     OBJL+4,x
        sta     s_ph
        lda     OBJL+5,x
        and     #7
        sta     s_q
        lda     OBJL,x          ; cell -> x = cell mod W, y = cell div W
        sta     s_x
        lda     OBJL+1,x
        sta     s_x+1
        jsr     divw
        jsr     relij           ; -> s_i, s_j; C = 1 outside the pose rectangle
        bcs     rspr_on
        jsr     one
rspr_on:
        clc
        lda     soff
        adc     #OBJLEN
        sta     soff
        jmp     rspr_o
rspr_it:
        bit     itmon           ; items of the content layer: recorded by rfaces in face-loop order
        bmi     :+
        rts
:       lda     nitm
        cmp     #MAXITM+1
        bcs     rspr_sc         ; list overflow: scan the cells
        lda     #0
        sta     soff
rspr_il:
        ldx     soff
        cpx     nitm
        bcc     :+
        rts
:       lda     itm_s,x
        sec
        sbc     #1
        sta     s_set
        lda     #$FF
        sta     s_dir
        lda     ITEMPH
        sta     s_ph
        lda     #4
        sta     s_q
        lda     itm_i,x
        sta     s_i
        jsr     sxt
        sta     s_i+1
        lda     itm_j,x
        sta     s_j
        jsr     sxt
        sta     s_j+1
        jsr     one
        inc     soff
        jmp     rspr_il
rspr_sc:
        sec
        lda     map_cont
        sbc     map_cells
        sta     s_dc
        lda     map_cont+1
        sbc     map_cells+1
        sta     s_dc+1
        ldx     #5
:       lda     xr0,x
        sta     s_xr,x
        dex
        bpl     :-
        lda     ph+2
        sta     s_jb
        sec
        lda     ph+3
        sbc     ph+2
        sta     s_cj
rspr_r: lda     s_xr
        sta     s_x
        lda     s_xr+1
        sta     s_x+1
        lda     s_yr
        sta     s_y
        lda     s_yr+1
        sta     s_y+1
        clc                     ; content pointer = cell pointer + (map_cont - map_cells)
        lda     s_pr
        adc     s_dc
        sta     s_p
        lda     s_pr+1
        adc     s_dc+1
        sta     s_p+1
        lda     ph+0
        sta     s_ib
        sec
        lda     ph+1
        sbc     ph+0
        sta     s_ci
rspr_c: lda     s_x+1           ; inside the map?
        bne     rspr_cn
        lda     s_x
        cmp     map_w
        bcs     rspr_cn
        lda     s_y+1
        bne     rspr_cn
        lda     s_y
        cmp     map_h
        bcs     rspr_cn
        lda     s_p
        sta     ZP0
        lda     s_p+1
        sta     ZP0+1
        ldy     #0
        lda     (ZP0),y
        and     #$3F
        beq     rspr_cn
        tax
        lda     itemtab,x
        beq     rspr_cn
        sec
        sbc     #1
        sta     s_set
        lda     #$FF
        sta     s_dir
        lda     ITEMPH
        sta     s_ph
        lda     #4
        sta     s_q
        lda     s_ib            ; i, j (signed)
        sta     s_i
        jsr     sxt
        sta     s_i+1
        lda     s_jb
        sta     s_j
        jsr     sxt
        sta     s_j+1
        jsr     one
rspr_cn:
        clc                     ; next cell: x += dxi, y += dyi, pointer += dpi
        lda     s_x
        adc     dxi
        sta     s_x
        lda     s_x+1
        adc     dxi+1
        sta     s_x+1
        clc
        lda     s_y
        adc     dyi
        sta     s_y
        lda     s_y+1
        adc     dyi+1
        sta     s_y+1
        clc
        lda     s_p
        adc     dpi
        sta     s_p
        lda     s_p+1
        adc     dpi+1
        sta     s_p+1
        inc     s_ib
        dec     s_ci
        jne     rspr_c
        clc                     ; next row
        lda     s_xr
        adc     dxj
        sta     s_xr
        lda     s_xr+1
        adc     dxj+1
        sta     s_xr+1
        clc
        lda     s_yr
        adc     dyj
        sta     s_yr
        lda     s_yr+1
        adc     dyj+1
        sta     s_yr+1
        clc
        lda     s_pr
        adc     dpj
        sta     s_pr
        lda     s_pr+1
        adc     dpj+1
        sta     s_pr+1
        inc     s_jb
        dec     s_cj
        jne     rspr_r
        rts

; A = signed byte -> A = high byte of the sign extension
sxt:    and     #$80
        beq     :+
        lda     #$FF
:       rts

; s_x (cell, 16 bit, < W * H) -> s_x = cell mod W, s_y = cell div W
divw:   lda     s_x+1           ; cell < W * H <= 256 W: high byte < W, quotient fits 8 bits (8 steps)
        ldx     #8
divw_l: asl     s_x
        rol
        bcs     :+              ; remainder >= 256 > W
        cmp     map_w
        bcc     :++
:       sbc     map_w
        inc     s_x
:       dex
        bne     divw_l
        ldx     s_x             ; quotient in s_x, remainder in A
        stx     s_y
        ldx     #0
        stx     s_y+1
        stx     s_x+1
        sta     s_x
        rts

; map (s_x, s_y) -> pose frame i = dx rx + dy ry, j = dx fx + dy fy (dx = x - rb_x, dy = y - rb_y);
; C = 1 if outside [amin, amax) x [bmin, bmax)
relij:  sec
        lda     s_x
        sbc     rb_x
        sta     s_dx
        lda     s_x+1
        sbc     #0
        sta     s_dx+1
        sec
        lda     s_y
        sbc     rb_y
        sta     s_dz
        lda     s_y+1
        sbc     #0
        sta     s_dz+1
        lda     #0              ; i = dx rx + dy ry, j = dx fx + dy fy
        sta     s_i
        sta     s_i+1
        sta     s_j
        sta     s_j+1
        lda     rx
        ldx     #0
        ldy     #0
        jsr     madd
        lda     ry
        ldx     #2
        ldy     #0
        jsr     madd
        lda     fx
        ldx     #0
        ldy     #2
        jsr     madd
        lda     fy
        ldx     #2
        ldy     #2
        jsr     madd
        lda     ph+0            ; amin <= i < amax
        ldx     #s_i-s_i
        jsr     scmp8
        bmi     relij_o
        lda     ph+1
        jsr     scmp8
        bpl     relij_o
        lda     ph+2            ; bmin <= j < bmax
        ldx     #s_j-s_i
        jsr     scmp8
        bmi     relij_o
        lda     ph+3
        jsr     scmp8
        bpl     relij_o
        clc
        rts
relij_o:
        sec
        rts

; N = 1 if (s_i + X) < A (signed byte), 16-bit signed compare
scmp8:  sta     s_tmp
        jsr     sxt
        sta     s_tmp+1
        lda     s_i,x
        cmp     s_tmp
        lda     s_i+1,x
        sbc     s_tmp+1
        bvc     :+
        eor     #$80
:       rts

; (s_i + Y) += (s_dx + X) * A, A = 0 / 1 / $FF
madd:   cmp     #0
        beq     madd_e
        cmp     #1
        beq     :+
        sec
        lda     s_i,y
        sbc     s_dx,x
        sta     s_i,y
        lda     s_i+1,y
        sbc     s_dx+1,x
        sta     s_i+1,y
        rts
:       clc
        lda     s_i,y
        adc     s_dx,x
        sta     s_i,y
        lda     s_i+1,y
        adc     s_dx+1,x
        sta     s_i+1,y
madd_e: rts

; one sprite at (s_i, s_j) of set s_set, direction s_dir, phase s_ph, sub-position s_q -> list entry
one:    ldx     s_set
        cpx     #8
        bcc     :+
        rts
:       lda     swl,x
        sta     s_sw
        lda     swh,x
        sta     s_sw+1
        ora     s_sw
        bne     :+
        rts
:       lda     s_q             ; drawing position p = SUBPOS_VIEW[v][q]
        cmp     #5
        bcc     :+
        rts
:       lda     rb_v
        and     #3
        sta     s_tmp
        asl
        asl
        adc     s_tmp           ; 5 v (C = 0)
        adc     s_q
        tax
        ldy     sposv,x         ; p
        clc                     ; dx = 256 i + ox - ox256
        lda     subox,y
        sta     s_dx
        jsr     sxt
        sta     s_tmp
        sec
        lda     s_dx
        sbc     ph+20
        sta     s_dx
        lda     s_tmp
        sbc     ph+22           ; ox high byte (camera_back: signed 16)
        clc
        adc     s_i
        sta     s_dx+1
        lda     suboz,y         ; dz = 256 j + oz - oz256
        sta     s_dz
        jsr     sxt
        sta     s_tmp
        sec
        lda     s_dz
        sbc     ph+21
        sta     s_dz
        lda     s_tmp
        sbc     ph+23           ; oz high byte
        clc
        adc     s_j
        sta     s_dz+1
        ; X = (dx c - dz s) >> 14, Z = (dx s + dz c) >> 14; poses with s = 0 (c = 16384): X = dx, Z = dz
        lda     ph+18
        ora     ph+19
        ora     ph+16
        bne     one_rot
        lda     ph+17
        cmp     #$40
        bne     one_rot
        ldx     #3
:       lda     s_dx,x
        sta     s_X,x
        dex
        bpl     :-
        jmp     one_z
one_rot:
        ldx     #s_dx-s_dx      ; dx * c
        ldy     #16
        jsr     smulp
        jsr     sacc0
        ldx     #s_dz-s_dx      ; - dz * s
        ldy     #18
        jsr     smulp
        jsr     sacc_s
        ldx     #s_X-s_dx
        jsr     sshr14
        ldx     #s_dx-s_dx      ; dx * s
        ldy     #18
        jsr     smulp
        jsr     sacc0
        ldx     #s_dz-s_dx      ; + dz * c
        ldy     #16
        jsr     smulp
        jsr     sacc_a
        ldx     #s_Z-s_dx
        jsr     sshr14
one_z:  lda     s_Z+1           ; Z < near256: nothing
        jmi     one_e
        bne     :+
        lda     s_Z
        cmp     snear
        jcc     one_e
:       ; W = min(65535, K * 256 / Z)
        lda     dwg
        sta     ZP0
        lda     dwg+1
        sta     ZP0+1
        ldy     #25
        lda     (ZP0),y         ; K hi
        ldx     s_Z+1
        bne     :+
        cmp     s_Z             ; Z < 256 and K hi >= Z: W >= 65536
        bcc     :+
        lda     #$FF
        sta     s_W
        sta     s_W+1
        bne     one_s
:       sta     un+2
        dey
        lda     (ZP0),y
        sta     un+1
        lda     #0
        sta     un
        sta     un+3
        sta     un+4
        sta     ud+2
        lda     s_Z
        sta     ud
        lda     s_Z+1
        sta     ud+1
        jsr     udivs
        lda     uq
        sta     s_W
        lda     uq+1
        sta     s_W+1
one_s:  lda     s_sw            ; scale: first s with W >= thr[s]
        sta     ZP0
        lda     s_sw+1
        sta     ZP0+1
        ldy     #6
        lda     (ZP0),y
        sta     sns
        ldx     #0
        ldy     #16
:       cpx     sns
        bcs     one_e
        lda     s_W
        cmp     (ZP0),y
        iny
        lda     s_W+1
        sbc     (ZP0),y
        iny
        bcs     :+
        inx
        jmp     :-
one_e:  rts
:       stx     s_tmp           ; s
        ; image = index[((phase mod NP) * NA + amap[a]) * NS + s]
        lda     s_dir
        cmp     #$FF
        bne     :+
        lda     #0
        beq     :++
:       lda     #2
        clc
        adc     rb_v
        sec
        sbc     s_dir
        and     #3
:       clc
        adc     #8
        tay
        lda     (ZP0),y         ; ai = angle_map[a]
        sta     s_acc
        ldy     #5              ; phase mod NP
        lda     (ZP0),y
        sta     s_acc+1
        lda     s_ph
        ldx     s_acc+1
        beq     one_e
:       cmp     s_acc+1
        bcc     :+
        sbc     s_acc+1
        jmp     :-
:       sta     s_acc+2         ; t = phase * NA + ai (NA <= 4: added NA times, 16 bit)
        ldy     #4
        lda     (ZP0),y
        tax
        lda     s_acc
        sta     s_acc+3
        lda     #0
        sta     ma+1
:       dex
        bmi     :+
        clc
        lda     s_acc+3
        adc     s_acc+2
        sta     s_acc+3
        bcc     :-
        inc     ma+1
        bne     :-
:       ldy     #6              ; idx = t * NS + s: shift-add over the bits of NS (<= 16)
        lda     (ZP0),y
        sta     s_acc+2
        lda     s_tmp           ; s
        sta     s_acc
        lda     #0
        sta     s_acc+1
:       lsr     s_acc+2
        bcc     :+
        clc
        lda     s_acc
        adc     s_acc+3
        sta     s_acc
        lda     s_acc+1
        adc     ma+1
        sta     s_acc+1
:       lda     s_acc+2         ; no bits of NS left?
        beq     :+
        asl     s_acc+3
        rol     ma+1
        jmp     :--
:       ldy     #12             ; index table + idx
        clc
        lda     (ZP0),y
        adc     s_acc
        sta     s_acc
        iny
        lda     (ZP0),y
        adc     s_acc+1
        sta     s_acc+1
        clc
        lda     s_acc
        adc     s_sw
        sta     ZP1
        lda     s_acc+1
        adc     s_sw+1
        sta     ZP1+1
        ldy     #0
        lda     (ZP1),y
        cmp     #$FE
        jeq     one_e
        sta     s_acc           ; image entry = SW + dir + 6 * image
        lda     #0
        sta     s_acc+1
        asl     s_acc
        rol     s_acc+1
        lda     s_acc
        ldx     s_acc+1
        asl     s_acc
        rol     s_acc+1
        clc
        adc     s_acc
        sta     s_acc
        txa
        adc     s_acc+1
        sta     s_acc+1
        ldy     #14
        clc
        lda     (ZP0),y
        adc     s_acc
        sta     s_acc
        iny
        lda     (ZP0),y
        adc     s_acc+1
        sta     s_acc+1
        clc
        lda     s_acc
        adc     s_sw
        sta     s_acc+2         ; entry address (s_acc+2/3)
        lda     s_acc+1
        adc     s_sw+1
        sta     s_acc+3
        ; sx = NC/2 + floor(X fx64 / (64 Z))
        lda     s_X+1
        sta     s_sg
        bpl     :+
        sec
        lda     #0
        sbc     s_X
        sta     ma
        lda     #0
        sbc     s_X+1
        sta     ma+1
        jmp     :++
:       lda     s_X
        sta     ma
        lda     s_X+1
        sta     ma+1
:       lda     sfx64
        sta     mb
        lda     sfx64+1
        sta     mb+1
        jsr     qmul16
        ; floor(a / (64 Z)) = floor(floor(a / 64) / Z): un = mp >> 6 (mp << 2, bytes 1 ... 4), mp = bits 0-5 << 2
        lda     #0
        sta     mp+4
        ldx     #2
:       asl     mp
        rol     mp+1
        rol     mp+2
        rol     mp+3
        rol     mp+4
        dex
        bne     :-
        ldx     #3
:       lda     mp+1,x
        sta     un,x
        dex
        bpl     :-
        lda     s_Z
        sta     ud
        lda     s_Z+1
        sta     ud+1
        lda     #0
        sta     un+4
        sta     ud+2
        lda     un+2            ; quotient >= 65536: far outside
        cmp     ud
        lda     un+3
        sbc     ud+1
        jcs     one_e
        jsr     udivs
        lda     uq+1            ; |q| >= 8000: outside the viewport
        cmp     #>8000
        jcs     one_e
        lda     s_sg
        bpl     :++
        sec                     ; X < 0: q = -q - (r <> 0)
        lda     #0
        sbc     uq
        sta     uq
        lda     #0
        sbc     uq+1
        sta     uq+1
        lda     ur              ; remainder of a / (64 Z) <> 0: of a / 64 or of the division by Z
        ora     ur+1
        ora     ur+2
        ora     mp
        beq     :++
        lda     uq
        bne     :+
        dec     uq+1
:       dec     uq
:       lda     d_nc+1          ; sx = NC / 2 + q
        lsr
        sta     s_tmp
        lda     d_nc
        ror
        clc
        adc     uq
        sta     s_X
        lda     s_tmp
        adc     uq+1
        sta     s_X+1
        lda     s_W             ; foot row y = rowOf(W, c_floor)
        sta     lac+1
        lda     s_W+1
        sta     lac+2
        lda     scfl
        sta     rc
        lda     scfl+1
        sta     rc+1
        jsr     rowof
        ldx     nspr            ; list entry
        cpx     #MAXSPR
        jcs     one_e
        lda     s_acc+2
        sta     ZP1
        sta     SPDL,x
        lda     s_acc+3
        sta     ZP1+1
        sta     SPDH,x
        ldy     #2              ; x0 = sx - fx, y0 = y - fy
        sec
        lda     s_X
        sbc     (ZP1),y
        sta     SPXL,x
        lda     s_X+1
        sbc     #0
        sta     SPXH,x
        iny
        sec
        lda     rwy
        sbc     (ZP1),y
        sta     SPYL,x
        lda     rwy+1
        sbc     #0
        sta     SPYH,x
        lda     s_W
        sta     SPWL,x
        lda     s_W+1
        sta     SPWH,x
        lda     s_sw
        sta     SPBL,x
        lda     s_sw+1
        sta     SPBH,x
        inc     nspr
        rts


; mp (signed 32) = (s_dx + X) * ph[Y] (signed words)
smulp:  lda     s_dx+1,x
        eor     ph+1,y
        sta     s_sg
        lda     s_dx+1,x
        bpl     :+
        sec
        lda     #0
        sbc     s_dx,x
        sta     ma
        lda     #0
        sbc     s_dx+1,x
        sta     ma+1
        jmp     :++
:       lda     s_dx,x
        sta     ma
        lda     s_dx+1,x
        sta     ma+1
:       lda     ph+1,y
        bpl     :+
        sec
        lda     #0
        sbc     ph,y
        sta     mb
        lda     #0
        sbc     ph+1,y
        sta     mb+1
        jmp     :++
:       lda     ph,y
        sta     mb
        lda     ph+1,y
        sta     mb+1
:       jsr     qmul16
        lda     s_sg
        bpl     :++
        sec
        ldx     #0
        ldy     #4
:       lda     #0
        sbc     mp,x
        sta     mp,x
        inx
        dey
        bne     :-
:       rts

sacc0:  ldx     #3              ; s_acc = mp
:       lda     mp,x
        sta     s_acc,x
        dex
        bpl     :-
        rts
sacc_a: clc                     ; s_acc += mp
        ldx     #0
        ldy     #4
:       lda     s_acc,x
        adc     mp,x
        sta     s_acc,x
        inx
        dey
        bne     :-
        rts
sacc_s: sec                     ; s_acc -= mp
        ldx     #0
        ldy     #4
:       lda     s_acc,x
        sbc     mp,x
        sta     s_acc,x
        inx
        dey
        bne     :-
        rts
; (s_dx + X) = s_acc >> 14 (arithmetic): (s_acc << 2) bytes 2 ... 3
sshr14: asl     s_acc
        rol     s_acc+1
        rol     s_acc+2
        rol     s_acc+3
        asl     s_acc
        rol     s_acc+1
        rol     s_acc+2
        rol     s_acc+3
        lda     s_acc+2
        sta     s_dx,x
        lda     s_acc+3
        sta     s_dx+1,x
        rts

; SUBPOS_VIEW[v][q] (v * 5 + q), then SUBOFS by p (x, z in 1/256 cell)
sposv:  .byte   0, 1, 3, 4, 2,  3, 0, 4, 1, 2,  4, 3, 1, 0, 2,  1, 4, 0, 3, 2
subox:  .byte   <-64, 64, 0, <-64, 64
suboz:  .byte   64, 64, 0, <-64, <-64

.macro  UDIV16S                 ; one step of udiv16 (remainder < 2 ud < 65536); uses Y
        .local  no, nx
        rol     uq
        rol     uq+1
        rol
        rol     ur+1
        tay
        cmp     ud
        lda     ur+1
        sbc     ud+1
        bcc     no
        sta     ur+1
        tya
        sbc     ud
        sec
        bcs     nx
no:     tya
nx:
.endmacro
; udivs: udiv, with a 16-bit remainder if ud < 32768 (W3)
udivs:  lda     ud+2
        bne     :+
        lda     ud+1
        bpl     udiv16
:       jmp     udiv
udiv16: lda     un              ; quotient bits enter uq by rol (C = quotient bit), remainder low in A, high in ur+1
        sta     uq
        lda     un+1
        sta     uq+1
        lda     un+3
        sta     ur+1
        lda     un+2
        ldx     #8
        clc
udiv16_l:
        UDIV16S
        UDIV16S
        dex
        bne     udiv16_l
        rol     uq
        rol     uq+1
        sta     ur
        lda     #0
        sta     ur+2
        rts

; ---------------------------------------------------------------- draw: W2 faces and sprites
rdraw:  lda     nspr
        bne     :+
        jmp     rdeco
:       ldx     #0              ; order: deco 0 ... n - 1, then sprites ($80 + k)
        ldy     #0
:       cpy     ndeco
        bcs     :+
        tya
        sta     SPRORD,x
        inx
        iny
        bne     :-
:       ldy     #0
:       tya
        ora     #$80
        sta     SPRORD,x
        inx
        iny
        cpy     nspr
        bne     :-
        stx     o_n
        ldx     #0              ; keys of the entries (KYL/KYH, parallel to SPRORD)
:       lda     SPRORD,x
        stx     o_i
        jsr     okey
        ldx     o_i
        sta     KYL,x
        tya
        sta     KYH,x
        inx
        cpx     o_n
        bne     :-
        ldy     #1              ; stable insertion sort by key (Y = i)
rdraw_s:
        cpy     o_n
        bcs     rdraw_d
        lda     SPRORD,y
        sta     o_e
        lda     KYL,y
        sta     o_kl
        lda     KYH,y
        sta     o_kh
        tya
        tax
rdraw_m:
        cpx     #0              ; while key[k - 1] > key(e): entry k = entry k - 1 (X = k)
        beq     rdraw_p
        lda     o_kl
        cmp     KYL-1,x
        lda     o_kh
        sbc     KYH-1,x
        bcs     rdraw_p         ; key(e) >= key[k - 1]
        lda     SPRORD-1,x
        sta     SPRORD,x
        lda     KYL-1,x
        sta     KYL,x
        lda     KYH-1,x
        sta     KYH,x
        dex
        jmp     rdraw_m
rdraw_p:
        lda     o_e
        sta     SPRORD,x
        lda     o_kl
        sta     KYL,x
        lda     o_kh
        sta     KYH,x
        iny
        jmp     rdraw_s
rdraw_d:
        lda     #0
        sta     o_i
rdraw_l:
        ldx     o_i
        cpx     o_n
        bcs     rdraw_e
        lda     SPRORD,x
        bmi     :+
        sta     dk              ; W2 face
        tax
        inx
        stx     dlim
        jsr     rdeco_l
        jmp     :++
:       and     #$7F
        tax
        jsr     blit
:       inc     o_i
        jmp     rdraw_l
rdraw_e:
        rts

; A = order entry -> A/Y = key (face: (W0 + W1) >> 1, sprite: W)
okey:   tax
        bmi     :+
        clc
        lda     dw0l,x
        adc     dw1l,x
        tay
        lda     dw0h,x
        adc     dw1h,x
        ror
        sta     s_tmp
        tya
        ror
        ldy     s_tmp
        rts
:       and     #$7F
        tax
        lda     SPWL,x
        ldy     SPWH,x
        rts


; ---------------------------------------------------------------- mode-dependent routines and tables (build-time mode)
        .segment XFERXSEG
; ---------------------------------------------------------------- quarter-square multiply (moved from LOWSEG; qmul16 inlines qpart)
.macro  QPARTI                  ; qpart inline (A = high, qt0 = low byte of Y * qb)
        .local  pos
        lda     (QP1),y
        sta     qt0
        lda     (QP2),y
        pha
        tya
        sec
        sbc     qb
        bcs     pos
        eor     #$FF
        adc     #1
pos:    tax
        sec
        lda     qt0
        sbc     QSLO,x
        sta     qt0
        pla
        sbc     QSHI,x
.endmacro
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
        QPARTI
        sta     mp+1
        lda     qt0
        sta     mp
        ldy     ma+1
        QPARTI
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
        QPARTI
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
        QPARTI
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

        .segment LDRSEG
; GEOMSET (loader; ZP0 = DWG): thick threshold into thc0 / thc1 / thc2, jumps thj0 / thj1 / thj2 on or off
thgeo:  ldy     #38             ; tile seams: id bit 5 mask
        lda     (ZP0),y
        sta     seamm
        ldy     #35
        lda     (ZP0),y
        ldx     #0
        tay
        beq     :+
        sta     thc0+1
        sta     thc1+1
        sta     thc2+1
        ldx     #6
:       lda     thgt,x
        sta     thj0+1
        lda     thgt+1,x
        sta     thj0+2
        lda     thgt+2,x
        sta     thj1+1
        lda     thgt+3,x
        sta     thj1+2
        lda     thgt+4,x
        sta     thj2+1
        lda     thgt+5,x
        sta     thj2+2
        rts
thgt:   .word   escan_new, escan_new, re2_n     ; off
        .word   thk0, thk1, thk2                ; on

        .segment XFERXSEG       ; bank 1 RAM $9F40-$AFFF (lib file; runs with I/O on or off)
        .include "w4.s"         ; W4: openings
.ifdef HIRES
        .include "mode_h.s"
.else
        .include "mode_d.s"
.endif
        .include "color.s"      ; W5: depth colours

; ---------------------------------------------------------------- floor dots (spec "Floor dots"; model: floorDots() in wire.js)
; Pose header 14-15 = offset of the floor block (0 = none): nfj, grid ni x nfj words (offset of the cell's lists), lists
; n0, n0 x (column, row), n1, n1 x (column, row). The cell loop (rfaces) marks floor cells without walls of the rows
; j < bmin + nfj in flm_l / flm_h (bit i - amin); rfloor (after the edge passes) draws their dots of variant (x + y) & 1
; where the column has no surface or the bottom edge row YB[class] of its surface lies above the dot.
        .segment XFERXSEG
MAXFJ   = 8                       ; = MAXFJ of wire.js
flm_l:  .res    MAXFJ           ; cell masks per row (bits 0-7 / 8-15 = i - amin)
flm_h:  .res    MAXFJ
flon:   .res    1               ; floor block present (<> 0)
flb:    .res    2               ; floor block address
fnj:    .res    1               ; rows of the block
fjb0:   .res    1               ; bmin (biased)
fjlim:  .res    1               ; bmin + nfj (biased; 0 = no floor rows)
flrow:  .res    1               ; bit 7: the current row of rfaces has floor dots
flr:    .res    1               ; row index j - bmin of rfaces
fpar0:  .res    1               ; parity of amin + bmin + x + y
fni2:   .res    1               ; 2 ni (grid row length)
frc:    .res    1               ; rfloor: row
fgi:    .res    1               ;   grid offset of the row
fci:    .res    1               ;   grid offset of the cell
fcp:    .res    1               ;   bit 0: variant of the cell
fml:    .res    1               ;   remaining cell mask
fmh:    .res    1
fcnt:   .res    1               ;   dots left
fdi:    .res    1               ;   list index
ftmp:   .res    1

; rpose (zrec = pose block, ph copied): floor block, row limit; cell masks cleared
rflinit:
        jsr     rpinit          ; abyss (pit.s)
        lda     #0
        sta     fjlim
        ldx     #MAXFJ-1
:       sta     flm_l,x
        sta     flm_h,x
        dex
        bpl     :-
        lda     ph+14
        ora     ph+15
        sta     flon
        beq     rflinit_e
        clc
        lda     zrec
        adc     ph+14
        sta     flb
        sta     ZP0
        lda     zrec+1
        adc     ph+15
        sta     flb+1
        sta     ZP0+1
        ldy     #0
        lda     (ZP0),y
        sta     fnj
        lda     ph+2
        eor     #$80
        sta     fjb0
        clc
        adc     fnj
        sta     fjlim
rflinit_e:
        rts

; rfaces, start of a row (jb): flrow bit 7 = jb < fjlim, flr = jb - bmin
rflrow: lda     jb
        cmp     fjlim
        ror
        eor     #$80
        sta     flrow
        sec
        lda     jb
        sbc     fjb0
        sta     flr
        rts

; rfaces, cell without faces in a floor row (X = tile): mark it if it has a floor style and no wall
rflrec: lda     tsm,x           ; bit 7: a wall <> 0
        bmi     rflrec_n
        lda     tpl,x
        sta     zrec
        lda     tph,x
        sta     zrec+1
        ldy     #4              ; tile record byte 4: floor style
        lda     (zrec),y
        beq     rflrec_n
        sec
        lda     ib
        sbc     ib0
        tay
        ldx     flr
        lda     gbit,y
        cpy     #8
        bcs     :+
        ora     flm_l,x
        sta     flm_l,x
        jmp     rfaces_next
:       ora     flm_h,x
        sta     flm_h,x
rflrec_n:
        jmp     rfaces_next

; after the edge passes: dots of the marked cells
rfloor: lda     flon
        bne     :+
        rts
:       lda     flb
        sta     ZP0
        lda     flb+1
        sta     ZP0+1
        lda     d_yb            ; YB classes 0-255 / 256-511
        sta     fyb0+1
        sta     fyb1+1
        lda     d_yb+1
        sta     fyb0+2
        clc
        adc     #1
        sta     fyb1+2
        sec
        lda     ph+1
        sbc     ph+0
        asl
        sta     fni2
        lda     ph+0            ; bit 0 of amin + bmin + x + y
        eor     ph+2
        eor     rb_x
        eor     rb_y
        and     #1
        sta     fpar0
        lda     #0
        sta     frc
        sta     ax+1
        lda     #1
        sta     fgi
rfloor_row:
        ldx     frc
        cpx     fnj
        jcs     rfloor_e
        lda     flm_l,x
        sta     fml
        lda     flm_h,x
        sta     fmh
        ora     fml
        jeq     rfloor_nr
        lda     fgi
        sta     fci
        txa
        eor     fpar0
        sta     fcp
rfloor_cell:
        lsr     fmh
        ror     fml
        jcc     rfloor_nx
        ldy     fci             ; list address = block + grid word
        lda     (ZP0),y
        sta     ftmp
        iny
        lda     (ZP0),y
        tax
        ora     ftmp
        beq     rfloor_nx
        clc
        lda     ftmp
        adc     ZP0
        sta     fl1+1
        sta     fl2+1
        sta     fl3+1
        sta     fl4+1
        txa
        adc     ZP0+1
        sta     fl1+2
        sta     fl2+2
        sta     fl3+2
        sta     fl4+2
        ldy     #0
        lda     fcp
        lsr
        bcc     fl2
fl1:    lda     $FFFF           ; variant 1: skip n0 dots
        asl
        ora     #1
        tay
fl2:    lda     $FFFF,y
        beq     rfloor_nx
        sta     fcnt
rfloor_dot:
        iny
fl3:    lda     $FFFF,y
        sta     ax
        iny
fl4:    lda     $FFFF,y
        sta     ay
        sty     fdi
        ldx     ax
        lda     idb,x           ; no surface: visible
        beq     rfloor_vis
        lda     wl,x            ; class = W >> 7
        asl
        lda     wh,x
        rol
        tay
        bcs     fyb1
fyb0:   lda     $FFFF,y
        bcc     rfloor_cmp      ; (C = 0)
fyb1:   lda     $FFFF,y
rfloor_cmp:
        cmp     ay              ; bottom edge row >= dot row (255: below the viewport): hidden
        bcs     rfloor_hid
rfloor_vis:
        jsr     plot
        jsr     pfmk_a          ; W5 floor mark of the dot's cell (color.s)
rfloor_hid:
        ldy     fdi
        dec     fcnt
        bne     rfloor_dot
rfloor_nx:
        inc     fci
        inc     fci
        lda     fcp
        eor     #1
        sta     fcp
        lda     fml
        ora     fmh
        jne     rfloor_cell
rfloor_nr:
        clc
        lda     fgi
        adc     fni2
        sta     fgi
        inc     frc
        jmp     rfloor_row
rfloor_e:
        rts

; ---------------------------------------------------------------- thick vertical edges (DWG header byte 35; model: edges())
; A vertical edge whose surface has W high byte >= thick (byte 35) gets a second column inside that surface: x - 1 for
; the edge in column x, x + 2 for the edge in x + 1, over the same rows, if it lies inside 0 ... NC - 1. Byte 35 = 0: thgeo
; points thj0 / thj1 (render), thj2 (redges2) to the normal continuation, so a DWG without thick edges pays nothing.
        .segment XFERXSEG
thk0:   lda     ccl8            ; W high byte of column x = class (ccl8:ccl = W >> 7) >> 1
        lsr
        lda     ccl
        ror
thc0 = *
        cmp     #0              ; thick (thgeo)
        bcc     thk_e
        lda     zmsk            ; column x - 1 (zxb / zmsk = column x, kept by vedge)
        THKL
        bne     :+
        lda     zxb
        beq     thk_e           ; x = 0
        dec     zxb
        lda     #PMLAST0
:       sta     zmsk
        lda     ct
        ldx     cb
        jsr     vedge
thk_e:  jmp     escan_new
thk1:   lda     ncl8            ; W high byte of column x + 1
        lsr
        lda     ncl
        ror
thc1 = *
        cmp     #0
        bcc     thk_e
        lda     zmsk            ; column x + 2
        THKR
        bne     :+
        ldx     zxb
        inx
        cpx     d_vw
        bcs     thk_e           ; x + 2 >= NC (NC = PPC VW)
        stx     zxb
        lda     #PMSTART0
:       sta     zmsk
        lda     nt
        ldx     nb
        jsr     vedge
        jmp     escan_new

; rows te (o_t, 255: 0) ... be (o_b, 255: VH - 1) of a vertical edge -> o_a, o_bv (uses Y)
r2rows: lda     o_t
        cmp     #255
        bne     :+
        lda     #0
:       sta     o_a
        lda     o_b
        cmp     #255
        bne     :+
        ldy     d_vh
        dey
        tya
:       sta     o_bv
        rts

; thick edges in layer 2 (thgeo; model edges() with L): W2 high byte of the edge column o_xe >= thick -> the same rows in
; column o_x - 1 (edge in o_x) or o_x + 2 (edge in o_x + 1), if that is a clip column; clipped to its opening by vr2
thk2:   ldx     o_xe
        lda     OW2H,x
thc2 = *
        cmp     #0              ; thick (thgeo)
        bcc     thk2_e
        cpx     o_x
        bne     :+
        dex                     ; column x - 1 (x = 0: none)
        cpx     #$FF
        bne     thk2_c
        beq     thk2_e
:       inx                     ; column x + 2 (256: none; OCEL = 0 at and beyond NC)
        beq     thk2_e
thk2_c: lda     OCEL,x
        beq     thk2_e
        stx     o_xe
        jsr     r2rows          ; (vr2 clipped o_a / o_bv; o_t / o_b are still those of the edge column)
        ldx     o_xe
        jsr     vr2
thk2_e: jmp     re2_n
        .segment LIBSEG

; nbtest end (X = neighbour tile, A = its tsm): A <> 0 if blocked (bit 6) or the cell is occluding and the neighbour a
; panel (SOLID, walls, not OCCLUDING: window, grating; the panel is flat, model: render())
        .segment LOWSEG
nbpanel:and     #$40
        bne     nbpanel_r
        lda     cocc
        beq     nbpanel_r
        lda     tsm,x
        and     #$85
        eor     #$81
        beq     :+
        lda     #0
        rts
:       lda     #1
nbpanel_r:
        rts

; ================================================================ flat faces (spec "Flat faces"; normative: flatGeo,
; decorate, openings in wire.js): no perspective inside a face; corner rows per class once per face (cache), points linear
; in t (u = 0 ... 255)
        .segment LOWSEG
frt:    .res 12                 ; class cache rows: R0, R1 per entry (4 bytes; WBSS of the hires build is full)

; per face (e0, e1 loaded): fn = sx1 - sx0, fdw2 = W1 - W0, class cache empty
fpre:   sec
        lda     e1
        sbc     e0
        sta     fn
        lda     e1+1
        sbc     e0+1
        sta     fn+1
        sec                     ; |W1 - W0| (17-bit difference), sign
        lda     e1+2
        sbc     e0+2
        sta     fdw2
        lda     e1+3
        sbc     e0+3
        sta     fdw2+1
        lda     #0
        sta     fcn
        sbc     #0
        sta     fdws
        bpl     :+
        sec
        lda     #0
        sbc     fdw2
        sta     fdw2
        lda     #0
        sbc     fdw2+1
        sta     fdw2+1
:       rts

; outline of a non-occluding face: top, bottom, left, right
rflat:  lda     ctop
        sta     rc
        lda     ctop+1
        sta     rc+1
        jsr     fcls
        stx     fxt
        lda     cbot
        sta     rc
        lda     cbot+1
        sta     rc+1
        jsr     fcls
        stx     fxb
        ldx     fxt
        jsr     fouth
        ldx     fxb
        jsr     fouth
        lda     e0
        sta     ax
        sta     vx
        lda     e0+1
        sta     ax+1
        sta     vx+1
        jsr     fw0
        ldx     #0
        jsr     fvout
        sec
        lda     e1
        sbc     #1
        sta     ax
        sta     vx
        lda     e1+1
        sbc     #0
        sta     ax+1
        sta     vx+1
        jsr     fw1
        ldx     #2
fvout:  txa                     ; vertical outline: rows R(c_top) ... R(c_bot) of end X = 0 / 2
        clc
        adc     fxt
        tay
        lda     frt,y
        sta     ly0
        lda     frt+1,y
        sta     ly0+1
        txa
        clc
        adc     fxb
        tay
        lda     frt,y
        sta     ly1
        lda     frt+1,y
        sta     ly1+1
        jmp     vline_r
fw0:    lda     e0+2            ; lac (w) = W0
        sta     lac+1
        lda     e0+3
        sta     lac+2
        rts
fw1:    lda     e1+2            ; lac (w) = W1
        sta     lac+1
        lda     e1+3
        sta     lac+2
        rts

; horizontal outline of cache entry X: (sx0, R0) - (sx1 - 1, R1)
fouth:  lda     e0
        sta     lx0
        lda     e0+1
        sta     lx0+1
        sec
        lda     e1
        sbc     #1
        sta     lx1
        lda     e1+1
        sbc     #0
        sta     lx1+1
        lda     frt,x
        sta     ly0
        lda     frt+1,x
        sta     ly0+1
        lda     frt+2,x
        sta     ly1
        lda     frt+3,x
        sta     ly1+1
; line (lx0, ly0) - (lx1, ly1) with faceW visibility: llac0 / llac1 at the end points, then line
fhline: lda     lx0
        sta     ax
        lda     lx0+1
        sta     ax+1
        jsr     facc
        jsr     savlac0
        lda     lx1
        sta     ax
        lda     lx1+1
        sta     ax+1
        jsr     facc
        ldx     #2
:       lda     lac,x
        sta     llac1,x
        dex
        bpl     :-
        jmp     line

; pattern line 'v' (pent: u, ca, cb)
fvl:    lda     pent+1
        jsr     fpos
        lda     pent+2
        ldx     pent+3
        jsr     frow
        sta     ly0
        stx     ly0+1
        lda     pent+4
        ldx     pent+5
        jsr     frow
        sta     ly1
        stx     ly1+1
        jmp     vline_r

; pattern line 'h' (pent: u0, u1, c)
fhl:    lda     pent+1
        jsr     fpos
        lda     ax
        sta     lx0
        lda     ax+1
        sta     lx0+1
        lda     pent+3
        ldx     pent+4
        jsr     frow
        sta     ly0
        stx     ly0+1
        lda     pent+2
        jsr     fpos
        lda     ax
        sta     lx1
        lda     ax+1
        sta     lx1+1
        lda     pent+6          ; class at u1 (pdisp: = pent+3/4 for "h", from the next record for "d")
        ldx     pent+7
        jsr     frow
        sta     ly1
        stx     ly1+1
        jmp     fhline

; point t = A: ax = vx = sx0 + floor(n t / 256), lac (w) = W0 + floor((W1 - W0) t / 256); qb = t
fpos:   sta     ftt
        jsr     qset
        lda     fn+1
        ldy     fn
        jsr     fmul
        clc
        lda     e0
        adc     fr
        sta     ax
        sta     vx
        lda     e0+1
        adc     fr+1
        sta     ax+1
        sta     vx+1
        lda     fdw2+1          ; |W1 - W0| t / 256; negative: - ceil
        ldy     fdw2
        jsr     fmulu
        bit     fdws
        bpl     :+
        lda     fb0
        cmp     #1
        lda     fr
        adc     #0
        tax
        lda     fr+1
        adc     #0
        tay
        sec
        lda     #0
        stx     fr
        sbc     fr
        sta     fr
        lda     #0
        sty     fr+1
        sbc     fr+1
        sta     fr+1
:       clc
        lda     e0+2
        adc     fr
        sta     lac+1
        lda     e0+3
        adc     fr+1
        sta     lac+2
        rts

; class A:X -> A:X = row R0(c) + floor((R1(c) - R0(c)) t / 256) of the point t = ftt (qb); keeps lac
frow:   sta     rc
        stx     rc+1
        jsr     fcls
        sec
        lda     frt+2,x
        sbc     frt,x
        tay
        lda     frt+3,x
        sbc     frt+1,x
        jsr     fmul
        clc
        lda     frt,x
        adc     fr
        pha
        lda     frt+1,x
        adc     fr+1
        tax
        pla
        rts

; class rc -> X = offset of its rows R0 / R1 (rowOf at W0 / W1) in frt; computes them on a miss (3 entries; full:
; the last one is replaced); keeps lac and the factor ftt
fcls:   ldy     #0
        ldx     #0
:       cpy     fcn
        beq     fcls_m
        lda     rc
        cmp     fccl,y
        bne     :+
        lda     rc+1
        cmp     fcch,y
        beq     fcls_h
:       iny
        inx
        inx
        inx
        inx
        bne     :--
fcls_m: cpy     #3
        bcc     :+
        dey
        dex
        dex
        dex
        dex
        dec     fcn
:       inc     fcn
        lda     rc
        sta     fccl,y
        lda     rc+1
        sta     fcch,y
        stx     fsx
        lda     lac+1
        sta     fsv
        lda     lac+2
        sta     fsv+1
        jsr     fw0
        jsr     rowof
        ldx     fsx
        lda     rwy
        sta     frt,x
        lda     rwy+1
        sta     frt+1,x
        jsr     fw1
        jsr     rowof
        ldx     fsx
        lda     rwy
        sta     frt+2,x
        lda     rwy+1
        sta     frt+3,x
        lda     fsv
        sta     lac+1
        lda     fsv+1
        sta     lac+2
        lda     ftt             ; rowof changed the factor
        jsr     qset
        ldx     fsx
fcls_h: rts

; fr = floor(v t / 256), v = A:Y (signed 16 bit), t = qb (qset done); keeps X, Y
fmul:   jsr     fmulu
        bit     ffh             ; v < 0: - 65536 t
        bpl     :+
        sec
        lda     fr+1
        sbc     qb
        sta     fr+1
:       rts

; fb0, fr = v t (24 bit), v = A:Y (unsigned 16 bit), t = qb; keeps X, Y
fmulu:  stx     fsx
        sta     ffh
        QPART                   ; low byte * t
        sta     fr
        lda     qt0
        sta     fb0
        ldy     ffh
        QPART                   ; high byte * t
        tax
        clc
        lda     qt0
        adc     fr
        sta     fr
        txa
        adc     #0
        sta     fr+1
        ldx     fsx
        rts

        .include "pit.s"
