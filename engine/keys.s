; dungeonboringengine – keyboard helper dbe<VERSION>.keys (bank 0 $0F90-$0FFF, VIC sprite area, unused in 80-column games)
;
; Optional file for every DBE / dbew game; independent of the lib (no stub, no INIT needed). Load and call from BASIC:
;   bload"dbe0.2.keys",b0       (load address $0F90)
;   sys 3984,f                  f = flags in A: bit 0 = RUN/STOP does not break (Kernal STOP vector $0328 -> "not pressed")
;                                               bit 1 = RUN/STOP types ESC (27) (key vector KEYVEC $033A: key 63 -> key 72)
;                               f = 0 restores the original vectors (call it before the program ends).
; The first call saves the vectors found then; later calls switch between them and the helper's routines, so calls may
; repeat in any order. Bit 1 makes RUN/STOP the ESC key for the Kernal decode: 27 with every modifier (SHIFT, C=, CTRL
; tables all hold 27 for key 72), key repeat as for ESC. Typical use: VICE maps the PC ESC key to RUN/STOP, so the game
; reads ESC without a changed keyboard mapping. RUN/STOP + RESTORE (NMI) is not touched.
; Both vectors are written with interrupts off (php / sei ... plp): the keyboard scan of the IRQ never sees a half-set
; KEYVEC, and no STOP check runs between the two bytes. The routines run in the Kernal's IRQ / call context (bank 15:
; RAM bank 0 below $4000 visible), also during lib calls (the Kernal switch maps the system bank).

STOPVEC = $0328
KEYVEC  = $033A                 ; called by SCNKEY with A = key index ($D4), before the decode
KEYIDX  = $D4
K_STOP  = 63                    ; matrix index of RUN/STOP
K_ESC   = 72                    ; matrix index of ESC

        .segment "LOADADDR"
        .word   KEYS

        .segment "CODE"
KEYS:   php
        sei
        tay                     ; Y = flags
        lda     saved
        bne     @set
        lda     STOPVEC
        sta     ostop
        lda     STOPVEC+1
        sta     ostop+1
        lda     KEYVEC
        sta     okey
        lda     KEYVEC+1
        sta     okey+1
        inc     saved
@set:   tya
        and     #1
        beq     @s0
        lda     #<nostop
        ldx     #>nostop
        bne     @s1
@s0:    lda     ostop
        ldx     ostop+1
@s1:    sta     STOPVEC
        stx     STOPVEC+1
        tya
        and     #2
        beq     @k0
        lda     #<keyhook
        ldx     #>keyhook
        bne     @k1
@k0:    lda     okey
        ldx     okey+1
@k1:    sta     KEYVEC
        stx     KEYVEC+1
        plp
        rts

keyhook:
        cmp     #K_STOP
        bne     @go
        lda     #K_ESC
        sta     KEYIDX
@go:    jmp     (okey)

nostop: lda     #1              ; Z = 0: not pressed
        rts

saved:  .byte   0
ostop:  .word   0
okey:   .word   0
