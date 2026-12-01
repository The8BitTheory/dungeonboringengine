; Bank-0 helpers of the array loader test (bank 0 $1300, below the BASIC ROM, so they run with the ROMs in):
;   $1300  SYS 4864,n   checkpoint: an RTS; run.js sets a breakpoint here and dumps the BASIC pointers, the array area
;                       and the resource at every checkpoint (A = n)
;   $1303  SYS 4867,lo,hi   variant "romdim": for every array entry of the resource (bank 1 lo/hi) build the text
;                       "NAME(d1,d2...)" and run it through the DIM statement of the BASIC 7 ROM ($587B, entry after the
;                       token as the dispatcher at $4B7E calls it: A = CHRGOT); TXTPTR $3D/$3E is saved and restored.
;                       The ROM creates the arrays (header, zeroed elements, STREND); the loader at $5000 fills them.
;                       Interpreted BASIC 7 only (Blitz! needs the z*% slot, which only its own DIM sets).
TXTPTR  = $3D
CHRGET  = $0380
ROMDIM  = $587B
INDFET  = $FF74
RP      = $FB               ; resource pointer (bank 1, read through INDFET)

        .segment "LOADADDR"
        .word   $1300
        .segment "CODE"
        rts
        nop
        nop
romdim: sta     RP
        stx     RP+1
        lda     TXTPTR
        sta     savet
        lda     TXTPTR+1
        sta     savet+1
        ldy     #2
        jsr     fetch
        sta     cnt
        ldy     #3
        jsr     fetch               ; k words of the dims table
        asl     a
        clc
        adc     #4
        jsr     addrp
@entry: lda     cnt
        bne     :+
        jmp     done
:       lda     #2                  ; slot word
        jsr     addrp
        ldx     #0
        ldy     #0
        jsr     fetch
        sta     n0
        and     #$7F
        sta     buf,x
        inx
        ldy     #1
        jsr     fetch
        sta     n1
        and     #$7F
        beq     :+
        sta     buf,x
        inx
:       lda     n1
        bpl     @nt
        lda     #'$'
        bit     n0
        bpl     :+
        lda     #'%'
:       sta     buf,x
        inx
@nt:    lda     #'('
        sta     buf,x
        inx
        ldy     #2
        jsr     fetch
        sta     size
        ldy     #3
        jsr     fetch
        sta     size+1
        ldy     #4
        jsr     fetch
        sta     nd                  ; dims are stored last first: output index nd-1 .. 0
@dim:   dec     nd
        lda     nd
        asl     a
        adc     #5
        tay
        jsr     fetch               ; count hi
        sta     num+1
        iny
        jsr     fetch               ; count lo
        sec
        sbc     #1                  ; max index = count - 1
        sta     num
        bcs     :+
        dec     num+1
:       jsr     dec16
        lda     nd
        beq     :+
        lda     #','
        sta     buf,x
        inx
        bne     @dim
:       lda     #')'
        sta     buf,x
        inx
        lda     #0
        sta     buf,x
        lda     #<(buf-1)
        sta     TXTPTR
        lda     #>(buf-1)
        sta     TXTPTR+1
        jsr     CHRGET
        jsr     ROMDIM
        lda     size
        ldx     size+1
        jsr     addrpx
        dec     cnt
        jmp     @entry
done:   lda     savet
        sta     TXTPTR
        lda     savet+1
        sta     TXTPTR+1
        rts

fetch:  stx     xs
        lda     #RP
        ldx     #1
        jsr     INDFET
        ldx     xs
        rts

addrp:  ldx     #0
addrpx: clc
        adc     RP
        sta     RP
        txa
        adc     RP+1
        sta     RP+1
        rts

; num (16 bit) as decimal digits into buf,x (no leading zeros)
dec16:  lda     #0
        sta     lead
        ldy     #8
@pow:   lda     #'0'
        sta     dig
@sub:   lda     num
        sec
        sbc     p10,y
        sta     tmp
        lda     num+1
        sbc     p10+1,y
        bcc     @out
        sta     num+1
        lda     tmp
        sta     num
        inc     dig
        bne     @sub
@out:   lda     dig
        cpy     #0
        beq     @put
        cmp     #'0'
        bne     @put
        bit     lead
        bpl     @next
@put:   sta     buf,x
        inx
        dec     lead
@next:  dey
        dey
        bpl     @pow
        rts
p10:    .word   1, 10, 100, 1000, 10000

savet:  .word   0
cnt:    .byte   0
n0:     .byte   0
n1:     .byte   0
nd:     .byte   0
size:   .word   0
num:    .word   0
tmp:    .byte   0
dig:    .byte   0
lead:   .byte   0
xs:     .byte   0
buf:    .res    40
