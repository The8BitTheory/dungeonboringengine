; dbew render: double build (default, dbew.lib), macros and constants. Included at the top of render.s; the routines
; and tables are in wire/mode_d.s (included at its end). Counterpart: wire/mode_h.inc.

; EPIX: A:zt = column ex -> index of its right pixel 2 ex + 1
.macro  EPIX
        sec
        rol     zt
        rol
.endmacro
PMSTART0 = $C0                  ; mask of the first column of a byte
PMSTART = pmd                   ; column mask by its left pixel index & 7 (even entries: run start)
PMEND   = pmde                  ; column mask by its right pixel index & 7 (odd entries: run end)

; ERUNFAST (erun): column ex < 256 -> last byte zt = ex >> 2, masks em1/ecm of its pair, next run start nb0/nm0/ncm
; by k = ex & 3 from 4-entry tables (erm1 ... in mode_d.s); ex >= 256 falls through to the generic code
.macro  ERUNFAST
        .local  g, n
        lda     ex+1
        bne     g
        lda     ex
        and     #3
        tax
        lda     ex
        lsr
        lsr
        sta     zt
        sta     nb0
        lda     erm1,x
        sta     em1
        lda     ercm,x
        sta     ecm
        lda     ernm,x
        sta     nm0
        lda     ernc,x
        sta     ncm
        cpx     #3
        bne     n
        inc     nb0             ; k = 3: the next run starts in the next byte
n:      jmp     erun_s
g:
.endmacro

; PX8 (W4, x < 256): X = column -> X = byte x >> 2, zt = mask of its pair
.macro  PX8
        txa
        and     #3
        asl
        tay
        lda     pmd,y
        sta     zt
        txa
        lsr
        lsr
        tax
.endmacro
