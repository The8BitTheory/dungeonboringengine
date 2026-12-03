; dungeonboringengine – BASIC extension dbebasic (bank 0 $3800-$3FFF), spec docs/specs/B1-basic-extension.md
;
; Keywords for the lib calls instead of SYS 3331 / POKE 3072 / RREG (reference: docs/dbebasic.md).
;   bload"dbebasic",b0          (load address $3800; after VDC-BASIC v3, which keeps $1C00-$37FF)
;   sys 14336                   install: RREG A = 0 installed, 1 was already installed (nothing changed)
;
; Header (fixed addresses, part of the interface):
;   $3800 JMP install, $3803 version (BCD, $11 = v1.1: empty optional parameters, B1-12; $10 = v1.0), $3804 / $3805 / $3806 = A / X / Y of the last lib call
;   (DERR(0), DRX(0), DRY(0) read them).
;
; Hooks (spec section 2): BASIC 7 calls $030C (tokenise), $030E (list), $0310 (execute a $FE token) and $02FC
; (evaluate a $CE function). The installer saves the four vectors found and sets its own; every handler serves the DBE
; tokens (statements $FE50 + index, functions $CE20 + index) and passes everything else on to the saved vector
; (VDC-BASIC v3 if it was installed first, else the ROM). So it must be installed after VDC-BASIC.
;
; All handlers run in BASIC's configuration ($FF00 = $00: BASIC ROM from $4000, Kernal, I/O; RAM bank 0 below $4000),
; which is why the code and the keyword tables lie below $4000. No zero page of its own: parameters are parsed with the
; ROM routines; lib errors never raise a BASIC error (B1-9), parameter syntax / range errors do.
;
; ROM entry points (BASIC 7.0, 318018-04 / 318019-04):
;   $43E2 find keyword: AY = table, text at ($3D); C = 1 found, A = $80 + index, Y = offset of the last character
;   $43B2 write a 2-byte token: A = second byte, X = 0 ($FE) / $FF ($CE), Y as returned by $43E2
;   $516A list keyword X - $80 of table AY
;   $7956 check ')', $795C check ',' (both: else ?SYNTAX ERROR, then CHRGET), $796C ?SYNTAX ERROR, $7D28 ?ILLEGAL QUANTITY
;   $8812 evaluate an expression into an unsigned 16-bit value: A = high, Y = low (also in $16/$17); $8815 the same for FAC
;   $84C9 unsigned 16-bit A (high) / Y (low) -> FAC, numeric type
; The function vector is called after BASIC has read the '(' and the argument (FAC); the handler reads the ')'. So a
; function always takes an argument in brackets: DERR(0), DRX(0), DRY(0) (spec section 5 fallback, B1a result).

        .include "dbe.inc"

CHRGET  = $0380
CHRGOT  = $0386
LINNUM  = $16

B_FIND  = $43E2
B_TOKEN = $43B2
B_LIST  = $516A
B_CHKCLS = $7956
B_CHKCOM = $795C
B_SYNERR = $796C
B_ILLQ  = $7D28
B_FRMADR = $8812
B_GETADR = $8815
B_GIVUAY = $84C9

V_TOK   = $030C                 ; $030C, $030E, $0310 are consecutive
V_FUNC  = $02FC

TOK_S   = $50                   ; first statement token $FE50 (B1-6: $FE50-$FE6F)
TOK_F   = $20                   ; first function token $CE20 (B1-6: $CE20-$CE2F)

; parameter slots of a descriptor (bits 0-2) and the default of an optional parameter (bits 6-7)
S_P0    = 0
S_P1    = 1
S_P2    = 2
S_P3    = 3
S_X     = 4
S_Y     = 5
S_F     = 6
D_0     = $00                   ; default 0
D_FFFF  = $40                   ; default $FFFF
D_3     = $80                   ; default 3
D_KEEP  = $C0                   ; not given: the target keeps its value (DLIB P0-P3, DOBJ fields)

; function codes of a descriptor besides 0 ... 251 (lib function number)
F_LIB   = $FC                   ; DLIB: function number from slot S_F
F_OBJN  = $FD                   ; DOBJN: parameter block only
F_OBJ   = $FE                   ; DOBJ: parameter block only
F_INIT  = $FF                   ; DINIT: SYS 3328

; keyword: characters as typed (unshifted PETSCII = ASCII capitals), bit 7 set on the last one
.macro kw s
        .repeat .strlen(s) - 1, i
        .byte   .strat(s, i)
        .endrepeat
        .byte   .strat(s, .strlen(s) - 1) | $80
.endmacro

        .segment "LOADADDR"
        .word   hdr

        .segment "CODE"
hdr:    jmp     install         ; $3800: SYS 14336
        .byte   $11             ; $3803: version (BCD, v1.1)
