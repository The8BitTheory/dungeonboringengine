; dbew render: hires build (-DHIRES, dbew-h.lib), mode-dependent routines and tables (included at the end of
; render.s; macros and constants in wire/mode_h.inc). One column = one bit, bit 7 = leftmost. Counterpart:
; wire/mode_d.s.

pmh:    .byte   $80, $40, $20, $10, $08, $04, $02, $01

; zxb, zmsk of column ax; zt = byte column
pxcol:  lda     ax
        sta     zt
        lda     ax+1
        ldx     zt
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
        sta     zmsk
        rts

; A = byte b (s_tmp) of the row: bits of its columns with W >= wbuf[x]
colvis: lda     s_tmp
        sta     s_acc
        lda     #0
        sta     s_acc+1
        ldx     #3              ; x = b * 8
:       asl     s_acc
        rol     s_acc+1
        dex
        bne     :-
        clc
        lda     #<wl
        adc     s_acc
        sta     ZP0
        lda     #>wl
        adc     s_acc+1
        sta     ZP0+1
        clc
        lda     #<wh
        adc     s_acc
        sta     ZP1
        lda     #>wh
        adc     s_acc+1
        sta     ZP1+1
        ldx     #8
        ldy     #0
        lda     #0
        sta     s_acc
:       lda     s_W
        cmp     (ZP0),y
        lda     s_W+1
        sbc     (ZP1),y
        rol     s_acc
        iny
        dex
        bne     :-
        lda     s_acc
        rts

; ---------------------------------------------------------------- blit sprite X (hires: generic byte-wise blit with shift chains)
blit:   lda     SPDL,x          ; image entry: w bytes, h lines, fx, fy, data offset
        sta     ZP1
        lda     SPDH,x
        sta     ZP1+1
        ldy     #0
        lda     (ZP1),y
        sta     b_iw
        iny
        lda     (ZP1),y
        sta     b_ih
        ldy     #4
        clc
        lda     (ZP1),y
        adc     SPBL,x
        sta     b_dl
        iny
        lda     (ZP1),y
        adc     SPBH,x
        sta     b_dl+1
        lda     SPWL,x
        sta     s_W
        lda     SPWH,x
        sta     s_W+1
        lda     SPYL,x
        sta     b_y
        lda     SPYH,x
        sta     b_y+1
        lda     SPXL,x          ; bit offset x0 * bpc -> B0 = >> 3, sh = & 7
        sta     b_B0
        lda     SPXH,x
        sta     b_B0+1
        lda     b_B0
        and     #7
        sta     b_sh
        ldx     #3
:       lda     b_B0+1
        cmp     #$80
        ror     b_B0+1
        ror     b_B0
        dex
        bne     :-
        sec                     ; shift chains: entry 3 (7 - sh)
        lda     #7
        sbc     b_sh
        sta     s_tmp
        asl
        adc     s_tmp
        sta     s_tmp
        clc
        adc     #<blc1
        sta     blj1+1
        lda     #>blc1
        adc     #0
        sta     blj1+2
        clc
        lda     s_tmp
        adc     #<blc2
        sta     blj2+1
        lda     #>blc2
        adc     #0
        sta     blj2+2
        ; visibility mask per destination byte k = 0 ... w, group bits
        lda     #0
        sta     b_gl
        sta     b_gh
        sta     b_k
        sta     b_w4
        lda     #$FF            ; W5: first / last visible byte
        sta     b_bf
blit_vm:
        clc                     ; b = B0 + k
        lda     b_B0
        adc     b_k
        sta     s_tmp
        lda     b_B0+1
        adc     #0
        bne     blit_v0         ; < 0 or >= 256
        lda     s_tmp
        cmp     d_vw
        bcs     blit_v0
        jsr     colvis
        ldx     b_k
        sta     SPRVM,x
        ldx     w4f             ; W4: columns visible behind an opening (rows per line)
        beq     blit_vt
        sta     zmm
        lda     s_tmp
        jsr     colvis2
        sta     zdd
        ldx     b_k
        lda     zmm
        eor     #$FF
        and     zdd
        sta     VM2,x
        beq     :+
        sta     b_w4
:       ora     zmm
        jmp     blit_vt
blit_v0:
        lda     #0
        ldx     b_k
        sta     SPRVM,x
        ldx     w4f
        beq     blit_vt
        ldx     b_k
        sta     VM2,x
blit_vt:
        cmp     #0
        beq     :++
        lda     s_tmp
        sta     b_bl
        bit     b_bf
        bpl     hbf1
        sta     b_bf
hbf1:   lda     s_tmp           ; group bit of byte b
        lsr
        lsr
        lsr
        tay
        lda     gbit,y
        cpy     #8
        bcs     :+
        ora     b_gl
        sta     b_gl
        bcc     :++
:       ora     b_gh
        sta     b_gh
:       inc     b_k
        lda     b_k
        cmp     b_iw
        bcc     :+
        bne     :++
:       jmp     blit_vm
:       lda     b_gl            ; nothing visible: done
        ora     b_gh
        bne     :+
        rts
:       inc     nbl             ; adaptive step frames: sprites with a visible byte
        lda     #<SPRVM         ; W4: line masks LVM if partly behind an opening
        ldx     #>SPRVM
        ldy     b_w4
        beq     :+
        lda     #<LVM
        ldx     #>LVM
:       sta     hvm1+1
        sta     hvm2+1
        stx     hvm1+2
        stx     hvm2+2
hsj1:   jsr     hspc            ; W5 (patched jsr / bit): spc
        lda     #0
        sta     b_v
blit_ln:
        lda     b_v
        cmp     b_ih
        bcc     :+
        rts
