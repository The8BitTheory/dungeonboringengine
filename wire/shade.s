; ================================================================ W5 shade marks and slanted pattern lines
; (2026-11-30, spec "Ladders, stairs, level links"; normative: decorate(), the shade marks of render(), colorize() in wire.js)
; Pattern line records: type byte bits 0-3 type (0 v, 1 h, 2 d), bits 4-6 shade s, bit 7 = the style has shaded lines; a
; "d" line takes two records (the second holds the class at u1). Lines of shaded styles mark the cells of the pixels
; they draw with v = 7 - s in bits 4-6 of the W5 mark (the largest v, the nearest line, wins; low nibble = floor / sprite
; mark as before; a sprite store overwrites the byte). Before rcol2: cells of the top / bottom edge rows of the surfaces
; get v = 7 (shsweep), shade bits cleared in cell columns with W4 clip columns. The transfer (xattr) gives a cell with
; shade bits index min(min(n - 1, max(colc, 7 - v)), m - 1). Hooks: pattern line dispatch (rdeco), lxflush (x-major),
; vline_r (vertical runs), the y-major plot, wv_render's end. Included by ladder.s; code in dbew.x (XTRASEG).
fsh:    .res    1               ; shade mark of the line being drawn (0 = none)
fsany:  .res    1               ; a shade mark this frame
xs_m:   .res    1               ; xshade temporaries
xs_e:   .res    1
shr0:   .res    1               ; vrunm: cell rows
shr1:   .res    1

