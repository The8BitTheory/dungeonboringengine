// One VDC page as the vector demo game shows it (docs/specs/E1-dbew-editor.md 7; editor phase E1). No DOM.
// 640 x 200 hires bitmap (80 bytes per line) and 80 x 25 attribute cells, as wire/test/vice_demo.js models the page of
// the first view (prompt 0): attributes white (demo.bas line 100: VMF 32768,15,4096), the double frame around the view
// (demo.bas line 120: VDR 2 / 4 native pixels outside the viewport), the bitmap rows of render() at the viewport origin
// (the VRAM byte is the frame buffer byte), the W5 attribute rows at the colour table's offset. The automap popup
// (demo.bas 6800) is amapDraw() over the view (width / 2 x height / 8 cells, at the viewport origin).
import * as W from './wire.js';
import { amapDraw } from './amap.js';
import { crc32 } from './io/inflate.js';

export const PW = 640, PH = 200, STRIDE = 80, AROWS = 25;
/** VDC RGBI colours (index 0 ... 15) as [r, g, b]. */
export const RGBI = [[0, 0, 0], [85, 85, 85], [0, 0, 170], [85, 85, 255], [0, 170, 0], [85, 255, 85], [0, 170, 170], [85, 255, 255],
  [170, 0, 0], [255, 85, 85], [170, 0, 170], [255, 85, 255], [170, 85, 0], [255, 255, 85], [170, 170, 170], [255, 255, 255]];

/** Viewport rectangle in native pixels: {x, y, w, h} (d: parsed DWG). */
export function viewRect(d) {
  return { x: (d.origin % d.stride) * 8, y: Math.floor(d.origin / d.stride), w: d.vw * 8, h: d.vh };
}

/** Outline rectangle (one pixel wide) into a bitmap (stride 80). */
function rect(bm, x, y, w, h) {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      if (xx < 0 || yy < 0 || xx >= PW || yy >= PH) continue;
      if (yy === y || yy === y + h - 1 || xx === x || xx === x + w - 1) bm[yy * STRIDE + (xx >> 3)] |= 0x80 >> (xx & 7);
    }
  }
}

/** Empty page with the frame: {bm (16000 bytes), at (2000 bytes)}. */
export function blankPage(d, frame = true) {
  const bm = new Uint8Array(PW / 8 * PH), at = new Uint8Array(STRIDE * AROWS).fill(15);
  if (frame) {
    const r = viewRect(d);
    rect(bm, r.x - 2, r.y - 2, r.w + 4, r.h + 4);
    rect(bm, r.x - 4, r.y - 4, r.w + 8, r.h + 8);
  }
  return { bm, at };
}

/** Page of one final view: render() result r ({bitmap, attr}) placed into a blank page. */
export function page(d, r, frame = true) {
  const pg = blankPage(d, frame);
  for (let y = 0; y < d.vh; y++) pg.bm.set(r.bitmap.subarray(y * d.vw, (y + 1) * d.vw), d.origin + y * d.stride);
  if (r.attr && d.color) for (let y = 0; y < d.color.ah; y++) pg.at.set(r.attr.subarray(y * d.vw, (y + 1) * d.vw), d.color.aoff + y * d.stride);
  return pg;
}

/** The automap popup over the view (in place): m = map.js Map whose content holds the seen bits; mode 0 all, 1 seen only. */
export function automap(d, pg, m, px, py, dir, mode = 1) {
  const cw = d.vw >> 1, ch = d.vh >> 3;
  const { bm, at } = amapDraw(m, px, py, dir, cw, ch, mode);
  for (let r = 0; r < ch * 8; r++) pg.bm.set(bm.subarray(r * 2 * cw, (r + 1) * 2 * cw), d.origin + r * d.stride);
  const aoff = W.attrOffset(d.origin, d.stride);
  for (let r = 0; r < ch; r++) pg.at.set(at.subarray(r * 2 * cw, (r + 1) * 2 * cw), aoff + r * d.stride);
  return pg;
}

/** CRC-32 of the page (bitmap, then attributes) as 8 hex digits: the check value of the editor smoke test. */
export function checksum(pg) {
  const all = new Uint8Array(pg.bm.length + pg.at.length);
  all.set(pg.bm); all.set(pg.at, pg.bm.length);
  return (crc32(all) >>> 0).toString(16).padStart(8, '0');
}

/** RGB pixels of the page region (x, y, w, h in native pixels; lines doubled: VDC 640 x 200 shown at 1:2): Uint8ClampedArray RGBA. */
export function rgba(pg, x = 0, y = 0, w = PW, h = PH) {
  const out = new Uint8ClampedArray(w * h * 2 * 4);
  for (let yy = 0; yy < h; yy++) {
    const Y = y + yy;
    for (let xx = 0; xx < w; xx++) {
      const X = x + xx;
      const on = X >= 0 && Y >= 0 && X < PW && Y < PH && (pg.bm[Y * STRIDE + (X >> 3)] & (0x80 >> (X & 7)));
      const c = on ? RGBI[pg.at[(Y >> 3) * STRIDE + (X >> 3)] & 15] : RGBI[0];
      for (let k = 0; k < 2; k++) {
        const o = (((2 * yy + k) * w) + xx) * 4;
        out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; out[o + 3] = 255;
      }
    }
  }
  return out;
}
