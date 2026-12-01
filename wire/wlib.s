; dbew – wireframe view lib in bank 1 ($B000), docs/specs/W1-wireframe.md
;
; Called via DBE's stub (SYS 3331,F,X,Y; $FF00 = $7F: bank 1, RAM only; 8 KB common RAM at the bottom).
; Map functions from engine/map.s (shared with the DBE lib). VIEW = render core (render.s, frame buffer in bank 1)
; + transfer into the hidden VRAM page with page flip (xfer.s, I/O on only there).
; Assemble with -DSIM: sim65 harness (wire/test), without LOADADDR, segment LIBCODE.

        .include "dbe.inc"
        .macpack longbranch

WIRE     = 1            ; map.s: without the DBE-only helpers
WBW_VERSION = 1
FB       = $8000        ; frame buffer (VW * VH bytes, rows contiguous)
FB_MAX   = 8000         ; 8000 bytes ($8000-$9F3F, 160 x 200 logical double); $9F40-$AFFF is code (segment XFERX)
MAXVH    = 200
CR_LIBIO_W = $7E        ; bank 1 RAM with I/O (transfer)
; display mode is a build-time choice (spec 7/8): default double (dbew.lib), -DHIRES hires (dbew-h.lib); mode-dependent
; routines in wire/mode_d.s / wire/mode_h.s; GEOMSET rejects a DWG of the other mode with E_MODE
.ifdef HIRES
LIBMODE  = 0
.else
LIBMODE  = 1
.endif
E_MODE   = 7            ; GEOMSET: DWG mode does not match the lib build
E_NOLDR  = 8            ; set-up function (INIT, MAPINIT, SPRITESET, GEOMSET) without the loader dbew.ini at LDR
E_NOX    = 9            ; INIT: dbew.x (XTRA, bank 1 $2000) missing or of another build
E_NOAM   = 10           ; AMINIT / AMDRAW: dbew.am (automap module, bank 1 $4000) missing or of another build
E_NOLO   = 11           ; INIT: dbew.lo (bank 0 $1300) of another build
E_NOARR  = 12           ; RESFILL: an array of the resource is not dimensioned (X = its entry)
E_SHAPE  = 13           ; RESFILL: an array has another type, number of dimensions or size than the resource (X = entry)
XTRA_BASE = $2000         ; dbew.x load address (= XTRA in wlib.cfg; BASIC variable end, poke 58,32)
.ifdef SIM
AM_BASE  = $5600        ; dbew.am (amap.s) in the sim65 layout (wsim.cfg)
.else
.ifndef HIRES
AM_BASE  = am_hdr       ; dbew.am (amap.s): directly behind dbew.x (wlib.cfg AMAP; review 2 S2; was $4000, $5800)
.endif
.endif
LDR      = $8000        ; set-up loader dbew.ini (bank 1, frame buffer area; spec "Set-up loader"): header, table, code
.if LIBMODE
MAXNC    = 320          ; double: NC = width_px / 2 <= 320
.else
MAXNC    = 640
.endif
; W5 depth colours (spec "Depth colours (W5)"): colour RAM clram (double: the rest of the page behind wl in WTAB, hires:
; wl + 384 ... 639, unused because colour needs NC <= 256); per frame: colc (ramp index per cell column), elo/ehi (cell
; range of the marks per cell row), exrl/exrh (row pointers into the work area of the DWG)
CTAB     = 20           ; colour table of the DWG (copied to clt by GEOMSET)
MAXAH    = 25           ; attribute cell rows (VH <= 200)
.ifdef HIRES
clram    = wl+384
lb8      = $FC00        ; transfer: first byte of the lowest / last byte of the highest set group (INIT, lbinit)
hb8      = $FD00
chi      = $FE00        ; W5: ramp index by W high byte (GEOMSET)
.endif
colc     = clram        ; 64
elo      = clram+64     ; MAXAH each
ehi      = elo+MAXAH
exrl     = ehi+MAXAH
exrh     = exrl+MAXAH

; zero page block ZPB ($63-$72): saved by the stub for F = 4 (VIEW) and 12 (GEOMSET) only
zp_a    = ZPB+0         ; free for render.s / xfer.s (16 bytes, see their headers)

.ifdef SIM
.define LIBSEG "LIBCODE"
.define XFERSEG "LIBCODE"
.define XFERXSEG "LIBCODE"
.define LOWSEG "WLOW"            ; sim65: $1300 (wire/test/sim/wsim.cfg)
.define LDRSEG "WLDR"            ; sim65: $8000 (wsim.cfg)
.define XTRASEG "WXTRA"         ; sim65: $2C00 (wsim.cfg)
.define COLDSEG "LIBCODE"       ; sim65: cold code with the rest (WXTRA is only 5 KB there)
.define AMSEG "WAMAP"           ; sim65, only with SIM_AM (wire/test/sim_amap.js): $5800 (wsim.cfg)
.else
.define LIBSEG "CODE"
.define XFERSEG "XFER"
.define XFERXSEG "XFERX"
.define LOWSEG "LOW"            ; bank 0 $1300-$1BFF (dbew.lo, loaded next to the stub): common RAM during every lib call
.define LDRSEG "LDR"            ; bank 1 $8000-$9F3F (dbew.ini): set-up code, only until the first VIEW clears the area
.define COLDSEG "XTRA"          ; cold code (per call / per frame), resident in dbew.x (memory plan phase 2)
.define XTRASEG "XTRA"          ; bank 1 $2000-$3FFF (dbew.x): resident code (abyss, ladders, shades), below the BASIC variable end
.define AMSEG "AMAP"            ; bank 1 $4000-$45FF (dbew.am): automap module (optional)
.endif

.ifndef SIM
        .import __XFERX_LOAD__
        .segment "LOADADDR"
        .word   __XFERX_LOAD__
        .segment "LOWHDR"
        .word   LOW_BASE
        .segment "LDRHDR"
        .word   LDR
        .segment "XTRAHDR"
        .word   XTRA_BASE
