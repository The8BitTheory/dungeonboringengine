; ================================================================ ladders (spec "Ladders"; normative: ladders() in wire.js)
; 2026-11-30, user decision "B": a cell without walls whose floor style is the DWG ladder block's floor style has a ladder
; down (square hatch in the floor, the ladder sticks out of it up to c(rise)); else whose ceiling style is the block's ceiling
; style a ladder up (hatch in the ceiling, ladder from the floor to the ceiling). rfaces records them (rlcell, from rpitc,
; face-loop order, at most MAXLAD); rlad (after the abyss, before the sprite list) draws them. Points as the sprites:
; dx = 256 i - ox256, dz = 256 j - oz256, X = (dx c - dz s) >> 14, Z = (dx s + dz c) >> 14 (32-bit products, the hatch
; corners expanded: A + sa h c ...), W = min(65535, K 256 / Z), column NC/2 + floor(X fx64 / (64 Z)); a ladder with a point
; Z < near256 or a column quotient >= 7936 is not drawn. Visibility through the lib's line with focc = $10 (PFL / PFN):
; per ladder only the columns it can touch: hatch down as the floor dots (pfillf), hatch up rows above YT[class] (pfillc);
; rails and rungs as plain runs with one test W >= wbuf per column (lvrun, lhrun). W5 marks: fmo = chi[W >> 8] + 1 of the centre (pfmk uses it instead of fmk).
; Included by pit.s; code in bank 1 $2000-$3FFF (dbew.x, XTRASEG).
MAXLAD  = 8
lon:    .res    1               ; ladders on (block present, a style <> 0)
lfs:    .res    1               ; floor style of a ladder down (0 = none)
lcs:    .res    1               ; ceiling style of a ladder up
lbk:    .res    2               ; ladder block (DWG bytes 40-41 + DWG)
nlad:   .res    1               ; recorded this frame
lli:    .res    MAXLAD          ; i - amin
llj:    .res    MAXLAD          ; j - bmin
llk:    .res    MAXLAD          ; 0 down, 1 up
fmo:    .res    1               ; W5 mark override for pfmk (ramp index + 1; 0 = the floor mark of the row)
lcur:     .res    1               ; current ladder
lsa:    .res    1               ; point offsets (0, 1, $FF)
lsb:    .res    1
lv:     .res    24              ; 32-bit: A = dx c (0), B = dz s (4), C = dx s (8), D = dz c (12), h c (16), h s (20)
lX:     .res    2               ; point (camera frame)
lZ:     .res    2
lq:     .res    2               ; lsx result
lW:     .res    2               ; lwz result
lcx:    .res    8               ; corner columns (4 words)
lcy:    .res    8               ; corner rows
lXc:    .res    2               ; centre
lZc:    .res    2
lWc:    .res    2
lxl:    .res    2               ; rails
lxr:    .res    2
lx0c:   .res    1               ; fill range (clipped columns), lx1c inclusive
lx1c:   .res    1
lk:     .res    1
lrg:    .res    1               ; rung count / index
lra:    .res    1               ; lvrun: rows (first, last)
lrb:    .res    1
lgb:    .res    1               ;   row group bit, 1 = high group byte
lgh:    .res    1
llb:    .res    1               ; lvrun: mark pending; lhrun: byte column of the last mark
lxc:    .res    1               ; lhrun: column
LSA:    .byte   $FF, 1, 1, $FF  ; hatch corners (sa, sb) = (-1, -1), (1, -1), (1, 1), (-1, 1)
LSB:    .byte   $FF, $FF, 1, 1

; rpinit (ZP0 = DWG): ladder block, styles; list empty
rlinit: lda     #0
        sta     nlad
        sta     fmo
        sta     lon
        ldy     #40
        lda     (ZP0),y
        iny
        ora     (ZP0),y
        beq     rli_r
        ldy     #27             ; style table present (the classes c_bot / c_top)
        lda     (ZP0),y
        dey
        ora     (ZP0),y
        beq     rli_r
        ldy     #40
        clc
        lda     (ZP0),y
        adc     ZP0
        sta     lbk
        iny
        lda     (ZP0),y
        adc     ZP0+1
        sta     lbk+1
        lda     lbk             ; (ZP0: ZP1 is zrec, the pose block, which rflinit still needs)
        sta     ZP0
        lda     lbk+1
        sta     ZP0+1
        ldy     #0
        lda     (ZP0),y
        sta     lfs
        iny
        lda     (ZP0),y
        sta     lcs
        ora     lfs
        sta     lon
