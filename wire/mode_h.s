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
        jmp     :+
blit_v0:
        lda     #0
:       ldx     b_k
        sta     SPRVM,x
        cmp     #0
        beq     :++
        lda     s_tmp           ; group bit of byte b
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
        bcc     blit_vm
        beq     blit_vm
        lda     b_gl            ; nothing visible: done
        ora     b_gh
        bne     :+
        rts
:       lda     #0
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
        lda     #0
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
:       lda     SPRVM,x         ; hidden / outside: only the previous bytes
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
        and     SPRVM,x
        beq     blit_n
        sta     zmm
        lda     zcd             ; d = ((prev:cur) >> sh) & m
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

