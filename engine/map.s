; dungeonboringengine – map functions shared by the libs (DBE engine/lib.s, wireframe lib wire/wlib.s)
;
; Helpers p0_zp0, chkeq, ldacc, chkw, addtab, cell_range, getcell, tileflags, calcxy and the functions
; 1 MAPINIT (with mtiles), 2 SETPOS, 3 MOVE, 5 CELL, 6 SETCELL, 16 SETITEM, 10 ITEMSET.
; chkgeo, chk_pool and fillrec belong to the DBE lib only; they stay here (.ifndef WIRE) so that dbe0.2.lib
; is byte-identical to the version before the split.
; The including lib provides: e_format, e_state, range, ok, eqtab/mg_dmp, OBJN/OBJL (dbe.inc), the variables
; argx, argy, t0-t3, acc, val, ptrs (map_cells, map_cont, map_tiles, map_ev), map_ok ... map_auto, pos, vdir,
; px, py, itemtab, itemn and the tile tables tpl, tph, tsm (256 bytes each; mtiles fills them).
; Variable order matters: MAPINIT copies header bytes 6-11 to map_ne (map_ne, pos, vdir, map_out).
; WIRE: the set-up helpers (p0_zp0 ... addtab), MAPINIT (with mtiles) and the other map functions lie in COLDSEG (dbew.x,
; resident; memory plan phase 2, 2026-12-01); before they were in the loader dbew.ini (segment LDRSEG of
; wire/wlib.s, docs/specs/W1-wireframe.md "Set-up loader"); the rest stays in LIBSEG.

.ifdef WIRE
        .segment COLDSEG
.endif
p0_zp0: lda     P0              ; ZP0 = P0
        sta     ZP0
        lda     P0+1
        sta     ZP0+1
        rts

; X = index into eqtab; (ZP0) = data. C = 1: a byte differs (magic, version, fixed lengths)
chkeq:  lda     eqtab,x
        bmi     @ok
        tay
        lda     eqtab+1,x
        cmp     (ZP0),y
        bne     @bad
        inx
        inx
        bne     chkeq
@ok:    clc
        rts
@bad:   sec
        rts

.ifndef WIRE
; X = index into geotab; (ZP0) = data. C = 1: a header field differs from the geometry (dvg_vw + index)
chkgeo: lda     geotab,x
        bmi     @ok
        tay
        lda     geotab+1,x
        stx     t3
        tax
        lda     dvg_vw,x
        ldx     t3
        cmp     (ZP0),y
        bne     @bad
        inx
        inx
        bne     chkgeo
@ok:    clc
        rts
@bad:   sec
        rts

.endif
; Y = header offset: acc = word in the header
ldacc:  lda     (ZP0),y
        sta     acc
        iny
        lda     (ZP0),y
        sta     acc+1
        rts

; Y = header offset: C = 1 if the word in the header <> acc
chkw:   lda     (ZP0),y
        cmp     acc
        bne     @bad
        iny
        lda     (ZP0),y
        cmp     acc+1
        bne     @bad
        clc
        rts
@bad:   sec
        rts

; Addresses: ptrs+X ... (A) = content start (ZP0) + words from the header starting at Y; end at ptrs+A
addtab: sta     t3
@w:     clc
        lda     (ZP0),y
        adc     ZP0
        sta     ptrs,x
        iny
        lda     (ZP0),y
        adc     ZP0+1
        sta     ptrs+1,x
        iny
        inx
        inx
        cpx     t3
        bne     @w
        rts

.ifdef WIRE
        .segment COLDSEG
.endif
.ifndef WIRE
; Pool (3.2): U = acc, base = P1. C = 1: violation
chk_pool:
        lda     pool_on
        beq     @ok
        lda     P1
        cmp     pool_a
        lda     P1+1
        sbc     pool_a+1
        bcc     @bad            ; base < pool start
        clc
        lda     P1
        adc     acc
        sta     acc
        lda     P1+1
        adc     acc+1
        sta     acc+1
        bcs     @ovf            ; base + U >= 65536
        lda     pool_b
        ora     pool_b+1
        beq     @ok             ; end 65536
        lda     pool_b
        cmp     acc
        lda     pool_b+1
        sbc     acc+1
        bcc     @bad            ; base + U > pool end
