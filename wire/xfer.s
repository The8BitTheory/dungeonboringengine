; dbew transfer (W1c, docs/specs/W1-wireframe.md 6): frame buffer -> hidden VRAM page, page flip.
;
; Per row r: nonzero range [nlo, nhi) of the FB row; write range [aa, bb) = union with the previous extent of this
; page (ext_lo/ext_hi; empty = lo $FF, hi 0, so min/max work; page without ext_ok bit: [0, VW)). Empty: skipped.
; Otherwise R18/R19 (unless the write continues where the last one ended), then runs: >= 3 equal bytes as fill
; (R31 = byte, R30 = n - 1; VDC: R31 writes 1 byte, R30 = m copies it m more times, address continues; verified in
; VICE 3.10 and Z64K), else literal R31 writes. Ready bit ($D600 bit 7) before every $D601 access. Nonzero FB bytes
; that are written are cleared (FB zero afterwards). A fill never exceeds 255 bytes (VW < 256).
; The CPU work for the next run (scan, clear) runs while the VDC is busy: the wait loop is the last step before each
; data write. $FF00 = $7E (I/O) only inside; code and variables are outside $D000-$DFFF.
; Zero page: ZPB $63-$72 (saved by the stub for VIEW) and $FA-$FD.
        .segment XFERXSEG              ; $9F40-$AFFF: runs with I/O on (bank 1 RAM below $C000)

VDCA    = $D600
VDCD    = $D601

x_fp    = ZPB+0                 ; FB row pointer
x_elo   = ZPB+2                 ; ext_lo / ext_hi of the hidden page
x_ehi   = ZPB+4
x_va    = ZPB+6                 ; VRAM address of the row start (page + origin + r * stride)
x_le    = ZPB+8                 ; VRAM address after the last write
x_lv    = ZPB+10                ; <> 0: x_le valid
x_rr    = ZPB+11                ; row
x_xs    = ZPB+12                ; start of a run / temp
x_bb    = ZPB+13                ; write range end (exclusive)
x_lim   = ZPB+14                ; bb - 2 (clamped): runs only start below
x_en    = ZPB+15                ; end of a run
x_nlo   = $FA                   ; nonzero range of the new row
x_nhi   = $FB
x_hid   = $FC                   ; hidden page 0/1
x_aa    = $FD                   ; write range start

.macro ACNT n                   ; test build (-DXCOUNT): count n VDC data accesses (xc1 / xc2: code space)
.ifdef XCOUNT
.if n = 1
        jsr     xc1
.else
        jsr     xc2
.endif
.endif
.endmacro

.ifdef SIM
wx_xfer:
        rts
.else
wx_xfer:
.ifndef NOSEI
        php                     ; interrupts off during the transfer (no IRQ time, no Kernal VDC access inside a sequence)
        sei
.endif
        lda     d_vw
        sec
        sbc     #1
        sta     x_vm1
        lda     pg_show
        eor     #1
        sta     x_hid
        asl
        tax
        clc                     ; VRAM address of row 0 = page + origin
        lda     pg0,x
        adc     d_origin
        sta     x_va
        lda     pg0+1,x
        adc     d_origin+1
        sta     x_va+1
        ldx     x_hid           ; extents of the hidden page: 200 bytes per page
        lda     xel,x
        sta     x_elo
        lda     xel+2,x
        sta     x_elo+1
        lda     xel+4,x
        sta     x_ehi
        lda     xel+6,x
        sta     x_ehi+1
        jsr     pgmask          ; A = 1 << hidden page
        and     ext_ok
        bne     @ok
        ldy     d_vh            ; extents unknown: whole row
@pf:    dey
        lda     #$00
        sta     (x_elo),y
        lda     d_vw
        sta     (x_ehi),y
        cpy     #0
        bne     @pf
@ok:    lda     #<FB
        sta     x_fp
        lda     #>FB
        sta     x_fp+1
        lda     #0
        sta     x_rr
        sta     x_lv
.ifdef XCOUNT
        sta     xc_acc
        sta     xc_acc+1
