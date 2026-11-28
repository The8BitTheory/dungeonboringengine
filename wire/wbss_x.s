; variables of xfer.s (segment WBSS)
x_r24:  .res 1                  ; R24 as found (bit 7 restored at the end)
.ifdef XCOUNT
        .export xc_acc
xc_acc: .res 2                  ; test build (-DXCOUNT): VDC data accesses of the last transfer (rows only, as encodeVdc acc)
.endif
mk_l:   .res 1                  ; group mask of the row being transferred (copy of rgm_l/rgm_h before they are cleared)
mk_h:   .res 1
x_vm1:  .res 1                  ; VW - 1