@ok:    clc
        rts
@ovf:   lda     acc             ; exactly 65536 only with pool end 65536
        ora     acc+1
        ora     pool_b
        ora     pool_b+1
        bne     @bad
        clc
        rts
@bad:   sec
        rts

; Record start X (recs): valid, VRAM base (P1), content start (ZP0), three table addresses from the header starting at Y; X is preserved
fillrec:
        txa
        pha
        lda     #1
        sta     recs,x
        lda     P1
        sta     recs+1,x
        lda     P1+1
        sta     recs+2,x
        lda     ZP0
        sta     recs+8,x
        lda     ZP0+1
        sta     recs+9,x
        txa
        clc
        adc     #recs-ptrs+10
        tax
        adc     #6              ; C = 0
        jsr     addtab
        pla
        tax
        rts

.endif
; P0 >= W*H: C = 1
cell_range:
        lda     P0
        cmp     map_wh
        lda     P0+1
        sbc     map_wh+1
        rts

; ZP0 = layer Y (0 tile, 2 content layer) + cell P0
getcell:
        clc
        lda     map_cells,y
        adc     P0
        sta     ZP0
        lda     map_cells+1,y
        adc     P0+1
        sta     ZP0+1
        rts

; A = tile index -> A = flags of the tile
tileflags:
        sta     ZP1
        lda     #0
        sta     ZP1+1
        ldx     #3
@s:     asl     ZP1
        rol     ZP1+1
        dex
        bne     @s
        clc
        lda     ZP1
        adc     map_tiles
        sta     ZP1
        lda     ZP1+1
        adc     map_tiles+1
        sta     ZP1+1
        ldy     #6
        lda     (ZP1),y
        rts

; px, py from pos (repeated subtraction)
calcxy: lda     pos
        sta     acc
        lda     pos+1
        sta     acc+1
        ldx     #0
@l:     lda     acc+1
        bne     @s
        lda     acc
        cmp     map_w
        bcc     @d
@s:     sec
        lda     acc
        sbc     map_w
        sta     acc
        lda     acc+1
        sbc     #0
        sta     acc+1
        inx
        bne     @l
@d:     lda     acc
        sta     px
        stx     py
        rts

; ---------------------------------------------------------------- 1 MAPINIT
.ifdef WIRE
        .segment COLDSEG
.endif
f_mapinit:
        lda     #0
        sta     map_ok
        jsr     p0_zp0
        ldx     #mg_dmp-eqtab
        jsr     chkeq
        jcs     e_format
        ldy     #3
        lda     (ZP0),y
        sta     map_w
        jeq     e_format
        iny
        lda     (ZP0),y
        sta     map_h
        jeq     e_format
        lda     #0              ; wh = W * H
        sta     map_wh
        sta     map_wh+1
        ldx     map_h
@m:     clc
        lda     map_wh
        adc     map_w
        sta     map_wh
        bcc     @n
        inc     map_wh+1
@n:     dex
        bne     @m
        lda     map_wh+1        ; <= 16384
        cmp     #$40
        bcc     @sz
        jne     e_format
        lda     map_wh
        jne     e_format
@sz:    iny                     ; NT (0 = 256)
        lda     (ZP0),y
        sta     map_nt
        ldx     #0
        cmp     #1
        bcs     @nt
        inx
@nt:    stx     map_nt+1
        ldy     #11             ; NE, start, direction, outer tile (bytes 6-11)
        ldx     #5
@h:     lda     (ZP0),y
        sta     map_ne,x
        dey
        dex
        bpl     @h
        lda     pos             ; start < W*H
        cmp     map_wh
        lda     pos+1
        sbc     map_wh+1
        jcs     e_format
        lda     vdir
        cmp     #4
        jcs     e_format
        lda     map_nt+1        ; outer tile < NT
        bne     @o
        lda     map_out
        cmp     map_nt
        jcs     e_format
