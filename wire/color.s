; dbew W5 depth colours (docs/specs/W1-wireframe.md "Depth colours (W5)"; normative: colorize(), colorIndex() and the marks
; of blit() in tools/js/core/wire.js). Render side; the attribute transfer is xfer.s (xattr). Included by render.s.
;
; GEOMSET (clgeo, clexr): colour table -> clt, chi table, row pointers exrl/exrh of the work area (DWG, VW * AH bytes, zero
; between frames), blit sites on / off. Per frame (cl_on bit 7): rcol0 (after rspr) resets the mark ranges elo/ehi and
; computes the ramp index colc[c] of every cell column (chi[largest W high byte of its columns]). The blits store spc = ramp index + 1 of the sprite into the cells of the bytes they write (mode
; file, patched sites); later sprites are nearer (painter order, ascending W), so the last value is the smallest index.
; rcol2 (after rdraw): W4 cells completely inside an opening get bit 7. The transfer reads the marks inside [elo, ehi)
; of each row, writes the exceptions and clears the marks.
        .segment XFERXSEG

ch      = W3V+84        ; rcol2: largest OYT / smallest OYB of the cell
cl      = W3V+85
c2l     = W3V+86        ; rcol2: layer-2 ramp index of the cell (layer2 = "depth"), $FF: fixed layer-2 colour
cx0     = W3V+87        ; temporaries
cc      = W3V+88        ; cell column
spc     = W3V+89        ; blit: ramp index + 1 of the sprite (stored by the blit sites)
cl_n    = clt+0
cl_l2   = clt+1
cl_ah   = clt+4
cl_thr  = clt+5         ; (clgeo reads them as clt+4 + i)
cl_ramp = clt+12

        .segment LDRSEG
; ---------------------------------------------------------------- W5: colour table at DWG header 36/37 (0 = none), ZP0 = DWG
; (GEOMSET; loader)
clgeo:  lda     #0
        sta     cl_on
        ldy     #36
        lda     (ZP0),y
        sta     ZP1
        iny
        lda     (ZP0),y
        tax
        ora     ZP1
        beq     clg_p
        clc
        lda     ZP1
        adc     ZP0
        sta     ZP1
        txa
        adc     ZP0+1
        sta     ZP1+1
        ldy     #CTAB-1
:       lda     (ZP1),y
        sta     clt,y
        dey
        bpl     :-
        clc                     ; work area right behind the table
        lda     ZP1
        adc     #CTAB
        sta     clwk
        lda     ZP1+1
        adc     #0
        sta     clwk+1
        ldx     #0              ; chi[h] = number of thresholds t_i (i < n) with h < t_i
clg_h:  ldy     #0
:       iny
        cpy     cl_n
        bcs     :+
        txa
        cmp     cl_thr-1,y
        bcc     :-
:       dey
        tya
        sta     chi,x
        inx
        bne     clg_h
        jsr     clexr           ; row pointers of the work area
        jsr     clfmk           ; floor marks per cell row
        dec     cl_on           ; $FF: colour on
        ldx     #$20            ; blit sites of the mode file on: jsr, branch offset 0
        lda     #0
        beq     clg_w
clg_p:  ldx     #$2C            ; off: bit abs, branch over the mark store
        lda     #CLSKIP
clg_w:  CLSITES
        rts

; ---------------------------------------------------------------- per frame, before rdraw
        .segment XFERSEG        ; (code space)
rcol0:  bit     cl_on           ; (before the floor dots: their marks need the ranges reset first)
        bpl     rc0_r
        jsr     clrng           ; mark ranges empty
        ldy     #0              ; colc[c] = chi[largest W high byte of the columns PPC c ... PPC c + PPC - 1]
rc0_c:  CMAXH                   ; A = largest high byte, X = first column of the next cell (mode file)
        stx     cx0
        tax
        lda     chi,x
        ldx     cx0
        sta     colc,y
        iny
        cpy     d_vw
        bne     rc0_c
rc0_r:  rts

; ---------------------------------------------------------------- W5 floor marks (spec "Floor colours"; model floorMark)
        .segment XFERXSEG
fmk:    .res    MAXAH           ; per cell row: ramp index + 1 of the floor W at the top row of the cell (0: none)
pmc:    .res    1
pmv:    .res    1

; start of the frame (rflinit): mark ranges empty
clrng:  bit     cl_on
        bpl     clrng_r
        ldx     cl_ah
:       lda     #$FF
        sta     elo-1,x
        lda     #0
        sta     ehi-1,x
        dex
        bne     :-
