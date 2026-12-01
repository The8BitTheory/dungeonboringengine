; ================================================================ automap module dbew.am (spec "Automap"; model tools/js/core/amap.js)
; Fifth file of the lib build: bank 1 $5800-$5FFF (AMSEG, header AMHDR), optional; F 17 AMINIT, F 18 AMDRAW reach it
; through amcall (XTRA), which checks its signature (same 6 bytes as entry+3; missing or other build: A = E_NOAM).
; Double mode: one map cell = 8 x 8 logical glyph = 2 VRAM bytes x 8 lines (two attribute cells); window W x H cells
; centred on the player (column px - (W >> 1), row py - (H >> 1)); VRAM stride 80. Draws straight into VRAM
; ($FF00 = $7E inside, interrupts off). Variables in the module itself (the file carries them as zeros: am_ok = 0).
;
; 17 AMINIT  X = mode (0 whole map, 1 seen cells only: content bit 6), Y = mark radius r (AMDRAW marks the cells within
;            r of the player as seen in mode 1; 0 = no marking; 255 = the cells the player sees: am_reveal, model
;            amapReveal), P0 = glyph table in bank 1 (0 = built-in; 16 x 8 rows,
;            then 16 colours). A = 0, 6 mode > 1.
; 18 AMDRAW  X = width W (0 ... 40; 0 = only mark), Y = height H (0 ... 25), P0 = VRAM address of the top left cell
;            (bitmap), P1 = VRAM address of its attribute ($FFFF = attributes untouched). A = 0, 5 without MAPINIT or
;            AMINIT, 6 W > 40 or H > 25.
        .segment AMSEG
am_hdr: .byte   "DBW", WBW_VERSION      ; = entry+3 ... entry+8 of the resident lib
        .word   BUILD_ID
        .word   am_init-1, am_draw-1    ; F 17, 18 (amcall: AM_BASE+6 + 2 (F - 17))

AMMAXW  = 40
AMMAXH  = 25
AM_WALL = 1
AM_FLOOR = 2
AM_MARK = 11
AM_PLAYER = 12

; ---------------------------------------------------------------- 17 AMINIT
am_init:
        lda     argx
        cmp     #2
        jcs     range
        sta     am_mode
        lda     argy
        sta     am_rad
        lda     P0
        ldy     P0+1
        bne     @own
        tax
        bne     @own
        lda     #<am_tab
        ldy     #>am_tab
@own:   sta     am_tp
        sty     am_tp+1
        lda     #1
        sta     am_ok
        jmp     ok

; ---------------------------------------------------------------- 18 AMDRAW
am_draw:
        lda     map_ok
        jeq     e_state
        lda     am_ok
        jeq     e_state
        lda     argx
        cmp     #AMMAXW+1
        jcs     range
        lda     argy
        cmp     #AMMAXH+1
        jcs     range
        lda     am_mode
        beq     @nm
        lda     am_rad
        beq     @nm
        cmp     #255
        bne     @mk
        jsr     am_reveal
        jmp     @nm
@mk:    jsr     am_mark
@nm:    lda     argx
        jeq     @done
        lda     argy
        jeq     @done
        lda     am_tp
        sta     ZP0
        lda     am_tp+1
        sta     ZP0+1
        php
        sei
        lda     #CR_LIBIO
        sta     MMUCR
        lda     argx            ; first column / row (16 bit, may be negative)
        lsr
        sta     am_t
        sec
        lda     px
        sbc     am_t
        sta     am_x0
        lda     #0
        sbc     #0
        sta     am_x0+1
        lda     argy
        lsr
        sta     am_t
        sec
        lda     py
        sbc     am_t
        sta     am_y
        lda     #0
        sbc     #0
        sta     am_y+1
        lda     P0
        sta     am_la
        lda     P0+1
        sta     am_la+1
        lda     P1
        sta     am_aa
        lda     P1+1
        sta     am_aa+1
        lda     #0
        sta     am_cy
@row:   jsr     am_glyphs
        lda     am_aa           ; attributes of the row: 2 W bytes, colour of the glyph (marker: marker colour)
        and     am_aa+1
        cmp     #$FF
        beq     @noat
        lda     am_aa
        ldy     am_aa+1
        jsr     vaddr
        ldx     #0
@at:    lda     gl,x
        ldy     mk,x
        beq     :+
        lda     #AM_MARK
:       ora     #128
        tay
        lda     (ZP0),y
        jsr     vput
        jsr     vput
        inx
        cpx     argx
        bne     @at
        clc
        lda     am_aa
        adc     #80
        sta     am_aa
        bcc     @noat
        inc     am_aa+1
