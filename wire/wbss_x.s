; variables of xfer.s (segment WBSS)
x_r24:  .res 1                  ; R24 as found (bit 7 restored at the end)
.ifdef XCOUNT
        .export xc_acc
xc_acc: .res 2                  ; test build (-DXCOUNT): VDC data accesses of the last transfer (rows only, as encodeVdc acc)
.endif