clrng_r:rts

; floor pixel (ax, ay): pfmk_a; byte column zxb, row zly: pfmk_x (lxflush); A = cell column, Y = row: pfmk
; mark = min(mark, fmk[row >> 3]) (marks hold ramp index + 1, 0 = none), mark range of the row; ZP0 / ZP1 kept, zpp+1
; used (its low byte stays 0)
pfmk_a: lda     ax
        lsr
        lsr
.if !LIBMODE
        lsr                     ; hires: 8 columns per cell
.endif
        ldy     ay
        jmp     pfmk
pfmk_x: lda     zxb
        ldy     zly
pfmk:   bit     cl_on
        bpl     pfmk_r
        sta     pmc
        tya
        lsr
        lsr
        lsr
        tax
        lda     fmo             ; ladders: the mark of the ladder (ladder.s), else the row's floor mark
        bne     :+
        lda     fmk,x
        beq     pfmk_r
:       sta     pmv
        lda     exrh,x          ; (zpp low byte stays 0, as plot expects: Y = row low + column)
        sta     zpp+1
        lda     exrl,x
        clc
        adc     pmc
        tay
        bcc     :+
        inc     zpp+1
:       lda     (zpp),y
        beq     :+
        cmp     pmv
        bcc     pfmk_r
        beq     pfmk_r
:       lda     pmv
        sta     (zpp),y
        lda     pmc
        cmp     elo,x
        bcs     :+
        sta     elo,x
:       ldy     pmc
        iny
        tya
        cmp     ehi,x
        bcc     pfmk_r
        sta     ehi,x
pfmk_r: rts

; X = cell row: mark range of the row includes the cells b_bf ... b_bl; keeps X, Y
        .segment LOWSEG         ; (code space; bank 0, common RAM)
xext:   lda     b_bf
        cmp     elo,x
        bcs     :+
        sta     elo,x
:       lda     b_bl
        cmp     ehi,x
        bcc     :+
        adc     #0              ; C = 1: b_bl + 1
        sta     ehi,x
:       rts

        .segment LDRSEG
; GEOMSET (ZP0 = DWG): fmk[r] = chi[W >> 8] + 1, W = ((y << 8) - hz256) * 4096 / c_floor (floor division, <= 65535),
; y = 8 r (top row of the cell); 0 if (y << 8) <= hz256 (row at or above the horizon)
clfmk:  ldx     #0
clf_l:  stx     cx0
        txa
        asl
        asl
        asl
        sta     cc              ; y
        ldy     #28             ; num = y * 256 - hz256
        sec
        lda     #0
        sbc     (ZP0),y
        sta     pmc             ; num low
        iny
        lda     cc
        sbc     (ZP0),y
        sta     pmv             ; num high
        bmi     clf_0
        ora     pmc
        beq     clf_0
        lda     #0              ; un = num * 4096 (40 bit)
        sta     un
        sta     un+4
        lda     pmc
        asl
        asl
        asl
        asl
        sta     un+1
        lda     pmc
        lsr
        lsr
        lsr
        lsr
        sta     un+2
        lda     pmv
        asl
        asl
        asl
        asl
        ora     un+2
        sta     un+2
        lda     pmv
        lsr
        lsr
        lsr
        lsr
        sta     un+3
        ldy     #32             ; ud = c_floor
        lda     (ZP0),y
        sta     ud
        iny
        lda     (ZP0),y
        sta     ud+1
        lda     #0
        sta     ud+2
        lda     un+2            ; quotient >= 65536 (un >> 16 >= ud): W = 65535
        cmp     ud
        lda     un+3
        sbc     ud+1
        lda     un+4
        sbc     ud+2
        bcs     clf_m
        jsr     udiv
        ldx     uq+1
        jmp     clf_c
clf_m:  ldx     #$FF
clf_c:  lda     chi,x
        clc
        adc     #1
        bne     :+
clf_0:  lda     #0
:       ldx     cx0
        sta     fmk,x
        inx
        cpx     cl_ah
        jne     clf_l
        rts

; GEOMSET: row pointers exrl/exrh of the work area (clwk + r * VW, r < AH)
clexr:  ldx     #0
        lda     clwk
        ldy     clwk+1
cle_l:  sta     exrl,x
        pha
        tya
        sta     exrh,x
        pla
        clc
        adc     d_vw
        bcc     :+
        iny
:       inx
        cpx     cl_ah
        bne     cle_l
        rts
        .segment XFERXSEG