.endif
        lda     #CR_LIBIO_W     ; I/O on
        sta     MMUCR
        lda     #24             ; R24 bit 7 = 0 (fill mode)
        sta     VDCA
:       bit     VDCA
        bpl     :-
        lda     VDCD
        sta     x_r24
        bpl     @row
        and     #$7F
:       bit     VDCA
        bpl     :-
        sta     VDCD

; ---- rows
@row:   ldy     x_rr
        lda     rgm_l,y         ; group masks of the render core (rgm_l/rgm_h): bit g = bytes 8g ... 8g+7 may be nonzero
        ora     rgm_h,y
        jeq     @e1             ; new row empty
        lda     rowl,y          ; FB row pointer (row table of the render core)
        sta     x_fp
        lda     rowh,y
        sta     x_fp+1
        lda     rgm_h,y
        jne     @slow           ; VW > 64: general path
        lda     rgm_l,y         ; ---- fast path: VW <= 64, one mask byte; tables give the first/last byte of a group
        sta     x_aa
        tax
        lda     #0              ; masks are zero again after the transfer
        sta     rgm_l,y
        ldy     lb8,x           ; first byte of the lowest group; at most 8 bytes read (superset mask: false group -> @fb)
        lda     (x_fp),y
        bne     @fl
        iny
        lda     (x_fp),y
        bne     @fl
        iny
        lda     (x_fp),y
        bne     @fl
        iny
        lda     (x_fp),y
        bne     @fl
        iny
        lda     (x_fp),y
        bne     @fl
        iny
        lda     (x_fp),y
        bne     @fl
        iny
        lda     (x_fp),y
        bne     @fl
        iny
        lda     (x_fp),y
        bne     @fl
@fb:    lda     x_aa            ; false group: the general path from the mask (rgm_l is cleared already)
        sta     mk_l
        lda     #0
        sta     x_xs
        sta     mk_h
        ldy     x_rr
        jmp     @nlo