.ifndef HIRES
        .segment "AMHDR"
        .word   AM_BASE
.endif
.endif
LOW_BASE = $1300
LOW_SIZE = $0900

; dbew.lo: version byte at $1300, build id at $1301 (INIT compares it), then the routines of LOWSEG
        .segment LOWSEG
        .export low_start
low_start:
        .byte   WBW_VERSION
        .word   BUILD_ID

; ---------------------------------------------------------------- set-up loader dbew.ini (LDRSEG at LDR = $8000)
; Code that runs only at set-up: INIT, MAPINIT (map.s), GEOMSET, SPRITESET and their table builds. The file is loaded
; into the frame buffer area of bank 1 before the set-up calls; the first VIEW (wv_render) finds its signature there and
; clears $8000-$9F3F, after that the set-up functions return E_NOLDR until the file is loaded again (spec "Set-up loader").
; Header: "DBW", version, BUILD_ID (= entry+3 ... entry+8: ldrcall compares the 6 bytes), then the function table
; indexed by 2 F (addresses - 1).
; BUILD_ID (end of this file): 16-bit weighted sum (odd weights 1 ... 15 / 17) of the end addresses of every segment of the build,
; so a file of another build (dbew.x, dbew.am, dbew.ini, dbew.lo) is refused as soon as any segment changed its length,
; also when code only moved between two segments.
        .segment XTRASEG
xtra_sig:.byte  "DBW", WBW_VERSION    ; dbew.x: same 6 bytes as entry+3 (INIT compares them)
        .word   BUILD_ID
.ifndef SIM
        .assert xtra_sig = XTRA_BASE, lderror, "dbew.x: load address XTRA_BASE <> start of XTRA (wlib.cfg)"
.endif
        .segment LDRSEG
ldr_hdr:.byte   "DBW", WBW_VERSION
        .word   BUILD_ID
        .word   f_init-1,     0,            0, 0                    ; 0 INIT (1 MAPINIT is resident since 2026-12-01)
        .word   0, 0, 0, 0
        .word   0,            w_spriteset-1, 0, 0                   ; 9 SPRITESET
        .word   w_geomset-1,  0, 0, 0                               ; 12 GEOMSET
        .word   0, 0, 0, 0
        .word   0, f_resfill-1                                       ; 21 RESFILL (E2)
        .export ldr_hdr

; INIT: lb8[m] = 8 * lowest set bit of m, hb8[m] = 8 * highest set bit + 7 (RAM tables of the transfer)
lbinit: ldx     #0
lbi_m:  stx     t0
        lda     #0
:       lsr     t0
        bcs     :+
        adc     #8              ; C = 0
        bne     :-
:       sta     lb8,x
        stx     t0
        lda     #$FF
:       clc
        adc     #8
        lsr     t0
        bne     :-
        sta     hb8,x
        inx
        bne     lbi_m
        rts

        .export dbe_entry := entry
        .export bss_start, bss_end, code_end, argx, argy, map_ok, pos, vdir, px, py, map_w, map_h
        .export dwg, d_mode, d_vw, d_vh, d_nc, d_stride, d_origin, d_turn, d_steps, d_npose, d_yt, d_yb, d_pdir
        .export rb_x, rb_y, rb_v, rb_pose, wl, wh, idb, rowl, rowh, geom_ok, scr_ok
        .export pg0, pg1, pg_show, ext_ok, ext_lo, ext_hi, ap0, ap1, clt, cl_on, clwk, colc, elo, ehi
        .export wv_render, wx_xfer, f_view, an_act, an_n, nbl, d_adapt, ldrcall

        .segment "WBSS"
bss_start:
        .segment XFERSEG        ; entry at $B000 (stub: JSR LIB), then the transfer code (xfer.s), below $D000
entry:  jmp     dispatch
        .byte   "DBW", WBW_VERSION
        .word   BUILD_ID        ; build of this lib: dbew.ini, dbew.x, dbew.am carry the same 6 bytes, dbew.lo the id
        .segment LIBSEG

dispatch:
        stx     argx
        sty     argy
        cmp     #NFUNC
        bcs     notimpl
        asl
        tax
        lda     functab+1,x
        pha
        lda     functab,x
        pha
        rts

notimpl:
        lda     #E_NOTIMPL
        ldx     #0
        ldy     #0
        rts

functab:
        .word   ldrcall-1,    f_mapinit-1,  f_setpos-1,   w_move-1      ; 0 INIT (loader), 1 MAPINIT, 2 SETPOS, 3 MOVE
        .word   f_view-1,     f_cell-1,     f_setcell-1,  notimpl-1     ; 4 VIEW, 5 CELL, 6 SETCELL, 7 -
        .word   notimpl-1,    ldrcall-1,    f_itemset-1,  notimpl-1     ; 8 -, 9 SPRITESET (W3, loader), 10 ITEMSET, 11 -
        .word   ldrcall-1,    notimpl-1,    notimpl-1,    w_screenset-1 ; 12 GEOMSET (loader), 13 -, 14 -, 15 SCREENSET
        .word   f_setitem-1,  amcall-1,     amcall-1                    ; 16 SETITEM, 17 AMINIT, 18 AMDRAW (dbew.am)
.ifdef SIM
        .word   notimpl-1                                                   ; 19 VCOPY (no VDC in sim65)
.else
        .word   vcopy-1                                                     ; 19 VCOPY (XTRA)
.endif
        .word   sndset-1,     ldrcall-1                                     ; 20 SNDSET (step / turn sound, XFER), 21 RESFILL (loader)
NFUNC = (* - functab) / 2

; set-up functions (X = 2 F): only with the loader dbew.ini at LDR (signature and build = entry+3 ... entry+8)
ldrcall:
        ldy     #5
:       lda     LDR,y
        cmp     entry+3,y
        bne     e_noldr
        dey
        bpl     :-
        lda     LDR+7,x
        pha
        lda     LDR+6,x
        pha
        rts
e_noldr:lda     #E_NOLDR
        bne     ret0

