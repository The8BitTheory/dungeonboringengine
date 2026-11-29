; dbew render: double build (default, dbew.lib), mode-dependent routines and tables (included at the end of
; render.s; macros and constants in wire/mode_d.inc). One logical column = one bit pair (native pixels 2 x, 2 x + 1),
; 4 columns per byte. Counterpart: wire/mode_h.s.

pmd:    .byte   $C0, $60, $30, $18, $0C, $06, $03, $01
pmde:   .byte   $C0, $C0, $30, $30, $0C, $0C, $03, $03
erm1:   .byte   $C0, $F0, $FC, $FF      ; ERUNFAST by k = ex & 3: last byte mask (lmask[2k+1]), column mask (pmde[2k+1]),
ercm:   .byte   $C0, $30, $0C, $03      ; next run: first byte mask (rmask[2k+2], k = 3: $FF), column mask (pmd[2k+2] / $C0)
ernm:   .byte   $3F, $0F, $03, $FF
ernc:   .byte   $30, $0C, $03, $C0

; zxb, zmsk of column ax; zt = byte column (ax >> 2) (in LOW: code space of XFERX)
        .segment LOWSEG
pxcol:  lda     ax
        sta     zt
        lda     ax+1
        asl     zt
        rol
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
        lda     pmd,x
        sta     zmsk
        rts
        .segment XFERXSEG

dbl4:   .byte   $00, $03, $0C, $0F, $30, $33, $3C, $3F, $C0, $C3, $CC, $CF, $F0, $F3, $FC, $FF

; ---------------------------------------------------------------- sprites (double build)
; blit: SW v2 lines (w mask bytes, w data bytes); mask, data and frame buffer share the index Y = destination byte k.
; Shift by sh = 2 (x0 & 3) bits: sh = 0 without tables; otherwise per source byte b the parts R[b] = b >> sh ($FC00 + page)
; and L[b] = b << (8 - sh) (bank 0 $0500 + page) from shift tables built by SPRITESET (blsinit): destination byte k =
; L[src k-1] | R[src k], one extra byte k = w at the end. FB = FB ^ ((FB ^ d) & m) with m = mask & visibility VM[k].
; Vertical clipping once per sprite; per line only the row group bits, pointers and the inner loop. The inner loops
; run over the visible bytes only (k = kf ... kl from b_bf / b_bl; blits from kf - 1 for the L part), skip zero mask
; bytes (blits: unless the L part of the previous byte has bits) and store opaque bytes ($FF mask) directly.
BLR     = $FC00         ; R2, R4, R6 (bank 1, 768 bytes)
BLL     = $0500         ; L2, L4, L6 (bank 0 common RAM, 768 bytes)
bz_m    = ZPB+0         ; mask line, data line, frame buffer byte B0 of the row (2 each; bz_f at ZPB+14)
bz_d    = ZPB+2
bz_f    = ZPB+14        ; (ZPB+4: zpp, its low byte must stay 0)
bz_lm   = ZPB+6         ; L part of the previous mask / data byte
bz_ld   = ZPB+7
bz_mm   = ZPB+8         ; mask of the current byte
bz_w    = ZPB+9         ; image width (bytes)
bz_W    = ZPB+10        ; W of the sprite (2)
bz_t    = ZPB+12        ; colvis: bits
bz_b    = ZPB+13        ; byte b = B0 + k (2; VM loop only, before bz_f is set)
b_n     = W3V+76        ; VM entries (w, + 1 if sh <> 0)
b_r     = W3V+77        ; first row
b_nl    = W3V+78        ; lines left
b_bf    = W3V+79        ; first / last visible byte (group bits)
b_bl    = W3V+80
b_w4    = W3V+83        ; W4: some byte has columns behind an opening (VM2)

; shift tables (SPRITESET with a set): R[b] = b >> 2, 4, 6 at BLR, L[b] = b << 6, 4, 2 at BLL (in CODE: SPRITESET only)
        .segment LIBSEG
blsinit:
        ldx     #0
:       txa
        lsr
        lsr
        sta     BLR,x
        lsr
        lsr
        sta     BLR+$100,x
        lsr
        lsr
        sta     BLR+$200,x
        txa
        asl
        asl
        sta     BLL+$200,x
        asl
        asl
        sta     BLL+$100,x
        asl
        asl
        sta     BLL,x
        inx
        bne     :-
        rts
        .segment XFERXSEG

