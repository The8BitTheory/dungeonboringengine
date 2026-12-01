; ================================================================ abyss (spec "Abyss"; normative: pits() in wire.js)
; Simplified look "C" (2026-11-30): pits = cells of the pose rectangle inside the map without walls and floor style 0
; (DWG byte 39 = corner stroke s in 1/16 wall heights, 0 = off). rfaces marks them (rpitc, cells without walls) and the
; cells with walls (rpwall) per row in pm_* / pw_*; rpits (after the floor dots, before the sprite list) skips hidden pit
; cells (phid), draws the rim (class c_bot) of every side of a visible pit cell towards a non-pit cell without walls and
; a vertical stroke c_bot ... cs = c_bot + floor((c_bot - c_top) s / 16) at every corner where the boundary turns and a
; far side ends. Visibility per pixel (x, y): y >= PFL[x] (below the bottom edge of the surface of the column), through
; the lib's line with focc = $10. Included by render.s; code in bank 1 $2000-$3FFF (dbew.x, XTRASEG).
        .segment XTRASEG
PFL     = $F900                 ; per column (x < NC <= 256): first row visible on the floor: no surface 0, else
                                ;   YB[class] + 1 (255: none) (sprite list area $F900-$FAFF: rspr fills it after rpits)
PFN     = $FA00                 ;   rows visible from PFL: 256 - PFL (0 -> 255)
MAXPJ   = 16                    ; pose rectangle <= 16 x 16 with [abyss] (bakeDwg checks it)
pm_l:   .res    MAXPJ           ; pit cells per row j - bmin (bits i - amin)
pm_h:   .res    MAXPJ
pw_l:   .res    MAXPJ           ; cells with walls
pw_h:   .res    MAXPJ
pv_l:   .res    MAXPJ           ; visible (not hidden) pit cells
pv_h:   .res    MAXPJ
prb_l:  .res    MAXPJ+1         ; corner table row addresses (b = 0 ... nj)
prb_h:  .res    MAXPJ+1
pon:    .res    1               ; stroke s (DWG byte 39; 0 = off)
pany:   .res    1               ; a pit cell in this frame
pjb0:   .res    1               ; bmin (biased, as jb)
pzb:    .res    2               ; pose block
pni:    .res    1               ; amax - amin
pnj:    .res    1               ; bmax - bmin
pi:     .res    1               ; cell / corner i - amin
pj:     .res    1               ;               j - bmin
psd:    .res    1               ; side 0 near, 1 far, 2 left, 3 right
pdst:   .res    1
cs:     .res    2               ; class of the stroke end
ptmp:   .res    3
pyy:    .res    2
pv0:    .res    2               ; rows of the line ends
pv1:    .res    2
pwx:    .res    2               ; phid: max W, x range
pxa:    .res    2
pxb:    .res    2
pfe:    .res    1               ; pfillf / ladder fills: end column (exclusive, byte)

DA0:    .byte   0, 1, 0, 1      ; faceCorners: corner offsets (a, b) of e0 / e1 per side
DB0:    .byte   0, 1, 1, 0
DA1:    .byte   1, 0, 0, 1
DB1:    .byte   0, 1, 0, 1
PNI:    .byte   0, 0, $FF, 1    ; neighbour beyond the side (NBI, NBJ)
PNJ:    .byte   $FF, 1, 0, 0
PSTK:   .byte   0, 1, 2, 0, 0, 0, 2, 1, 0, 1, 0, 2, 0, 0, 0, 0   ; corner pattern p00 + 2 p10 + 4 p01 + 8 p11: stroke if
                                ; the camera is left (1) / right (2) of the lateral line a - 0.5; 0: none

; rflinit (zrec = pose block, ph): stroke, masks cleared
rpinit: lda     zrec
        sta     pzb
        lda     zrec+1
        sta     pzb+1
        lda     ph+2
        eor     #$80
        sta     pjb0
        lda     dwg
        sta     ZP0
        lda     dwg+1
        sta     ZP0+1
        ldy     #39
        lda     (ZP0),y
        sta     pon
        lda     #0
        sta     pany
        ldx     #MAXPJ-1