; rdeco: pattern line in pent -> fsh, then fvl / fhl ("h": second class = the first; "d": from the next record, dq += 6)
pdisp:  lda     pent
        bpl     :+
        lsr
        lsr
        lsr
        lsr
        and     #7
        eor     #7              ; v = 7 - s
        .byte   $2C             ; (bit abs: skips the lda #0)
:       lda     #0
        sta     fsh
        lda     pent
        and     #$0F
        beq     pd_v
        cmp     #2
        bne     pd_h
        clc                     ; "d": the next record holds c(v at u1)
        lda     dq
        adc     #6
        sta     dq
        tay
        lda     dpat
        sta     ZP0
        lda     dpat+1
        sta     ZP0+1
        lda     (ZP0),y
        sta     pent+6
        iny
        lda     (ZP0),y
        sta     pent+7
        jmp     pd_hh
pd_h:   lda     pent+3
        sta     pent+6
        lda     pent+4
        sta     pent+7
pd_hh:  jsr     fhl
        jmp     pd_x
pd_v:   jsr     fvl
pd_x:   lda     #0
        sta     fsh
        rts

; lxflush (byte column zxb, row zly written): abyss / ladder floor marks, shade marks
lxmk:   lda     focc
        cmp     #$10
        bne     :+
        jsr     pfmk_x
:       lda     fsh
        beq     :+
        lda     zxb
        ldy     zly
        jmp     psmk
:       rts

; y-major line pixel: plot, shade mark
plotm:  jsr     plot
        lda     fsh
        beq     :+
        lda     zxb
        ldy     ay
        jmp     psmk
:       rts

; vline_r: vertical run (A = first row ly0, X = count, rows ly0 ... ly1, byte column zxb): shade marks of its cells, then vrun
vrunm:  ldy     fsh
        bne     :+
        jmp     vrun
:       pha
        txa
        pha
        lda     ly0
        lsr
        lsr
        lsr
        sta     shr0
        lda     ly1
        lsr
        lsr
        lsr
        sta     shr1
:       lda     shr0
        asl
        asl
        asl
        tay
        lda     zxb
        jsr     psmk
        lda     shr0
        cmp     shr1
        inc     shr0
        bcc     :-
        pla
        tax
        pla                     ; (Y: the callers of vline_r with fsh <> 0 do not use it afterwards)
        jmp     vrun

; shade mark fsh in the cell (column A, row Y): bits 4-6 = max(bits 4-6, fsh), mark range of the row; keeps ZP0 / ZP1
psmk:   bit     cl_on
        bpl     psm_r
        sta     pmc
        tya
        lsr
        lsr
        lsr
        tax
        lda     exrh,x          ; (zpp low byte stays 0)
        sta     zpp+1
        lda     exrl,x
        clc
        adc     pmc
        tay
        bcc     :+
        inc     zpp+1
:       lda     fsh
        asl
        asl
        asl
        asl
        sta     pmv
        lda     (zpp),y
        and     #$70
        cmp     pmv
        bcs     psm_r           ; a nearer (or the same) shade is there
        lda     (zpp),y
        and     #$8F
        ora     pmv
        sta     (zpp),y
        sta     fsany
        lda     pmc
        cmp     elo,x
        bcs     :+
        sta     elo,x
:       ldy     pmc
        iny
        tya
        cmp     ehi,x
        bcc     psm_r
        sta     ehi,x
psm_r:  rts

; wv_render's end: edge rows, shade bits out of the W4 columns, then rcol2
rcol2s: lda     fsany
        beq     rc2s_x
        jsr     shsweep
        lda     #0
        sta     fsany
rc2s_x: jmp     rcol2

; columns with a surface: the cells of their top / bottom edge rows (YT / YB of the class) with shade bits get v = 7;
; W4 clip columns: shade bits of the whole cell column cleared
shsweep:ldx     #0
shs_l:  stx     pmc             ; column
        lda     idb,x
        beq     shs_n
        lda     wl,x            ; class W >> 7: Y = bits 0-7, C = bit 8
        asl
        lda     wh,x
        rol
        tay
        php
        lda     d_yt+1
        adc     #0
        sta     ZP0+1
        lda     d_yt
        sta     ZP0
        lda     (ZP0),y
        jsr     shrow
        plp
        lda     d_yb+1
        adc     #0
        sta     ZP0+1
        lda     d_yb
        sta     ZP0
        lda     (ZP0),y
        jsr     shrow
shs_n:  ldx     pmc
        lda     w4f
        beq     :+
        lda     OCEL,x
        beq     :+
        jsr     shclr
:       ldx     pmc
        inx
        cpx     d_nc            ; NC <= 256 (colour builds)
        bne     shs_l
        rts
; row A (255: none) of column pmc: cell with shade bits -> v = 7
shrow:  cmp     #255
        beq     shr_r
        sty     xs_e
        lsr
        lsr
        lsr
        tax
        lda     pmc
        lsr
        lsr
.if !LIBMODE
        lsr                     ; hires: 8 columns per cell
.endif
        clc
        adc     exrl,x
        sta     ZP1
        lda     exrh,x
        adc     #0
        sta     ZP1+1
        ldy     #0
        lda     (ZP1),y
        tax
        and     #$70
        beq     :+
        txa
        ora     #$70
        sta     (ZP1),y
:       ldy     xs_e
shr_r:  rts
; cell column of pixel column pmc: shade bits of all rows cleared
shclr:  lda     pmc
        lsr
        lsr
.if !LIBMODE
        lsr
.endif
        sta     xs_m
        ldx     #0
:       clc
        lda     exrl,x
        adc     xs_m
        sta     ZP1
        lda     exrh,x
        adc     #0
        sta     ZP1+1
        ldy     #0
        lda     (ZP1),y
        and     #$8F
        sta     (ZP1),y
        inx
        cpx     cl_ah
        bcc     :-
        rts

.if .not (.defined(SIM) .or .defined(XCOUNT) .or .defined(NOXATTR))   ; (sim65 build, access counter and measurement builds: no xattr)
; xattr: mark A (bit 7 clear, shade bits set) of cell Y -> colour of the cell (xa_w) or none (xa_g, the row-0 colour stays)
xshade: sta     xs_m
        and     #$70
        lsr
        lsr
        lsr
        lsr
        eor     #7              ; s = 7 - v
        cmp     colc,y          ; e = max(s, colc)
        bcs     :+
        lda     colc,y
:       sta     xs_e
        ldx     cl_n            ; e = min(e, n - 1)
        dex
        cpx     xs_e
        bcs     :+
        stx     xs_e
:       lda     xs_m            ; floor / sprite mark m: e = min(e, m - 1)
        and     #$0F
        beq     :+
        sec
        sbc     #1
        cmp     xs_e
        bcs     :+
        sta     xs_e
:       lda     xs_e
        cmp     colc,y
        bne     :+
        jmp     xa_g
:       tax
        lda     cl_ramp,x
        jmp     xa_w
.endif
