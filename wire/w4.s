; dbew render: W4 openings (docs/specs/W1-wireframe.md "Openings (W4)"; normative: openings(), edges() with layer 2,
; decorate(), blit() in tools/js/core/wire.js). Included by render.s (segment XFERX).
;
; Faces whose style has an opening are occluding in the depth pass (face_in: zocc bit 7). The first MAXZF faces of the
; depth pass are kept (zfpush). ropen: clip columns of the opening faces (cell number, first / end row of the opening),
; then rz2: layer 2 (nearest surface behind, without the opening faces of the same cell). redges2: edge pass of layer 2.
; vis2 / lx_w4 / the blit line masks (mode file): visibility behind an opening, only inside its rows.
; Buffers $9600-$9F0F behind the frame buffer (GEOMSET: VW * VH <= $1600 and NC <= 256 when the DWG has openings, so a
; column fits in X).

W4B     = $9600
OCEL    = W4B           ; per column: cell number of its opening (0 = no clip column)
OYT     = W4B+$100      ; first visible row of the opening
OYB     = W4B+$200      ; end row (exclusive)
OW2L    = W4B+$300      ; layer 2: W, plane id
OW2H    = W4B+$400
OID2    = W4B+$500
MAXZF   = 48            ; kept faces of the depth pass (structure of arrays)
Z0L     = W4B+$600
Z0H     = Z0L+MAXZF
ZW0L    = Z0L+2*MAXZF
ZW0H    = Z0L+3*MAXZF
Z1L     = Z0L+4*MAXZF
Z1H     = Z0L+5*MAXZF
ZW1L    = Z0L+6*MAXZF
ZW1H    = Z0L+7*MAXZF
ZID     = Z0L+8*MAXZF
ZCEL    = Z0L+9*MAXZF
ZSTY    = Z0L+10*MAXZF  ; ... $9E0F
VM2     = $9E10         ; blit: visibility behind an opening per destination byte (128)
LVM     = $9E90         ; blit: visibility mask of the current line (128)

        .segment XFERSEG        ; $B007-$B3FF (lib file, bank 1 RAM below $C000)
; ---------------------------------------------------------------- per frame (from w2pose; ZP1 = style table)
w4pose: lda     #0
        sta     nzf
        sta     cellN
        ldy     #1
        lda     (ZP1),y
        and     #1
        sta     w4on
        rts

; GEOMSET of a DWG with openings (loader; ZP1 = style table): opst[s] = $80 if style s has an opening (record at
; 6 + 2 NSTY + 6 (s - 1)), no clip columns of a last frame (cmin = $FF). OCEL ($9600-$96FF) is cleared with the frame
; buffer area by the first VIEW (wv_render; the loader lies there).
        .segment LDRSEG
w4geo:  ldy     #0
        sty     opst
        lda     (ZP1),y
        sta     nsty
        asl
        clc
        adc     #6
        tay
        ldx     #1
w4p_l:  cpx     nsty
        beq     :+
        bcs     w4p_z
:       lda     (ZP1),y         ; u0 < u1
        iny
        cmp     (ZP1),y
        lda     #0
        bcs     :+
        lda     #$80
:       sta     opst,x
        iny
        iny
        iny
        iny
        iny
        inx
        bne     w4p_l
w4p_z:  cpx     #32
        bcs     w4p_e
        lda     #0
        sta     opst,x
        inx
        bne     w4p_z
w4p_e:  lda     #$FF
        sta     cmin
        rts
        .segment XFERSEG

; keep the face e0, e1, fid, fsty (zocc bit 7: opening -> cell number of the current cell)
zfpush: ldx     nzf
        cpx     #MAXZF
        bcs     :++
        lda     e0
        sta     Z0L,x
        lda     e0+1
        sta     Z0H,x
        lda     e0+2
        sta     ZW0L,x
        lda     e0+3
        sta     ZW0H,x
        lda     e1
        sta     Z1L,x
        lda     e1+1
        sta     Z1H,x
        lda     e1+2
        sta     ZW1L,x
        lda     e1+3
        sta     ZW1H,x
        lda     fid
        sta     ZID,x
        lda     fsty
        sta     ZSTY,x
        lda     #0
        bit     zocc
        bpl     :+
        lda     ccell
        bne     :+
        inc     cellN
        lda     cellN
        sta     ccell