:       sta     pm_l,x
        sta     pm_h,x
        sta     pw_l,x
        sta     pw_h,x
        dex
        bpl     :-
        jmp     rlinit          ; ladders (ladder.s)

; rfaces, cell with walls (X = tile): mark it, then cellfaces
rpwall: lda     pon
        beq     :+
        stx     ptmp
        jsr     pcell
        ora     pw_l,x
        sta     pw_l,x
        lda     ptmp+1
        ora     pw_h,x
        sta     pw_h,x
        ldx     ptmp
:       jmp     cellfaces

; rfaces, cell without walls (X = tile): pit if floor style 0; then the floor dots path
rpitc:  lda     lon             ; ladder cell? (ladder.s; keeps X)
        beq     :+
        jsr     rlcell
:       lda     pon
        beq     rpitc_f
        lda     tsm,x
        bmi     rpitc_f
        lda     tpl,x
        sta     zrec
        lda     tph,x
        sta     zrec+1
        ldy     #4              ; tile record byte 4: floor style
        lda     (zrec),y
        bne     rpitc_f
        stx     ptmp
        jsr     pcell
        ora     pm_l,x
        sta     pm_l,x
        lda     ptmp+1
        ora     pm_h,x
        sta     pm_h,x
        lda     #1
        sta     pany
        ldx     ptmp
rpitc_f:bit     flrow
        bmi     :+
        jmp     rfaces_next
:       jmp     rflrec

; current rfaces cell: X = row j - bmin, A / ptmp+1 = bit of i - amin in the low / high mask byte
pcell:  sec
        lda     ib
        sbc     ib0
        tay
        lda     #0
        sta     ptmp+1
        lda     gbit,y
        cpy     #8
        bcc     :+
        sta     ptmp+1
        lda     #0
:       pha
        sec
        lda     jb
        sbc     pjb0
        tax
        pla
        rts

; A = i - amin, X = j - bmin (any byte): C = 1 if a pit cell of the rectangle; keeps X
pitq:   cmp     pni
        bcs     pitq_n
        cpx     pnj
        bcs     pitq_n
        tay
        lda     gbit,y
        cpy     #8
        bcs     :+
        and     pm_l,x
        jmp     pitq_t
:       and     pm_h,x
pitq_t: cmp     #1
        rts
pitq_n: clc
        rts

; A = i - amin, X = j - bmin (inside the rectangle): C = 1 if a visible pit cell
pvq:    tay
        lda     gbit,y
        cpy     #8
        bcs     :+
        and     pv_l,x
        jmp     pitq_t
:       and     pv_h,x
        jmp     pitq_t

; A = i - amin, X = j - bmin: C = 1 if a cell with walls of the rectangle
wallq:  cmp     pni
        bcs     pitq_n
        cpx     pnj
        bcs     pitq_n
        tay
        lda     gbit,y
        cpy     #8
        bcs     :+
        and     pw_l,x
        jmp     pitq_t
:       and     pw_h,x
        jmp     pitq_t

; ---------------------------------------------------------------- per frame
rpits:  jsr     rpitsa          ; abyss, then the ladders (ladder.s)
        jmp     rlad
rpitsa: lda     pany
        bne     :+
        rts
:       sec                     ; cs = c_bot + floor((c_bot - c_top) s / 16)
        lda     cbot
        sbc     ctop
        sta     pyy
        lda     cbot+1
        sbc     ctop+1
        sta     pyy+1
        lda     #0
        sta     ptmp
        sta     ptmp+1
        sta     ptmp+2
        ldx     pon
:       clc
        lda     ptmp
        adc     pyy
        sta     ptmp
        lda     ptmp+1
        adc     pyy+1
        sta     ptmp+1
        lda     ptmp+2
        adc     #0
        sta     ptmp+2
        dex
        bne     :-
        ldx     #4
