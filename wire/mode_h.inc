; dbew render: hires build (-DHIRES, dbew-h.lib), macros and constants. Included at the top of render.s; the routines
; and tables are in wire/mode_h.s (included at its end). Counterpart: wire/mode_d.inc.

; EPIX: A:zt = column ex -> pixel index (hires: the column itself)
.macro  EPIX
.endmacro
PMSTART0 = $80                  ; mask of the first column of a byte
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