:       sta     ZCEL,x
        inc     nzf
:       rts

; ---------------------------------------------------------------- clip columns and layer 2
ropen:  lda     #0
        sta     w4f
        lda     w4on
        beq     ropen_r
        lda     cellN           ; any opening face kept?
        beq     ropen_r
        ldx     cmin            ; OCEL = 0: only the clip columns of the last frame (OCEL is zero elsewhere;
        cpx     #$FF            ; the first VIEW clears all, GEOMSET: cmin = $FF)
        beq     :++
        lda     #0
:       sta     OCEL,x
        cpx     cmax
        inx
        bcc     :-
:       lda     #$FF
        sta     cmin
        sta     gyb
        lda     #0
        sta     cmax
        sta     o_k
        sta     gyt
ropen_l:
        ldx     o_k
        cpx     nzf
        bcs     ropen_z
        lda     ZCEL,x
        beq     :+
        sta     o_cel
        jsr     oface
:       inc     o_k
        bne     ropen_l
ropen_z:
        lda     cmax
        cmp     cmin
        bcc     ropen_r
        lda     #1
        sta     w4f
        jmp     rz2
ropen_r:
        rts

; face X of the list -> e0, e1, fid
zfload: lda     Z0L,x
        sta     e0
        lda     Z0H,x
        sta     e0+1
        lda     ZW0L,x
        sta     e0+2
        lda     ZW0H,x
        sta     e0+3
        lda     Z1L,x
        sta     e1
        lda     Z1H,x
        sta     e1+1
        lda     ZW1L,x
        sta     e1+2
        lda     ZW1H,x
        sta     e1+3
        lda     ZID,x
        sta     fid
        rts

; opening face X (cell o_cel): its clip columns
oface:  jsr     zfload
        ldy     #0              ; no column of the face span with idb = fid (hidden face) -> no clip column, skip
        lda     e0+1            ; x = max(sx0, 0) ... min(sx1, NC) - 1 (the depth pass kept only faces inside)
        bmi     :+
        ldy     e0
:       lda     e1+1
        bne     :+
        lda     e1
        cmp     d_nc
        bcc     :++
:       lda     d_nc
:       sta     zt
        tya
        tax
:       lda     idb,x
        cmp     fid
        beq     :+
        inx
        cpx     zt
        bne     :-
        rts
:       ldx     o_k
        lda     ZSTY,x          ; opening record: style table + 6 + 2 NSTY + 6 (style - 1)
        sec
        sbc     #1
        sta     zt
        asl
        adc     zt
        asl
        adc     #6
        sta     zt
        lda     nsty
        asl
        adc     zt
        tay
        lda     stab
        sta     ZP0
        lda     stab+1
        sta     ZP0+1
        ldx     #0
:       lda     (ZP0),y         ; u0, u1, c(v1), c(v0)
        sta     o_u0,x
        iny
        inx
        cpx     #6
        bne     :-
        jsr     ddw
        jsr     colpre
        lda     o_u0            ; xa = colOf(u0), xb = colOf(u1)
        jsr     colof
        lda     cx
        sta     o_xa
        lda     cx+1
        sta     o_xa+1
        lda     o_u1
        jsr     colof
        lda     cx
        sta     o_xb
        lda     cx+1
        sta     o_xb+1
        lda     o_xb+1          ; x0 = max(xa, 0), x1 = min(xb, NC - 1); nothing if x0 > x1
        bmi     oface_r
        lda     o_xa
        cmp     d_nc
        lda     o_xa+1
        sbc     d_nc+1
        bpl     oface_r         ; xa >= NC (|values| < 32768)
        lda     o_xa+1
        bpl     :+
        lda     #0
        beq     :++
:       lda     o_xa
:       sta     o_x0
        lda     o_xb
        cmp     d_nc
        lda     o_xb+1
        sbc     d_nc+1
        bcc     :+
        ldx     d_nc
        dex
        txa
        jmp     :++
:       lda     o_xb
:       sta     o_x1
        cmp     o_x0
        bcc     oface_r
        lda     o_xa            ; rows of the top / bottom line at xa and xb
        sta     ax
        lda     o_xa+1
        sta     ax+1
        ldx     #0
        jsr     orows
        lda     o_xb
        sta     ax
        lda     o_xb+1
        sta     ax+1
        ldx     #2
        jsr     orows
        ldx     #4              ; DDA start of the bottom line -> state B (ob_*), then of the top line (lr, o_y)
        jsr     odds
        jsr     osave
        ldx     #0
        jsr     odds
        jmp     odda
oface_r:
        rts

; faceW at ax -> rows of c(v1) -> o_ta + X, c(v0) -> o_ta + 4 + X  (o_ta, o_tb, o_ba, o_bb)
orows:  stx     o_t
        jsr     facc
        lda     o_ct
        sta     rc
        lda     o_ct+1
        sta     rc+1
        jsr     rowof
        ldx     o_t
        lda     rwy
        sta     o_ta,x
        lda     rwy+1
        sta     o_ta+1,x
        lda     o_cb
        sta     rc
        lda     o_cb+1
        sta     rc+1
        jsr     rowof
        ldx     o_t
        lda     rwy
        sta     o_ba,x
        lda     rwy+1
        sta     o_ba+1,x
        rts

; DDA start of line X = 0 (o_ta -> o_tb) / 4 (o_ba -> o_bb) at column o_x0: y(x) = ya + floor((2 (x - xa) d + n) / 2n);
; -> o_y, lr (remainder), lD (2n), lst (2d), ldd (d) (n = 0: y = ya, no steps)
odds:   lda     o_ta,x
        sta     o_ya
        lda     o_ta+1,x
        sta     o_ya+1
        sec                     ; d = yb - ya
        lda     o_tb,x
        sbc     o_ya
        sta     ldd
        lda     o_tb+1,x
        sbc     o_ya+1
        sta     ldd+1
        sec                     ; n = xb - xa
        lda     o_xb
        sbc     o_xa
        sta     ln
        lda     o_xb+1
        sbc     o_xa+1
        sta     ln+1
        ora     ln
        bne     :+
        sta     ldd
        sta     ldd+1
        sta     lst
        sta     lst+1
        sta     lst+2
        sta     lr
        sta     lr+1
        sta     lr+2
        sta     lD+1
        sta     lD+2
        lda     #1
        sta     lD
        lda     o_ya
        sta     o_y
        lda     o_ya+1
        sta     o_y+1
        rts
:       sec                     ; t = x0 - xa
        lda     o_x0
        sbc     o_xa
        sta     lt
        lda     #0
        sbc     o_xa+1
        sta     lt+1
        jsr     dsetup
        clc
        lda     o_ya
        adc     uq
        sta     o_y
        lda     o_ya+1
        adc     uq+1
        sta     o_y+1
        rts

; state of the bottom line: B = (lr, lst, o_y, ldd+1)
osave:  ldx     #2
:       lda     lr,x
        sta     ob_r,x
        lda     lst,x
        sta     ob_s,x
        dex
        bpl     :-
        lda     o_y
        sta     ob_y
        lda     o_y+1
        sta     ob_y+1
        lda     ldd+1
        sta     ob_d
        rts

        .segment LIBSEG         ; (render only, I/O off; was XFERX until the set-up loader freed CODE)
; columns o_x0 ... o_x1 without the frame columns xa, xb (2026-11-29) with idb[x] = fid: OCEL, layer 2 empty, OYT = clamp(top + 1), OYB = clamp(bottom); both lines
; step per column (top: lr, lst, o_y, ldd; bottom: ob_*; same 2n = lD)
.macro  OCLAMP  vlo, vhi        ; A = clamp(vhi:vlo, 0 ... VH)
        .local  c0, ch, ce
        lda     vhi
        bmi     c0
        bne     ch
        lda     vlo
        cmp     d_vh
        bcc     ce
ch:     lda     d_vh
        bne     ce
c0:     lda     #0
ce:
.endmacro
.macro  OSTEP   sr, sst, sy, sds
        .local  osp, osn, osi
        clc
        lda     sr
        adc     sst
        sta     sr
        lda     sr+1
        adc     sst+1
        sta     sr+1
        lda     sr+2
        adc     sst+2
        sta     sr+2
        bit     sds
        bmi     osn
osp:    sec                     ; d >= 0: r >= 2n -> r - 2n, y + 1
        lda     sr
        sbc     lD
        sta     o_t
        lda     sr+1
        sbc     lD+1
        sta     o_b
        lda     sr+2
        sbc     lD+2
        bcc     osi
        sta     sr+2
        lda     o_b
        sta     sr+1
        lda     o_t
        sta     sr
        inc     sy
        bne     osp
        inc     sy+1
        jmp     osp
osn:    lda     sr+2             ; d < 0: r < 0 -> r + 2n, y - 1
        bpl     osi
        clc
        lda     sr
        adc     lD
        sta     sr
        lda     sr+1
        adc     lD+1
        sta     sr+1
        lda     sr+2
        adc     lD+2
        sta     sr+2
        lda     sy
        bne     :+
        dec     sy+1
:       dec     sy
        jmp     osn
osi:
.endmacro
odda:   lda     ob_s            ; both opening lines horizontal (2d = 0): no DDA steps (y constant), patched jmp
        ora     ob_s+1
        ora     ob_s+2
        ora     lst
        ora     lst+1
        ora     lst+2
        beq     :+
        lda     #$2C            ; bit abs: steps
        bne     :++
:       lda     #$4C            ; jmp: skip the steps
:       sta     odj
        lda     o_xb+1          ; frame columns xa, xb (outline) are no clip columns: xb inside -> end at xb - 1
        bne     odda_1
        lda     o_xb
        cmp     o_x1
        bne     odda_1
        cmp     o_x0
        beq     odda_r          ; only column xb
        dec     o_x1
odda_1: ldx     o_x0
        lda     o_xa+1          ; xa < 0: column 0 lies inside
        bne     odda_l
        cpx     o_x1
        beq     odda_r          ; only column xa
        jmp     odj             ; xa >= 0: skip column xa, DDA step
odda_r: rts
odda_l: lda     idb,x
        cmp     fid
        bne     odda_s
        lda     o_cel
        sta     OCEL,x
        lda     #0
        sta     OW2L,x
        sta     OW2H,x
        sta     OID2,x
        cpx     cmin
        bcs     :+
        stx     cmin
:       cpx     cmax
        bcc     :+
        stx     cmax
:       clc                     ; top + 1
        lda     o_y
        adc     #1
        sta     o_ya
        lda     o_y+1
        adc     #0
        sta     o_ya+1
        OCLAMP  o_ya, o_ya+1
        sta     OYT,x
        cmp     gyt             ; gyt = max OYT, gyb = min OYB over all clip columns (blit)
        bcc     :+
        sta     gyt
:       OCLAMP  ob_y, ob_y+1
        sta     OYB,x
        cmp     gyb
        bcs     :+
        sta     gyb
:
odda_s: cpx     o_x1
        jeq     odda_e
odj:    jmp     odda_k          ; patched: jmp / bit
        OSTEP   lr, lst, o_y, ldd+1
        OSTEP   ob_r, ob_s, ob_y, ob_d
odda_k: inx
        jmp     odda_l
odda_e: rts

; layer 2: per kept face (face order) the columns of its span inside [cmin, cmax], clip columns of another cell:
; w = acc >> 8 > OW2 -> OW2, OID2 (strict: the first face wins ties)
rz2:    lda     #0
        sta     o_k
rz2_l:  ldx     o_k
        cpx     nzf
        bcc     :+
        rts
:       sec                     ; x1 = min(sx1 - 1, cmax)
        lda     Z1L,x
        sbc     #1
        sta     o_x1
        lda     Z1H,x
        sbc     #0
        jmi     rz2_n
        bne     rz2_c1
        lda     o_x1
        cmp     cmax
        bcc     :+
rz2_c1: lda     cmax
        sta     o_x1
:       lda     Z0H,x           ; x0 = max(sx0, cmin)
        bmi     rz2_c0
        jne     rz2_n
        lda     Z0L,x
        cmp     cmin
        bcs     :+
rz2_c0: lda     cmin
:       sta     o_x0
        lda     o_x1
        cmp     o_x0
        bcc     rz2_n
        jsr     zfload          ; dW and acc at x0 as in the depth pass
        jsr     ddw
        lda     o_x0
        sta     ax
        lda     #0
        sta     ax+1
        jsr     facc
        ldx     o_k
        lda     ZCEL,x
        sta     o_cel
        ldx     o_x0
rz2_x:  lda     OCEL,x
        beq     rz2_s
        cmp     o_cel
        beq     rz2_s
        lda     OW2L,x
        cmp     lac+1
        lda     OW2H,x
        sbc     lac+2
        bcs     rz2_s
        lda     lac+1
        sta     OW2L,x
        lda     lac+2
        sta     OW2H,x
        lda     fid
        sta     OID2,x
rz2_s:  cpx     o_x1
        beq     rz2_n
        clc
        lda     lac
        adc     fdw
        sta     lac
        lda     lac+1
        adc     fdw+1
        sta     lac+1
        lda     lac+2
        adc     fdw+2
        sta     lac+2
        inx
        jmp     rz2_x
rz2_n:  inc     o_k
        jmp     rz2_l

; ---------------------------------------------------------------- edge pass of layer 2 (clip columns cmin ... cmax)
redges2:
        lda     w4f
        bne     :+
        rts
:       lda     cmin
        sta     o_x
        lda     #$FF            ; no column in o_t / o_b yet
        sta     c2x
re2_l:  ldx     o_x
        lda     OCEL,x
        jeq     re2_n
        lda     OID2,x
        sta     o_id
        beq     re2_p
        cpx     c2x             ; o_t / o_b of x already there (pair test of x - 1)
        beq     :+
        jsr     cls2            ; top and bottom of column x
:
        lda     o_t
        sta     o_tc
        lda     o_b
        sta     o_bc
        lda     o_tc
        cmp     #255
        beq     :+
        ldx     o_x
        jsr     plot2
:       lda     o_bc
        cmp     #255
        beq     re2_p
        ldx     o_x
        jsr     plot2
re2_p:  ldx     o_x             ; pair (x, x + 1) of two clip columns
        cpx     cmax
        jeq     re2_e
        lda     OCEL+1,x
        jeq     re2_n
        lda     OID2+1,x
        sta     o_id1
        lda     o_id
        beq     re2_d
        cmp     o_id1
        bne     re2_d
        inx                     ; same plane: rows strictly between the tops / bottoms, column x
        jsr     cls2
        ldx     o_tc            ; tops: 255 -> -1, biased by + 1
        inx
        stx     o_a
        ldx     o_t
        inx
        stx     o_bv
        jsr     spanb
        lda     o_bc            ; bottoms: 255 -> VH, biased by + 1
        cmp     #255
        bne     :+
        lda     d_vh
:       clc
        adc     #1
        sta     o_a
        lda     o_b
        cmp     #255
        bne     :+
        lda     d_vh
:       clc
        adc     #1
        sta     o_bv
        jsr     spanb
        jmp     re2_n
re2_d:  lda     o_id            ; other plane: vertical edge in the column with the larger w
        ora     o_id1
        beq     re2_n
        ldx     o_x
        lda     OW2L,x
        cmp     OW2L+1,x
        lda     OW2H,x
        sbc     OW2H+1,x
        bcs     :+
        inx
:       stx     o_xe
        jsr     cls2
        jsr     r2rows
        ldx     o_xe
        jsr     vr2
thj2 = *                        ; thick edges (thgeo): jmp thk2; off: jmp re2_n
        jmp     re2_n
re2_n:  ldx     o_x
        cpx     cmax
        beq     re2_e
        inc     o_x
        jmp     re2_l
re2_e:  rts

; pixel row A in column X if inside its opening rows (direct; PX8 of the mode file: byte, mask)
plot2:  cmp     OYT,x
        bcc     plot2_e
        cmp     OYB,x
        bcs     plot2_e
        sta     o_a
        PX8                     ; X = column -> X = byte, zt = mask
        stx     o_bv
        ldy     o_a
        lda     rowh,y
        sta     zpp+1
        lda     rowl,y
        clc
        adc     o_bv
        tay
        bcc     :+
        inc     zpp+1
:       lda     (zpp),y
        ora     zt
        sta     (zpp),y
        lda     o_bv            ; row group bit
        lsr
        lsr
        lsr
        tax
        ldy     o_a
        lda     gbit,x
        cpx     #8
        bcs     :+
        ora     rgm_l,y
        sta     rgm_l,y
        rts
:       ora     rgm_h,y
        sta     rgm_h,y
plot2_e:
        rts

; rows o_a ... o_bv (inclusive) in column X, clipped to the opening rows [OYT, OYB)
vr2:    lda     OYB,x
        beq     vr2_e
        tay
        dey
        cpy     o_bv
        bcs     :+
        sty     o_bv
:       lda     OYT,x
        cmp     o_a
        bcc     :+
        sta     o_a
:       lda     o_bv
        cmp     o_a
        bcc     vr2_e
        stx     ax
        lda     #0
        sta     ax+1
        jsr     pxcol
        sec
        lda     o_bv
        sbc     o_a
        tax
        inx
        lda     o_a
        jmp     vrun
vr2_e:  rts

; ---------------------------------------------------------------- visibility behind an opening
; x-major line loop (render.s lx_l): invisible pixel in a frame with clip columns. Column = ZP0 + Y - table (idb /
; wl); visible if clip column, row inside its opening and visible in layer 2.
lx_w4:  lda     focc
        beq     :+
        tya
        clc
        adc     ZP0
        sec
        sbc     #<idb
        jmp     :++
:       tya
        clc
        adc     ZP0
        sec
        sbc     #<wl
:       tax
        lda     OCEL,x
        beq     lx_w4n
        lda     zlyh
        bne     lx_w4n
        lda     zly
        cmp     OYT,x
        bcc     lx_w4n
        cmp     OYB,x
        bcs     lx_w4n
        lda     focc
        beq     lx_w4w
        bmi     lx_w4w
        lda     OID2,x
        cmp     fid
        bne     lx_w4n
        jmp     lx_v
lx_w4w: lda     zlac1
        cmp     OW2L,x
        lda     zlac2
        sbc     OW2H,x
        bcc     lx_w4n
        jmp     lx_v
lx_w4n: jmp     lx_s

        .segment LOWSEG         ; bank 0 $1300-$1BFF (dbew.lo; code space)
; vis2: column ax is a clip column and the face (focc, fid, lac) is visible in layer 2 there -> C = 1, X = column
vis2:   lda     w4f
        beq     vis2_n
        lda     ax+1
        bne     vis2_n
        ldx     ax
        lda     OCEL,x
        beq     vis2_n
        lda     focc
        beq     vis2_w          ; non-occluding: faceW >= w2
        bmi     vis2_w          ; opening: faceW >= w2
        lda     OID2,x          ; occluding: id2 = fid
        cmp     fid
        beq     :+
vis2_n: clc
        rts
:       sec
        rts
vis2_w: lda     lac+1
        cmp     OW2L,x
        lda     lac+2
        sbc     OW2H,x
        rts

; biased rows o_a, o_bv (row + 1): rows strictly between them (unbiased) in column o_x
spanb:  lda     o_a
        ldx     o_bv
        cmp     o_bv
        bcc     :+
        stx     o_a
        sta     o_bv
:       lda     o_bv            ; nothing strictly between (max - min < 2): done
        sec
        sbc     o_a
        cmp     #2
        bcc     :+
        lda     o_bv            ; last = max - 2 (biased max - 1 - 1)
        sbc     #2
        sta     o_bv
        ldx     o_x
        jmp     vr2
:       rts

; X = column -> o_t, o_b = YT / YB of the class OW2 >> 7
cls2:   stx     c2x
        lda     OW2L,x
        asl
        lda     OW2H,x
        rol
        tay
        lda     OW2H,x
        asl
        lda     d_yt+1
        adc     #0
        sta     ZP0+1
        lda     d_yt
        sta     ZP0
        lda     (ZP0),y
        sta     o_t
        lda     OW2H,x
        asl
        lda     d_yb+1
        adc     #0
        sta     ZP0+1
        lda     d_yb
        sta     ZP0
        lda     (ZP0),y
        sta     o_b
        rts

        .segment XFERXSEG