:       clc                     ; row y = y0 + v
        lda     b_y
        adc     b_v
        tax
        lda     b_y+1
        adc     #0
        jne     blit_nl
        cpx     d_vh
        jcs     blit_nl
        lda     rgm_l,x
        ora     b_gl
        sta     rgm_l,x
        lda     rgm_h,x
        ora     b_gh
        sta     rgm_h,x
        clc                     ; destination = row + B0 (patched abs,x)
        lda     rowl,x
        adc     b_B0
        sta     bld1+1
        sta     bld2+1
        lda     rowh,x
        adc     b_B0+1
        sta     bld1+2
        sta     bld2+2
        lda     b_dl            ; source line: mask bytes, then data bytes
        sta     ZP0
        clc
        adc     b_iw
        sta     ZP1
        lda     b_dl+1
        sta     ZP0+1
        adc     #0
        sta     ZP1+1
        stx     b_r             ; W4: line mask LVM (patched operands hvm1 / hvm2)
hsj2:   jsr     hexln           ; W5 (patched jsr / bit): mark site operand, mark range of the line
        lda     b_w4
        beq     :+
        jsr     blvm
:       lda     #0
        sta     zpm
        sta     zpd
        tax
        tay
blit_k: cpx     b_iw
        bcs     :+
        lda     (ZP0),y         ; SW v2: mask line (ZP0), data line (ZP1 = ZP0 + w), Y = X = k
        sta     zcm
        lda     (ZP1),y
        sta     zcd
        iny
        jmp     :++
:       lda     #0
        sta     zcm
        sta     zcd
:
hvm1 = *
        lda     SPRVM,x         ; hidden / outside: only the previous bytes
        bne     :+
        lda     zcm
        sta     zpm
        jmp     blit_n
:       lda     zcm             ; m = ((prev:cur) >> sh) & VM
        sta     zst
        lda     zpm
blj1 = *
        jmp     blc1
blc1:   lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
blc1e:  lda     zcm
        sta     zpm
        lda     zst
hvm2 = *
        and     SPRVM,x
        beq     blit_n
        sta     zmm
hss1:   bne     :+              ; W5 (patched offset 0 / 6): mark the cell
        lda     spc
hxs = *
        sta     $FFFF,x
:       lda     zcd             ; d = ((prev:cur) >> sh) & m
        sta     zst
        lda     zpd
blj2 = *
        jmp     blc2
blc2:   lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
        lsr
        ror     zst
blc2e:  lda     zst
        and     zmm
        sta     zdd
        lda     zmm
        eor     #$FF
bld1 = *
        and     $FFFF,x
        ora     zdd
bld2 = *
        sta     $FFFF,x
blit_n: lda     zcd
        sta     zpd
        inx
        cpx     b_iw
        bcc     :+
        bne     blit_nl
:       jmp     blit_k
blit_nl:
        ldx     #2              ; next line: data += 2 w
:       clc
        lda     b_dl
        adc     b_iw
        sta     b_dl
        bcc     :+
        inc     b_dl+1
:       dex
        bne     :--
        inc     b_v
        jmp     blit_ln


b_r     = W3V+77        ; W4: row of the current line
b_bf    = W3V+79        ; W5: first / last visible byte (mark ranges)
b_bl    = W3V+80
b_w4    = W3V+83        ; W4: some byte has columns behind an opening (VM2)

hspc:   ldx     s_W+1           ; spc = chi[W high byte] + 1
        lda     chi,x
        clc
        adc     #1
        sta     spc
        rts
        .segment XFERSEG        ; (code space)
; X = row of the line: mark site = work area row (X >> 3) + B0, mark range of the cell row
hexln:  txa
        lsr
        lsr
        lsr
        tax
        clc
        lda     exrl,x
        adc     b_B0
        sta     hxs+1
        lda     exrh,x
        adc     b_B0+1
        sta     hxs+2
        jmp     xext
        .segment XFERXSEG

; W4: A = byte b (< 32) -> A = bits of its 8 columns that are clip columns with W >= w2; keeps Y
.macro  CVIS2   o
        .local  cvz, cvr
        lda     OCEL+o,x
        beq     cvz
        lda     s_W
        cmp     OW2L+o,x
        lda     s_W+1
        sbc     OW2H+o,x
        jmp     cvr
cvz:    clc
cvr:    rol     s_acc
.endmacro
colvis2:
        asl
        asl
        asl
        tax
        lda     #0
        sta     s_acc
        CVIS2   0
        CVIS2   1
        CVIS2   2
        CVIS2   3
        CVIS2   4
        CVIS2   5
        CVIS2   6
        CVIS2   7
        lda     s_acc
        rts

; W4: line mask LVM[k] = SPRVM[k] | bits of VM2[k] whose column has OYT <= row < OYB (row b_r), k = 0 ... w
.macro  BLVMC   col, msk
        .local  skip
        lda     zdd
        and     #msk
        beq     skip
        lda     b_r
        cmp     OYT+col,x
        bcc     skip
        cmp     OYB+col,x
        bcs     skip
        lda     zmm
        ora     #msk
        sta     zmm
skip:
.endmacro
blvm:   ldy     #0
blvm_l: lda     VM2,y
        bne     blvm_c
        lda     SPRVM,y
        sta     LVM,y
blvm_n: cpy     b_iw
        iny
        bcc     blvm_l
        rts
blvm_c: sta     zdd
        tya                     ; column 8 (B0 + k)
        clc
        adc     b_B0
        asl
        asl
        asl
        tax
        lda     SPRVM,y
        sta     zmm
        BLVMC   0, $80
        BLVMC   1, $40
        BLVMC   2, $20
        BLVMC   3, $10
        BLVMC   4, $08
        BLVMC   5, $04
        BLVMC   6, $02
        BLVMC   7, $01
        lda     zmm
        sta     LVM,y
        jmp     blvm_n