res_a:  .byte   0               ; $3804: A of the last lib call (DERR)
res_x:  .byte   0               ; $3805: X (DRX)
res_y:  .byte   0               ; $3806: Y (DRY)
        .assert hdr = $3800 && res_a = $3804 && res_y = $3806, error, "dbebasic: header moved"

; ------------------------------------------------------------------ install
install:
        lda     V_TOK+4         ; $0310 already ours: do not chain to ourselves
        cmp     #<exec
        bne     @new
        lda     V_TOK+5
        cmp     #>exec
        bne     @new
        lda     #1
        rts
@new:   ldx     #5
@cp:    lda     V_TOK,x
        sta     old,x
        lda     vecs,x
        sta     V_TOK,x
        dex
        bpl     @cp
        lda     V_FUNC
        sta     old+6
        lda     V_FUNC+1
        sta     old+7
        lda     #<func
        sta     V_FUNC
        lda     #>func
        sta     V_FUNC+1
        lda     #0
        rts

vecs:   .word   tok, list, exec

; ------------------------------------------------------------------ $030C tokenise (A = character, C = 1)
tok:    pha
        lda     #>stab
        ldy     #<stab
        jsr     B_FIND
        bcs     @st
        lda     #>ftab
        ldy     #<ftab
        jsr     B_FIND
        bcs     @fn
        pla
        sec
        jmp     (old)
@st:    tax                     ; A = $80 + index, C = 1
        pla
        txa
        and     #$7F
        adc     #TOK_S - 1      ; + C
        ldx     #0
        jmp     B_TOKEN
@fn:    tax
        pla
        txa
        and     #$7F
        adc     #TOK_F - 1
        ldx     #$FF
        jmp     B_TOKEN

; ------------------------------------------------------------------ $030E list (A = second byte, X = 0 $FE / $FF $CE)
list:   cpx     #0
        bne     @fn
        cmp     #TOK_S
        bcc     @no
        cmp     #TOK_S + NSTAT
        bcs     @no
        adc     #$80 - TOK_S    ; C = 0
        tax
        lda     #>stab
        ldy     #<stab
        jmp     B_LIST
@fn:    cmp     #TOK_F
        bcc     @no
        cmp     #TOK_F + NFUNC
        bcs     @no
        adc     #$80 - TOK_F
        tax
        lda     #>ftab
        ldy     #<ftab
        jmp     B_LIST
@no:    sec
        jmp     (old+2)

; ------------------------------------------------------------------ $0310 execute (A = second byte of a $FE token)
exec:   cmp     #TOK_S
        bcc     @no
        cmp     #TOK_S + NSTAT
        bcc     @mine
@no:    sec
        jmp     (old+4)
@mine:  sbc     #TOK_S - 1      ; C = 0: A = index
        tax
        lda     #0
        sta     MMUCR
        ldy     #13             ; all inputs 0
@z:     sta     buf,y
        dey
        bpl     @z
        sta     mask
        sta     i
        lda     sdesc,x
        sta     dp
        tay
        lda     desc+1,y        ; required (high nibble) / all (low nibble)
        and     #$0F
        sta     tot
        lda     desc+1,y
        lsr
        lsr
        lsr
        lsr
        sta     req
        jsr     CHRGET          ; behind the token
; parse the parameters into buf (7 words: P0-P3, X, Y, F); nothing reaches the parameter block before all are read
; (an argument may call DCELL or read DPAR). An optional parameter may be left empty (B1-12: "DOBJ G,C,,,PH"): it gets
; its default as if it were not given (D_KEEP: the target keeps its value); a required one may not (?SYNTAX ERROR from
; $8812), nor may the statement end with a comma.
next:   lda     i
        cmp     tot
        beq     fin
        cmp     req
        bcc     @rq
        jsr     CHRGOT          ; optional: end of statement -> defaults for the rest
        beq     defs
        ldx     i
        beq     @emp            ; first parameter: no comma before it
        cmp     #','
        bne     defs            ; something else: fin reports ?SYNTAX ERROR
        jsr     CHRGET          ; behind the comma
@emp:   cmp     #','
        bne     @val            ; (end of statement: $8812 reports ?SYNTAX ERROR)
        jsr     dflt            ; empty: default
        inc     i
        bne     next
@rq:    tax
        beq     @val
        jsr     B_CHKCOM
@val:   jsr     B_FRMADR        ; A = high, Y = low
        pha
        tya
        pha
        jsr     slot
        pla
        sta     buf,x
        pla
        sta     buf+1,x
        inc     i
        bne     next
defs:   lda     i
        cmp     tot
        beq     fin
        jsr     dflt
        inc     i
        bne     defs
fin:    jsr     CHRGOT
        beq     @end
        jmp     B_SYNERR