@noat:  lda     #0
        sta     am_r
@line:  lda     am_la
        ldy     am_la+1
        jsr     vaddr
        ldx     #0
@cell:  lda     gl,x            ; glyph row (| marker row), doubled: two bytes
        asl
        asl
        asl
        ora     am_r
        tay
        lda     (ZP0),y
        sta     am_t
        lda     mk,x
        beq     :+
        lda     am_r
        ora     #AM_MARK*8
        tay
        lda     (ZP0),y
        ora     am_t
        sta     am_t
:       lda     am_t
        lsr
        lsr
        lsr
        lsr
        tay
        lda     am_nib,y
        jsr     vput
        lda     am_t
        and     #15
        tay
        lda     am_nib,y
        jsr     vput
        inx
        cpx     argx
        bne     @cell
        clc
        lda     am_la
        adc     #80
        sta     am_la
        bcc     :+
        inc     am_la+1
:       inc     am_r
        lda     am_r
        cmp     #8
        bne     @line
        inc     am_y
        bne     :+
        inc     am_y+1
:       inc     am_cy
        lda     am_cy
        cmp     argy
        jne     @row
        lda     #CR_LIB
        sta     MMUCR
        plp
@done:  jmp     ok

; gl[0 ... W-1] = glyph, mk[] = marker of the cells of row am_y from column am_x0
am_glyphs:
        lda     am_y+1
        jne     @blank
        lda     am_y
        cmp     map_h
        jcs     @blank
        jsr     am_mul
        clc
        lda     map_cells
        adc     am_acc
        sta     @lc+1
        lda     map_cells+1
        adc     am_acc+1
        sta     @lc+2
        clc
        lda     map_cont
        adc     am_acc
        sta     @lk+1
        lda     map_cont+1
        adc     am_acc+1
        sta     @lk+2
        lda     am_x0
        sta     am_x
        lda     am_x0+1
        sta     am_x+1
        ldx     #0
@c:     lda     #0
        sta     mk,x
        lda     am_x+1
        bne     @bl
        ldy     am_x
        cpy     map_w
        bcs     @bl
        cpy     px              ; the player's cell
        bne     @lk
        lda     am_y
        cmp     py
        bne     @lk
        lda     vdir
        and     #3
        ora     #AM_PLAYER
        bne     @st
@lk:    lda     $FFFF,y         ; content (address patched)
        sta     am_c
        lda     am_mode
        beq     @all
        bit     am_c
        bvc     @bl             ; not seen
@all:   lda     am_c
        and     #$80
        sta     mk,x
@lc:    lda     $FFFF,y         ; tile (address patched)
        stx     am_sx
        jsr     tileflags       ; A = flags, ZP1 = tile entry
        ldx     am_sx
        and     #16             ; AUTOMAP
        sta     am_t
        ldy     #7
        lda     (ZP1),y         ; automap character <> 0: glyph (& 15)
        beq     @def
        and     #15
        bpl     @st
@def:   lda     am_t
        beq     @fl
        lda     #AM_WALL
        bne     @st
@fl:    lda     #AM_FLOOR
        bne     @st
@bl:    lda     #0
        sta     mk,x
@st:    sta     gl,x
        inc     am_x
        bne     :+
        inc     am_x+1
:       inx
        cpx     argx
        bne     @c
        rts
@blank: lda     #0
        tax
:       sta     gl,x
        sta     mk,x
        inx
        cpx     argx
        bne     :-
        rts

; mode 1: content bit 6 for the map cells within am_rad of (px, py)
am_mark:
        lda     py              ; rows max(0, py - r) ... min(H - 1, py + r)
        ldx     map_h
        jsr     am_span
        sta     am_y
        sty     am_y+1          ; (am_y+1 = last row)
        lda     px
        ldx     map_w
        jsr     am_span
        sta     am_x
        sty     am_x+1
@r:     lda     am_y
        jsr     am_mul
        clc
        lda     map_cont
        adc     am_acc
        sta     ZP0
        lda     map_cont+1
        adc     am_acc+1
        sta     ZP0+1
        ldy     am_x
:       lda     (ZP0),y
        ora     #$40
        sta     (ZP0),y
        cpy     am_x+1
        iny
        bcc     :-
        lda     am_y
        inc     am_y
        cmp     am_y+1
        bcc     @r
        rts
; A = centre, X = size (1 ... 255) -> A = max(0, A - r), Y = min(size - 1, A + r)
am_span:
        dex
        stx     am_t
        sta     am_c
        clc
        adc     am_rad
        bcs     @hi
        cmp     am_t
        bcc     :+