; ---------------------------------------------------------------- per frame, after rdraw: W4 cells inside an opening (bit 7)
; cell c (only the cells inside [cmin, cmax]: c = ceil(cmin / PPC) ... floor((cmax + 1) / PPC) - 1): all its columns are
; clip columns (OCEL <> 0); rows r with max OYT <= 8 r and min(8 r + 8, VH) <= min OYB
rc2_q:  rts
rcol2:  bit     cl_on
        bpl     rc2_q
        lda     w4f
        beq     rc2_q
        lda     cl_l2
        cmp     #$FF
        beq     rc2_q           ; no layer-2 colour ($FF)
        ldx     #$FF            ; c2l = $FF (fixed colour; "depth" sets it per cell)
        stx     c2l
        cmp     #$FE
        beq     :+              ; layer2 = "depth" ($FE)
        ldx     cl_n            ; ramp[n] = layer-2 colour (colc = n: cell column mostly inside an opening)
        sta     cl_ramp,x
:
        lda     cmax            ; cx0 = end cell (cmax + 1) / PPC
        sec
        adc     #0
        CELLDIV
        sta     cx0
        lda     cmin            ; Y = first cell
        clc
        adc     #PPC-1
        CELLDIV
        tay
rc2_c:  cpy     cx0
        bcs     rc2_q
        sty     cc
        tya
        CELLX                   ; A = PPC c (mode file)
        tax
        lda     #0              ; ch = largest OYT, cl = smallest OYB
        sta     ch
        lda     #$FF
        sta     cl
rc2_x:  lda     OCEL,x
        jeq     rc2_n
        lda     OYT,x
        cmp     ch
        bcc     :+
        sta     ch
:       lda     OYB,x
        cmp     cl
        bcs     :+
        sta     cl
:       inx
        txa
        and     #PPC-1
        bne     rc2_x
        bit     cl_l2           ; layer2 = "depth" ($FE; colours are < $80): c2l = chi[largest OW2 high byte of the cell]
        bpl     rc2_f
        lda     #0
        sta     c2l
:       dex
        lda     OW2H,x
        cmp     c2l
        bcc     :+
        sta     c2l
:       txa
        and     #PPC-1
        bne     :--
        ldx     c2l
        lda     chi,x
        sta     c2l
rc2_f:  lda     cl              ; r1 = AH if min OYB = VH, else min OYB >> 3
        cmp     d_vh
        lda     cl_ah
        bcs     :+
        lda     cl
        lsr
        lsr
        lsr
:       sta     cl
        lda     ch              ; r0 = (max OYT + 7) >> 3
        clc
        adc     #7
        lsr
        lsr
        lsr
        tax
        sty     b_bf
        sty     b_bl
        stx     ch              ; inside rows r1 - r0 > AH / 2 -> colc = n, marks ($80 | old index + 1, or a nearer
                                ; sprite mark) only on the rows outside
        txa
        eor     #$FF
        sec
        adc     cl
        bmi     rc2_r0
        asl
        cmp     cl_ah
        bcc     rc2_r0
        beq     rc2_r0
        lda     colc,y          ; zt = column index + 1
        adc     #0              ; C = 1
        sta     zt
        lda     cl_n            ; colc = n (fixed colour) or c2l ("depth")
        cmp     c2l
        bcc     :+
        lda     c2l
:       sta     colc,y
        ldx     #0
rc2_il: cpx     ch
        bcc     rc2_im
        cpx     cl
        bcc     rc2_in
rc2_im: lda     exrl,x
        sta     ZP0
        lda     exrh,x
        sta     ZP0+1
        lda     (ZP0),y         ; sprite mark m (nearer: m < zt) stays, else the column index
        beq     :+
        cmp     zt
        bcc     rc2_iw
:       lda     zt
rc2_iw: ora     #$80
        sta     (ZP0),y
        jsr     xext
rc2_in: inx
        cpx     cl_ah
        bcc     rc2_il
        jmp     rc2_n
rc2_r0: cpx     cl
        bcs     rc2_n
        lda     exrl,x
        sta     ZP0
        lda     exrh,x
        sta     ZP0+1
        lda     (ZP0),y         ; sprite mark m (0: none) -> $80 | min(m, c2l + 1); fixed colour (c2l = $FF): $80 | m
        clc
        sbc     #0              ; m - 1 (m = 0: $FF)
        cmp     c2l
        bcc     :+
        lda     c2l
:       clc
        adc     #1
        ora     #$80
        sta     (ZP0),y
        jsr     xext
        inx
        bne     rc2_r0
rc2_n:  iny
        jmp     rc2_c
