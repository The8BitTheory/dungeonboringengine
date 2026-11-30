/* sim65 harness of the dbew lib (docs/specs/W1-wireframe.md 9): executes a scene file against the lib.

   Call: sim65 [-c] wsim.prg <scene> <result>

   Scene file (little endian): "DWS1", then records (type byte first):
     0                          end
     1 addr(2) len(2) data      copy into memory (not into the lib code $1300-$1BFF, the harness up to $2DFF or the lib code $9F40-$DFFF)
     2 f x y p0(2) .. p3(2)     lib call (A = f, X, Y; parameter block P0-P3) -> 'C' f a x y p0..p3
     3 addr(2) len(2)           read out -> 'D' addr len data
     4 addr(2) len(2)           clear memory
     5 x y v pose len(2) vh     rb_x/y/v/pose, wv_render -> 'F' + len bytes of the frame buffer + vh bytes rgm_l +
                                vh bytes rgm_h (row group masks); then frame buffer and masks are cleared
     6 x y v pose               as 5 without output and without clearing (cycle measurement)
     7 x y v pose               as 6 without wv_render (overhead of 6)
     8 addr(2)                  jsr addr (debugging of single routines)
   Exit code: 0 ok, 2 file error, 3 segment not allowed, 4 unknown record type. */
#include <stdio.h>
#include <string.h>

extern unsigned char wsim_f, wsim_a, wsim_x, wsim_y;
extern unsigned char rb_x, rb_y, rb_v, rb_pose, rgm_l[], rgm_h[];
void wsim_call(void);
void wsim_render(void);

#define PARM ((unsigned char *)0x0C00)
#define FB   ((unsigned char *)0x8000)

static FILE *in, *out;

static unsigned rd16(void)
{
    unsigned char b[2];
    if (fread(b, 1, 2, in) != 2) return 0xFFFF;
    return b[0] | (b[1] << 8);
}

int main(int argc, char **argv)
{
    unsigned char t, f, b[4];
    unsigned a, n;

    if (argc < 3) return 2;
    in = fopen(argv[1], "rb");
    out = fopen(argv[2], "wb");
    if (!in || !out) return 2;
    if (fread(b, 1, 4, in) != 4 || memcmp(b, "DWS1", 4)) return 2;
    fwrite("DWR1", 1, 4, out);
    while ((t = fgetc(in)) != 0) {
        switch (t) {
        case 1:
            a = rd16(); n = rd16();
            if (a == 0x00D0 && n == 1) {      /* Kernal NDX (keys waiting): MOVE fast turns */
                if (fread((void *)a, 1, 1, in) != 1) return 2;
                break;
            }
            if (a < 0x0200 || (a < 0x2E00 && a + n > 0x1300) || (a < 0xE000 && a + n > 0x9F40)
                || (unsigned long)a + n > 0x10000UL) return 3;
            if (fread((void *)a, 1, n, in) != n) return 2;
            break;
        case 2:
            wsim_f = fgetc(in); wsim_x = fgetc(in); wsim_y = fgetc(in);
            if (fread(PARM, 1, 8, in) != 8) return 2;
            f = wsim_f;
            wsim_call();
            fputc('C', out);
            fputc(f, out); fputc(wsim_a, out); fputc(wsim_x, out); fputc(wsim_y, out);
            fwrite(PARM, 1, 8, out);
            break;
        case 3:
            a = rd16(); n = rd16();
            fputc('D', out);
            fwrite(&a, 1, 2, out); fwrite(&n, 1, 2, out);
            fwrite((void *)a, 1, n, out);
            break;
        case 4:
            a = rd16(); n = rd16();
            memset((void *)a, 0, n);
            break;
        case 5:
        case 6:
        case 7:
            if (fread(b, 1, 4, in) != 4) return 2;
            rb_x = b[0]; rb_y = b[1]; rb_v = b[2]; rb_pose = b[3];
            if (t != 7) wsim_render();
            if (t == 5) {
                n = rd16();
                f = fgetc(in);
                fputc('F', out);
                fwrite(FB, 1, n, out);
                fwrite(rgm_l, 1, f, out);
                fwrite(rgm_h, 1, f, out);
                memset(FB, 0, n);
                memset(rgm_l, 0, f);
                memset(rgm_h, 0, f);
            }
            break;
        case 8:
            a = rd16();
            ((void (*)(void))a)();
            break;
        default:
            return 4;
        }
    }
    fclose(in);
    fclose(out);
    return 0;
}