@hi:    lda     am_t
:       tay
        lda     am_c
        sec
        sbc     am_rad
        bcs     :+
        lda     #0
:       rts

; am_acc = A * map_w
am_mul: sta     am_t
        lda     #0
        sta     am_acc
        sta     am_acc+1
        ldx     #8
@l:     asl     am_acc
        rol     am_acc+1
        asl     am_t
        bcc     @n
        clc
        lda     am_acc
        adc     map_w
        sta     am_acc
        bcc     @n
        inc     am_acc+1
@n:     dex
        bne     @l
        rts

; ---------------------------------------------------------------- view-based reveal (AMINIT Y = 255)
; Model amapReveal (tools/js/core/amap.js). Frustum cell i = 5 f + s + 2 (f = 0 the player's row ... 4 ahead, s = -2 ...
; +2 left to right). Specific to the 5 x 5 frustum (2026-12-01, was a generic version with 28 000 cycles per call):
; - one multiplication per call (py * W); the cell pointer walks by the forward step dF and the right step dS, which are
;   -W, +1, +W, -1 by direction (kind k = dir for dF, dir + 1 for dS; table am_ks);
; - inside the map: along every direction x depends only on f or only on s, y on the other, so 5 + 5 checks (am_val)
;   give am_vf[f] and am_vc[s]; a cell is inside if both are set;
; - transparent (am_tr) = no BLOCKSIGHT in the tile's flags, read through t * 8 by shifts;
; - the rays are unrolled code (wire/amap_reveal.inc, generated from AM_RAYS: no table walk, no branches);
; - the wall rule (an opaque cell next to a seen transparent cell of the frustum is seen) is a loop over the 25 cells.
; The work arrays live in LIBSEG (bank 1, used with I/O off only).
AMV_N   = 25
am_reveal:
        lda     vdir
        and     #3
        sta     am_dr
        lda     map_w                   ; step table: k 0 = -W, 1 = +1, 2 = +W, 3 = -1
        sta     am_ksl+2
        lda     #0
        sta     am_ksh+2
        sec
        sbc     map_w
        sta     am_ksl+0
        lda     #0
        sbc     #0
        sta     am_ksh+0
        clc                             ; flags pointer base: map_tiles + 6
        lda     map_tiles
        adc     #6
        sta     am_t6
        lda     map_tiles+1
        adc     #0
        sta     am_t6+1
        sec                             ; content - tile layer distance
        lda     map_cont
        sbc     map_cells
        sta     am_dcl
        lda     map_cont+1
        sbc     map_cells+1
        sta     am_dch
        ldx     am_dr                   ; dF = k[dir], dS = k[dir + 1]
        lda     am_ksl,x
        sta     am_dfl
        lda     am_ksh,x
        sta     am_dfh
        txa
        clc
        adc     #1
        and     #3
        tax
        lda     am_ksl,x
        sta     am_dsl
        lda     am_ksh,x
        sta     am_dsh
        lda     am_dr                   ; inside flags: rows (kind dir, counts 0 ... 4), columns (kind dir + 1, -2 ... 2)
        ldy     #0
        ldx     #0
        jsr     am_val
        lda     am_dr
        clc
        adc     #1
        and     #3
        ldy     #$FE
        ldx     #5
        jsr     am_val
        lda     py                      ; row pointer: map_cells + py * W + px - 2 dS
        jsr     am_mul
        clc
        lda     am_acc
        adc     px
        sta     am_rpl
        lda     am_acc+1
        adc     #0
        sta     am_rph
        clc
        lda     am_rpl
        adc     map_cells
        sta     am_rpl
        lda     am_rph
        adc     map_cells+1
        sta     am_rph
        ldy     #2
:       sec
        lda     am_rpl
        sbc     am_dsl
        sta     am_rpl
        lda     am_rph
        sbc     am_dsh
        sta     am_rph
        dey
        bne     :-
        ldx     #0                      ; X = frustum index
        stx     am_f
@row:   lda     am_rpl
        sta     ZP0
        lda     am_rph
        sta     ZP0+1
        lda     #0
        sta     am_s