rli_r:  rts

; rfaces, cell without walls (X = tile, kept): ladder down / up? -> list
rlcell: lda     nlad
        cmp     #MAXLAD
        bcs     rlc_r
        lda     tpl,x
        sta     zrec
        lda     tph,x
        sta     zrec+1
        lda     lfs
        beq     rlc_c
        ldy     #4              ; tile record byte 4: floor style
        lda     (zrec),y
        cmp     lfs
        bne     rlc_c
        lda     #0
        beq     rlc_a
rlc_c:  lda     lcs
        beq     rlc_r
        ldy     #5              ; byte 5: ceiling style
        lda     (zrec),y
        cmp     lcs
        bne     rlc_r
        lda     #1
rlc_a:  ldy     nlad
        sta     llk,y
        sec
        lda     ib
        sbc     ib0
        sta     lli,y
        sec
        lda     jb
        sbc     pjb0
        sta     llj,y
        inc     nlad
rlc_r:  rts

; ---------------------------------------------------------------- per frame (after rpits)
rlad:   lda     nlad
        bne     :+
        rts
:       lda     dwg             ; fx64, near256 (as rspr, which runs later)
        sta     ZP0
        lda     dwg+1
        sta     ZP0+1
        ldy     #30
        lda     (ZP0),y
        sta     sfx64
        iny
        lda     (ZP0),y
        sta     sfx64+1
        ldy     #34
        lda     (ZP0),y
        sta     snear
        lda     lbk             ; h c, h s (h = hatch half side, block byte 2)
        sta     ZP1
        lda     lbk+1
        sta     ZP1+1
        ldy     #2
        lda     (ZP1),y
        sta     s_X
        lda     #0
        sta     s_X+1
        ldx     #s_X-s_dx
        ldy     #16
        jsr     smulp
        ldx     #16
        jsr     lput
        ldx     #s_X-s_dx
        ldy     #18
        jsr     smulp
        ldx     #20
        jsr     lput
        lda     #0
        sta     lcur
rl_n:   jsr     lone
        inc     lcur
        lda     lcur
        cmp     nlad
        bne     rl_n
        lda     #0
        sta     fmo
        rts

; ladder lcur
lone:   ldx     lcur              ; dx = 256 (amin + li) - ox256, dz = 256 (bmin + lj) - oz256 (high: i - ox hi - borrow)
        lda     #0
        sec
        sbc     ph+20
        sta     s_dx
        php
        lda     lli,x
        clc
        adc     ph+0
        plp
        sbc     ph+22
        sta     s_dx+1
        lda     #0
        sec
        sbc     ph+21
        sta     s_dz
        php
        lda     llj,x
        clc
        adc     ph+2
        plp
        sbc     ph+23
        sta     s_dz+1
        ldx     #s_dx-s_dx      ; A = dx c
        ldy     #16
        jsr     smulp
        ldx     #0
        jsr     lput
        ldx     #s_dz-s_dx      ; B = dz s
        ldy     #18
        jsr     smulp
        ldx     #4
        jsr     lput
        ldx     #s_dx-s_dx      ; C = dx s
        ldy     #18
        jsr     smulp
        ldx     #8
        jsr     lput
        ldx     #s_dz-s_dx      ; D = dz c
        ldy     #16
        jsr     smulp
        ldx     #12
        jsr     lput
        lda     #0              ; centre
        sta     lsa
        sta     lsb
        jsr     lpt
        jcs     lone_r
        ldx     #3
:       lda     lX,x
        sta     lXc,x
        dex
        bpl     :-
        lda     #3              ; corners: Z >= near for all, then column and row
        sta     lk
lone_c: ldx     lk
        lda     LSA,x
        sta     lsa
        lda     LSB,x
        sta     lsb
        jsr     lpt
        jcs     lone_r
        jsr     lwz
        jsr     lsx
        jcs     lone_r
        lda     lk
        asl
        tax
        lda     lq
        sta     lcx,x
        lda     lq+1
        sta     lcx+1,x
        lda     lW
        sta     lac+1
        lda     lW+1
        sta     lac+2
        ldy     lcur
        lda     llk,y
        beq     :+
        lda     ctop
        sta     rc
        lda     ctop+1
        jmp     :++
