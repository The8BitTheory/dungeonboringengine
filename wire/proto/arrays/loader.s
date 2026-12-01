; Array loader prototype (docs/analysis/array-loader-prototype.md, spec E1 U12/U13/U15):
; creates or fills BASIC 7 arrays from a resource in bank 1, for interpreted BASIC 7 and for Blitz!-compiled programs.
;
; Call:   BANK 1:SYS 20480,lo,hi      (A/X = bank-1 address of the resource)
; Return: A (RREG) and zero page $FA = status: 0 ok, 1 bad magic,
;         3 out of memory (STREND + size > FRETOP), 4 Blitz! slot out of range or already set
;         Y (RREG) = number of arrays created (the rest existed and were filled)
; Runs in bank 1 (MMU config of BANK 1: all RAM bank 1, zero page common), the place of the real set-up loader
; (dbew.ini, bank 1 $8000). Zero page: $FA status, $FB-$FE copy pointers (free for the user in BASIC 7 and Blitz!).
;
; Resource format (built by run.js; all words little endian unless noted):
;   +0  "A","R"   magic
;   +2  n         number of array entries
;   +3  k         number of words in the dims table, then k words: the max indices of all arrays in entry order,
;                 first dimension first (the BASIC template reads them with PEEK for its DIM line, variant "dim")
;   then n entries:
;       slot word  Blitz! slot offset of the array in the z*% pointer table (7, 9, 11 ...), 0 = unknown / not needed
;       image      the array exactly as BASIC 7 stores it: name (2 bytes, type bits in bit 7), size word (whole
;                  image), number of dimensions, per dimension the element count (hi, lo; last dimension first),
;                  elements (integer: hi, lo; string: length, address lo, hi -> the texts in the resource)
;   texts behind the entries, each followed by 2 spare bytes (target of the Blitz! "old string is garbage" mark)
;
; Per entry: if an array with the name exists (DIM in the program) and has the same header, only its elements are
; overwritten; if it exists with another shape (Blitz!'s automatic 11-element arrays) it is removed first; then the image
; is appended at STREND, STREND moves behind it, and in a Blitz! program
; (first array = z*%) its offset from ARYTAB is entered into the slot. BASIC 7 pointers: VARTAB $2F, ARYTAB $31,
; STREND $33, FRETOP $35 (Blitz! labels them vbase / strend / fretop / frespc, shifted by one).

ARYTAB  = $31
STREND  = $33
FRETOP  = $35
MEMSIZ  = $39
STATUS  = $FA
SRC     = $FB
DST     = $FD
SP2     = $24               ; array pointer while back-links are fixed (BASIC temporary, free during a SYS)
ta      = $26               ; string address / back-link pointer (BASIC temporary)

        .segment "LOADADDR"
        .word   $5000
        .segment "CODE"

start:  php
        sei
        sta     res
        stx     res+1
        lda     #0
        sta     made
        ldy     #0
        jsr     rd_res
        cmp     #'A'
        bne     magic
        iny
        jsr     rd_res
        cmp     #'R'
        beq     :+
magic:  jmp     bad_magic
:       iny
        jsr     rd_res
        sta     count
        iny
        jsr     rd_res                  ; k words of the dims table (read by BASIC / romdim, skipped here)
        asl     a
        clc
        adc     #4
        jsr     add_res
; Blitz! program? Its first array is the pointer table z*% ("Z" + $80, "*" + $80)
        lda     #0
        sta     blitz
        lda     ARYTAB
        cmp     STREND
        bne     @chk
        lda     ARYTAB+1
        cmp     STREND+1
        beq     next
@chk:   lda     ARYTAB
        sta     SRC
        lda     ARYTAB+1
        sta     SRC+1
        ldy     #0
        lda     (SRC),y
        cmp     #'Z'+$80
        bne     next
        iny
        lda     (SRC),y
        cmp     #'*'+$80
        bne     next
        inc     blitz

next:   lda     count
        bne     :+
        jmp     ok
:
; slot word, then the image
        ldy     #0
        jsr     rd_res
        sta     slot
        iny
        jsr     rd_res
        sta     slot+1
        lda     #2
        jsr     add_res
        ldy     #2
        jsr     rd_res
        sta     size
        iny
        jsr     rd_res
        sta     size+1
        iny
        jsr     rd_res                  ; dimensions
        asl     a
        adc     #5
        sta     hdrlen
; search the array area ARYTAB .. STREND for the name
        lda     ARYTAB
        sta     DST
        lda     ARYTAB+1
        sta     DST+1
@find:  lda     DST
        cmp     STREND
        bne     @cmp
        lda     DST+1
        cmp     STREND+1
        bne     @cmp
        jmp     create
@cmp:   ldy     #0
        jsr     rd_res
        cmp     (DST),y
        bne     @skip
        iny
        jsr     rd_res
        cmp     (DST),y
        beq     found
@skip:  ldy     #2
        lda     (DST),y
        tax
        iny
        lda     (DST),y
        tay
        txa
        clc
        adc     DST
        sta     DST
        tya
        adc     DST+1
        sta     DST+1
        jmp     @find

bad_magic:
        lda     #1
        jmp     fail

; the program dimensioned the array itself: header (size, dimensions) must match, then copy the elements only
found:  ldy     #2
@hdr:   jsr     rd_res
        cmp     (DST),y
        bne     shape
        iny
        cpy     hdrlen
        bne     @hdr
        lda     hdrlen                  ; copy size - hdrlen bytes from image + hdrlen to DST + hdrlen
        clc
        adc     DST
        sta     DST
        bcc     :+
        inc     DST+1
:       lda     res
        clc
        adc     hdrlen
        sta     SRC
        lda     res+1
        adc     #0
        sta     SRC+1
        lda     size
        sec
        sbc     hdrlen
        sta     len
        lda     size+1
        sbc     #0
        sta     len+1
        jsr     copy
        jmp     advance

; another shape (Blitz! dimensions every array without DIM in the source to 11 elements per dimension at the
; start; or the program dimensioned it differently): remove the old array, then create the new one. Blitz!: the slot
; that points at the old array becomes the slot of the new one (no slot from the build needed).
shape:  jsr     remove
        jmp     create

; remove the array at DST (size osize): its z*% slot -> slot (and set to 0), slot offsets behind it - osize,
; back-links of heap strings in the string arrays behind it - osize, area behind it moved down, STREND - osize
remove: ldy     #2
        lda     (DST),y
        sta     osize
        iny
        lda     (DST),y
        sta     osize+1
        lda     DST                     ; off = DST - ARYTAB
        sec
        sbc     ARYTAB
        sta     off
        lda     DST+1
        sbc     ARYTAB+1
        sta     off+1
        lda     blitz
        beq     @links
        lda     ARYTAB
        sta     SRC
        lda     ARYTAB+1
        sta     SRC+1
        ldy     #2                      ; z*% size (< 256: at most 125 arrays in the prototype)
        lda     (SRC),y
        sta     zend
        ldy     #7
@slot:  cpy     zend
        bcs     @links
        lda     (SRC),y
        tax
        iny
        lda     (SRC),y
        cmp     off+1
        bne     @cmp2
        cpx     off
        bne     @cmp2
        dey                             ; this slot points at the old array
        sty     slot
        lda     #0
        sta     slot+1
        sta     (SRC),y
        iny
        sta     (SRC),y
        jmp     @nexts
@cmp2:  bcc     @nexts                  ; offset < off: in front of it (hi lower, or equal hi and lower lo)
        dey
        txa
        sec
        sbc     osize
        sta     (SRC),y
        iny
        lda     (SRC),y
        sbc     osize+1
        sta     (SRC),y
@nexts: iny
        bne     @slot
; back-links: every string array behind the old one
@links: lda     DST                     ; heap strings of the old array become garbage
        sta     ap
        lda     DST+1
        sta     ap+1
        lda     #1
        sta     mode
        jsr     strs
        lda     #0
        sta     mode
        lda     DST
        clc
        adc     osize
        sta     SRC
        sta     ap
        lda     DST+1
        adc     osize+1
        sta     SRC+1
        sta     ap+1
@arr:   lda     ap
        cmp     STREND
        bne     @one
        lda     ap+1
        cmp     STREND+1
        beq     @move
@one:   jsr     strs
        lda     aend
        sta     ap
        lda     aend+1
        sta     ap+1
        jmp     @arr
; move SRC .. STREND down to DST
@move:  lda     STREND
        sec
        sbc     SRC
        sta     len
        lda     STREND+1
        sbc     SRC+1
        sta     len+1
        jsr     copy
        lda     STREND
        sec
        sbc     osize
        sta     STREND
        lda     STREND+1
        sbc     osize+1
        sta     STREND+1
        rts

; heap strings of the array at ap (only string arrays): mode 0: back-link (addr + len) - osize (the array moves down
; by osize), mode 1: mark as garbage (len, $FF at addr + len, as BASIC 7 and Blitz! do). Sets aend = end of the array.
strs:   lda     ap
        sta     SP2
        lda     ap+1
        sta     SP2+1
        ldy     #2
        lda     (SP2),y
        clc
        adc     ap
        sta     aend
        iny
        lda     (SP2),y
        adc     ap+1
        sta     aend+1
        ldy     #0
        lda     (SP2),y
        bmi     @ret                    ; integer arrays: name 0 bit 7
        iny
        lda     (SP2),y
        bmi     :+                      ; float arrays: done
@ret:   rts
:
        ldy     #4                      ; first element: ap + 5 + 2 * dims
        lda     (SP2),y
        asl     a
        adc     #5
        adc     SP2
        sta     SP2
        bcc     @el
        inc     SP2+1
@el:    lda     SP2+1                   ; SP2 >= aend: done
        cmp     aend+1
        bne     :+
        lda     SP2
        cmp     aend
:       bcs     @done
        ldy     #0
        lda     (SP2),y                 ; length
        beq     @nxe
        sta     tl
        iny
        lda     (SP2),y
        sta     ta
        iny
        lda     (SP2),y
        sta     ta+1
        cmp     FRETOP+1                ; heap string: FRETOP <= addr < MEMSIZ
        bcc     @nxe
        bne     :+
        lda     ta
        cmp     FRETOP
        bcc     @nxe
:       lda     ta+1
        cmp     MEMSIZ+1
        bcc     :+
        bne     @nxe
        lda     ta
        cmp     MEMSIZ
        bcs     @nxe
:       lda     ta                      ; ta = addr + len
        clc
        adc     tl
        sta     ta
        bcc     :+
        inc     ta+1
:       ldy     #0
        lda     mode
        bne     @gar
        lda     (ta),y
        sec
        sbc     osize
        sta     (ta),y
        iny
        lda     (ta),y
        sbc     osize+1
        sta     (ta),y
        jmp     @nxe
@gar:   lda     tl
        sta     (ta),y
        iny
        lda     #$FF
        sta     (ta),y
@nxe:   lda     SP2
        clc
        adc     #3
        sta     SP2
        bcc     @el
        inc     SP2+1
        jmp     @el
@done:  rts

; append the image at STREND
create: lda     STREND                  ; end = STREND + size must not pass FRETOP
        clc
        adc     size
        sta     newend
        lda     STREND+1
        adc     size+1
        sta     newend+1
        bcs     @oom
        cmp     FRETOP+1
        bcc     @room
        bne     @oom
        lda     newend
        cmp     FRETOP
        bcc     @room
        beq     @room
@oom:   lda     #3
        jmp     fail
@room:  lda     blitz
        beq     @copy
        lda     slot
        ora     slot+1
        beq     @copy
        lda     ARYTAB                  ; slot must lie inside z*%: slot + 2 <= size of z*%
        sta     SRC
        lda     ARYTAB+1
        sta     SRC+1
        lda     slot
        clc
        adc     #2
        tax
        lda     slot+1
        adc     #0
        ldy     #3
        cmp     (SRC),y
        bcc     @in
        bne     badslot
        dey
        txa
        cmp     (SRC),y
        beq     @in
        bcs     badslot
@in:    lda     SRC                     ; SRC = ARYTAB + slot, the word there must still be 0
        clc
        adc     slot
        sta     SRC
        lda     SRC+1
        adc     slot+1
        sta     SRC+1
        ldy     #0
        lda     (SRC),y
        iny
        ora     (SRC),y
        bne     badslot
        lda     STREND                  ; offset of the new array from ARYTAB
        sec
        sbc     ARYTAB
        dey
        sta     (SRC),y
        lda     STREND+1
        sbc     ARYTAB+1
        iny
        sta     (SRC),y
@copy:  lda     res
        sta     SRC
        lda     res+1
        sta     SRC+1
        lda     STREND
        sta     DST
        lda     STREND+1
        sta     DST+1
        lda     size
        sta     len
        lda     size+1
        sta     len+1
        jsr     copy
        lda     newend
        sta     STREND
        lda     newend+1
        sta     STREND+1
        inc     made

advance:
        lda     size
        ldx     size+1
        jsr     add_res_ax
        dec     count
        jmp     next

badslot:
        lda     #4
        jmp     fail

ok:     lda     #0
fail:   sta     STATUS
        ldy     made
        plp
        rts

; A = byte (res),y (self-modified absolute address, the resource pointer is not in the zero page)
rd_res: lda     res
        sta     @a+1
        lda     res+1
        sta     @a+2
@a:     lda     $FFFF,y
        rts

add_res:
        ldx     #0
add_res_ax:
        clc
        adc     res
        sta     res
        txa
        adc     res+1
        sta     res+1
        rts

; copy len bytes (SRC) -> (DST), forward (also for overlapping areas with DST < SRC)
copy:   ldy     #0
        ldx     len+1
        beq     @part
@page:  lda     (SRC),y
        sta     (DST),y
        iny
        bne     @page
        inc     SRC+1
        inc     DST+1
        dex
        bne     @page
@part:  ldx     len
        beq     @done
@byte:  lda     (SRC),y
        sta     (DST),y
        iny
        dex
        bne     @byte
@done:  rts

res:    .word   0
count:  .byte   0
made:   .byte   0
blitz:  .byte   0
slot:   .word   0
size:   .word   0
hdrlen: .byte   0
newend: .word   0
len:    .word   0
osize:  .word   0
off:    .word   0
zend:   .byte   0
ap:     .word   0
aend:   .word   0
tl:     .byte   0
mode:   .byte   0