; automap functions (X = 2 F, F = 17, 18): only with dbew.am at AM_BASE (signature and build = entry+3 ... entry+8)
        .segment XTRASEG
.if .defined(HIRES) .or (.defined(SIM) .and (.not .defined(SIM_AM)))   ; no dbew.am: hires build (the module draws
amcall: lda     #E_NOAM                                                 ; double-width glyphs), plain sim65 build
        jmp     ret0
.else
amcall: ldy     #5
:       lda     AM_BASE,y
        cmp     entry+3,y
        bne     @no
        dey
        bpl     :-
        lda     AM_BASE+6-34+1,x
        pha
        lda     AM_BASE+6-34,x
        pha
        rts
@no:    lda     #E_NOAM
        jmp     ret0
.endif

; ---------------------------------------------------------------- 19 VCOPY (block copy bank 1 <-> VRAM)
; X = 0: bank 1 P0 -> VRAM P1, X = 1: VRAM P1 -> bank 1 P0; P2 = number of bytes (0: nothing). Bank 1 range $2000-$CFFF
; (below the I/O area), VRAM range $0000-$FFFF without wrap-around: otherwise E_RANGE (nothing copied). I/O on and
; interrupts off only inside; the VDC address registers are left behind the block (R18/R19). Free VRAM is the caller's
; business, as is the destination in bank 1 (it may overwrite lib code).
.ifndef SIM
vc_rng: jmp     range
vc_none: jmp   ok
vcopy:  lda     argx
        cmp     #2
        bcs     vc_rng
        lda     P0+1
        cmp     #$20
        bcc     vc_rng
        lda     P2
        ora     P2+1
        beq     vc_none
        sec                     ; ZP1 = P2 - 1 (offset of the last byte)
        lda     P2
        sbc     #1
        sta     ZP1
        lda     P2+1
        sbc     #0
        sta     ZP1+1
        clc                     ; last bank 1 byte < $D000
        lda     P0
        adc     ZP1
        lda     P0+1
        adc     ZP1+1
        bcs     vc_rng
        cmp     #$D0
        bcs     vc_rng
        clc                     ; last VRAM byte <= $FFFF
        lda     P1
        adc     ZP1
        lda     P1+1
        adc     ZP1+1
        bcs     vc_rng
        lda     P0
        sta     ZP0
        lda     P0+1
        sta     ZP0+1
        php
        sei
        lda     #CR_LIBIO
        sta     MMUCR
        ldx     #18
        lda     P1+1
        jsr     wrreg
        ldx     #19
        lda     P1
        jsr     wrreg
        lda     #31
        sta     VDCA
@pg:    ldy     #0              ; page: 256 bytes, the last one ZP1 + 1 (X = 0: 256)
        ldx     #0
        lda     ZP1+1
        bne     @n
        ldx     ZP1
        inx
@n:     lda     argx
        bne     @r
@w:     lda     (ZP0),y
:       bit     VDCA
        bpl     :-
        sta     VDCD
        iny
        dex
        bne     @w
        beq     @pe
@r:     bit     VDCA
        bpl     @r
        lda     VDCD
        sta     (ZP0),y
        iny
        dex
        bne     @r
@pe:    lda     ZP1+1
        beq     @end
        dec     ZP1+1
        inc     ZP0+1
        bne     @pg
@end:   lda     #CR_LIB
        sta     MMUCR
        plp
        jmp     ok
.endif
        .segment LIBSEG

ok:     lda     #E_OK
ret0:   ldx     #0
        ldy     #0
        rts
e_state: lda    #E_STATE
        bne     ret0
range:  lda     #E_RANGE
        bne     ret0

; ---------------------------------------------------------------- 0 INIT (loader)
        .segment LDRSEG
        .assert <bss_start = 0, error, "WBSS must start on a page"
f_init: ldy     #5              ; dbew.x loaded (signature = build of this lib)?
:       lda     xtra_sig,y
        cmp     entry+3,y
        bne     @nox
        dey
        bpl     :-
        lda     low_start+1     ; dbew.lo of this build?
        cmp     #<BUILD_ID
        bne     @nolo
        lda     low_start+2
        cmp     #>BUILD_ID
        bne     @nolo
        lda     #>bss_start     ; clear the WBSS pages (bss_start ... end of the page of bss_end - 1)
        sta     ZP0+1
        lda     #0
        sta     ZP0
        tay
        ldx     #>(bss_end-1)-(>bss_start)+1
@clr:   sta     (ZP0),y
        iny
        bne     @clr
        inc     ZP0+1
        dex
        bne     @clr
        ldx     #9              ; A = 0
@parm:  sta     PARM+$08,x
        dex
        bpl     @parm
        sta     OBJN
        lda     #<code_end
        sta     P0
        lda     #>code_end
        sta     P0+1
        lda     #<bss_end
        sta     P1
        lda     #>bss_end
        sta     P1+1
        jsr     lbinit          ; transfer tables lb8 / hb8 (RAM)
        lda     #E_OK
        ldx     #WBW_VERSION
        ldy     #0
        rts
@nox:   lda     #E_NOX
        jmp     ret0
@nolo:  lda     #E_NOLO
        jmp     ret0
        .segment COLDSEG
e_format: lda   #E_FORMAT       ; (MAPINIT, GEOMSET, SPRITESET)
        jmp     ret0
        .segment LDRSEG
e_mode: lda     #E_MODE
        jmp     ret0
        .segment LIBSEG

        .include "map.s"
        .segment COLDSEG        ; w_move (memory plan phase 2)

; ---------------------------------------------------------------- 3 MOVE with animation state
; Before the move: position and direction kept in an_ox/an_oy/an_ov; after a successful move (X = 0) an_act =
; action and P3 = number of intermediate frames (animFrames), otherwise P3 = 0 and an_n = 0. Turns while keys wait in the
; Kernal keyboard buffer (NDX = $D0 <> 0) show every second frame (P3 = (T - 1) / 2 or (2T - 1) / 2, frame k = pose 2k).
NDX     = $D0                  ; Kernal: number of keys in the keyboard buffer (zero page, visible in every bank)
w_move: lda     px
        sta     an_ox
        lda     py
        sta     an_oy
        lda     vdir
        sta     an_ov
        lda     #0
        sta     P3
        sta     P3+1
        sta     an_n
        lda     argx
        sta     an_act
        jsr     f_move
        cmp     #E_OK
        bne     @r
        cpx     #0
        bne     @r
        pha
        lda     an_act          ; sound due (SNDSET): 1 step, 2 turn; the next VIEW plays it
        cmp     #4
        lda     #1
        adc     #0
        sta     snd_pend
        lda     an_act          ; 0-3 step: S - 1 (adaptive: S - 2), 4/5: T - 1, 6: 2T - 1
        cmp     #4
        bcc     @s
        cmp     #6
        lda     d_turn
        bcc     @t
        asl                     ; 2T (T <= 8)
@t:     sec
        sbc     #1
        sta     t0
        lda     NDX             ; turns: keys waiting in the Kernal keyboard buffer and T >= 3 -> every second frame
        beq     @t1             ; (an_fast = 1, n / 2); X stays 0
        lda     d_turn
        cmp     #3
        lda     #0
        bcc     @t1
        lda     #1
        lsr     t0
@t1:    sta     an_fast
        lda     t0
        bpl     @w              ; always
@s:     lda     d_adapt         ; expensive last view: nbl (sprites blitted, VIEW) > N - 1 -> C = 0
        cmp     nbl
        lda     d_steps
        sbc     #0
        sec
        sbc     #1
@w:     sta     an_n
        sta     P3
        pla
@r:     rts

; ---------------------------------------------------------------- 12 GEOMSET (DWG; loader)
        .segment LDRSEG
gmode:  jmp     e_mode          ; near targets: short branches in GEOMSET
gfmt:   jmp     e_format
w_geomset:
        lda     #0
        sta     geom_ok
        jsr     p0_zp0
        ldx     #mg_dwg-eqtab
        jsr     chkeq
        jcs     gfmt
        ldy     #3              ; mode, VW, VH
        lda     (ZP0),y
        cmp     #2
        jcs     gfmt
        cmp     #LIBMODE        ; build-time mode (double / hires lib)
        jne     gmode
        sta     d_mode
        iny
        lda     (ZP0),y
        jeq     gfmt
        cmp     #129            ; VW <= 128: 16 row groups of 8 bytes (rgm_l/rgm_h)
        jcs     gfmt
        sta     d_vw
        iny
        lda     (ZP0),y
        jeq     gfmt
        cmp     #MAXVH+1
        jcs     gfmt
        sta     d_vh
        ldy     #6              ; NC, stride, origin (words)
        ldx     #0
@w:     lda     (ZP0),y
        sta     d_nc,x
        iny
        inx
        cpx     #6
        bne     @w
        lda     d_nc+1          ; NC <= 640
        cmp     #>MAXNC
        bcc     @nc
        jne     gfmt
        lda     d_nc
        cmp     #<MAXNC+1
        jcs     gfmt
@nc:    lda     d_stride+1
        jne     gfmt
        lda     d_stride
        cmp     d_vw
        jcc     gfmt
        ldy     #12             ; T, S, poses
        lda     (ZP0),y
        jeq     gfmt
        sta     d_turn
        iny
        lda     (ZP0),y
        jeq     gfmt
        sta     d_steps
        iny
        lda     (ZP0),y
        sta     d_npose
        iny                     ; adaptive step frames: d_adapt = N - 1 ($FF: off)
        lda     (ZP0),y
        tax
        dex
        stx     d_adapt
        lda     d_steps         ; poses = T + 2 (S - 1)
        sec
        sbc     #1
        asl
        clc
        adc     d_turn
        cmp     d_npose
        jne     gfmt
        ldx     #0              ; YT, YB, pose directory: absolute addresses
        ldy     #16
@a:     clc
        lda     (ZP0),y
        adc     ZP0
        sta     d_yt,x
        iny
        lda     (ZP0),y
        adc     ZP0+1
        sta     d_yt+1,x
        iny
        inx
        inx
        cpx     #6
        bne     @a
        lda     P1+1            ; origin from P1 unless $FFFF
        and     P1
        cmp     #$FF
        beq     @og
        lda     P1
        sta     d_origin
        lda     P1+1
        sta     d_origin+1
@og:    lda     #0              ; frame buffer size VW * VH <= FB_MAX
        sta     acc
        sta     acc+1
        ldx     d_vh
@m:     clc
        lda     acc
        adc     d_vw
        sta     acc
        bcc     :+
        inc     acc+1
:       dex
        bne     @m
        lda     acc+1
        cmp     #>FB_MAX
        bcc     @sz
        jne     range
        lda     acc
        jne     range
@sz:    ldy     #26             ; W4: with openings VW * VH <= $1600 and NC <= 256 (buffers $9600-$9F0F)
        lda     (ZP0),y
        clc
        adc     ZP0
        sta     ZP1
        iny
        lda     (ZP0),y
        tax
        adc     ZP0+1
        sta     ZP1+1
        txa
        dey
        ora     (ZP0),y
        beq     @w4
        ldy     #1
        lda     (ZP1),y
        and     #1
        beq     @w4
        lda     d_nc+1
        beq     :+
        cmp     #1
        jne     range
        lda     d_nc
        jne     range
:       lda     acc+1
        cmp     #$16
        bcc     :+
        jne     range
        lda     acc
        jne     range
:       jsr     w4geo           ; opst, no clip columns
@w4:    lda     #<FB            ; row table (the frame buffer and OCEL are cleared by the first VIEW, wv_render: the
        sta     ZP1             ; loader itself lies there)
        lda     #>FB
        sta     ZP1+1
        ldx     #0