:       lda     cbot
        sta     rc
        lda     cbot+1
:       sta     rc+1
        txa
        pha
        jsr     rowof
        pla
        tax
        lda     rwy
        sta     lcy,x
        lda     rwy+1
        sta     lcy+1,x
        dec     lk
        bpl     lone_c
        ; centre: W, rails, mark
        lda     lXc
        sta     lX
        lda     lXc+1
        sta     lX+1
        lda     lZc
        sta     lZ
        lda     lZc+1
        sta     lZ+1
        jsr     lwz
        lda     lW
        sta     lWc
        lda     lW+1
        sta     lWc+1
        ldx     #0              ; xl = sx(Xc - hw)
        jsr     lrail
        bcs     lone_r
        lda     lq
        sta     lxl
        lda     lq+1
        sta     lxl+1
        ldx     #1              ; xr = sx(Xc + hw)
        jsr     lrail
        bcs     lone_r
        lda     lq
        sta     lxr
        lda     lq+1
        sta     lxr+1
        ldx     lWc+1           ; W5 mark of this ladder
        lda     chi,x
        clc
        adc     #1
        sta     fmo
        jsr     lhatch
        jmp     lladder
lone_r: rts

; X = 0: lq = sx(Xc - hw, Zc), X = 1: sx(Xc + hw, Zc); C = 1 outside
lrail:  lda     lbk
        sta     ZP1
        lda     lbk+1
        sta     ZP1+1
        ldy     #3
        lda     (ZP1),y
        sta     lk
        cpx     #0
        bne     :+
        sec
        lda     lXc
        sbc     lk
        sta     lX
        lda     lXc+1
        sbc     #0
        sta     lX+1
        jmp     lsx
:       clc
        lda     lXc
        adc     lk
        sta     lX
        lda     lXc+1
        adc     #0
        sta     lX+1
        jmp     lsx

; hatch: 4 lines through the corners, visibility down (floor) / up (ceiling) over the corners' columns
lhatch: lda     #$7F            ; column range of the corners: lx0c = max(min, 0), lx1c = min(max, NC - 1)
        sta     lq+1
        lda     #$FF
        sta     lq
        lda     #$80
        sta     lW+1
        lda     #0
        sta     lW
        ldx     #6
lh_r:   lda     lcx,x           ; < min (signed)
        cmp     lq
        lda     lcx+1,x
        sbc     lq+1
        bvc     :+
        eor     #$80
:       bpl     :+
        lda     lcx,x
        sta     lq
        lda     lcx+1,x
        sta     lq+1
:       lda     lW              ; max < x (signed)
        cmp     lcx,x
        lda     lW+1
        sbc     lcx+1,x
        bvc     :+
        eor     #$80
:       bpl     :+
        lda     lcx,x
        sta     lW
        lda     lcx+1,x
        sta     lW+1
:       dex
        dex
        bpl     lh_r
        jsr     lclip
        bcs     lh_x
        ldx     lx0c
        ldy     lcur
        lda     llk,y
        bne     :+
        jsr     pfillf
        jmp     lh_d
:       jsr     pfillc
lh_d:   lda     #3
        sta     lk
lh_l:   lda     lk              ; line corner k -> corner (k + 1) & 3
        asl
        tax
        lda     lcx,x
        sta     lx0
        lda     lcx+1,x
        sta     lx0+1
        lda     lcy,x
        sta     ly0
        lda     lcy+1,x
        sta     ly0+1
        txa
        clc
        adc     #2
        and     #7
        tax
        lda     lcx,x
        sta     lx1
        lda     lcx+1,x
        sta     lx1+1
        lda     lcy,x
        sta     ly1
        lda     lcy+1,x
        sta     ly1+1
        jsr     lline
        dec     lk
        bpl     lh_l
lh_x:   rts

; lq = min column, lW = max column (signed) -> lx0c / lx1c clipped to 0 ... NC - 1, pfe = lx1c + 1; C = 1 if empty
lclip:  lda     lW+1            ; max < 0: empty
        bmi     lcl_e
        lda     lq+1            ; min >= 256: empty
        beq     :+
        bpl     lcl_e
        lda     #0              ; min < 0: 0
        sta     lq
:       lda     lq
        ldx     d_nc+1
        bne     :+
        cmp     d_nc            ; min >= NC: empty
        bcs     lcl_e