blit:   lda     SPDL,x          ; image entry: w bytes, h lines, fx, fy, data offset
        sta     ZP1
        lda     SPDH,x
        sta     ZP1+1
        ldy     #0
        lda     (ZP1),y
        sta     bz_w
        iny
        lda     (ZP1),y
        sta     b_ih
        ldy     #4
        clc
        lda     (ZP1),y
        adc     SPBL,x
        sta     bz_m
        iny
        lda     (ZP1),y
        adc     SPBH,x
        sta     bz_m+1
        lda     SPWL,x
        sta     bz_W
        lda     SPWH,x
        sta     bz_W+1
        lda     SPYL,x
        sta     b_y
        lda     SPYH,x
        sta     b_y+1
        lda     SPXL,x          ; B0 = x0 >> 2 (arithmetic), sh = 2 (x0 & 3)
        sta     b_B0
        and     #3
        sta     b_sh
        lda     SPXH,x
        cmp     #$80
        ror
        ror     b_B0
        cmp     #$80
        ror
        ror     b_B0
        sta     b_B0+1
        ldx     bz_w            ; VM entries
        lda     b_sh
        beq     :+
        inx
:       stx     b_n
        lda     #0              ; VM[k] = 0, then the bytes b = B0 + k inside [0, VW): k = ks ... (count bz_b+1)
        sta     b_w4
:       sta     SPRVM-1,x
        dex
        bne     :-
        ldy     w4f             ; W4: VM2 = 0 (n <= 128: SW images at most 127 bytes wide; only with openings,
        beq     :++             ; else the frame buffer may reach $9E10)
        ldx     b_n
:       sta     VM2-1,x
        dex
        bne     :-
:
        lda     #$FF
        sta     b_bf
        lda     b_B0+1
        bpl     blit_vp
        cmp     #$FF            ; B0 < 0: ks = -B0 (< n), first b = 0
        bne     blit_vn
        lda     b_B0
        beq     blit_vn         ; B0 = -256
        eor     #$FF
        adc     #0              ; C = 1 (cmp #$FF): ~B0 + 1 = -B0
        cmp     b_n
        bcs     blit_vn
        tay
        lda     #0
        beq     blit_vc
blit_vp:
        bne     blit_vn         ; B0 >= 256
        lda     b_B0
        cmp     d_vw
        bcs     blit_vn
        ldy     #0
blit_vc:
        sta     bz_b            ; first b
        sty     bz_t            ; count = min(n - ks, VW - b)
        sec
        lda     b_n
        sbc     bz_t
        sta     bz_b+1
        sec
        lda     d_vw
        sbc     bz_b
        cmp     bz_b+1
        bcs     blit_vm
        sta     bz_b+1
blit_vm:
        lda     bz_b
        jsr     colvis          ; keeps Y
        sta     SPRVM,y
        ldx     w4f             ; W4: columns visible behind an opening (rows per line)
        beq     blit_v1
        sta     bz_mm
        lda     bz_b
        jsr     colvis2
        sta     bz_lm
        lda     bz_mm
        eor     #$FF
        and     bz_lm
        sta     VM2,y
        beq     :+
        sta     b_w4
:       ora     bz_mm
blit_v1:
        cmp     #0
        beq     blit_v0
        ldx     bz_b            ; visible: first / last byte
        stx     b_bl
        bit     b_bf
        bpl     blit_v0
        stx     b_bf
blit_v0:
        inc     bz_b
        iny
        dec     bz_b+1
        bne     blit_vm
blit_vn:
        ldx     b_bf            ; nothing visible: done
        bpl     :+
        rts
:       txa                     ; group bits of the bytes b_bf ... b_bl (superset per line)
        lsr
        lsr
        lsr
        tax
        lda     b_bl
        lsr
        lsr
        lsr
        tay
        lda     gfrl,x
        and     gtol,y
        sta     b_gl
        lda     gfrh,x
        and     gtoh,y
        sta     b_gh
        ; vertical clip: rows y0 + v, v = v0 ... in [0, VH)
        ldx     #0              ; v0
        lda     b_y+1
        bpl     blit_yp
        cmp     #$FF            ; y0 < 0: v0 = -y0 (< h), first row 0
        jne     blit_r
        sec
        lda     #0
        sbc     b_y
        cmp     b_ih
        jcs     blit_r
        tax
        lda     #0
        beq     blit_yc
blit_yp:
        jne     blit_r          ; y0 >= 256
        lda     b_y
        cmp     d_vh
        jcs     blit_r
blit_yc:
        sta     b_r
        stx     b_v             ; lines = min(h - v0, VH - r0)
        sec
        lda     b_ih
        sbc     b_v
        sta     b_nl
        sec
        lda     d_vh
        sbc     b_r
        cmp     b_nl
        bcs     :+
        sta     b_nl
:       cpx     #0              ; skip v0 source lines (2 w bytes each)
        beq     blit_sel
blit_sk:
        clc
        lda     bz_m
        adc     bz_w
        sta     bz_m
        bcc     :+
        inc     bz_m+1
