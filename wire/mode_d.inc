; dbew render: double build (default, dbew.lib), macros and constants. Included at the top of render.s; the routines
; and tables are in wire/mode_d.s (included at its end). Counterpart: wire/mode_h.inc.

; EPIX: A:zt = column ex -> index of its right pixel 2 ex + 1
.macro  EPIX
        sec
        rol     zt
        rol
.endmacro
PMSTART0 = $C0                  ; mask of the first column of a byte
PMLAST0 = $03                   ; mask of the last column of a byte
; THKL / THKR (thick edges): A = column mask -> mask of the column to the left / right (0: in the next byte)
.macro  THKL
        asl
        asl
.endmacro
.macro  THKR
        lsr
        lsr
.endmacro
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

; W5: columns per attribute cell (one byte); CMAXH: X = first column of a cell -> A = largest W high byte of its 4 columns,
; X = first column of the next cell, Y kept; CELLX: A = cell column -> A = its first column
PPC     = 4
.macro  CMAXH
        .local  m1, m2, m3
        lda     wh,x
        cmp     wh+1,x
        bcs     m1
        lda     wh+1,x
m1:     cmp     wh+2,x
        bcs     m2
        lda     wh+2,x
m2:     cmp     wh+3,x
        bcs     m3
        lda     wh+3,x
m3:     inx
        inx
        inx
        inx
.endmacro
; CLSITES: X = opcode of the W5 call sites (jsr / bit abs), A = offset of the mark store branches (0 / CLSKIP)
CLSKIP  = 5
.macro  CLSITES
        stx     dsj1
        stx     dsj2
        sta     dss1+1
        sta     dss2+1
        sta     dss3+1
.endmacro
; CELLDIV: A:C (9 bit) -> A = A:C / PPC
.macro  CELLDIV
        ror
        lsr
.endmacro
.macro  CELLX
        asl
        asl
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