@end:   lda     buf+9           ; X, Y and F are bytes
        ora     buf+11
        ora     buf+13
        bne     illq
        ldy     dp
        lda     desc,y
        cmp     #F_LIB
        bcc     call
        beq     @lib
        cmp     #F_OBJ
        bcc     objn
        beq     obj
        jsr     STUB            ; DINIT
        jmp     store
@lib:   lda     buf+12
; lib call: the given (or defaulted) P0-P3 into the parameter block, X, Y, function A
call:   pha
        ldx     #7
@cp:    txa
        lsr
        tay
        lda     bits,y
        and     mask
        beq     @sk
        lda     buf,x
        sta     P0,x
@sk:    dex
        bpl     @cp
        ldx     buf+8
        ldy     buf+10
        pla
        jsr     STUB+3
store:  sta     res_a
        stx     res_x
        sty     res_y
        rts

illq:   jmp     B_ILLQ

; DOBJN n: object count 0 ... 16
objn:   lda     buf+1
        bne     illq
        lda     buf
        cmp     #MAXOBJ + 1
        bcs     illq
        sta     OBJN
        rts

; DOBJ i, cell [,set [,dir [,phase [,flags]]]]: fields not given keep their value
obj:    lda     buf+1
        ora     buf+5
        ora     buf+7
        bne     illq
        lda     buf
        cmp     #MAXOBJ
        bcs     illq
        asl                     ; Y = 6 i
        sta     dp
        asl
        adc     dp
        tay
        lda     buf+2           ; cell (always given)
        sta     OBJL,y
        lda     buf+3
        sta     OBJL+1,y
        iny
        iny
        ldx     #2
@f:     lda     bits,x
        and     mask
        beq     @sk
        txa
        pha
        asl
        tax
        lda     buf,x
        sta     OBJL,y
        pla
        tax
@sk:    iny
        inx
        cpx     #6
        bne     @f
        rts

; default of parameter i (not given or empty): D_0 leaves buf 0, D_FFFF / D_3 write it, D_KEEP clears the slot's bit
dflt:   jsr     slot            ; X = 2 * slot, Y = slot, A = slot byte
        asl
        bcc     @d01
        bmi     @keep
        lda     #3              ; D_3
        sta     buf,x
        rts
@d01:   bpl     @dn             ; D_0: buf is 0 already
        lda     #$FF            ; D_FFFF
        sta     buf,x
        sta     buf+1,x
@dn:    rts
@keep:  lda     bits,y
        eor     #$FF
        and     mask
        sta     mask
        rts

; slot of parameter i: X = 2 * slot, Y = slot, A = slot byte (with the default bits); marks the slot as given
slot:   lda     i
        clc
        adc     dp
        tay
        lda     desc+2,y
        pha
        and     #7
        tay
        lda     bits,y
        ora     mask
        sta     mask
        tya
        asl
        tax
        pla
        rts

bits:   .byte   1, 2, 4, 8, 16, 32, 64

; ------------------------------------------------------------------ $02FC function (A = second byte, FAC = argument)
func:   cmp     #TOK_F
        bcc     @no
        cmp     #TOK_F + NFUNC
        bcc     @mine
@no:    sec
        jmp     (old+6)
@mine:  sbc     #TOK_F - 1      ; C = 0: A = index
        sta     fi
        lda     #0
        sta     MMUCR
        lda     LINNUM          ; the caller may be using it (e.g. POKE A,DPAR(0))
        pha
        lda     LINNUM+1
        pha
        jsr     B_CHKCLS
        jsr     B_GETADR        ; argument: A = high, Y = low
        ldx     fi
        cpx     #5
        beq     @p
        bcs     @c
        lda     rsel,x          ; DERR, DRX, DRY: byte of the last call
        bmi     @se
        tax
        ldy     res_a,x
        lda     #0
        beq     ret
@se:    jmp     B_SYNERR        ; placeholder token
@p:     cmp     #0              ; 5 DPAR(n), n = 0 ... 3
        bne     @iq
        cpy     #4
        bcs     @iq
        tya
        asl
        tax
        lda     P0+1,x
        ldy     P0,x
        jmp     ret
@iq:    jmp     B_ILLQ
@c:     sty     P0              ; 6 DCELL(cell)
        sta     P0+1
        lda     #5
        ldx     #0
        ldy     #0
        jsr     STUB+3
        jsr     store
        ldy     res_x
        lda     #0
ret:    sta     fhi
        sty     flo
        pla
        sta     LINNUM+1
        pla
        sta     LINNUM
        lda     fhi
        ldy     flo
        jsr     B_GIVUAY
        clc
        rts

rsel:   .byte   $FF, 0, $FF, 1, 2       ; function index 0 ... 4 -> offset from res_a ($FF: placeholder)