@r:     lda     ZP1
        sta     rowl,x
        lda     ZP1+1
        sta     rowh,x
        clc
        lda     ZP1
        adc     d_vw
        sta     ZP1
        bcc     :+
        inc     ZP1+1
:       inx
        cpx     d_vh
        bne     @r
        lda     ZP0
        sta     dwg
        lda     ZP0+1
        sta     dwg+1
        lda     #0
        sta     ext_ok
        sta     an_n
        ldx     #MAXVH          ; row group masks = 0 (invariant like the frame buffer)
:       sta     rgm_l-1,x
        sta     rgm_h-1,x
        dex
        bne     :-
        jsr     thgeo           ; thick vertical edges on / off (DWG byte 35)
        jsr     clgeo           ; W5: colour table, chi, blit sites (ZP0 = DWG)
        jsr     qsinit          ; W2 quarter-square tables ($F500-$F8FF)
        lda     #1
        sta     geom_ok
        jmp     ok

; ---------------------------------------------------------------- 9 SPRITESET (W3; loader)
; X = set 0 ... 7, P0 = SW v2 address (0 = delete). A = 6 set number, 5 without GEOMSET, 1 magic/version/mode.
w_spriteset:
        lda     argx
        cmp     #8
        jcs     range
        lda     P0
        ora     P0+1
        bne     :+
        ldx     argx            ; delete
        sta     swl,x
        sta     swh,x
        jmp     ok