:       sta     lx0c
        lda     lW+1
        bne     lcl_m           ; max >= 256: NC - 1
        lda     lW
        ldx     d_nc+1
        bne     :+
        cmp     d_nc
        bcc     :+
lcl_m:  ldx     d_nc
        dex
        txa
:       sta     lx1c
        clc
        adc     #1
        sta     pfe
        clc
        rts
lcl_e:  sec
        rts

; ladder: rails (xl, xr) from rowOf(Wc, c_bot) to rowOf(Wc, c(rise)) / rowOf(Wc, c_top), rungs between them; visibility
; W >= wbuf over the columns xl ... xr
lladder:lda     lxl
        sta     lq
        lda     lxl+1
        sta     lq+1
        lda     lxr
        sta     lW
        lda     lxr+1
        sta     lW+1
        jsr     lclip
        bcs     lh_x
        lda     cbot            ; foot row
        sta     rc
        lda     cbot+1
        sta     rc+1
        jsr     lrow
        lda     rwy
        sta     ly0
        lda     rwy+1
        sta     ly0+1
        lda     lbk
        sta     ZP1
        lda     lbk+1
        sta     ZP1+1
        ldx     lcur
        lda     llk,x
        beq     :+
        lda     ctop            ; up: to the ceiling, all rungs
        sta     rc
        lda     ctop+1
        sta     rc+1
        ldy     #7
        lda     (ZP1),y
        jmp     :++
:       ldy     #4              ; down: to c(rise), the rungs below it
        lda     (ZP1),y
        sta     rc
        iny
        lda     (ZP1),y
        sta     rc+1
        ldy     #6
        lda     (ZP1),y
:       sta     lrg
        jsr     lrow
        lda     rwy
        sta     ly1
        lda     rwy+1
        sta     ly1+1
        lda     lxl             ; left rail
        ldx     lxl+1
        jsr     lvrun
        lda     lxr             ; right rail
        ldx     lxr+1
        jsr     lvrun
        lda     #0
        sta     lk
ll_r:   lda     lk              ; rungs
        cmp     lrg
        bcs     ll_x
        asl
        adc     #8
        tay
        lda     (ZP1),y         ; (ZP1 = ladder block, set above; lrow / lhrun keep it)
        sta     rc
        iny
        lda     (ZP1),y
        sta     rc+1
        jsr     lrow
        jsr     lhrun
        inc     lk
        jmp     ll_r
ll_x:   rts
; Rails and rungs as plain runs (2026-11-30, user: "einfache Striche"; the same pixels as line(): a vertical / horizontal
; line has one column / one row): visibility per column (lvis), one W5 mark per attribute cell, plot without line().
; rail at column A (low) / X (high) from row ly0 to ly1 (either order), clipped to the viewport
lvrun:  sta     ax
        stx     ax+1
        txa
        jne     lvr_x           ; < 0 or >= 256
        lda     d_nc+1
        bne     :+
        lda     ax
        cmp     d_nc
        jcs     lvr_x
:       ldx     ax
        jsr     lvis
        jcc     lvr_x
        lda     ly0             ; lra = min, lrb = max (signed), clipped to 0 ... VH - 1
        cmp     ly1
        lda     ly0+1
        sbc     ly1+1
        bvc     :+
        eor     #$80
:       bmi     :+
        ldx     ly1             ; ly1 < ly0
        ldy     ly1+1
        lda     ly0
        sta     lrb
        lda     ly0+1
        jmp     :++
:       ldx     ly0
        ldy     ly0+1
        lda     ly1
        sta     lrb
        lda     ly1+1
:       jmi     lvr_x           ; max < 0: nothing
        beq     :+
        lda     #$FF            ; max >= 256: 255 (then VH - 1)
        sta     lrb
:       tya                     ; min high
        bmi     :+
        jne     lvr_x           ; min >= 256
        stx     lra
        jmp     :++
:       lda     #0              ; min < 0: 0
        sta     lra
:       lda     lra
        cmp     d_vh
        jcs     lvr_x
        ldx     d_vh
        dex
        cpx     lrb
        bcs     :+
        stx     lrb
:       jsr     pxcol           ; zxb, zmsk
        lda     zxb             ; row group bit of the byte column
        lsr
        lsr
        lsr
        tay
        lda     gbit,y
        sta     lgb
        lda     #0
        cpy     #8
        rol
        sta     lgh
        lda     #1
        sta     llb             ; mark the first row