@cell:  lda     #0
        sta     am_tr,x
        ldy     am_f
        lda     am_vf,y
        ldy     am_s
        and     am_vc,y
        sta     am_im,x
        beq     @next
        clc                             ; content pointer of the cell (marking)
        lda     ZP0
        adc     am_dcl
        sta     am_pl,x
        lda     ZP0+1
        adc     am_dch
        sta     am_ph,x
        ldy     #0                      ; tile -> flags byte at map_tiles + 6 + 8 t
        lda     (ZP0),y
        sta     am_t
        lsr
        lsr
        lsr
        lsr
        lsr
        sta     am_t2
        lda     am_t
        asl
        asl
        asl
        clc
        adc     am_t6
        sta     ZP1
        lda     am_t2
        adc     am_t6+1
        sta     ZP1+1
        lda     (ZP1),y
        and     #2                      ; BLOCKSIGHT -> 0, else 1
        eor     #2
        lsr
        sta     am_tr,x
@next:  clc                             ; next cell to the right
        lda     ZP0
        adc     am_dsl
        sta     ZP0
        lda     ZP0+1
        adc     am_dsh
        sta     ZP0+1
        inx
        inc     am_s
        lda     am_s
        cmp     #5
        bne     @cell
        clc                             ; next row ahead
        lda     am_rpl
        adc     am_dfl
        sta     am_rpl
        lda     am_rph
        adc     am_dfh
        sta     am_rph
        inc     am_f
        cpx     #AMV_N
        jne     @row
        lda     #1                      ; the player's cell
        sta     am_vs+2
        .include "amap_reveal.inc"
        ldx     #AMV_N-1                ; st = seen and transparent (rays only)
:       lda     am_vs,x
        and     am_tr,x
        sta     am_st,x
        dex
        bpl     :-
        ldx     #AMV_N-1                ; walls: an opaque cell inside the map next to a seen transparent cell
@w:     lda     am_im,x
        eor     am_tr,x
        beq     @wn                     ; outside or transparent
        lda     am_vs,x
        bne     @wn
        cpx     #5                      ; behind (f - 1)
        bcc     :+
        ora     am_st-5,x
:       cpx     #AMV_N-5                ; ahead (f + 1)
        bcs     :+
        ora     am_st+5,x
:       ldy     am_col5,x
        beq     :+
        ora     am_st-1,x               ; left
:       cpy     #4
        beq     :+
        ora     am_st+1,x               ; right
:       sta     am_vs,x
@wn:    dex
        bpl     @w
        ldx     #AMV_N-1                ; mark the seen cells
        ldy     #0
@mk:    lda     am_vs,x
        beq     @mn
        lda     am_pl,x
        sta     ZP0
        lda     am_ph,x
        sta     ZP0+1
        lda     (ZP0),y
        ora     #$40
        sta     (ZP0),y
@mn:    dex
        bpl     @mk
        rts

; inside flags for 5 counts: A = kind k (0 -W: y, -1; 1 +1: x, +1; 2 +W: y, +1; 3 -1: x, -1), Y = first count (0 or -2),
; X = destination (0 am_vf, 5 am_vc). Coordinate c = base + sign * count; inside if 0 <= c < limit.
am_val: stx     am_vd
        tax
        lda     am_ksg,x
        sta     am_sg
        lda     #0                      ; high byte of the sign
        bit     am_sg
        bpl     :+
        lda     #$FF
:       sta     am_sgh
        txa
        lsr
        bcs     @x
        lda     py
        ldx     map_h
        bcc     @b
@x:     lda     px
        ldx     map_w
@b:     stx     am_lim
        sta     am_cl
        lda     #0
        sta     am_ch
        cpy     #0                      ; first count -2: c = base - 2 sign
        beq     @l0
        ldy     #2
:       sec
        lda     am_cl
        sbc     am_sg
        sta     am_cl
        lda     am_ch
        sbc     am_sgh
        sta     am_ch
        dey
        bne     :-
@l0:    ldx     am_vd
        ldy     #5
@l:     lda     am_ch                   ; c < 0 (hi = $FF) or c > 255 (hi = 1): outside
        bne     @out
        lda     am_cl
        cmp     am_lim
        bcs     @out
        lda     #1
        bne     @st
@out:   lda     #0
@st:    sta     am_vf,x
        clc
        lda     am_cl
        adc     am_sg
        sta     am_cl
        lda     am_ch
        adc     am_sgh
        sta     am_ch
        inx
        dey
        bne     @l
        rts

am_ksg: .byte   $FF, 1, 1, $FF          ; sign of the coordinate per step kind
am_col5:.byte   0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 1, 2, 3, 4

; VDC: vaddr A = low, Y = high byte (R18/R19, then R31 selected; X changed); vput A (registers kept)
.ifdef SIM
; sim65 (wire/test/sim_amap.js, build with SIM_AM): no VDC. vaddr appends the address to two lists (low bytes, high bytes),
; vput appends the data byte to a log; the pointers are the operands of the stores (sim_al/sim_ah/sim_vd + 1, patched by
; the test before each call). The test replays the writes against the model.
vaddr:  pha
sim_al: sta     $FFFF
        inc     sim_al+1
        bne     :+
        inc     sim_al+2