:       lsr     ptmp+2
        ror     ptmp+1
        ror     ptmp
        dex
        bne     :-
        clc
        lda     cbot
        adc     ptmp
        sta     cs
        lda     cbot+1
        adc     ptmp+1
        sta     cs+1
        sec
        lda     ph+1
        sbc     ph+0
        sta     pni
        sec
        lda     ph+3
        sbc     ph+2
        sta     pnj
        clc                     ; corner table row addresses
        lda     pzb
        adc     ph+10
        sta     ptmp
        lda     pzb+1
        adc     ph+11
        sta     ptmp+1
        lda     ph+9            ; row length na * 4
        asl
        asl
        sta     pdst
        ldx     #0
:       lda     ptmp
        sta     prb_l,x
        lda     ptmp+1
        sta     prb_h,x
        clc
        lda     ptmp
        adc     pdst
        sta     ptmp
        bcc     :+
        inc     ptmp+1
:       cpx     pnj
        inx
        bcc     :--
        lda     #0              ; visible pit cells: pit and not hidden (phid)
        sta     pdst            ; (any visible)
        sta     pj
rpv_j:  ldx     pj
        lda     #0
        sta     pv_l,x
        sta     pv_h,x
        sta     pi
rpv_i:  lda     pi
        ldx     pj
        jsr     pitq
        bcc     rpv_n
        jsr     phid
        bcs     rpv_n
        inc     pdst
        ldy     pi
        ldx     pj
        lda     gbit,y
        cpy     #8
        bcs     :+
        ora     pv_l,x
        sta     pv_l,x
        jmp     rpv_n
:       ora     pv_h,x
        sta     pv_h,x
rpv_n:  inc     pi
        lda     pi
        cmp     pni
        bne     rpv_i
        inc     pj
        lda     pj
        cmp     pnj
        bne     rpv_j
        lda     pdst
        bne     :+
        rts
:       ldx     #0              ; per column: PFL, PFN (all columns; NC <= 256, NC = 256: X wraps to 0)
        lda     d_nc
        sta     pfe
        jsr     pfillf
        ; rims: sides of the visible pit cells towards a non-pit cell without walls
        lda     #0
        sta     pj
rp2_j:  lda     #0
        sta     pi
rp2_i:  lda     pi
        ldx     pj
        jsr     pvq
        bcc     rp2_n
        lda     #0
        sta     psd
rp2_s:  ldy     psd
        clc
        lda     pj
        adc     PNJ,y
        tax
        clc
        lda     pi
        adc     PNI,y
        pha
        jsr     pitq
        pla
        bcs     rp2_ns
        jsr     wallq
        bcs     rp2_ns
        jsr     pends
        bcs     rp2_ns
        lda     cbot
        sta     rc
        lda     cbot+1
        sta     rc+1
        jsr     prow0
        lda     rwy
        sta     pv0
        lda     rwy+1
        sta     pv0+1
        jsr     prow1
        lda     rwy
        sta     pv1
        lda     rwy+1
        sta     pv1+1
        jsr     pline0
rp2_ns: inc     psd
        lda     psd
        cmp     #4
        jne     rp2_s
rp2_n:  inc     pi
        lda     pi
        cmp     pni
        jne     rp2_i
        inc     pj
        lda     pj
        cmp     pnj
        jne     rp2_j
        ; corner strokes (corner indices 0 ... ni, 0 ... nj)
        lda     #0
        sta     pj
rp3_j:  ldx     pj              ; rows pj - 1 and pj without pit cells: no corner in this lattice row
        cpx     pnj
        bcs     :+
        lda     pm_l,x
        ora     pm_h,x
        bne     rp3_r
:       dex
        cpx     pnj
        bcs     :+
        lda     pm_l,x
        ora     pm_h,x
        bne     rp3_r
:       jmp     rp3_nj
rp3_r:  lda     #0
        sta     pi
