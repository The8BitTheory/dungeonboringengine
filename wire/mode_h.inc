; dbew render: hires build (-DHIRES, dbew-h.lib), macros and constants. Included at the top of render.s; the routines
; and tables are in wire/mode_h.s (included at its end). Counterpart: wire/mode_d.inc.

; EPIX: A:zt = column ex -> pixel index (hires: the column itself)
.macro  EPIX
.endmacro
PMSTART0 = $80                  ; mask of the first column of a byte
PMLAST0 = $01                   ; mask of the last column of a byte
; THKL / THKR (thick edges): A = column mask -> mask of the column to the left / right (0: in the next byte)
.macro  THKL
        asl
.endmacro
.macro  THKR
        lsr
.endmacro
PMSTART = pmh                   ; column mask by its pixel index & 7 (run start / end)
PMEND   = pmh

; ERUNFAST (erun): double build only
.macro  ERUNFAST
.endmacro

; PX8 (W4, x < 256): X = column -> X = byte x >> 3, zt = mask
.macro  PX8
        txa
        and     #7
        tay
        lda     pmh,y
        sta     zt
        txa
        lsr
        lsr
        lsr
        tax
.endmacro

; W5: columns per attribute cell (one byte); CMAXH: X = first column of a cell -> A = largest W high byte of its 8 columns,
; X = first column of the next cell, Y kept (cl temporary); CELLX: A = cell column -> A = its first column
PPC     = 8
.macro  CMAXH
        .local  l, s
        lda     #0
        sta     cl
l:      lda     wh,x
        cmp     cl
        bcc     s
        sta     cl
s:      inx
        txa
        and     #7
        bne     l
        lda     cl
.endmacro
; CLSITES: X = opcode of the W5 call sites (jsr / bit abs), A = offset of the mark store branches (0 / CLSKIP)
CLSKIP  = 6
.macro  CLSITES
        stx     hsj1
        stx     hsj2
        sta     hss1+1
.endmacro
; CELLDIV: A:C (9 bit) -> A = A:C / PPC
.macro  CELLDIV
        ror
        lsr
        lsr
.endmacro
.macro  CELLX
        asl
        asl
        asl
.endmacro