@o:     lda     #24             ; offsets gapless: 24, +WH, +WH, +8 NT, +4 NE = length
        sta     acc
        lda     #0
        sta     acc+1
        ldy     #12
        jsr     chkw
        jcs     e_format
        ldx     #0
@s:     ldy     offtab,x        ; addend (index from map_wh), left shift, header offset
        lda     map_wh,y
        sta     val
        lda     map_wh+1,y
        sta     val+1
        ldy     offtab+1,x
        beq     @ad
@sh:    asl     val
        rol     val+1
        bcs     @fmt            ; 4 NE >= 65536
        dey
        bne     @sh
@ad:    clc
        lda     acc
        adc     val
        sta     acc
        lda     acc+1
        adc     val+1
        sta     acc+1
        bcs     @fmt            ; length >= 65536
        ldy     offtab+2,x
        jsr     chkw
@fmt:   jcs     e_format
        inx
        inx
        inx
        cpx     #12
        bne     @s
        ldx     #0              ; addresses: tile layer, content layer, tile table, events
        ldy     #12
        lda     #8
        jsr     addtab
        lda     P1
        ora     P1+1
        jeq     @nocopy
        lda     map_wh          ; working copy: 2 * W * H bytes
        asl
        sta     acc
        lda     map_wh+1
        rol
        sta     acc+1
        lda     P1+1            ; target >= $4000 (below that are BASIC variables) ...
        cmp     #$40
        jcc     range
        clc                     ; ... and target + 2 W H <= LIB (lib, BSS, DVG, I/O, MMU untouched)
        lda     P1
        adc     acc
        tax
        lda     P1+1
        adc     acc+1
        jcs     range
        cpx     #<(LIB+1)
        sbc     #>(LIB+1)
        jcs     range
        lda     map_cells       ; ZP0 = source, ZP1 = target
        sta     ZP0
        lda     map_cells+1
        sta     ZP0+1
        lda     P1
        sta     ZP1
        lda     P1+1
        sta     ZP1+1
        ldy     #0
        lda     acc+1
        beq     @rest
@pg:    lda     (ZP0),y
        sta     (ZP1),y
        iny
        bne     @pg
        inc     ZP0+1
        inc     ZP1+1
        dec     acc+1
        bne     @pg
@rest:  lda     acc
        beq     @cd
@r:     lda     (ZP0),y
        sta     (ZP1),y
        iny
        cpy     acc
        bne     @r
@cd:    lda     P1
        sta     map_cells
        clc
        adc     map_wh
        sta     map_cont
        lda     P1+1
        sta     map_cells+1
        adc     map_wh+1
        sta     map_cont+1
@nocopy:
        jsr     mtiles          ; tile tables for VIEW
        lda     argx            ; automap only with bit 0 and working copy (P1 <> 0, P1 still input)
        and     #1
        ldx     P1
        bne     @au
        ldx     P1+1
        bne     @au
        lda     #0
@au:    sta     map_auto
        lda     #1
        sta     map_ok
        lda     #0
        sta     OBJN
        jsr     calcxy
        lda     pos
        sta     P0
        lda     pos+1
        sta     P0+1
        lda     vdir
        sta     P1
        lda     #0
        sta     P1+1
        ldx     map_w
        ldy     map_h
        rts

; Tile tables (VIEW): tpl/tph = address of tile record t, tsm = bit 7 surfaces (one wall <> 0),
; bit 6 blocked (COVERING and all four walls), bits 0-5 = tile flags (COVERING $04, CONTENT $20)
mtiles: lda     map_tiles
        sta     ZP1
        lda     map_tiles+1
        sta     ZP1+1
        ldx     #0
@t:     lda     ZP1
        sta     tpl,x
        lda     ZP1+1
        sta     tph,x
        ldy     #6
        lda     (ZP1),y
        and     #$3F
        sta     t0
        ldy     #3
        lda     #0
        sta     t1              ; walls <> 0
@w:     lda     (ZP1),y
        beq     @w0
        inc     t1
@w0:    dey
        bpl     @w
        lda     t1
        beq     @s
        lda     t0
        ora     #$80
        ldy     t1
        cpy     #4
        bne     @s1
        and     #$04            ; all four and COVERING: blocked
        beq     @s0
        lda     t0
        ora     #$C0
        bne     @s1