rp3_i:  lda     #0
        sta     pdst
        ldx     pj              ; p11 (pi, pj), p01 (pi - 1, pj), p10 (pi, pj - 1), p00 (pi - 1, pj - 1)
        lda     pi
        jsr     pitq
        rol     pdst
        ldx     pj
        lda     pi
        sec
        sbc     #1
        jsr     pitq
        rol     pdst
        ldx     pj
        dex
        lda     pi
        jsr     pitq
        rol     pdst
        ldx     pj
        dex
        lda     pi
        sec
        sbc     #1
        jsr     pitq
        rol     pdst            ; pdst = p00 + 2 p10 + 4 p01 + 8 p11
        ldx     pdst
        lda     PSTK,x
        jeq     rp3_n
        tay                     ; D = ox256 - (256 (pi + amin) - 128): stroke if D < 0 (Y = 1) / D > 0 (Y = 2)
        clc
        lda     pi
        adc     ph+0
        sec
        sbc     #1
        sta     ptmp+1
        sec
        lda     ph+20
        sbc     #$80
        sta     ptmp
        lda     ph+22
        sbc     ptmp+1
        cpy     #1
        bne     :+
        tax                     ; left: D < 0
        jpl     rp3_n
        jmp     rp3_c
:       tax                     ; right: D > 0
        jmi     rp3_n
        bne     rp3_c
        lda     ptmp
        jeq     rp3_n
rp3_c:  lda     pi
        ldx     pj
        ldy     #0
        jsr     pcorn
        lda     e0+2
        ora     e0+3
        jeq     rp3_n
        lda     e0+1            ; behind a nearer surface at its column: skip
        bne     rp3_v
        ldx     e0
        lda     d_nc+1
        bne     :+
        cpx     d_nc
        bcs     rp3_v
:       lda     idb,x
        beq     rp3_v
        lda     e0+2
        cmp     wl,x
        lda     e0+3
        sbc     wh,x
        jcc     rp3_n           ; W < wbuf[x]
rp3_v:  ldx     #3
:       lda     e0,x
        sta     e1,x
        dex
        bpl     :-
        lda     cbot            ; stroke c_bot ... cs at the corner column
        sta     rc
        lda     cbot+1
        sta     rc+1
        jsr     prow0
        lda     rwy
        sta     pv0
        lda     rwy+1
        sta     pv0+1
        lda     cs
        sta     rc
        lda     cs+1
        sta     rc+1
        jsr     prow0
        lda     rwy
        sta     pv1
        lda     rwy+1
        sta     pv1+1
        jsr     pline0
rp3_n:  inc     pi
        lda     pi
        cmp     pni
        beq     :+
        bcc     :+
        jmp     rp3_nj
:       jmp     rp3_i
rp3_nj: inc     pj
        lda     pj
        cmp     pnj
        beq     :+
        bcc     :+
        rts
:       jmp     rp3_j

; floor visibility of the columns X ... pfe - 1 (byte; X = pfe after the loop): PFL = first visible row (no surface: 0,
; else YB[class] + 1, 255: none), PFN = 256 - PFL (0 -> 255)
pfillf: lda     idb,x
        beq     rp_ar0
        lda     wl,x            ; YB[W >> 7]: Y = bits 0-7, C = bit 8 of the class
        asl
        lda     wh,x
        rol
        tay
        lda     d_yb+1
        adc     #0
        sta     ZP0+1
        lda     d_yb
        sta     ZP0
        lda     (ZP0),y
        cmp     #255
        beq     rp_ar1
        adc     #1              ; C = 0 here
        bne     rp_ar1
rp_ar0: lda     #0
rp_ar1: sta     PFL,x
        eor     #$FF            ; 256 - PFL (0: 255)
        clc
        adc     #1
        bne     :+
        lda     #255
:       sta     PFN,x
        inx
        cpx     pfe
        bne     pfillf
        rts