:       tya
sim_ah: sta     $FFFF
        inc     sim_ah+1
        bne     :+
        inc     sim_ah+2
:       pla
        rts
vput:
sim_vd: sta     $FFFF
        inc     sim_vd+1
        bne     :+
        inc     sim_vd+2
:       rts
.else
vaddr:  pha
        tya
        ldx     #18
        jsr     @reg
        pla
        ldx     #19
        jsr     @reg
        ldx     #31
        stx     VDCA
        rts
@reg:   stx     VDCA
:       bit     VDCA
        bpl     :-
        sta     VDCD
        rts
vput:   bit     VDCA
        bpl     vput
        sta     VDCD
        rts
.endif

am_nib: .byte   $00, $03, $0C, $0F, $30, $33, $3C, $3F, $C0, $C3, $CC, $CF, $F0, $F3, $FC, $FF

; built-in glyph table (= AM_GLYPHS / AM_COLORS of amap.js): 0 unknown, 1 wall, 2 floor, 3 abyss, 4 door, 5 window,
; 6 grating, 7 stairs down, 8 stairs up, 9 ladder down, 10 ladder up, 11 marker (ORed), 12-15 player N E S W
am_tab: .byte   $00, $00, $00, $00, $00, $00, $00, $00
        .byte   $FE, $FE, $FE, $FE, $FE, $FE, $FE, $00
        .byte   $00, $00, $00, $10, $00, $00, $00, $00
        .byte   $AA, $54, $AA, $54, $AA, $54, $AA, $00
        .byte   $00, $7C, $44, $44, $44, $7C, $00, $00
        .byte   $FE, $82, $82, $82, $82, $82, $FE, $00
        .byte   $AA, $AA, $AA, $AA, $AA, $AA, $AA, $00
        .byte   $00, $FE, $7C, $38, $10, $00, $00, $00
        .byte   $00, $00, $10, $38, $7C, $FE, $00, $00
        .byte   $44, $7C, $44, $7C, $44, $7C, $44, $00
        .byte   $44, $7C, $44, $7C, $44, $7C, $44, $00
        .byte   $82, $44, $28, $10, $28, $44, $82, $00
        .byte   $10, $38, $7C, $FE, $38, $38, $38, $00
        .byte   $10, $18, $FC, $FE, $FC, $18, $10, $00
        .byte   $38, $38, $38, $FE, $7C, $38, $10, $00
        .byte   $10, $30, $7E, $FE, $7E, $30, $10, $00
        .byte   0, 14, 1, 1, 15, 14, 14, 15, 15, 15, 15, 15, 15, 15, 15, 15

; variables (zeros in the file)
am_ok:  .byte   0               ; AMINIT done
am_mode:.byte   0
am_rad: .byte   0
am_tp:  .word   0               ; glyph table
am_x0:  .word   0
am_x:   .word   0
am_y:   .word   0
am_la:  .word   0               ; VRAM address of the bitmap line
am_aa:  .word   0               ; VRAM address of the attribute row
am_acc: .word   0
am_cy:  .byte   0
am_r:   .byte   0
am_t:   .byte   0
am_c:   .byte   0
am_sx:  .byte   0
gl:     .res    AMMAXW
mk:     .res    AMMAXW

; work variables of am_reveal: in LIBSEG (bank 1 CODE, used with I/O off only), not in the module file
        .segment LIBSEG
am_ksl: .byte   0, 1, 0, $FF            ; step per kind: -W, +1, +W, -1 (entries 0 and 2 set per call)
am_ksh: .byte   0, 0, 0, $FF
am_dr:  .res    1
am_t2:  .res    1
am_t6:  .res    2
am_dcl: .res    1
am_dch: .res    1
am_dfl: .res    1
am_dfh: .res    1
am_dsl: .res    1
am_dsh: .res    1
am_rpl: .res    1
am_rph: .res    1
am_f:   .res    1
am_s:   .res    1
am_vd:  .res    1
am_sg:  .res    1
am_sgh: .res    1
am_lim: .res    1
am_cl:  .res    1
am_ch:  .res    1
am_vf:  .res    5                       ; inside per row f
am_vc:  .res    5                       ; inside per column s (must follow am_vf)
am_im:  .res    25
am_tr:  .res    25
am_vs:  .res    25
am_st:  .res    25
am_pl:  .res    25
am_ph:  .res    25
        .segment AMSEG