; ------------------------------------------------------------------ keywords (tokens are an interface: append only)
; Within a table a keyword that is the beginning of another comes after it (DOBJN before DOBJ): the first match wins.
stab:   kw      "DINIT"         ; $FE50
        kw      "DMAP"          ; $FE51
        kw      "DGEOM"         ; $FE52
        kw      "DSCREEN"       ; $FE53
        kw      "DSPRITES"      ; $FE54
        kw      "DRES"          ; $FE55
        kw      "DAMINIT"       ; $FE56
        kw      "DSOUND"        ; $FE57
        kw      "DSETPOS"       ; $FE58
        kw      "DMOVE"         ; $FE59
        kw      "DVIEW"         ; $FE5A
        kw      "DAMDRAW"       ; $FE5B
        kw      "DSETCELL"      ; $FE5C
        kw      "DSETITEM"      ; $FE5D
        kw      "DITEM"         ; $FE5E
        kw      "DVCOPY"        ; $FE5F
        kw      "DOBJN"         ; $FE60
        kw      "DOBJ"          ; $FE61
        kw      "DLIB"          ; $FE62
        .byte   0
NSTAT   = 19

; Second bytes that cannot be tokens: $20 (CHRGET skips spaces, also when BASIC fetches the second byte of a token), $22
; and $3A (the ROM's statement skip and the ELSE search look for quotes and colons), $00 (end of line). In the ranges of
; B1-6 that are $CE20 and $CE22: placeholders, which match no typed text.
ftab:   .byte   $1F, $9F        ; $CE20 placeholder (space)
        kw      "DERR"          ; $CE21
        .byte   $1F, $9F        ; $CE22 placeholder (quote)
        kw      "DRX"           ; $CE23
        kw      "DRY"           ; $CE24
        kw      "DPAR"          ; $CE25
        kw      "DCELL"         ; $CE26
        .byte   0
NFUNC   = 7

; ------------------------------------------------------------------ statement descriptors
; F (lib function or F_*), required count << 4 | parameter count, then one slot byte per parameter (in call order)
desc:
d_init:   .byte F_INIT, $00
d_map:    .byte 1,  $13, S_P0, S_P1, S_X
d_geom:   .byte 12, $12, S_P0, S_P1 | D_FFFF
d_screen: .byte 15, $35, S_P0, S_P1, S_X, S_P2, S_P3
d_sprite: .byte 9,  $23, S_X, S_P0, S_P1
d_res:    .byte 21, $11, S_P0
d_aminit: .byte 17, $13, S_X, S_Y, S_P0
d_sound:  .byte 20, $12, S_X, S_Y | D_3
d_setpos: .byte 2,  $22, S_P0, S_X
d_move:   .byte 3,  $11, S_X
d_view:   .byte 4,  $02, S_X, S_Y
d_amdraw: .byte 18, $24, S_X, S_Y, S_P0 | D_KEEP, S_P1 | D_KEEP
d_setcel: .byte 6,  $22, S_P0, S_X
d_setitm: .byte 16, $23, S_P0, S_X, S_Y
d_item:   .byte 10, $22, S_X, S_Y
d_vcopy:  .byte 19, $44, S_X, S_P0, S_P1, S_P2
d_objn:   .byte F_OBJN, $11, S_P0
d_obj:    .byte F_OBJ, $26, S_P0, S_P1, S_P2 | D_KEEP, S_P3 | D_KEEP, S_X | D_KEEP, S_Y | D_KEEP
d_lib:    .byte F_LIB, $17, S_F, S_X, S_Y, S_P0 | D_KEEP, S_P1 | D_KEEP, S_P2 | D_KEEP, S_P3 | D_KEEP
desc_end:
        .assert desc_end - desc < 256, error, "dbebasic: descriptors exceed 255 bytes"

sdesc:  .byte   d_init - desc, d_map - desc, d_geom - desc, d_screen - desc, d_sprite - desc, d_res - desc
        .byte   d_aminit - desc, d_sound - desc, d_setpos - desc, d_move - desc, d_view - desc, d_amdraw - desc
        .byte   d_setcel - desc, d_setitm - desc, d_item - desc, d_vcopy - desc, d_objn - desc, d_obj - desc
        .byte   d_lib - desc
        .assert * - sdesc = NSTAT, error, "dbebasic: descriptor table does not match the keyword table"

; ------------------------------------------------------------------ variables (in the file, so the PRG is self-contained)
old:    .res    8               ; saved vectors $030C, $030E, $0310, $02FC
buf:    .res    14              ; parsed parameters: P0, P1, P2, P3, X, Y, F (words)
mask:   .res    1               ; bit = slot to write
i:      .res    1               ; parameter index
tot:    .res    1
req:    .res    1
dp:     .res    1               ; offset of the descriptor (DOBJ: scratch)
fi:     .res    1               ; function index
fhi:    .res    1               ; function result
flo:    .res    1
code_end:
        .assert code_end <= $4000, error, "dbebasic: code reaches the BASIC ROM at $4000"
