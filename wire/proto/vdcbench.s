; VDC write benchmark (wireframe prototype W0): which VRAM transfer is affordable?
; Build: ca65 -DTEST=n vdcbench.s && ld65 -C c128prg.cfg -o vdcbench-n.prg vdcbench.o
; Run in C128 mode, FAST, VDC bitmap mode without attributes. Time with CIA2 timer A/B (1 MHz).
; Result: 32-bit µs at $0B00, exit code (debug cartridge $D7FF) = µs / 256 (max 255).
; TEST 1: N bytes R31, wait for ready before every byte
; TEST 2: as 1, source in RAM cleared on the fly (ldx src,y / sta src,y / wait / stx $D601)
; TEST 3: block fill N bytes (R24 bit 7 = 0, R30 = 255 chunks)
; TEST 4: 512 x (new address R18/R19 + 1 byte)
; TEST 6: as 1 with R36 = 0 (no DRAM refresh cycles)
; TEST 7: block copy N bytes VRAM $8000 -> $0000 (R24 bit 7 = 1, R30 = 0 = 256 chunks)
; TEST 5: N bytes without wait (only for comparison; loses data on real hardware)
N       = 4096
VDCA    = $D600
VDCD    = $D601
src     = $FA

        .segment "LOADADDR"
        .word   $1C01
        .segment "CODE"
        .word   @nl, 10
        .byte   $9E, "7181", 0
@nl:    .word   0
start:  sei
        lda     #1
        sta     $D030           ; FAST
        ldx     #25
        jsr     rd
        and     #$0F
        ora     #$80            ; bitmap, attributes off
        jsr     wr
        ldx     #28
        jsr     rd
        ora     #$10            ; 64 KB
        jsr     wr
        lda     #0
        ldx     #18
        jsr     wr
        ldx     #19
        jsr     wr
        lda     #$FF
        sta     $DD04
        sta     $DD05
        sta     $DD06
        sta     $DD07
        lda     #$51            ; TB counts TA underflows, load, start
        sta     $DD0F
        lda     #$11            ; TA phi2, load, start
        sta     $DD0E
        jsr     test
        lda     #0
        sta     $DD0E           ; stop A
        sta     $DD0F
        sec
        lda     #$FF
        sbc     $DD04
        sta     $0B00
        lda     #$FF
        sbc     $DD05
        sta     $0B01
        lda     #$FF
        sbc     $DD06
        sta     $0B02
        lda     #$FF
        sbc     $DD07
        sta     $0B03
        lda     $0B02
        bne     @max
        lda     $0B01
        .byte   $2C
@max:   lda     #$FF
done:   sta     $D7FF
        jmp     done

rd:     stx     VDCA
@w:     bit     VDCA
        bpl     @w
        lda     VDCD
        rts
wr:     stx     VDCA
@w:     bit     VDCA
        bpl     @w
        sta     VDCD
        rts

.if TEST = 1 || TEST = 5 || TEST = 6
test:
.if TEST = 6
        lda     #0
        ldx     #36
        jsr     wr
.endif
   lda     #<$4000
        sta     src
        lda     #>$4000
        sta     src+1
        lda     #31
        sta     VDCA
        ldx     #N/256
        ldy     #0
@l:     lda     (src),y
.if TEST = 1 || TEST = 6
@w:     bit     VDCA
        bpl     @w
.endif
        sta     VDCD
        iny
        bne     @l
        inc     src+1
        dex
        bne     @l
        rts
.endif

.if TEST = 2
test:   lda     #31
        sta     VDCA
        lda     #$40
        sta     @a+2
        sta     @b+2
        lda     #N/256
        sta     src
        ldy     #0
        lda     #0
@a:     ldx     $4000,y
@b:     sta     $4000,y
@w:     bit     VDCA
        bpl     @w
        stx     VDCD
        iny
        bne     @a
        inc     @a+2
        inc     @b+2
        dec     src
        bne     @a
        rts
.endif

.if TEST = 3
test:   ldx     #24
        jsr     rd
        and     #$7F
        jsr     wr
        lda     #0
        ldx     #31
        jsr     wr
        ldy     #N/256
@l:     lda     #255
        ldx     #30
        jsr     wr
        lda     #0              ; 1 + 255 = 256 bytes per chunk
        ldx     #31
        jsr     wr
        dey
        bne     @l
        ldx     #31             ; wait until the last fill is finished
        jsr     rd
        rts
.endif

.if TEST = 4
test:   lda     #0
        sta     src
        lda     #2
        sta     src+1
@l:     lda     src
        ldx     #18
        jsr     wr
        lda     src
        ldx     #19
        jsr     wr
        lda     #$55
        ldx     #31
        jsr     wr
        dec     src
        bne     @l
        dec     src+1
        bne     @l
        rts
.endif

.if TEST = 7
test:   ldx     #24
        jsr     rd
        ora     #$80
        jsr     wr
        lda     #$80
        ldx     #32
        jsr     wr
        lda     #0
        ldx     #33
        jsr     wr
        ldy     #N/256
@l:     lda     #0              ; 256 bytes per chunk (0 = 256)
        ldx     #30
        jsr     wr
        dey
        bne     @l
        ldx     #31
        jsr     rd
        rts
.endif