lvr_l:  lda     lra             ; mark at the first row and at every cell row start
        and     #7
        beq     lvr_m
        lda     llb
        beq     :+
lvr_m:  lda     zxb
        ldy     lra
        jsr     pfmk
        lda     #0
        sta     llb
:       ldx     lra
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
        lda     lgb
        ldy     lgh
        bne     :+
        ora     rgm_l,x
        sta     rgm_l,x
        jmp     :++
:       ora     rgm_h,x
        sta     rgm_h,x
:       lda     lra
        cmp     lrb
        beq     lvr_x
        inc     lra
        jmp     lvr_l
lvr_x:  rts
        .segment XFERXSEG       ; (code space: placed here when dbew.x was full; XTRA has room again since the memory plan, not moved)
; C = 1 if column X (0 ... NC - 1) shows the ladder: no surface, or wbuf[x] <= Wc
lvis:   lda     idb,x
        beq     :+
        lda     lWc
        cmp     wl,x
        lda     lWc+1
        sbc     wh,x
        rts
:       sec
        rts
; rung at row rwy over the columns lx0c ... lx1c (the rails, clipped)
lhrun:  lda     rwy+1
        bne     lhr_x           ; < 0 or >= 256
        lda     rwy
        cmp     d_vh
        bcs     lhr_x
        sta     ay
        lda     #0
        sta     ay+1
        sta     ax+1
        lda     #$FF
        sta     llb             ; byte column of the last mark
        lda     lx0c
        sta     lxc
lhr_l:  ldx     lxc
        jsr     lvis
        bcc     lhr_n
        lda     lxc
        sta     ax
        jsr     pxcol
        lda     zxb
        cmp     llb
        beq     :+
        sta     llb
        ldy     ay
        jsr     pfmk
:       jsr     plot+3          ; plot after its pxcol (ay, zxb, zmsk)
lhr_n:  lda     lxc
        cmp     lx1c
        beq     lhr_x
        inc     lxc
        jmp     lhr_l
lhr_x:  rts
        .segment XTRASEG
; rwy = rowOf(Wc, rc)
lrow:   lda     lWc
        sta     lac+1
        lda     lWc+1
        sta     lac+2
        jmp     rowof
; line (lx0, ly0) - (lx1, ly1) with focc = $10 (PFL / PFN)
lline:  lda     #$10
        sta     focc
        jmp     line

; ceiling visibility of the columns X ... pfe - 1: PFL = 0, PFN = YT[class] (no surface: 255; YT = 255: 0)
pfillc: lda     #0
        sta     PFL,x
        lda     idb,x
        beq     pfc_a
        lda     wl,x            ; YT[W >> 7]
        asl
        lda     wh,x
        rol
        tay
        lda     d_yt+1
        adc     #0
        sta     ZP0+1
        lda     d_yt
        sta     ZP0
        lda     (ZP0),y
        cmp     #255
        bne     pfc_s
        lda     #0
        beq     pfc_s
pfc_a:  lda     #255
pfc_s:  sta     PFN,x
        inx
        cpx     pfe
        bne     pfillc
        rts

; ---------------------------------------------------------------- arithmetic
; lv + X (4 bytes) = mp
lput:   ldy     #0
:       lda     mp,y
        sta     lv,x
        inx
        iny
        cpy     #4
        bne     :-
        rts
; s_acc (+)= lv + X: lacc0 = load, ladd = add, lsub = subtract
lacc0:  ldy     #0
:       lda     lv,x
        sta     s_acc,y
        inx
        iny
        cpy     #4
        bne     :-
        rts
ladd:   clc                     ; (unrolled: a cpy in the loop would clobber the carry)
        lda     s_acc
        adc     lv,x
        sta     s_acc
        lda     s_acc+1
        adc     lv+1,x
        sta     s_acc+1
        lda     s_acc+2
        adc     lv+2,x
        sta     s_acc+2
        lda     s_acc+3
        adc     lv+3,x
        sta     s_acc+3
        rts
lsub:   sec
        lda     s_acc
        sbc     lv,x
        sta     s_acc
        lda     s_acc+1
        sbc     lv+1,x
        sta     s_acc+1
        lda     s_acc+2
        sbc     lv+2,x
        sta     s_acc+2
        lda     s_acc+3
        sbc     lv+3,x
        sta     s_acc+3
        rts