:       lda     geom_ok
        jeq     e_state
        jsr     p0_zp0
        ldx     #mg_sw-eqtab
        jsr     chkeq
        jcs     e_format
        ldy     #3              ; mode = mode of the DWG
        lda     (ZP0),y
        cmp     #LIBMODE
        jne     e_format
        ldy     #14             ; W4: every image at most 127 bytes wide (line masks)
        lda     (ZP0),y
        clc
        adc     ZP0
        sta     ZP1
        iny
        lda     (ZP0),y
        adc     ZP0+1
        sta     ZP1+1
        ldy     #7
        lda     (ZP0),y         ; NI
        beq     @sw
        tax
        ldy     #0
:       lda     (ZP1),y
        jmi     e_format
        tya
        clc
        adc     #6
        tay
        bcc     :+
        inc     ZP1+1
:       dex
        bne     :--
@sw:    ldx     argx
        lda     P0
        sta     swl,x
        lda     P0+1
        sta     swh,x
.ifndef HIRES
        jsr     blsinit         ; double build: shift tables of the blit ($FC00, bank 0 $0500)
.endif
        jmp     ok

        .segment COLDSEG        ; SCREENSET, VIEW head, animpose (memory plan phase 2)
; ---------------------------------------------------------------- 15 SCREENSET
w_screenset:
        ldx     #7              ; P0, P1 pages, P2, P3 attribute areas (W5) -> pg0, pg1, ap0, ap1
:       lda     P0,x
        sta     pg0,x
        dex
        bpl     :-
        lda     argx
        and     #1
        sta     pg_show
        lda     #0
        sta     ext_ok
        lda     #1
        sta     scr_ok
        jmp     ok

; ---------------------------------------------------------------- 4 VIEW
; X = frame k (0: current position; 1 ... an_n: intermediate frame of the last MOVE), Y bit 0 = no page flip.
f_view: lda     geom_ok
        and     map_ok
        and     scr_ok
        jeq     e_state
        lda     snd_pend        ; first VIEW after a successful MOVE: step / turn sound (SNDSET)
        beq     :+
        jsr     snd_view
:
        lda     px
        sta     rb_x
        lda     py
        sta     rb_y
        lda     vdir
        sta     rb_v
        lda     #0
        sta     rb_pose
        sta     nbl             ; sprites blitted by this VIEW (MOVE: adaptive step frames)
        lda     argx
        beq     @go
        cmp     an_n
        beq     @an
        jcs     range
@an:    jsr     animpose
@go:    jsr     wv_render
.ifndef SIM
        jsr     wx_xfer         ; sim65 has no VDC
.endif
        jmp     ok

; rb_x/y/v/pose for frame k = argx of action an_act (spec 7, animPose in wire.js). Old position an_ox/an_oy/an_ov,
; new position px/py/vdir.
animpose:
        lda     an_ov           ; steps and turns right/around start from the old direction and cell
        sta     rb_v
        lda     an_act
        cmp     #4
        bcs     @turn
        tax
        lda     argx            ; k' = k + S - 1 - an_n (adaptive step: an_n = S - 2, k' = k + 1)
        clc
        adc     d_steps
        clc
        sbc     an_n
        sta     t0              ; f = k' (0 forward, 3 strafe right: base = old cell)
        cpx     #1
        beq     @rev
        cpx     #2
        beq     @rev
        lda     an_ox
        sta     rb_x
        lda     an_oy
        sta     rb_y
        jmp     @pose
@rev:   lda     d_steps         ; 1 back, 2 strafe left: base = new cell (rb_x/y), f = S - k'
        sec
        sbc     t0
        sta     t0
@pose:  lda     t0              ; forward f: pose T + f - 1; strafe f: T + S - 1 + f - 1
        clc
        adc     d_turn
        sec
        sbc     #1
        cpx     #2
        bcc     @st
        clc
        adc     d_steps
        sec
        sbc     #1
@st:    sta     rb_pose
        rts
@turn:  tax                     ; turns stay on the cell (rb_x/y = px/py = old cell)
        lda     an_fast         ; fast turn (keys waiting at MOVE): frame k shows turn pose 2k
        beq     @tk
        asl     argx
@tk:
        cpx     #5
        beq     @tr
        bcs     @ta
        lda     d_turn          ; 4 turn left: new direction (rb_v = vdir), T - k
        sec
        sbc     argx
        sta     rb_pose
        lda     vdir
        sta     rb_v
        rts
@tr:    lda     argx            ; 5 turn right: old direction, k
        sta     rb_pose
        rts
@ta:    lda     argx            ; 6 around: k < T: old direction, k; else direction + 1, k - T
        cmp     d_turn
        bcc     @tr
        sbc     d_turn
        sta     rb_pose
        lda     an_ov
        clc
        adc     #1
        and     #3
        sta     rb_v
        rts

        .include "render.s"
        .include "xfer.s"
