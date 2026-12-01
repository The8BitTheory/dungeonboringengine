; vt.s: helper of wire/test/vice_vcopy.js (bank 0, $0F80-$0FDF, called with SYS after BANK 15: I/O visible)
;   $0F80 (3968) FILL   VRAM $9000-$9FFF = $5A
;   $0F83 (3971) DUMP   VRAM $9000-$9FFF -> bank 0 $4000-$4FFF (for BSAVE)
;   $0F86 (3974) FAST   2 MHz, VIC screen off (as zt.s PREFILL)
; Ready bit ($D600 bit 7) before every $D601 access.
VDCA    = $D600
VDCD    = $D601
        .setcpu "6502"
        .segment "LOADADDR"
        .word   $0F80
        .segment "CODE"
        jmp     fill
        jmp     dump
        jmp     fast

wr:     stx     VDCA
:       bit     VDCA
        bpl     :-
        sta     VDCD
        rts

setaddr:
        lda     #$90
        ldx     #18
        jsr     wr
        lda     #0
        ldx     #19
        jsr     wr
        lda     #31
        sta     VDCA
        rts

fill:   jsr     setaddr
        ldx     #16
        ldy     #0
@l:     lda     #$5A
:       bit     VDCA
        bpl     :-
        sta     VDCD
        iny
        bne     @l
        dex
        bne     @l
        rts

dump:   jsr     setaddr
        lda     #$40
        sta     $FC
        lda     #0
        sta     $FB
        ldx     #16
        ldy     #0
@l:     bit     VDCA
        bpl     @l
        lda     VDCD
        sta     ($FB),y
        iny
        bne     @l
        inc     $FC
        dex
        bne     @l
        rts

fast:   lda     $D011
        and     #$EF
        sta     $D011
        lda     #1
        sta     $D030
        rts
