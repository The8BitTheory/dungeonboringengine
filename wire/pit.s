; ================================================================ abyss (spec "Abyss"; normative: pits() in wire.js)
; Pits = cells of the pose rectangle inside the map without walls and floor style 0 (DWG byte 39 = depth D in wall heights,
; 0 = off). rfaces marks them (rpitc, cells without walls) and the cells with walls (rpwall) per row in pm_* / pw_*;
; rpits (after the floor dots, before the sprite list) builds the pit spans per column (rows covered by the floor quads
; of the pit cells), draws the rim (class c_bot) and the bottom (class cpit = c_bot + D (c_bot - c_top)) of every pit
; cell side towards a non-pit cell and a vertical line at every corner where the pit boundary turns. Visibility per
; pixel (x, y): floor: y >= PFL[x] (row below the bottom edge of the surface of the column); pit: also
; PLO[x] <= y < PHI[x]. Included by render.s; code in bank 1 $3000-$3FFF (dbew.x, XTRASEG).
        .segment XTRASEG
PLO:    .res    256             ; per column (x < NC <= 256): first span row, clamped 0 ... 255
PHI     = $F900                 ;   end row + 1, clamped 0 ... 255 (sprite list area $F900-$FAFF: rspr fills it after
                                ;   rpits; the W3 variables from $FB80 are not touched)
PFL:    .res    256             ;   first row visible on the floor: no surface 0, else YB[class] + 1 (255: none)
PFN     = $FA00                 ;   floor: rows visible from PFL (256 - PFL, 0 -> 255); PLO / PHI become max(PLO, PFL) / length
MAXPJ   = 16                    ; pose rectangle <= 16 x 16 with [abyss] (bakeDwg checks it)
pm_l:   .res    MAXPJ           ; pit cells per row j - bmin (bits i - amin)
pm_h:   .res    MAXPJ
pw_l:   .res    MAXPJ           ; cells with walls
pw_h:   .res    MAXPJ
pon:    .res    1               ; depth D (DWG byte 39; 0 = off)
pany:   .res    1               ; a pit cell in this frame
pjb0:   .res    1               ; bmin (biased, as jb)
pzb:    .res    2               ; pose block
pni:    .res    1               ; amax - amin
pnj:    .res    1               ; bmax - bmin
pi:     .res    1               ; cell / corner i - amin
pj:     .res    1               ;               j - bmin
psd:    .res    1               ; side 0 near, 1 far, 2 left, 3 right
pdst:   .res    1
pmode:  .res    1               ; pline visibility: 0 floor, $80 pit
cpit:   .res    2
pya:    .res    2               ; pspan: rows of the ends
pyb:    .res    2
pyy:    .res    2               ;   row of the current column
pxs:    .res    1               ;   columns xs ... xe
pxe:    .res    1
ptmp:   .res    2
pv0:    .res    2
pv1:    .res    2
pxmin:  .res    1               ; columns / rows of the pit spans (pit lines only iterate there)
pxmax:  .res    1
prmin:  .res    1
prmax:  .res    1
pnone:  .res    1               ; bit 7: no span at all
MAXPE   = 48
pen:    .res    1               ; boundary side index (pass 1 and 2 visit them in the same order)
pc0l:   .res    MAXPE           ; c_bot rows of the ends of boundary side pen (pass 1 -> pass 2)
pc0h:   .res    MAXPE
pc1l:   .res    MAXPE
pc1h:   .res    MAXPE
pv_l:   .res    MAXPJ           ; visible (not hidden) pit cells per row
pv_h:   .res    MAXPJ
prb_l:  .res    MAXPJ+1         ; corner table row addresses (b = 0 ... nj)
prb_h:  .res    MAXPJ+1
pwx:    .res    2               ; phid: max W, x range
pxa:    .res    2
pxb:    .res    2

DA0:    .byte   0, 1, 0, 1      ; faceCorners: corner offsets (a, b) of e0 / e1 per side
DB0:    .byte   0, 1, 1, 0
DA1:    .byte   1, 0, 0, 1
DB1:    .byte   0, 1, 0, 1
PNI:    .byte   0, 0, $FF, 1    ; neighbour beyond the side (NBI, NBJ)
PNJ:    .byte   $FF, 1, 0, 0
PTURN:  .byte   0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 0   ; corner pattern p00 + 2 p10 + 4 p01 + 8 p11 turns

; rflinit (zrec = pose block, ph): depth, masks cleared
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
        rts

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
rpitc:  lda     pon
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
rpits:  lda     pany
        bne     :+
        rts
:       sec                     ; cpit = c_bot + D (c_bot - c_top)
        lda     cbot
        sbc     ctop
        sta     ptmp
        lda     cbot+1
        sbc     ctop+1
        sta     ptmp+1
        lda     cbot
        sta     cpit
        lda     cbot+1
        sta     cpit+1
        ldx     pon