:       clc
        lda     bz_m
        adc     bz_w
        sta     bz_m
        bcc     :+
        inc     bz_m+1
:       dex
        bne     blit_sk
blit_sel:
        lda     #<SPRVM         ; W4: inner loops read LVM (line masks) if the sprite is partly behind an opening
        ldx     #>SPRVM
        ldy     b_w4
        beq     :+
        lda     #<LVM
        ldx     #>LVM
:       sta     blvm1+1
        sta     blvm2+1
        sta     blvm3+1
        stx     blvm1+2
        stx     blvm2+2
        stx     blvm3+2
        sec                     ; k range kf ... kl of the visible bytes (b_bf, b_bl)
        lda     b_bl
        sbc     b_B0
        tax                     ; kl
        sec
        lda     b_bf
        sbc     b_B0            ; kf
        ldy     b_sh            ; inner loop: sh = 0 or the shift tables of sh
        bne     :+
        sta     blit0+1         ; ldy #kf
        inx
        stx     blit0_e+1       ; cpy #kl+1
        lda     #<blit0
        ldx     #>blit0
        bne     blit_ls
blit_r: rts
:       sec                     ; blits: start max(kf - 1, 0)
        sbc     #1
        bcs     :+
        lda     #0
:       sta     blits_s+1
        inx                     ; end e = min(kl + 1, w)
        cpx     bz_w
        bcc     :+
        ldx     bz_w
:       stx     blits_e1+1
        stx     blits_e2+1
        stx     blits_e3+1
        lda     b_sh
        clc
        adc     #(>BLR)-1
        sta     blr1+2
        sta     blr2+2
        sta     blr3+2
        adc     #<((>BLL)-(>BLR))
        sta     bll1+2
        sta     bll2+2
        sta     bll3+2
        sta     bll4+2
        sta     bll5+2
        sta     bll6+2
        lda     #<blits
        ldx     #>blits
blit_ls:
        ldy     b_w4            ; W4 lines through blit_w4 (jsr blvm), else straight to the inner loop
        beq     :+
        sta     blit_w4j+1
        stx     blit_w4j+2
        lda     #<blit_w4
        ldx     #>blit_w4
:       sta     blit_j+1
        stx     blit_j+2
        ldx     b_r             ; high group bits once per sprite (b_gh = 0 for VW <= 64)
        ldy     b_nl
        lda     b_gh
        beq     :++
:       lda     rgm_h,x
        ora     b_gh
        sta     rgm_h,x
        inx
        dey
        bne     :-
        ldx     b_r
:       clc                     ; frame buffer pointer of the first row + B0 (then + VW per line)
        lda     rowl,x
        adc     b_B0
        sta     bz_f
        lda     rowh,x
        adc     b_B0+1
        sta     bz_f+1
blit_ln:
        ldx     b_r             ; row: group bits, data line = mask line + w
        lda     rgm_l,x
        ora     b_gl
        sta     rgm_l,x
        clc
        lda     bz_m
        adc     bz_w
        sta     bz_d
        lda     bz_m+1
        adc     #0
        sta     bz_d+1
blit_j: jmp     blit0           ; patched: blit0 / blits / blit_w4 (they return with jmp blit_nx)
blit_w4:
        jsr     blvm
blit_w4j:
        jmp     blit0
blit_nx:
        clc                     ; next line: mask line = data line + w
        lda     bz_d
        adc     bz_w
        sta     bz_m
        lda     bz_d+1
        adc     #0
        sta     bz_m+1
        clc
        lda     bz_f
        adc     d_vw
        sta     bz_f
        bcc     :+
        inc     bz_f+1
:       inc     b_r
        dec     b_nl
        bne     blit_ln
        rts

; one line, sh = 0
blit0:  ldy     #0              ; patched: kf
blit0_k:
        lda     (bz_m),y
blvm1 = *
        and     SPRVM,y
        beq     blit0_n
        cmp     #$FF            ; opaque byte ($FF mask): FB = data
        beq     blit0_f
        sta     bz_mm
        lda     (bz_d),y
        eor     (bz_f),y
        and     bz_mm
        eor     (bz_f),y
        sta     (bz_f),y
blit0_n:
        iny
blit0_e:
        cpy     #0              ; patched: kl + 1
        bne     blit0_k
        jmp     blit_nx
blit0_f:
        lda     (bz_d),y
        sta     (bz_f),y
        jmp     blit0_n

; one line, sh = 2 / 4 / 6 (table pages patched), bytes k = 0 ... w
blits:  lda     #0
        sta     bz_lm           ; (within a line bz_ld only matters where bz_lm has bits)
        sta     bz_ld
blits_s:
        ldy     #0              ; patched: max(kf - 1, 0)