@s0:    lda     t0
        ora     #$80
@s1:    sta     t0
@s:     lda     t0
        sta     tsm,x
        clc
        lda     ZP1
        adc     #8
        sta     ZP1
        bcc     @n
        inc     ZP1+1
@n:     inx
        beq     @e              ; 256 tiles
        cpx     map_nt
        bne     @t
@e:     rts

; Table of the offset check: addend (byte index from map_wh), left shift, header offset of the sum
offtab: .byte   0,0,14, 0,0,16, 2,3,18, 4,2,20
.ifdef WIRE
        .segment COLDSEG
.endif

; ---------------------------------------------------------------- 2 SETPOS
f_setpos:
        lda     map_ok
        jeq     e_state
        jsr     cell_range
        jcs     range
        lda     argx
        cmp     #4
        jcs     range
        sta     vdir
        lda     P0
        sta     pos
        lda     P0+1
        sta     pos+1
        jsr     calcxy
        jmp     ok

; ---------------------------------------------------------------- 3 MOVE (P6f, 3.4)
; X = action: 0/1 forward/back, 2/3 left/right, 4/5/6 turn left/right/around; A = 6 if X >= 7.
; Result X: 0 ok, 1 map/SOLID, 2 object; Y: tile (position or target) or object index; P0 = position,
; P1 = content byte of the position, P2 = index of the first event of the position ($FFFF none)
f_move: lda     map_ok
        jeq     e_state
        ldx     argx
        cpx     #7
        jcs     range
        lda     vdir
        clc
        adc     mvtab,x
        and     #3
        cpx     #4
        jcc     @step
        sta     vdir            ; turn
        ldx     #0
@fin:   stx     t1              ; result X, Y (t2)
        sty     t2
        lda     pos
        sta     P0
        lda     pos+1
        sta     P0+1
        txa
        bne     @nt
        tay                     ; X = 0: Y = tile of the position
        jsr     getcell
        lda     (ZP0),y
        sta     t2
@nt:    ldy     #2              ; P1 = content byte
        jsr     getcell
        ldy     #0
        lda     (ZP0),y
        sta     P1
        sty     P1+1
        dey                     ; P2 = index of the first event of the cell ($FFFF none)
        sty     P2
        sty     P2+1
        lda     map_ev
        sta     ZP0
        lda     map_ev+1
        sta     ZP0+1
        iny
        sty     acc
        sty     acc+1
@e:     lda     acc
        cmp     map_ne
        lda     acc+1
        sbc     map_ne+1
        bcs     @d
        ldy     #1              ; list sorted by cell (P4 2.5): stop at the first greater entry
        lda     (ZP0),y
        cmp     pos+1
        bcc     @nx
        bne     @d
        dey
        lda     (ZP0),y
        cmp     pos
        bcc     @nx
        bne     @d
        lda     acc
        sta     P2
        lda     acc+1
        sta     P2+1
@d:     ldx     t1
        ldy     t2
        lda     #E_OK
        rts
@nx:    clc
        lda     ZP0
        adc     #4
        sta     ZP0
        bcc     @i
        inc     ZP0+1
@i:     inc     acc
        bne     @e
        inc     acc+1
        bne     @e
@step:  tax                     ; X = target direction d; target cell (acc = x, y), outside: 8 bit, $FF >= W
        clc
        lda     px
        adc     mvdel,x
        sta     acc
        cmp     map_w
        bcs     @out
        clc
        lda     py
        adc     mvdel+3,x
        sta     acc+1
        cmp     map_h
        bcc     @in
@out:   ldx     #1              ; outside: outer tile
        ldy     map_out
        jmp     @fin
@in:    txa                     ; cell index = pos + step: E +1, W -1, S +W, N -W
        lsr
        lda     #1
        bcs     @a
        lda     map_w
@a:     ldy     #0
        cpx     #0
        beq     @ng
        cpx     #3
        bne     @pl
@ng:    eor     #$FF            ; negative
        clc
        adc     #1
        dey