@fl:    cpy     x_vm1           ; found behind the row (superset mask, next row's bytes): false group
        beq     :+
        bcs     @fb
:       sty     x_nlo
        ldy     hb8,x           ; last byte of the highest group, clamped to VW - 1
        cpy     x_vm1
        bcc     :+
        ldy     x_vm1
:       lda     (x_fp),y
        bne     @fh
        dey
        lda     (x_fp),y
        bne     @fh
        dey
        lda     (x_fp),y
        bne     @fh
        dey
        lda     (x_fp),y
        bne     @fh
        dey
        lda     (x_fp),y
        bne     @fh
        dey
        lda     (x_fp),y
        bne     @fh
        dey
        lda     (x_fp),y
        bne     @fh
        dey
        lda     (x_fp),y
        beq     @fb
@fh:    iny
        sty     x_nhi
        ldy     x_rr            ; union with the previous extent (fast path: the range is never empty)
        lda     x_nlo
        cmp     (x_elo),y
        bcc     :+
        lda     (x_elo),y
:       sta     x_aa
        lda     x_nlo
        sta     (x_elo),y
        lda     x_nhi
        cmp     (x_ehi),y
        bcs     :+
        lda     (x_ehi),y
:       sta     x_bb
        lda     x_nhi
        sta     (x_ehi),y
        jmp     @go
@e1:    lda     (x_ehi),y       ; new row empty: only the previous extent is zeroed
        jeq     @next           ; previous extent empty too: nothing to do
        sta     x_bb
        lda     (x_elo),y
        sta     x_aa
        lda     #$FF
        sta     (x_elo),y
        sta     x_nlo
        lda     #0
        sta     (x_ehi),y
        sta     x_nhi
        jmp     @go
@slow:  lda     rgm_l,y         ; general path: working copies (false groups are cleared), pristine copy in mk_l/mk_h
        sta     x_aa
        sta     mk_l
        lda     rgm_h,y
        sta     x_xs
        sta     mk_h
        lda     #0
        sta     rgm_l,y
        sta     rgm_h,y
@nlo:   ldx     #0              ; first byte: lowest set group (8 bytes read, unrolled)
        lda     x_aa
        bne     @l0
        lda     x_xs
        beq     @empty
        ldx     #8
@l0:    lsr
        bcs     @lg
        inx
        lsr
        bcs     @lg
        inx
        lsr
        bcs     @lg
        inx
        lsr
        bcs     @lg
        inx
        lsr
        bcs     @lg
        inx
        lsr
        bcs     @lg
        inx
        lsr
        bcs     @lg
        inx
@lg:    txa
        asl
        asl
        asl
        tay
        lda     (x_fp),y
        bne     @lf
        iny
        lda     (x_fp),y
        bne     @lf
        iny
        lda     (x_fp),y
        bne     @lf
        iny
        lda     (x_fp),y
        bne     @lf
        iny
        lda     (x_fp),y
        bne     @lf
        iny
        lda     (x_fp),y
        bne     @lf
        iny
        lda     (x_fp),y
        bne     @lf
        iny
        lda     (x_fp),y
        bne     @lf
@fg:    lda     x_aa            ; false group (superset mask): clear its bit and look further
        bne     :+
        lda     x_xs
        sec
        sbc     #1
        and     x_xs
        sta     x_xs
        jmp     @nlo
:       sec
        sbc     #1
        and     x_aa
        sta     x_aa
        jmp     @nlo
@empty: lda     #$FF
        sta     x_nlo
        lda     #0
        sta     x_nhi
        beq     @un
@lf:    cpy     x_vm1           ; found behind the row (superset mask, next row's bytes): false group
        beq     :+
        bcs     @fg
:       sty     x_nlo
        ldx     #15             ; last byte: highest set group, from its last byte down (clamped to VW - 1)
        lda     mk_h
        bne     @h0
        ldx     #7
        lda     mk_l
@h0:    asl
        bcs     @hg
        dex
        asl
        bcs     @hg
        dex
        asl
        bcs     @hg
        dex
        asl
        bcs     @hg
        dex
        asl
        bcs     @hg
        dex
        asl
        bcs     @hg
        dex
        asl
        bcs     @hg
        dex
@hg:    txa
        asl
        asl
        asl
        ora     #7
        ldx     d_vw
        dex
        stx     x_nhi
        cmp     x_nhi
        bcc     :+
        lda     x_nhi
:       tay
@h:     lda     (x_fp),y        ; stops at the first nonzero byte, at nlo at the latest
        bne     @hf
        dey
        lda     (x_fp),y
        bne     @hf
        dey
        lda     (x_fp),y
        bne     @hf
        dey
        lda     (x_fp),y
        bne     @hf
        dey
        jmp     @h
@hf:    iny
        sty     x_nhi
@un:    ldy     x_rr            ; union with the previous extent, store the new one
        lda     x_nlo
        cmp     (x_elo),y
        bcc     @a1
        lda     (x_elo),y
@a1:    sta     x_aa
        lda     x_nlo
        sta     (x_elo),y
        lda     x_nhi
        cmp     (x_ehi),y
        bcs     @b1
        lda     (x_ehi),y
@b1:    sta     x_bb
        lda     x_nhi
        sta     (x_ehi),y
        lda     x_aa
        cmp     x_bb
        bcc     @go
        jmp     @next           ; nothing to write
@go:    clc                     ; start address
        lda     x_va
        adc     x_aa
        sta     x_xs
        lda     x_va+1
        adc     #0
        tay
        lda     x_lv
        beq     @sa
        cpy     x_le+1
        bne     @sa
        lda     x_xs
        cmp     x_le
        beq     @na             ; the write continues where the last one ended
        ldx     #19             ; same high byte: only R19
        stx     VDCA
:       bit     VDCA
        bpl     :-
        sta     VDCD
        ACNT    1
        jmp     @na
@sa:    ldx     #18
        stx     VDCA
:       bit     VDCA
        bpl     :-
        sty     VDCD
        ldx     #19
        stx     VDCA
        lda     x_xs
:       bit     VDCA
        bpl     :-
        sta     VDCD
        ACNT    2
        lda     #$FF            ; x_le is valid from now on
        sta     x_lv
@na:    lda     #31             ; R31 for the data
        sta     VDCA
        lda     x_nlo
        cmp     #$FF
        bne     @nz
        lda     x_bb            ; new row empty: only the previous extent, zeros
        sec
        sbc     x_aa
        jsr     zrun
        jmp     @rd
@nz:    sec                     ; zeros in front of the nonzero range
        sbc     x_aa
        beq     :+
        jsr     zrun
:       lda     x_nhi           ; runs of the nonzero range [nlo, nhi) start below nhi - 2
        sec
        sbc     #2
        bcs     :+
        lda     #0
:       sta     x_lim
        ldy     x_nlo
@pa:    cpy     x_lim
        bcs     @tl1
        lda     (x_fp),y
        iny
        cmp     (x_fp),y
        bne     @l1             ; literal byte, Y = x + 1
        iny
        cmp     (x_fp),y
        bne     @l2
        tax                     ; >= 3 equal bytes at x ... x + 2 (Y = x + 2), X = byte
        tya
        sec
        sbc     #2
        sta     x_xs
:       bit     VDCA
        bpl     :-
        stx     VDCD            ; R31: first byte; the VDC works on it while the run is counted
        txa
        beq     @zc
@cnt:   iny
        cpy     x_nhi
        bcs     @fe
        cmp     (x_fp),y
        beq     @cnt
@fe:    sty     x_en
        lda     #30
        sta     VDCA
        tya
        clc
        sbc     x_xs            ; n - 1
:       bit     VDCA
        bpl     :-
        sta     VDCD            ; R30: n - 1 more copies
        lda     #31
        sta     VDCA
        ACNT    2
        txa
        beq     @fn
        lda     #0              ; clear the run in the FB while the VDC fills
@fc:    dey
        sta     (x_fp),y
        cpy     x_xs
        bne     @fc
@fn:    ldy     x_en
        jmp     @pa
@l2:    dey
@l1:    tax                     ; literal byte at Y - 1
        beq     @lw
        lda     #0
        dey
        sta     (x_fp),y
        iny
@lw:    bit     VDCA
        bpl     @lw
        stx     VDCD
        ACNT    1
        jmp     @pa
@tl1:   jmp     @tail
@zc:    iny                     ; zeros: the run ends before the last nonzero byte (nhi - 1), no bound needed
        lda     (x_fp),y
        bne     @zf
        iny
        lda     (x_fp),y
        bne     @zf
        iny
        lda     (x_fp),y
        bne     @zf
        iny
        lda     (x_fp),y
        beq     @zc
@zf:    jmp     @fe
@tail:  cpy     x_nhi           ; fewer than 3 bytes left: literal
        bcs     @tz
        lda     (x_fp),y
        tax
        beq     @tw
        lda     #0
        sta     (x_fp),y
@tw:    iny
:       bit     VDCA
        bpl     :-
        stx     VDCD
        ACNT    1
        jmp     @tail
@tz:    lda     x_bb            ; zeros behind the nonzero range
        sec
        sbc     x_nhi
        beq     @rd
        jsr     zrun
@rd:    clc                     ; the write ended at va + bb
        lda     x_va
        adc     x_bb
        sta     x_le
        lda     x_va+1
        adc     #0
        sta     x_le+1
@next:  clc
        lda     x_va
        adc     d_stride
        sta     x_va
        bcc     :+
        inc     x_va+1
:       ldy     x_rr
        iny
        sty     x_rr
        cpy     d_vh
        jcc     @row
.if .not (.defined(NOXATTR) .or .defined(XCOUNT))   ; (NOXATTR: measurement build; XCOUNT: the access counter build
        bit     cl_on           ; counts the bitmap transfer of encodeVdc only and has no attribute transfer)
        bpl     :+              ; W5: attributes of the viewport
        jsr     xattr
:
.endif

; ---- end: R24, extents, page flip
        lda     x_r24
        bpl     @nr
        lda     #24
        sta     VDCA
:       bit     VDCA
        bpl     :-
        lda     x_r24
        sta     VDCD
@nr:    jsr     pgmask
        ora     ext_ok
        sta     ext_ok
        lda     argy
        and     #1
        bne     @done
        lda     pg0             ; same low bytes: only R12 changes (atomic, latched at the start of a frame)
        cmp     pg1
        beq     @f12
:       lda     VDCA            ; else wait for vertical blank (status bit 5) and write R12 and R13
        and     #$20
        beq     :-
@f12:   lda     x_hid
        asl
        tay
        lda     pg0+1,y         ; display start R12/R13 = hidden page
        ldx     #12
        jsr     wrreg
        lda     pg0
        cmp     pg1
        beq     @fa
        lda     pg0,y
        ldx     #13
        jsr     wrreg
@fa:    bit     cl_on           ; W5: attribute start R20/R21 right behind R12/R13
        bpl     @flp
        lda     ap0+1,y
        ldx     #20
        jsr     wrreg
        lda     ap0,y
        inx
        jsr     wrreg
@flp:
        lda     x_hid
        sta     pg_show
@done:  lda     #CR_LIB
        sta     MMUCR
.ifndef NOSEI
        plp
.endif
        rts

.ifdef XCOUNT
xc2:    jsr     xc1
xc1:    inc     xc_acc
        bne     :+
        inc     xc_acc+1
:       rts
.endif

wrreg:  stx     VDCA
xwd:    bit     VDCA            ; A -> selected register (ready wait)
        bpl     xwd
        sta     VDCD
        rts

; A = n >= 1 zero bytes at the update address (R31 selected): fill (n >= 3) or literal; R31 selected afterwards
zrun:   tax
        cmp     #3
        bcc     @lit
:       bit     VDCA
        bpl     :-
        lda     #0
        sta     VDCD
        lda     #30
        sta     VDCA
        dex
:       bit     VDCA
        bpl     :-
        stx     VDCD
        lda     #31
        sta     VDCA
        ACNT    2
        rts
@lit:   lda     #0
@lw:    bit     VDCA
        bpl     @lw
        sta     VDCD
        ACNT    1
        dex
        bne     @lw
        rts

; lb8[m]: 8 * index of the lowest set bit of m (first byte of the lowest group), hb8[m]: 8 * index of the highest set bit + 7:
; RAM tables built by INIT (lbinit in color.s; double build in WTAB, hires build at $FC00 / $FD00)

.if .not .defined(XCOUNT)
; ---------------------------------------------------------------- W5: attributes of the viewport on the hidden page
; Row 0 = colour of every cell column (literal), rows 1 ... AH - 1 copied from row 0 (block copy, R24 bit 7), then the
; marked cells of each row inside [elo, ehi) as single writes / runs (marks cleared): $80 = layer-2 colour, $80 | m = the
; sprite (ramp[m - 1]), m < $80 = the sprite if m - 1 < colc (else the cell keeps its column colour). R24 as found
; before the single writes.
xattr:  lda     x_hid           ; x_va = attribute area of the page + offset of the origin
        asl
        tax
        clc
        lda     ap0,x
        adc     clt+2           ; attribute offset
        sta     x_va
        lda     ap0+1,x
        adc     clt+3
        sta     x_va+1
        ldx     #18
        jsr     wrreg
        lda     x_va
        inx
        jsr     wrreg
        lda     #31
        sta     VDCA
        ldy     #0              ; row 0: runs of equal colour, R31 = colour, then R30 = n - 1 copies (n >= 2; R24 bit 7
xa_0:   ldx     colc,y          ; is 0 since the bitmap rows)
        lda     cl_ramp,x
        sta     x_xs
        sty     x_bb
:       iny
        cpy     d_vw
        bcs     :+
        ldx     colc,y
        lda     cl_ramp,x
        cmp     x_xs
        beq     :-
:       tya
        clc
        sbc     x_bb            ; n - 1
        tax
        lda     x_xs
        jsr     xwd
        txa
        beq     xa_1
        lda     #30
        sta     VDCA
        txa
        jsr     xwd
        lda     #31
        sta     VDCA
xa_1:   cpy     d_vw
        bcc     xa_0
        lda     x_r24           ; copy mode
        ora     #$80
        ldx     #24
        jsr     wrreg
        lda     x_va+1          ; source high byte (R32) once
        ldx     #32
        jsr     wrreg
        lda     x_va
        sta     x_le
        lda     x_va+1
        sta     x_le+1
        ldy     #1
xa_cp:  cpy     cl_ah
        bcs     xa_ex
        clc                     ; x_bb = high byte of the update address (row before + VW)
        lda     x_le
        adc     d_vw
        lda     x_le+1
        adc     #0
        sta     x_bb
        jsr     xstep
        lda     x_le+1          ; R18 (if it changes) / R19 = row, R33 (R32 too if row 0 + VW carries) = row 0,
        cmp     x_bb            ; R30 = VW
        beq     :+
        ldx     #18
        jsr     wrreg
:       lda     x_le
        ldx     #19
        jsr     wrreg
        clc
        lda     x_va
        adc     d_vw
        bcc     :+
        lda     x_va+1
        ldx     #32
        jsr     wrreg
:       lda     x_va
        ldx     #33
        jsr     wrreg
        lda     d_vw
        ldx     #30
        jsr     wrreg
        iny
        bne     xa_cp
xa_ex:  lda     x_r24           ; R24 as found (no copy mode for the single writes)
        ldx     #24
        jsr     wrreg
        lda     x_va            ; marks: x_le = row address, x_rr = row
        sta     x_le
        lda     x_va+1
        sta     x_le+1
        lda     #0
        sta     x_rr
xa_r:   ldx     x_rr
        ldy     elo,x
        tya
        cmp     ehi,x
        bcs     xa_nr
        lda     ehi,x
        sta     x_bb
        lda     exrl,x
        sta     x_fp
        lda     exrh,x
        sta     x_fp+1
        lda     #0
        sta     x_lv            ; no run
xa_c:   lda     (x_fp),y
        beq     xa_g
        tax
        lda     #0
        sta     (x_fp),y
        txa
        bmi     xa_b
        cmp     #$10            ; W5 shade bits (shade.s)
        bcc     :+
        jmp     xshade
:       cmp     colc,y          ; sprite: m - 1 < colc  <=>  m <= colc
        beq     xa_s
        bcs     xa_g
xa_s:   lda     cl_ramp-1,x     ; ramp[m - 1]
        bpl     xa_w            ; (colours < $80)
xa_b:   and     #$7F
        tax
        bne     xa_s
        lda     cl_l2           ; layer-2 colour
xa_w:   ldx     x_lv
        bne     xa_d
        pha                     ; run start: R18/R19 = row + Y, R31
        tya
        clc
        adc     x_le
        pha
        lda     x_le+1
        adc     #0
        ldx     #18
        jsr     wrreg
        pla
        inx
        jsr     wrreg
        lda     #31
        sta     VDCA
        sta     x_lv
        pla
xa_d:   jsr     xwd
        iny
        cpy     x_bb
        bcc     xa_c
        bcs     xa_nr
xa_g:   lda     #0
        sta     x_lv
        iny
        cpy     x_bb
        bcc     xa_c
xa_nr:  jsr     xstep
        inc     x_rr
        lda     x_rr
        cmp     cl_ah
        bcs     :+
        jmp     xa_r
xstep:  clc                     ; next row: x_le += stride
        lda     x_le
        adc     d_stride
        sta     x_le
        bcc     :+
        inc     x_le+1
:       rts
.endif

xel:    .byte   <ext_lo, <(ext_lo+MAXVH), >ext_lo, >(ext_lo+MAXVH), <ext_hi, <(ext_hi+MAXVH), >ext_hi, >(ext_hi+MAXVH)
pgmask: lda     #1              ; A = 1 << x_hid
        ldx     x_hid
        beq     :+
        asl
:       rts
.endif