.if (.not .defined(HIRES)) .and ((.not .defined(SIM)) .or .defined(SIM_AM))
        .include "amap.s"
.endif

        .segment LIBSEG
code_end:                       ; end of the resident CODE (INIT: P0; build check of the loader)

        .segment COLDSEG        ; resident: MAPINIT uses it
; ---------------------------------------------------------------- header checks (chkeq)
eqtab:
mg_dmp: .byte   0,'D', 1,'M', 2,1, $FF
mg_dwg: .byte   0,'D', 1,'W', 2,1, $FF
mg_sw:  .byte   0,'S', 1,'W', 2,2, $FF       ; SW v2 (lines: w mask bytes, w data bytes)
; ---------------------------------------------------------------- 21 RESFILL (loader; E2, docs/specs/E1-dbew-editor.md 5.1)
; Fills the BASIC arrays the program has dimensioned (template: one fixed DIM line with the sizes from the resource
; header) from the resource game.res at P0 (bank 1, outside the string heap; tools/js/core/dbewres.js): per header entry
; the array of that name is searched between ARYTAB and STREND (bank 1, BASIC 7 layout; Blitz! keeps the same), its
; type, number of dimensions and element counts must match; integer elements are copied, string elements become
; descriptors (length, address) of the texts in the resource (each text keeps 2 spare bytes behind it, U16). Works in
; interpreted BASIC 7 and in Blitz! (variant C of docs/analysis/array-loader-prototype.md: BASIC's own DIM, the loader
; only fills). A = 0 ok, X = number of arrays; A = 1 (E_FORMAT) magic / version, 12 (E_NOARR) an array is not
; dimensioned, 13 (E_SHAPE) another type or size; X = the entry (0 ...) then; Y = 0. Arrays before the failing entry
; are filled. The BASIC variables (bank 1 $0400-$1FFF) lie under the lib's 8 KB common RAM: the fill runs with 1 KB
; common RAM, I/O on (to set $D506) and interrupts off. Zero page ZP0 (data pointer), ZP1 (array pointer).
ARYTAB  = $31
STREND  = $33
        .segment LDRSEG
f_resfill:
        lda     P0
        sta     rs_rd+1
        lda     P0+1
        sta     rs_rd+2
        ldy     #0
        jsr     rs_rd
        cmp     #'D'
        bne     @fmt
        iny
        jsr     rs_rd
        cmp     #'R'
        bne     @fmt
        iny
        jsr     rs_rd
        cmp     #1
        bne     @fmt
        iny
        jsr     rs_rd
        sta     rs_n
        cmp     #51             ; header (4 + 5 n bytes) is read with Y
        bcc     :+
@fmt:   lda     #E_FORMAT
        jmp     ret0
:       sta     ZP0             ; data = P0 + 4 + 5 n
        asl
        asl
        adc     ZP0             ; C = 0 (n <= 50)
        adc     #4
        adc     P0
        sta     ZP0
        lda     P0+1
        adc     #0
        sta     ZP0+1
        php
        sei
        lda     #CR_LIBIO
        sta     MMUCR
        lda     MMU_RCR
        sta     rs_rcr
        and     #$F0
        ora     #$04            ; 1 KB common RAM at the bottom: bank 1 $0400-$1FFF visible
        sta     MMU_RCR
        lda     #0
        sta     rs_i
        lda     #4
        sta     rs_e
@next:  lda     rs_i
        cmp     rs_n
        bcc     :+
        lda     #E_OK
        jmp     @end
:       lda     ARYTAB          ; search the array by name
        sta     ZP1
        lda     ARYTAB+1
        sta     ZP1+1
@find:  lda     ZP1
        cmp     STREND
        lda     ZP1+1
        sbc     STREND+1
        bcs     @noarr
        ldy     rs_e
        jsr     rs_rd
        ldy     #0
        cmp     (ZP1),y
        bne     @skip
        ldy     rs_e
        iny
        jsr     rs_rd
        ldy     #1
        cmp     (ZP1),y
        beq     @found
@skip:  ldy     #2
        lda     (ZP1),y
        tax
        iny
        lda     (ZP1),y
        bne     :+
        cpx     #0
        beq     @noarr          ; size 0: broken area, stop
:       tay
        txa
        clc
        adc     ZP1
        sta     ZP1
        tya
        adc     ZP1+1
        sta     ZP1+1
        jmp     @find
@noarr: lda     #E_NOARR
        jmp     @end
@shape: lda     #E_SHAPE
        jmp     @end
@found: ldy     #0              ; float arrays (no type bit) never come from the resource
        lda     (ZP1),y
        bmi     :+
        iny
        lda     (ZP1),y
        bpl     @shape
:       ldy     rs_e            ; number of dimensions
        iny
        iny
        jsr     rs_rd
        sta     rs_nd
        ldy     #4
        cmp     (ZP1),y
        bne     @shape
        ldy     rs_e            ; counts, last dimension first: 2 dims: max2 + 1 at +5, max1 + 1 at +7; 1 dim: max1 + 1 at +5
        iny
        iny
        iny
        lda     rs_nd
        cmp     #2
        bne     :+
        iny
:       jsr     rs_rd
        ldy     #5
        jsr     rs_cnt
        bne     @shape
        lda     rs_nd
        cmp     #2
        bne     @elems
        ldy     rs_e
        iny
        iny
        iny
        jsr     rs_rd
        ldy     #7
        jsr     rs_cnt
        bne     @shape
@elems: ldy     #2              ; rs_end = ZP1 + size; ZP1 = first element (ZP1 + 5 + 2 dims)
        lda     (ZP1),y
        clc
        adc     ZP1
        sta     rs_end
        iny
        lda     (ZP1),y
        adc     ZP1+1
        sta     rs_end+1
        lda     rs_nd
        asl
        adc     #5
        adc     ZP1
        sta     ZP1
        bcc     :+
        inc     ZP1+1
