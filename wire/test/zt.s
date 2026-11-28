; zt.s: test helper of wire/test/vice_wire.js (bank 0, $1300-$13FF, called with SYS after BANK 15: I/O visible)
;   $1300 (4864) PREFILL   FAST mode (VIC screen off, $D030 = 1), VRAM $0000-$7FFF = pattern lo ^ hi ^ $A5, clears the result index
;   $1303 (4867) CHECKSUM  VRAM $0000-$7FFF: a += b, c += a (16 bit each) -> $0B20-$0B23 (a lo/hi, c lo/hi)
;   $1309 (4873) CALIB     65536 x (dex/bne) = 327680 CPU cycles timed with CIA 2 -> $1AF0 (us, 32 bit): 1 MHz = 327680, 2 MHz = 163840
;   $130C (4876) DUMP      VRAM $0000-$7FFF -> bank 0 $4000-$BFFF (for BSAVE after an error)
;   $1306 (4870) TCALL     call F,X,Y ($0B10-$0B12) via the stub ($0D03), timed with CIA 2 (32-bit us),
;                          A/R12/R13 afterwards; entry k of the table at $1A00 (8 bytes): us (4), A, R12, R13, 0
; Z64K: ready bit ($D600 bit 7) before every $D601 access.
VDCA    = $D600
VDCD    = $D601
STUB    = $0D03
TAB     = $1A00
IDX     = $0B30
PAR     = $0B10
        .setcpu "6502"
        .segment "LOADADDR"
        .word   $1300
        .segment "CODE"
        jmp     prefill
        jmp     checksum
        jmp     tcall
        jmp     calib
        jmp     dump

wr:     stx     VDCA
:       bit     VDCA
        bpl     :-
        sta     VDCD
        rts
rd:     stx     VDCA
:       bit     VDCA
        bpl     :-
        lda     VDCD
        rts

setaddr0:
        lda     #0
        ldx     #18
        jsr     wr
        lda     #0
        ldx     #19
        jsr     wr
        lda     #31
        sta     VDCA
        rts

prefill:
        lda     $D011           ; FAST as the BASIC command: VIC screen off, 2 MHz
        and     #$EF
        sta     $D011
        lda     #1
        sta     $D030
        lda     #0
        sta     IDX
        jsr     setaddr0
        lda     #0
        sta     $FB
@h:     ldy     #0
@l:     tya
        eor     $FB
        eor     #$A5
:       bit     VDCA
        bpl     :-
        sta     VDCD
        iny
        bne     @l
        inc     $FB
        lda     $FB
        cmp     #$80
        bne     @h
        rts

checksum:
        lda     #0
        sta     $FB
        sta     $FC
        sta     $FD
        sta     $FE
        jsr     setaddr0
        ldx     #128
        ldy     #0
@l:     bit     VDCA
        bpl     @l
        lda     VDCD
        clc
        adc     $FB
        sta     $FB
        bcc     @1
        inc     $FC
@1:     clc
        lda     $FD
        adc     $FB
        sta     $FD
        lda     $FE
        adc     $FC
        sta     $FE
        iny
        bne     @l
        dex
        bne     @l
        lda     $FB
        sta     $0B20
        lda     $FC
        sta     $0B21
        lda     $FD
        sta     $0B22
        lda     $FE
        sta     $0B23
        rts

tcall:  lda     #$FF
        sta     $DD04
        sta     $DD05
        sta     $DD06
        sta     $DD07
        lda     #$51            ; TB counts TA underflows
        sta     $DD0F
        lda     #$11
        sta     $DD0E
        lda     PAR
        ldx     PAR+1
        ldy     PAR+2
        jsr     STUB
        sta     $0B13
        lda     #0
        sta     $DD0E
        sta     $DD0F
        lda     $0B30           ; table pointer = idx * 8
        asl
        asl
        asl
        tay
        sec
        lda     #$FF
        sbc     $DD04
        sta     TAB,y
        lda     #$FF
        sbc     $DD05
        sta     TAB+1,y
        lda     #$FF
        sbc     $DD06
        sta     TAB+2,y
        lda     #$FF
        sbc     $DD07
        sta     TAB+3,y
        lda     $0B13
        sta     TAB+4,y
        ldx     #12
        jsr     rd
        sta     TAB+5,y
        ldx     #13
        jsr     rd
        sta     TAB+6,y
        lda     #0
        sta     TAB+7,y
        inc     IDX
        rts

calib:  lda     #$FF
        sta     $DD04
        sta     $DD05
        sta     $DD06
        sta     $DD07
        lda     #$51
        sta     $DD0F
        lda     #$11
        sta     $DD0E
        ldx     #0
        ldy     #0
@l:     dex
        bne     @l
        dey
        bne     @l
        lda     #0
        sta     $DD0E
        sta     $DD0F
        sec
        lda     #$FF
        sbc     $DD04
        sta     $1AF0
        lda     #$FF
        sbc     $DD05
        sta     $1AF1
        lda     #$FF
        sbc     $DD06
        sta     $1AF2
        lda     #$FF
        sbc     $DD07
        sta     $1AF3
        rts

dump:   jsr     setaddr0
        lda     #$40
        sta     $FC
        lda     #0
        sta     $FB
        ldx     #128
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