:       clc
        lda     cpit
        adc     ptmp
        sta     cpit
        lda     cpit+1
        adc     ptmp+1
        sta     cpit+1
        dex
        bne     :-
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
        ldx     pnj             ; no visible pit cell: nothing to draw
        lda     #0
:       dex
        bmi     :+
        ora     pv_l,x
        ora     pv_h,x
        jmp     :-
:       cmp     #0
        bne     :+
        rts
:       ldx     #0              ; per column: spans empty
rp_col: lda     #255
        sta     PLO,x
        lda     #0
        sta     PHI,x
        inx
        cpx     d_nc            ; NC <= 256 (NC = 256: X wraps to 0)
        bne     rp_col
        ; pass 1: spans of the boundary sides
        lda     #0
        sta     pen
        sta     pj
rp1_j:  lda     #0
        sta     pi
rp1_i:  lda     pi
        ldx     pj
        jsr     pvq
        bcc     rp1_n
        lda     #0
        sta     psd
rp1_s:  ldy     psd             ; boundary sides only (towards a non-pit cell)
        clc
        lda     pj
        adc     PNJ,y
        tax
        clc
        lda     pi
        adc     PNI,y
        jsr     pitq
        bcs     :+
        jsr     pends
        bcs     :+
        jsr     pspan
:       inc     psd
        lda     psd
        cmp     #4
        bne     rp1_s
rp1_n:  inc     pi
        lda     pi
        cmp     pni
        bne     rp1_i
        inc     pj
        lda     pj
        cmp     pnj
        bne     rp1_j
        ; per column: floor row PFL (no surface 0, else YB[W >> 7] + 1, 255: none), floor LEN PFN = 256 - PFL (0: 255);
        ; pit LO = max(PLO, PFL), LEN = PHI - LO (0 if PHI <= LO) -> PLO / PHI; visible iff (y - LO[x]) < LEN[x]
        ; (unsigned, y < 256); extent of the visible pit rows: columns pxmin ... pxmax, rows prmin ... prmax - 1
        lda     #$80
        sta     pnone
        lda     #255
        sta     prmin
        lda     #0
        sta     prmax
        tax
rp_ar:  lda     idb,x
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
        cmp     PLO,x
        bcc     :+
        sta     PLO,x
:       eor     #$FF            ; 256 - PFL (0: 255)
        clc
        adc     #1
        bne     :+
        lda     #255
:       sta     PFN,x
        lda     PHI,x
        sec
        sbc     PLO,x
        bcs     :+
        lda     #0
:       sta     PHI,x
        beq     rp_ar_n
        clc
        adc     PLO,x
        bcc     :+
        lda     #255
:       cmp     prmax
        bcc     :+
        sta     prmax
:       lda     PLO,x
        cmp     prmin
        bcs     :+
        sta     prmin
:       bit     pnone
        bpl     :+
        stx     pxmin
        lda     #0
        sta     pnone
:       stx     pxmax
rp_ar_n:inx
        cpx     d_nc
        bne     rp_ar
        lda     #0
        sta     pen
        ; pass 2: rim and bottom of the sides towards non-pit cells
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
        jsr     pitq
        bcs     rp2_ns
        jsr     pends
        bcs     rp2_ns
        jsr     pcget           ; c_bot rows of the ends -> pv0, pv1
        ldy     psd
        clc
        lda     pj
        adc     PNJ,y
        tax
        clc
        lda     pi
        adc     PNI,y
        jsr     wallq
        bcs     :+              ; the neighbour has walls: its bottom edge is the rim
        lda     #0
        sta     pmode
        jsr     pline0
:       lda     cpit
        ldx     cpit+1
        ldy     #$80
        jsr     pedge
rp2_ns: inc     psd
        lda     psd
        cmp     #4
        bne     rp2_s
rp2_n:  inc     pi
        lda     pi
        cmp     pni
        bne     rp2_i
        inc     pj
        lda     pj
        cmp     pnj
        bne     rp2_j
        ; pass 3: corners where the boundary turns (corner indices 0 ... ni, 0 ... nj)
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
        lda     PTURN,x
        jeq     rp3_n
        lda     pi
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
        lda     cbot            ; vertical line c_bot ... cpit at the corner column
        sta     rc
        lda     cbot+1
        sta     rc+1
        jsr     prow0
        lda     rwy
        sta     pv0
        lda     rwy+1
        sta     pv0+1
        lda     cpit
        sta     rc
        lda     cpit+1
        sta     rc+1
        jsr     prow0
        lda     rwy
        sta     pv1
        lda     rwy+1
        sta     pv1+1
        bit     pnone           ; vertical: clip the rows to prmin ... prmax - 1 (same pixels)
        bmi     rp3_n2
        lda     pv0
        ldx     pv0+1
        jsr     pltmin
        bcc     :+
        lda     prmin
        sta     pv0
        lda     #0
        sta     pv0+1