; line (e0.x, pv0) - (e1.x, pv1) through line() of render.s with focc = $10 (floor visibility)
pline0: lda     e0
        sta     lx0
        lda     e0+1
        sta     lx0+1
        lda     e1
        sta     lx1
        lda     e1+1
        sta     lx1+1
        lda     pv0
        sta     ly0
        lda     pv0+1
        sta     ly0+1
        lda     pv1
        sta     ly1
        lda     pv1+1
        sta     ly1+1
        lda     #$10
        sta     focc
        jmp     line

; lxsetup for abyss lines: template "lda zly / sec / sbc (ZP0),y / cmp (ZP1),y / nop / bcs" with ZP0 / ZP1 = PFL / PFN at
; column ax, no W4 rows; continues in lxsetup
plxset: lda     #<(lx_s-lxv5-2)
        sta     lxv5+1
        ldx     #8
:       lda     PTPL,x
        sta     lxv1,x
        dex
        bpl     :-
        clc
        lda     #<PFL
        adc     ax
        sta     ZP0
        lda     #>PFL
        adc     ax+1
        sta     ZP0+1
        clc
        lda     #<PFN
        adc     ax
        sta     ZP1
        lda     #>PFN
        adc     ax+1
        sta     ZP1+1
        jmp     lxset_t
PTPL:   .byte   $A5, zly, $38, $F1, ZP0, $D1, ZP1, $EA, $B0

; vis for abyss lines (y-major loop): C = 1 if (ay - PFL[ax]) < PFN[ax]
pvis:   ldx     ax
        lda     ay
        sec
        sbc     PFL,x
        cmp     PFN,x
        bcs     :+
        jsr     pfmk_a          ; visible: W5 floor mark (the y-major loop plots it next)
        sec
        rts
:       clc
        rts

; rwy = rowof(W of e0 / e1, rc)
prow0:  lda     e0+2
        sta     lac+1
        lda     e0+3
        sta     lac+2
        jmp     rowof
prow1:  lda     e1+2
        sta     lac+1
        lda     e1+3
        sta     lac+2
        jmp     rowof

; corner (A = a - amin, X = b - bmin) of the pose -> e0 (Y = 0) / e1 (Y = 4): column, W
pcorn:  sty     pdst
        asl                     ; a * 4 (a <= 16)
        asl
        clc
        adc     prb_l,x
        sta     ZP0
        lda     prb_h,x
        adc     #0
        sta     ZP0+1
        ldx     pdst
        ldy     #0
:       lda     (ZP0),y
        sta     e0,x
        inx
        iny
        cpy     #4
        bne     :-
        rts

; cell (pi, pj): C = 1 if hidden (all corners W > 0; every column of their x range inside the viewport has a surface with
; wbuf > max W; empty range: hidden)
phid:   lda     #0
        sta     pwx
        sta     pwx+1
        lda     #$FF            ; xa = +32767 (min), xb = -32768 (max)
        sta     pxa
        lda     #$7F
        sta     pxa+1
        lda     #0
        sta     pxb
        lda     #$80
        sta     pxb+1
        lda     pi              ; corners (i, j), (i + 1, j)
        ldx     pj
        ldy     #0
        jsr     pcorn
        ldx     pj
        lda     pi
        clc
        adc     #1
        ldy     #4
        jsr     pcorn
        jsr     phid2
        bcc     phid_v
        ldx     pj              ; corners (i, j + 1), (i + 1, j + 1)
        inx
        lda     pi
        ldy     #0
        jsr     pcorn
        ldx     pj
        inx
        lda     pi
        clc
        adc     #1
        ldy     #4
        jsr     pcorn
        jsr     phid2
        bcc     phid_v
        lda     pxa+1           ; x0 = max(xa, 0), x1 = min(xb, NC - 1)
        bpl     :+
        lda     #0
        sta     pxa
        sta     pxa+1
:       lda     pxb+1
        bmi     phid_h          ; xb < 0: hidden
        lda     pxa+1
        bne     phid_h          ; xa >= 256: hidden
        lda     pxa
        ldx     d_nc+1
        bne     :+
        cmp     d_nc
        bcs     phid_h          ; xa >= NC