blits_k:
        lda     (bz_m),y
        tax
        beq     blits_z
blits_k1:
blr1 = *
        lda     BLR,x
        ora     bz_lm
blvm2 = *
        and     SPRVM,y
        beq     blits_h
        cmp     #$FF            ; opaque byte ($FF mask)
        beq     blits_f
        sta     bz_mm
bll1 = *
        lda     BLL,x
        sta     bz_lm
        lda     (bz_d),y
        tax
blr2 = *
        lda     BLR,x
        ora     bz_ld
        eor     (bz_f),y
        and     bz_mm
        eor     (bz_f),y
        sta     (bz_f),y
bll2 = *
        lda     BLL,x
        sta     bz_ld
blits_v:
        iny
blits_e1:
        cpy     #0
        bne     blits_k
        beq     blits_t
blits_z:                        ; source mask byte 0: nothing unless the L part of the previous byte has bits
        lda     bz_lm
        bne     blits_k1
        iny
blits_e3:
        cpy     #0
        bne     blits_k
        beq     blits_t
blits_f:
bll5 = *
        lda     BLL,x
        sta     bz_lm
        lda     (bz_d),y
        tax
blr3 = *
        lda     BLR,x
        ora     bz_ld
        sta     (bz_f),y
bll6 = *
        lda     BLL,x
        sta     bz_ld
        jmp     blits_v
blits_h:
bll3 = *
        lda     BLL,x
        sta     bz_lm
        lda     (bz_d),y
        tax
bll4 = *
        lda     BLL,x
        sta     bz_ld
        iny
blits_e2:
        cpy     #0
        bne     blits_k
blits_t:
        lda     bz_lm           ; byte k = w: only the L parts
blvm3 = *
        and     SPRVM,y
        beq     :+
        sta     bz_mm
        lda     bz_ld
        eor     (bz_f),y
        and     bz_mm
        eor     (bz_f),y
        sta     (bz_f),y
:       jmp     blit_nx

; A = byte b (< VW <= 128) of the row -> A = VM bits of its 4 columns (W >= wbuf[x]), Z by A; keeps Y
.macro  CVIS    o, t
        lda     bz_W
        cmp     t,x
        lda     bz_W+1
        sbc     t+MAXNC,x       ; wh = wl + MAXNC
        rol     bz_t
.endmacro
colvis: asl
        asl
        tax                     ; column 4 b (low byte), C = b >= 64
        lda     #0
        sta     bz_t
        bcs     colvis_h
        CVIS    0, wl
        CVIS    1, wl+1
        CVIS    2, wl+2
        CVIS    3, wl+3
        ldx     bz_t
        lda     dbl4,x
        rts
colvis_h:
        CVIS    0, wl+256
        CVIS    1, wl+257
        CVIS    2, wl+258
        CVIS    3, wl+259
        ldx     bz_t
        lda     dbl4,x
        rts

; W4: A = byte b (< 64) -> A = bits of its 4 columns that are clip columns with W >= w2 (dbl4 pairs); keeps Y
.macro  CVIS2   o
        .local  cvz, cvr
        lda     OCEL+o,x
        beq     cvz
        lda     bz_W
        cmp     OW2L+o,x
        lda     bz_W+1
        sbc     OW2H+o,x
        jmp     cvr
cvz:    clc
cvr:    rol     bz_t
.endmacro
colvis2:
        asl
        asl
        tax
        lda     #0
        sta     bz_t
        CVIS2   0
        CVIS2   1
        CVIS2   2
        CVIS2   3
        ldx     bz_t
        lda     dbl4,x
        rts

; W4: line mask LVM[k] = SPRVM[k] | pairs of VM2[k] whose column has OYT <= row < OYB (row b_r)
.macro  BLVMC   col, msk
        .local  skip
        lda     bz_lm
        and     #msk
        beq     skip
        lda     b_r
        cmp     OYT+col,x
        bcc     skip
        cmp     OYB+col,x
        bcs     skip
        lda     bz_mm
        ora     #msk
        sta     bz_mm
skip:
.endmacro
blvm:   ldy     #0
blvm_l: lda     VM2,y
        bne     blvm_c
        lda     SPRVM,y
        sta     LVM,y
blvm_n: iny
        cpy     b_n
        bne     blvm_l
        rts
blvm_c: sta     bz_lm
        tya                     ; column 4 (B0 + k)
        clc
        adc     b_B0
        asl
        asl
        tax
        lda     SPRVM,y
        sta     bz_mm
        BLVMC   0, $C0
        BLVMC   1, $30
        BLVMC   2, $0C
        BLVMC   3, $03
        lda     bz_mm
        sta     LVM,y
        jmp     blvm_n