:       lda     pv1
        ldx     pv1+1
        jsr     pgemax
        bcc     :+
        ldx     prmax
        dex
        stx     pv1
        lda     #0
        sta     pv1+1
:       lda     pv1             ; pv0 > pv1: nothing
        cmp     pv0
        lda     pv1+1
        sbc     pv0+1
        bvc     :+
        eor     #$80
:       bmi     rp3_n2
        lda     #$80
        sta     pmode
        jsr     pline0
rp3_n2:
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

; pass 2: c_bot rows of boundary side pen -> pv0 / pv1 (cache of pass 1, else rowof); pen + 1
pcget:  ldx     pen
        inc     pen
        cpx     #MAXPE
        bcs     :+
        lda     pc0l,x
        sta     pv0
        lda     pc0h,x
        sta     pv0+1
        lda     pc1l,x
        sta     pv1
        lda     pc1h,x
        sta     pv1+1
        rts
:       lda     cbot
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
        rts

; pit line pv0 / pv1 rows, e0 / e1 columns: C = 1 if both ends lie on one side outside the visible pit extent
pcull:  bit     pnone
        bmi     pcull_y
        lda     pv0             ; both rows < prmin?
        ldx     pv0+1
        jsr     pltmin
        bcc     :+
        lda     pv1
        ldx     pv1+1
        jsr     pltmin
        bcs     pcull_y
:       lda     pv0             ; both rows >= prmax?
        ldx     pv0+1
        jsr     pgemax
        bcc     :+
        lda     pv1
        ldx     pv1+1
        jsr     pgemax
        bcs     pcull_y
:       lda     e0              ; both columns < pxmin?
        ldx     e0+1
        jsr     pltxmin
        bcc     :+
        lda     e1
        ldx     e1+1
        jsr     pltxmin
        bcs     pcull_y
:       lda     e0              ; both columns > pxmax?
        ldx     e0+1
        jsr     pgtxmax
        bcc     :+
        lda     e1
        ldx     e1+1
        jsr     pgtxmax
        bcs     pcull_y
:       clc
        rts
pcull_y:sec
        rts
; A:X (signed) < prmin / >= prmax / < pxmin / > pxmax: C = 1
pltmin: cpx     #0
        bmi     pc_y
        bne     pc_n
        cmp     prmin
        bcc     pc_y
pc_n:   clc
        rts
pc_y:   sec
        rts
pgemax: cpx     #0
        bmi     pc_n
        bne     pc_y
        cmp     prmax
        rts
pltxmin:cpx     #0
        bmi     pc_y
        bne     pc_n
        cmp     pxmin
        bcc     pc_y
        bcs     pc_n
pgtxmax:cpx     #0
        bmi     pc_n
        bne     pc_y
        cmp     pxmax
        beq     pc_n
        rts

; edge e0 - e1 at class A:X (Y = pmode): line (sx0, row(W0)) - (sx1, row(W1))
pedge:  sty     pmode
        sta     rc
        stx     rc+1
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
pline0: bit     pmode           ; pit line outside the visible pit extent: nothing
        bpl     :+
        jsr     pcull
        bcs     pline0_r
:       lda     e0              ; line() of render.s with focc $10 (floor) / $20 (pit)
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
        bit     pmode
        bpl     :+
        lda     #$20
:       sta     focc
        jmp     line
pline0_r:
        rts

; lxsetup for abyss lines: template "lda zly / sec / sbc (ZP0),y / cmp (ZP1),y / nop / bcs" with ZP0 / ZP1 = LO / LEN
; arrays at column ax, no W4 rows; continues in lxsetup
plxset: lda     #<(lx_s-lxv5-2)
        sta     lxv5+1
        ldx     #8
:       lda     PTPL,x
        sta     lxv1,x
        dex
        bpl     :-
        lda     focc
        cmp     #$20
        bcc     :+
        clc
        lda     #<PLO
        adc     ax
        sta     ZP0
        lda     #>PLO
        adc     ax+1
        sta     ZP0+1
        clc
        lda     #<PHI
        adc     ax
        sta     ZP1
        lda     #>PHI
        adc     ax+1
        sta     ZP1+1
        jmp     lxset_t
:       clc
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

; vis for abyss lines (y-major loop): C = 1 if (ay - LO[ax]) < LEN[ax]
pvis:   ldx     ax
        lda     focc
        cmp     #$20
        bcc     :+
        lda     ay
        sec
        sbc     PLO,x
        cmp     PHI,x
        jmp     :++