:       ldy     #0
        lda     (ZP1),y         ; array name byte 0 is gone now: type from the resource entry
        ldy     rs_e
        jsr     rs_rd
        bmi     @int
@str:   jsr     rs_done         ; string elements: length, address = text in the resource
        bcs     @adv
        ldy     #0
        lda     (ZP0),y
        sta     (ZP1),y
        tax
        lda     ZP0
        clc
        adc     #1
        iny
        sta     (ZP1),y
        lda     ZP0+1
        adc     #0
        iny
        sta     (ZP1),y
        txa                     ; ZP0 += length + 3 (length byte, text, 2 spare bytes)
        sec
        adc     #2
        adc     ZP0
        sta     ZP0
        bcc     :+
        inc     ZP0+1
:       lda     #3
        jsr     rs_add1
        jmp     @str
@int:   jsr     rs_done         ; integer elements: 2 bytes each, as stored
        bcs     @adv
        ldy     #0
        lda     (ZP0),y
        sta     (ZP1),y
        iny
        lda     (ZP0),y
        sta     (ZP1),y
        lda     ZP0
        clc
        adc     #2
        sta     ZP0
        bcc     :+
        inc     ZP0+1
:       lda     #2
        jsr     rs_add1
        jmp     @int
@adv:   inc     rs_i
        lda     rs_e
        clc
        adc     #5
        sta     rs_e
        jmp     @next
@end:   ldx     rs_rcr
        stx     MMU_RCR
        ldx     #CR_LIB
        stx     MMUCR
        plp
        ldx     rs_i
        ldy     #0
        rts
; A = resource header byte Y (absolute address set from P0)
rs_rd:  lda     $FFFF,y
        rts
; Z = 1 if the count word (hi, lo) at (ZP1),y equals A + 1 (A = max index 0 ... 255)
rs_cnt: clc
        adc     #1
        tax
        lda     #0
        adc     #0
        cmp     (ZP1),y
        bne     :+
        iny
        txa
        cmp     (ZP1),y
:       rts
; C = 1 when ZP1 >= rs_end (all elements done)
rs_done:lda     ZP1
        cmp     rs_end
        lda     ZP1+1
        sbc     rs_end+1
        rts
rs_add1:clc
        adc     ZP1
        sta     ZP1
        bcc     :+
        inc     ZP1+1
:       rts
rs_n:   .byte   0
rs_i:   .byte   0
rs_e:   .byte   0
rs_nd:  .byte   0
rs_rcr: .byte   0
rs_end: .word   0

        .segment LDRSEG
ldr_end:
        .assert ldr_end <= FB+FB_MAX, error, "loader dbew.ini larger than the frame buffer area"
        .segment LIBSEG

; ---------------------------------------------------------------- tables without I/O ($D000-$DFFF)
        .segment "WTAB"
wl:     .res MAXNC              ; W buffer low / high
.if LIBMODE
clram:  .res 256-(MAXNC .mod 256) ; double: W5 colour RAM (wl stays page-aligned, idb too)
idb:    .res MAXNC              ; plane id per column (0 = none)
wh:     .res MAXNC
.else
wh:     .res MAXNC
idb:    .res MAXNC              ; plane id per column (0 = none)
.endif
rowl:   .res MAXVH              ; frame buffer row addresses
rowh:   .res MAXVH
tpl:    .res 256                ; tile tables (MAPINIT, mtiles)
tph:    .res 256
tsm:    .res 256
.if LIBMODE
lb8:    .res 256                ; transfer: first byte of the lowest / last byte of the highest set group (INIT, lbinit)
hb8:    .res 256
chi:    .res 256                ; W5: ramp index by W high byte (GEOMSET)
.endif

; ---------------------------------------------------------------- variables ($E000-$E7FF, INIT clears them)
        .segment "WBSS"
argx:   .res 1
argy:   .res 1
t0:     .res 1
t1:     .res 1
t2:     .res 1
t3:     .res 1
acc:    .res 2
val:    .res 2
ptrs:
map_cells = ptrs
map_cont = ptrs+2
map_tiles = ptrs+4
map_ev = ptrs+6
        .res 8
; map (order matters: MAPINIT copies header bytes 6-11 to map_ne; offtab indexes map_wh, map_nt, map_ne)
map_ok: .res 1
map_w:  .res 1
map_h:  .res 1
map_wh: .res 2
map_nt: .res 2
map_ne: .res 2
pos:    .res 2
vdir:   .res 1
map_out:.res 1
map_auto:.res 1
px:     .res 1
py:     .res 1
itemtab:.res 64
itemn:  .res 1
; geometry (GEOMSET; order: d_nc, d_stride, d_origin as in the header; d_yt, d_yb, d_pdir)
geom_ok:.res 1
dwg:    .res 2
d_mode: .res 1
d_vw:   .res 1
d_vh:   .res 1
d_nc:   .res 2
d_stride: .res 2
d_origin: .res 2
d_turn: .res 1
d_steps:.res 1
d_npose:.res 1
d_adapt:.res 1                  ; DWG byte 15 (adapt_sprites N) - 1: $FF = adaptive step frames off
d_yt:   .res 2
d_yb:   .res 2
d_pdir: .res 2
; pages (SCREENSET) and page extents (xfer.s; used with I/O on)
scr_ok: .res 1
pg0:    .res 2
pg1:    .res 2
ap0:    .res 2                  ; W5: attribute area of page 0 / 1 (R20/R21; SCREENSET P2/P3; order pg0 ... ap1 as P0 ... P3)
ap1:    .res 2
pg_show:.res 1                  ; page shown now (0/1); VIEW draws into the other one
ext_ok: .res 1                  ; bit 0: extents of page 0 valid, bit 1: page 1
ext_lo: .res 2*MAXVH            ; per page and row: nonzero range [lo, hi) (page 0: 0 ... 199, page 1: 200 ... 399)
ext_hi: .res 2*MAXVH
; animation (MOVE, VIEW)
an_act: .res 1
an_n:   .res 1
an_ox:  .res 1
an_oy:  .res 1
an_ov:  .res 1
an_fast:.res 1                  ; last turn MOVE saw keys waiting (NDX <> 0): half the frames, pose 2k
nbl:    .res 1                  ; sprites whose blit reached the line loop in the last VIEW (blit, mode_d.s / mode_h.s)
; render input
rb_x:   .res 1
rb_y:   .res 1
rb_v:   .res 1
rb_pose:.res 1
; W5 colours (GEOMSET): clt = colour table of the DWG (0 n, 1 layer-2 colour ($FF none), 2-3 attribute offset, 4 AH,
; 5-11 thresholds (W high bytes), 12-19 ramp), clwk = work area (behind the table), cl_on bit 7 = colour on
cl_on:  .res 1
clwk:   .res 2
clt:    .res CTAB+1             ; + ramp[8]: rcol2 stores the layer-2 colour at ramp[n] (colc = n)
        .include "wbss.s"       ; variables of render.s and xfer.s