@pl:    clc
        adc     pos
        sta     P0
        tya
        adc     pos+1
        sta     P0+1
        ldy     #0              ; tile of the target
        jsr     getcell
        lda     (ZP0),y
        sta     t0
        jsr     tileflags
        lsr                     ; SOLID = bit 0
        bcc     @ow
        ldx     #1
        ldy     t0
        jmp     @fin
@ow:    lda     OBJN            ; objects of the list (at most 16): first one without bit 6/7 on the target cell
        cmp     #MAXOBJ+1
        bcc     @oc
        lda     #MAXOBJ
@oc:    sta     t1
        ldx     #0
        ldy     #0
@ol:    cpy     t1
        beq     @go
        lda     OBJL,x
        cmp     P0
        bne     @on
        lda     OBJL+1,x
        cmp     P0+1
        bne     @on
        lda     OBJL+5,x
        and     #$C0
        beq     @ob
@on:    txa
        clc
        adc     #OBJLEN
        tax
        iny
        bne     @ol
@ob:    ldx     #2              ; Y = object index
        jmp     @fin
@go:    lda     P0              ; perform the step
        sta     pos
        lda     P0+1
        sta     pos+1
        lda     acc
        sta     px
        lda     acc+1
        sta     py
        ldx     #0
        jmp     @fin
; Direction increment per action; dx per direction N E S W (mvdel[d]), dy = mvdel[d + 3]
mvtab:  .byte   0, 2, 3, 1, 3, 1, 2
mvdel:  .byte   0, 1, 0, $FF, 0, 1, 0

; ---------------------------------------------------------------- 5 CELL
f_cell: lda     map_ok
        jeq     e_state
        jsr     cell_range
        bcs     @out
        ldy     #0
        jsr     getcell
        ldy     #0
        lda     (ZP0),y
        sta     t0
        ldy     #2
        jsr     getcell
        ldy     #0
        lda     (ZP0),y
        sta     t1
        lda     #E_OK
        beq     @fin
@out:   lda     map_out
        sta     t0
        lda     #0
        sta     t1
        lda     #E_RANGE
@fin:   pha
        lda     t0
        jsr     tileflags
        sta     P1
        lda     #0
        sta     P1+1
        ldx     t0
        ldy     t1
        pla
        rts

; ---------------------------------------------------------------- 6 SETCELL, 16 SETITEM
; SETITEM: content = old & ($C0 EOR Y) | X. Y = automap bits to clear: 0 keeps 6 "seen" and 7 marker (X may set them),
; $40 clears "seen", $80 the marker, $C0 both (content = X); other bits of Y must be 0.
.ifdef WIRE
        .segment XTRASEG        ; dbew: the same code, resident in XTRA (cold code, since the memory plan; rpose / w2pose are back in CODE)
.endif
f_setitem:
        ldy     #2              ; layer: 2 content (SETITEM), 0 tile (SETCELL)
        .byte   $2C             ; (bit abs: skips the ldy #0)
f_setcell:
        ldy     #0
        lda     map_ok
        jeq     e_state
        tya
        bne     setl            ; SETITEM: any content byte
        lda     map_nt+1        ; SETCELL: X < NT
        bne     setl
        lda     argx
        cmp     map_nt
        jcs     range
setl:   jsr     cell_range
        jcs     range
        jsr     getcell         ; (Y = layer kept: 0 SETCELL, 2 SETITEM)
        tya
        beq     @st             ; SETCELL: tile = X
        ldy     #0
        lda     argy            ; SETITEM: keep the automap bits not named in Y
        eor     #$C0
        and     (ZP0),y
@st:    ora     argx
        sta     (ZP0),y
        jmp     ok
.ifdef WIRE
        .segment COLDSEG
.endif

; ---------------------------------------------------------------- 10 ITEMSET
f_itemset:
        lda     argx
        cmp     #64
        jcs     range
        lda     argy
        cmp     #9
        jcs     range
        ldx     argx
        lda     itemtab,x       ; itemn = number of entries <> 0 (VIEW: items only if itemn > 0)
        beq     @o
        dec     itemn
@o:     lda     argy
        sta     itemtab,x
        beq     @r
        inc     itemn
@r:     jmp     ok

