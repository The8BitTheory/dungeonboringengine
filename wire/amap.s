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
; Model amapReveal (tools/js/core/amap.js): frustum cell i = 5 f + s + 2 (f = 0 the player's row ... 4 ahead, s = -2 ...
; +2 left to right). Per cell: inside the map (am_im), transparent (am_tr: no BLOCKSIGHT), content offset (am_ol / am_oh).
; Seen (am_vs): the player's cell; a cell whose ray (am_rays: singles must be transparent, corner pairs not both opaque)
; is clear; an opaque cell next to a seen transparent cell of the frustum. Seen cells get content bit 6.
AMV_N   = 25
am_reveal:
        lda     vdir                    ; directions: forward (fx, fy), right (rx, ry)
        and     #3
        tax
        lda     am_dfx,x
        sta     am_fx
        lda     am_dfy,x
        sta     am_fy
        lda     am_dfy,x                ; rx = -fy, ry = fx
        eor     #$FF
        clc
        adc     #1
        sta     am_rx
        lda     am_dfx,x
        sta     am_ry
        lda     px                      ; row start (f = 0, s = -2): px - 2 rx, py - 2 ry (16 bit)
        sta     am_wx
        lda     #0
        sta     am_wx+1
        lda     py
        sta     am_wy
        lda     #0
        sta     am_wy+1
        lda     #2
        sta     am_n
:       lda     am_rx
        jsr     am_subx
        lda     am_ry
        jsr     am_suby
        dec     am_n
        bne     :-
        ldx     #0                      ; X = frustum index
@row:   lda     am_wx
        sta     am_cx
        lda     am_wx+1
        sta     am_cx+1
        lda     am_wy
        sta     am_cy2
        lda     am_wy+1
        sta     am_cy2+1
        lda     #5
        sta     am_n
@cell:  lda     #0
        sta     am_im,x
        sta     am_tr,x
        sta     am_vs,x
        lda     am_cx+1
        bne     @next
        lda     am_cy2+1
        bne     @next
        lda     am_cx
        cmp     map_w
        bcs     @next
        lda     am_cy2
        cmp     map_h
        bcs     @next
        stx     am_sx
        jsr     am_mul                  ; am_acc = cy * W (A = cy)
        ldx     am_sx
        clc
        lda     am_acc
        adc     am_cx
        sta     am_ol,x
        sta     ZP0
        lda     am_acc+1
        adc     #0
        sta     am_oh,x
        sta     ZP0+1
        clc                             ; tile of the cell
        lda     ZP0
        adc     map_cells
        sta     ZP0
        lda     ZP0+1
        adc     map_cells+1
        sta     ZP0+1
        ldy     #0
        lda     (ZP0),y
        jsr     tileflags               ; A = flags (tileflags changes X)
        ldx     am_sx
        and     #2                      ; BLOCKSIGHT
        bne     :+
        lda     #1
        sta     am_tr,x
:       lda     #1
        sta     am_im,x
@next:  lda     am_rx
        jsr     am_addc
        inx
        dec     am_n
        bne     @cell
        lda     am_fx                   ; next row: w += forward
        jsr     am_addwx
        lda     am_fy
        jsr     am_addwy
        cpx     #AMV_N
        jne     @row
        lda     #1                      ; the player's cell
        sta     am_vs+2
        ldx     #0                      ; rays
@ray:   lda     am_rays,x
        cmp     #$FF
        beq     @walls
        sta     am_tg
        inx
        lda     #1
        sta     am_rk
        lda     am_rays,x               ; singles
        sta     am_n
        inx
@sg:    lda     am_n
        beq     @pr0
        ldy     am_rays,x
        lda     am_tr,y
        bne     :+
        sta     am_rk
:       inx
        dec     am_n
        jmp     @sg
@pr0:   lda     am_rays,x               ; corner pairs
        sta     am_n
        inx
@pr:    lda     am_n
        beq     @rend
        ldy     am_rays,x
        lda     am_tr,y
        ldy     am_rays+1,x
        ora     am_tr,y
        bne     :+
        sta     am_rk
:       inx
        inx
        dec     am_n
        jmp     @pr
@rend:  ldy     am_tg
        lda     am_im,y
        and     am_rk
        beq     @ray
        lda     #1
        sta     am_vs,y
        bne     @ray
@walls: ldx     #0                      ; opaque cells next to a seen transparent cell: am_vs = 2
        ldy     #0                      ; Y = column s + 2
@w:     lda     am_im,x
        beq     @wn
        lda     am_tr,x
        bne     @wn
        lda     am_vs,x
        bne     @wn
        cpx     #5                      ; behind (f - 1)
        bcc     :+
        lda     am_vs-5,x
        and     am_tr-5,x
        bne     @wy