:       lda     pxb+1
        bne     :+
        lda     pxb
        ldx     d_nc+1
        bne     :++
        cmp     d_nc
        bcc     :++
:       ldx     d_nc
        dex
        stx     pxb
:       ldx     pxa
phid_l: lda     idb,x
        beq     phid_v
        lda     pwx             ; wbuf[x] > max W ?
        cmp     wl,x
        lda     pwx+1
        sbc     wh,x
        bcs     phid_v          ; max W >= wbuf[x]: visible
        cpx     pxb
        beq     phid_h
        inx
        bne     phid_l
phid_h: sec
        rts
phid_v: clc
        rts
; corners e0, e1: C = 0 if a W is 0; else update max W, xa (min x), xb (max x); C = 1
phid2:  ldx     #0
phid2_l:lda     e0+2,x
        ora     e0+3,x
        bne     :+
        clc
        rts
:       lda     pwx
        cmp     e0+2,x
        lda     pwx+1
        sbc     e0+3,x
        bcs     :+
        lda     e0+2,x
        sta     pwx
        lda     e0+3,x
        sta     pwx+1
:       lda     e0,x            ; x < xa (signed)
        cmp     pxa
        lda     e0+1,x
        sbc     pxa+1
        bvc     :+
        eor     #$80
:       bpl     :+
        lda     e0,x
        sta     pxa
        lda     e0+1,x
        sta     pxa+1
:       lda     pxb             ; xb < x (signed)
        cmp     e0,x
        lda     pxb+1
        sbc     e0+1,x
        bvc     :+
        eor     #$80
:       bpl     :+
        lda     e0,x
        sta     pxb
        lda     e0+1,x
        sta     pxb+1
:       cpx     #4
        beq     :+
        ldx     #4
        jmp     phid2_l
:       sec
        rts

; ends of side psd of cell (pi, pj) -> e0, e1 (corners, or the near table entry if one W is 0); C = 1: none
pends:  ldy     psd
        clc
        lda     pi
        adc     DA0,y
        pha
        clc
        lda     pj
        adc     DB0,y
        tax
        pla
        ldy     #0
        jsr     pcorn
        ldy     psd
        clc
        lda     pi
        adc     DA1,y
        pha
        clc
        lda     pj
        adc     DB1,y
        tax
        pla
        ldy     #4
        jsr     pcorn
        lda     e0+2
        ora     e0+3
        sta     ptmp
        lda     e1+2
        ora     e1+3
        sta     ptmp+1
        ora     ptmp
        beq     pends_x         ; both behind the near plane
        lda     ptmp
        beq     pends_nr
        lda     ptmp+1
        beq     pends_nr
        clc
        rts
pends_nr:                       ; near table: i, j (cell, signed), side, 0, e0, e1 (12 bytes each)
        clc
        lda     pzb
        adc     ph+12
        sta     ZP0
        lda     pzb+1
        adc     ph+13
        sta     ZP0+1
        clc
        lda     pi
        adc     ph+0
        sta     ptmp
        clc
        lda     pj
        adc     ph+2
        sta     ptmp+1
        ldx     ph+8
        beq     pends_x
pends_l:ldy     #0
        lda     (ZP0),y
        cmp     ptmp
        bne     pends_s
        iny
        lda     (ZP0),y
        cmp     ptmp+1
        bne     pends_s
        iny
        lda     (ZP0),y
        cmp     psd
        bne     pends_s
        ldy     #4
:       lda     (ZP0),y
        sta     e0-4,y
        iny
        cpy     #12
        bne     :-
        clc
        rts
pends_s:clc
        lda     ZP0
        adc     #12
        sta     ZP0
        bcc     :+
        inc     ZP0+1
:       dex
        bne     pends_l
pends_x:sec
        rts

        .include "ladder.s"     ; ladders (resident too)
