; sim65 harness of dbew: calls the lib like the stub (A = F, X, Y) and the render core directly
        .export _wsim_call, _wsim_render, _wsim_f, _wsim_a, _wsim_x, _wsim_y
        .export _rb_x := rb_x, _rb_y := rb_y, _rb_v := rb_v, _rb_pose := rb_pose, _rgm_l := rgm_l, _rgm_h := rgm_h
        .import dbe_entry, wv_render, rb_x, rb_y, rb_v, rb_pose, rgm_l, rgm_h
        .bss
_wsim_f: .res 1
_wsim_a: .res 1
_wsim_x: .res 1
_wsim_y: .res 1
        .code
_wsim_call:
        lda     _wsim_f
        ldx     _wsim_x
        ldy     _wsim_y
        jsr     dbe_entry
        sta     _wsim_a
        stx     _wsim_x
        sty     _wsim_y
        rts
_wsim_render:
        jmp     wv_render