; s_acc += A (0, 1, $FF) * (lv + X)
lsadd:  cmp     #0
        beq     :+
        cmp     #1
        beq     ladd
        bne     lsub
:       rts
; A = s_acc >> 14 (low in A, high in X), arithmetic
lshr:   asl     s_acc
        rol     s_acc+1
        rol     s_acc+2
        rol     s_acc+3
        asl     s_acc
        rol     s_acc+1
        rol     s_acc+2
        rol     s_acc+3
        lda     s_acc+2
        ldx     s_acc+3
        rts

; point (lsa, lsb): X = (A - B + sa hc - sb hs) >> 14, Z = (C + D + sa hs + sb hc) >> 14 -> lX, lZ; C = 1 if Z < near256
lpt:    ldx     #0
        jsr     lacc0
        ldx     #4
        jsr     lsub
        ldx     #16
        lda     lsa
        jsr     lsadd
        ldx     #20
        lda     lsb
        eor     #$FF            ; - sb (two's complement: 1 <-> $FF, 0 stays 0)
        clc
        adc     #1
        jsr     lsadd
        jsr     lshr
        sta     lX
        stx     lX+1
        ldx     #8
        jsr     lacc0
        ldx     #12
        jsr     ladd
        ldx     #20
        lda     lsa
        jsr     lsadd
        ldx     #16
        lda     lsb
        jsr     lsadd
        jsr     lshr
        sta     lZ
        stx     lZ+1
        txa                     ; Z < near256 (signed): C = 1
        bmi     lpt_n
        bne     :+
        lda     lZ
        cmp     snear
        bcc     lpt_n
:       clc
        rts
lpt_n:  sec
        rts

; lW = min(65535, K 256 / lZ) (lZ >= near256 > 0)
lwz:    lda     dwg
        sta     ZP0
        lda     dwg+1
        sta     ZP0+1
        ldy     #25
        lda     (ZP0),y         ; K hi
        ldx     lZ+1
        bne     :+
        cmp     lZ              ; Z < 256 and K hi >= Z: W >= 65536
        bcc     :+
        lda     #$FF
        sta     lW
        sta     lW+1
        rts
:       sta     un+2
        dey
        lda     (ZP0),y
        sta     un+1
        lda     #0
        sta     un
        sta     un+3
        sta     un+4
        sta     ud+2
        lda     lZ
        sta     ud
        lda     lZ+1
        sta     ud+1
        jsr     udivs
        lda     uq
        sta     lW
        lda     uq+1
        sta     lW+1
        rts

; lq = NC/2 + floor(lX fx64 / (64 lZ)); C = 1 if the quotient of |X| is >= 7936 (as the sprites: outside)
lsx:    lda     lX+1
        sta     s_sg
        bpl     :+
        sec
        lda     #0
        sbc     lX
        sta     ma
        lda     #0
        sbc     lX+1
        sta     ma+1
        jmp     :++
:       lda     lX
        sta     ma
        lda     lX+1
        sta     ma+1
:       lda     sfx64
        sta     mb
        lda     sfx64+1
        sta     mb+1
        jsr     qmul16
        lda     #0              ; un = mp >> 6 (mp << 2, bytes 1 ... 4), mp = bits 0-5 << 2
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
        lda     lZ
        sta     ud
        lda     lZ+1
        sta     ud+1
        lda     #0
        sta     un+4
        sta     ud+2
        lda     un+2            ; quotient >= 65536
        cmp     ud
        lda     un+3
        sbc     ud+1
        bcs     lsx_o
        jsr     udivs
        lda     uq+1            ; q >= 7936
        cmp     #>8000
        bcs     lsx_o
        lda     s_sg
        bpl     :++
        sec                     ; X < 0: q = -q - (r <> 0)
        lda     #0
        sbc     uq
        sta     uq
        lda     #0
        sbc     uq+1
        sta     uq+1
        lda     ur
        ora     ur+1
        ora     ur+2
        ora     mp
        beq     :++
        lda     uq
        bne     :+
        dec     uq+1
:       dec     uq
:       lda     d_nc+1          ; NC / 2 + q
        lsr
        sta     lq+1
        lda     d_nc
        ror
        clc
        adc     uq
        sta     lq
        lda     lq+1
        adc     uq+1
        sta     lq+1
        clc
        rts
lsx_o:  sec
        rts

        .include "shade.s"      ; W5 shade marks, slanted pattern lines (resident too)