:       lda     ay
        sec
        sbc     PFL,x
        cmp     PFN,x
:       bcs     :+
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

; spans: rows of the floor line e0 - e1 (class c_bot) at the columns of its x range (ddaY; vertical: both rows)
pspan:  lda     cbot            ; c_bot rows of the ends (cached for pass 2)
        sta     rc
        lda     cbot+1
        sta     rc+1
        jsr     prow0
        lda     rwy
        sta     pya
        lda     rwy+1
        sta     pya+1
        jsr     prow1
        lda     rwy
        sta     pyb
        lda     rwy+1
        sta     pyb+1
        ldx     pen
        cpx     #MAXPE
        bcs     :+
        lda     pya
        sta     pc0l,x
        lda     pya+1
        sta     pc0h,x
        lda     pyb
        sta     pc1l,x
        lda     pyb+1
        sta     pc1h,x
:       inc     pen
        lda     e1              ; e0.x <= e1.x (ends and rows)
        cmp     e0
        lda     e1+1
        sbc     e0+1
        bvc     :+
        eor     #$80
:       bpl     pspan_o
        ldx     #3
:       lda     e0,x
        ldy     e1,x
        sta     e1,x
        tya
        sta     e0,x
        dex
        bpl     :-
        ldx     #1
:       lda     pya,x
        ldy     pyb,x
        sta     pyb,x
        tya
        sta     pya,x
        dex
        bpl     :-
pspan_o:
        lda     e1+1            ; x1 < 0 or x0 >= NC: nothing
        bmi     pspan_r
        lda     e0
        cmp     d_nc
        lda     e0+1
        sbc     d_nc+1
        bvc     :+
        eor     #$80
:       bpl     pspan_r
        lda     e0+1            ; xs = max(x0, 0)
        bpl     :+
        lda     #0
        beq     :++
:       lda     e0
:       sta     pxs
        lda     e1+1            ; xe = min(x1, NC - 1)
        bne     :+
        lda     e1
        cmp     d_nc
        bcc     :++
        lda     d_nc+1
        bne     :++
:       ldx     d_nc
        dex
        txa
        jmp     :++
:       lda     e1
:       sta     pxe
        lda     e1              ; vertical on the screen: both rows
        cmp     e0
        bne     pspan_d
        lda     e1+1
        cmp     e0+1
        bne     pspan_d
        lda     pya
        sta     pyy
        lda     pya+1
        sta     pyy+1
        ldx     pxs
        jsr     pupd
        lda     pyb
        sta     pyy
        lda     pyb+1
        sta     pyy+1
        ldx     pxs
        jmp     pupd
pspan_r:rts
pspan_d:sec                     ; n = x1 - x0, d = y1 - y0, t = xs - x0
        lda     e1
        sbc     e0
        sta     ln
        lda     e1+1
        sbc     e0+1
        sta     ln+1
        sec
        lda     pyb
        sbc     pya
        sta     ldd
        lda     pyb+1
        sbc     pya+1
        sta     ldd+1
        sec
        lda     pxs
        sbc     e0
        sta     lt
        lda     #0
        sbc     e0+1
        sta     lt+1
        jsr     dsetup
        clc
        lda     pya
        adc     uq
        sta     pyy
        lda     pya+1
        adc     uq+1
        sta     pyy+1
pspan_l:ldx     pxs
        jsr     pupd
        lda     pxs
        cmp     pxe
        jeq     pspan_e
        OSTEP   lr, lst, pyy, ldd+1
        inc     pxs
        jmp     pspan_l
pspan_e:rts

; column X: PLO = min(PLO, clamp(pyy, 0, 255)), PHI = max(PHI, clamp(pyy + 1, 0, 255))
pupd:   lda     pyy+1           ; fast path: 0 <= y < 256
        bne     pupd_s
        lda     pyy
        cmp     PLO,x
        bcs     :+
        sta     PLO,x
:       cmp     #255
        beq     pupd_hf
        adc     #1              ; C = 0
        cmp     PHI,x
        bcc     :+
        sta     PHI,x
:       rts
pupd_s: lda     pyy+1
        bmi     pupd_0
        bne     pupd_f
        lda     pyy
        jmp     :+
pupd_0: lda     #0
        beq     :+
pupd_f: lda     #255
:       cmp     PLO,x
        bcs     :+
        sta     PLO,x
:       lda     pyy+1
        bmi     pupd_h0
        bne     pupd_hf
        lda     pyy
        cmp     #255
        beq     pupd_hf
        adc     #1              ; C = 0
        jmp     :+
pupd_h0:lda     #0
        beq     :+
pupd_hf:lda     #255
:       cmp     PHI,x
        bcc     :+
        sta     PHI,x
:       rts