:       cpx     #AMV_N-5                ; in front (f + 1)
        bcs     :+
        lda     am_vs+5,x
        and     am_tr+5,x
        bne     @wy
:       cpy     #0                      ; left
        beq     :+
        lda     am_vs-1,x
        and     am_tr-1,x
        bne     @wy
:       cpy     #4                      ; right
        beq     @wn
        lda     am_vs+1,x
        and     am_tr+1,x
        beq     @wn
@wy:    lda     #2
        sta     am_vs,x
@wn:    iny
        cpy     #5
        bne     :+
        ldy     #0
:       inx
        cpx     #AMV_N
        bne     @w
        ldx     #0                      ; mark the seen cells
@mk:    lda     am_vs,x
        beq     @mn
        clc
        lda     am_ol,x
        adc     map_cont
        sta     ZP0
        lda     am_oh,x
        adc     map_cont+1
        sta     ZP0+1
        ldy     #0
        lda     (ZP0),y
        ora     #$40
        sta     (ZP0),y
@mn:    inx
        cpx     #AMV_N
        bne     @mk
        rts
; 16-bit signed adds (A = step -1, 0 or +1) to the words am_wx, am_wy, am_cx, am_cy2
am_subx:eor     #$FF
        clc
        adc     #1
am_addwx:
        ldy     #0
        beq     am_add16
am_suby:eor     #$FF
        clc
        adc     #1
am_addwy:
        ldy     #2
        bne     am_add16
am_addc:pha                             ; cx += rx, cy += ry (A = rx); X kept
        stx     am_sx
        ldy     #4
        jsr     am_add16
        lda     am_ry
        ldy     #6
        jsr     am_add16
        ldx     am_sx
        pla
        rts
am_add16:                               ; word am_wx + Y += sign-extended A
        sta     am_t
        clc
        adc     am_wx,y
        sta     am_wx,y
        lda     am_t
        and     #$80
        beq     :+
        lda     #$FF
:       adc     am_wx+1,y
        sta     am_wx+1,y
        rts
am_dfx: .byte   0, 1, 0, $FF            ; forward x per direction N E S W
am_dfy: .byte   $FF, 0, 1, 0            ; forward y
am_rays:                                ; generated from AM_RAYS of amap.js: target, n, singles, n, pairs (indices 5 f + s + 2)
        .byte   1, 0, 0   ; f 0, s -1
        .byte   3, 0, 0   ; f 0, s 1
        .byte   0, 1, 1, 0   ; f 0, s -2
        .byte   4, 1, 3, 0   ; f 0, s 2
        .byte   7, 0, 0   ; f 1, s 0
        .byte   6, 0, 1, 7, 1   ; f 1, s -1
        .byte   8, 0, 1, 7, 3   ; f 1, s 1
        .byte   5, 2, 1, 6, 0   ; f 1, s -2
        .byte   9, 2, 3, 8, 0   ; f 1, s 2
        .byte   12, 1, 7, 0   ; f 2, s 0
        .byte   11, 2, 7, 6, 0   ; f 2, s -1
        .byte   13, 2, 7, 8, 0   ; f 2, s 1
        .byte   10, 1, 6, 2, 7, 1, 11, 5   ; f 2, s -2
        .byte   14, 1, 8, 2, 7, 3, 13, 9   ; f 2, s 2
        .byte   17, 2, 7, 12, 0   ; f 3, s 0
        .byte   16, 2, 7, 11, 1, 12, 6   ; f 3, s -1
        .byte   18, 2, 7, 13, 1, 12, 8   ; f 3, s 1
        .byte   15, 4, 7, 6, 11, 10, 0   ; f 3, s -2
        .byte   19, 4, 7, 8, 13, 14, 0   ; f 3, s 2
        .byte   22, 3, 7, 12, 17, 0   ; f 4, s 0
        .byte   21, 4, 7, 12, 11, 16, 0   ; f 4, s -1
        .byte   23, 4, 7, 12, 13, 18, 0   ; f 4, s 1
        .byte   20, 5, 7, 6, 11, 16, 15, 0   ; f 4, s -2
        .byte   24, 5, 7, 8, 13, 18, 19, 0   ; f 4, s 2
        .byte   $FF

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
am_wx:  .word   0                       ; reveal: row start x, y (16 bit), current cell x, y: keep this order (am_add16)
am_wy:  .word   0
am_cx:  .word   0
am_cy2: .word   0
am_fx:  .byte   0
am_fy:  .byte   0
am_rx:  .byte   0
am_ry:  .byte   0
am_n:   .byte   0
am_tg:  .byte   0
am_rk:  .byte   0                       ; reveal: ray clear
am_im:  .res    25                      ; reveal: inside the map / transparent / seen / content offset per frustum cell
am_tr:  .res    25
am_vs:  .res    25
am_ol:  .res    25
am_oh:  .res    25
mk:     .res    AMMAXW