bss_end:

; ---------------------------------------------------------------- 20 SNDSET, step / turn sound (2026-12-01)
; The sound of a move starts with the drawing of the new step: MOVE sets snd_pend (1 step, 2 turn) after a successful
; move, the next VIEW (whatever frame: the first intermediate one, or the final view when BASIC skips the frames) plays
; it once on the SID; blocked moves, further frames and VIEWs without a MOVE are silent. Short notes without sustain
; (SR = 0) that die away by themselves; a new sound restarts the voice (gate off / on). XFER (below $D000): the SID is
; reached with I/O on for a moment ($FF00 = $7E, interrupts off), like amap.s and vcopy.
; 20 SNDSET  X = 0 off (default), 1 on: sets the SID volume to 15 (filters off; BASIC VOL may change it afterwards);
;            Y = SID voice 1 ... 3 (0 = 3); P0 = sound table in bank 1 below $D000 (0 = built-in): 2 x 7 bytes, step then
;            turn: frequency lo / hi, pulse width lo / hi, control (waveform, gate bit 0 clear), attack / decay,
;            sustain / release. A = 0, 6 X > 1 or Y > 3.
SID     = $D400
        .segment XFERSEG
sndset: lda     argx
        cmp     #2
        jcs     range
        lda     argy
        cmp     #4
        jcs     range
        tax
        bne     :+
        ldx     #3
:       lda     snd_voff-1,x
        sta     snd_vo
        lda     P0
        ldy     P0+1
        bne     :+
        tax
        bne     :+
        lda     #<snd_tab
        ldy     #>snd_tab
:       sta     snd_tp
        sty     snd_tp+1
        lda     argx
        sta     snd_on
        beq     @ok
        php
        sei
        lda     #CR_LIBIO
        sta     MMUCR
        lda     #$0F            ; volume 15, filters off ($D418 is write only)
        sta     SID+$18
        lda     #CR_LIB
        sta     MMUCR
        plp
@ok:    jmp     ok
; VIEW: play the due sound (snd_pend 1 step, 2 turn) if SNDSET switched it on; clears snd_pend. Changes A, X, Y, ZP1.
snd_view:
        ldx     #0
        stx     snd_pend
        ldx     snd_on
        beq     @r
        cmp     #1
        beq     :+
        lda     #7              ; turn: second entry
        .byte   $2C
:       lda     #0
        tay
        lda     snd_tp
        sta     ZP1
        lda     snd_tp+1
        sta     ZP1+1
        ldx     snd_vo
        php
        sei
        lda     #CR_LIBIO
        sta     MMUCR
        lda     (ZP1),y         ; frequency, pulse width
        sta     SID+0,x
        iny
        lda     (ZP1),y
        sta     SID+1,x
        iny
        lda     (ZP1),y
        sta     SID+2,x
        iny
        lda     (ZP1),y
        sta     SID+3,x
        iny
        lda     (ZP1),y         ; control: gate off (restart), the envelope, gate on
        sta     SID+4,x
        iny
        lda     (ZP1),y
        sta     SID+5,x
        iny
        lda     (ZP1),y
        sta     SID+6,x
        dey
        dey
        lda     (ZP1),y
        ora     #1
        sta     SID+4,x
        lda     #CR_LIB
        sta     MMUCR
        plp
@r:     rts
snd_voff: .byte 0, 7, 14
; built-in sounds (no tone, noise): step = short dark noise thump (frequency $0800, attack 2 ms, decay 6 ms); turn =
; bright noise swish that swells and fades (frequency $6000, attack 16 ms, decay 6 ms, no hard onset)
snd_tab:.byte   $00, $08, 0, 0, $80, $00, $00
        .byte   $00, $60, 0, 0, $80, $20, $00
snd_on: .byte   0               ; SNDSET X
snd_vo: .byte   14              ; voice offset (voice 3)
snd_tp: .word   snd_tab
snd_pend: .byte 0               ; MOVE -> VIEW: 1 step, 2 turn
        .segment LIBSEG

; ---------------------------------------------------------------- build id (signature of all files of one build)
; End of every segment of the lib; BUILD_ID is their weighted sum (odd weights, 16 bit: code moved between two segments
; changes it, a plain sum would not; review 2). Defined last so that every segment is complete here.
        .segment XTRASEG
xtra_end:
        .segment LOWSEG
low_end:
        .segment XFERSEG
xfer_end:
        .segment XFERXSEG
xferx_end:
        .segment "WTAB"
wtab_end:
.if .defined(SIM) .or .defined(HIRES)
BUILD_ID = (code_end + 3 * xtra_end + 5 * low_end + 7 * xfer_end + 9 * xferx_end + 11 * ldr_end + 13 * bss_end + 15 * wtab_end) & $FFFF
.else
        .segment AMSEG
am_end:
BUILD_ID = (code_end + 3 * xtra_end + 5 * low_end + 7 * xfer_end + 9 * xferx_end + 11 * ldr_end + 13 * bss_end + 15 * wtab_end + 17 * am_end) & $FFFF
.endif
