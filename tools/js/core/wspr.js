// Monochrome sprite sets for the wireframe view (SW v1, docs/specs/W1-wireframe.md "W3").
//
// sprites.toml:
//   [sprite] name, view (wireframe view.toml, relative to this file), png, key ("RRGGBB" transparent), height (world
//            height of an image box in cells), phases, angles (1 ... 4), angle_map (optional, as S2), scales (nominal
//            distances Z in cells, ascending), threshold (luminance 0 ... 255: >= white pixel, else opaque black),
//            load (bank 1, default $5000)
//   [[image]] box = [x, y, w, h], foot = [x, y] (relative to the box), phase, angle
// SW v2 (content offsets, words little endian; v1 until 2026-11-28 had (mask, data) pairs per byte):
//   0 "S" "W", 2 version 2, 3 mode (0 hires, 1 double), 4 NA, 5 NP, 6 NS, 7 NI, 8-11 angle_map, 12-13 offset index
//   table, 14-15 offset image directory, 16 ... NS words W thresholds (descending: scale s if W >= thr[s], first s),
//   index table NP * NA * NS bytes ((phase * NA + ai) * NS + s; $FE = nothing), image directory NI * 6 bytes
//   (w bytes, h lines, fx, fy foot pixel in the image, data offset), data: per line w mask bytes, then w data bytes
//   (the blit indexes mask, data and frame buffer with the same register); mask bit 1 = opaque, data bit 1 = white. Hires: bit 7 = leftmost pixel; double: 4 pixels per byte, both bits of a pair equal.
import { parseToml } from './io/toml.js';
import { decodeImage } from './io/image.js';
import * as W from './wire.js';

export class SprWError extends Error {
  constructor(msg) { super(msg); this.name = 'SprWError'; }
}

const DEFAULT_MAP = { 1: [0, 0, 0, 0], 2: [0, 0, 1, 0], 3: [0, 1, 2, 1], 4: [0, 1, 2, 3] };

/**
 * Build an SW set. text: sprites.toml (or its parsed table; [sprite] view may then be the view table itself); resolve(path) -> Uint8Array for files relative to the TOML.
 * Returns {bytes (PRG), content, info}.
 */
export function buildSw(text, resolve) {
  const d = typeof text === 'string' ? parseToml(text) : text;   // or the parsed table (dbew game project: tools/js/core/project.js)
  const sp = d.sprite || {};
  const need = (k) => { if (sp[k] === undefined) throw new SprWError(`[sprite] ${k} missing`); return sp[k]; };
  let cfg;
  if (sp.view !== null && typeof sp.view === 'object') cfg = W.parseWire(sp.view);   // view given as its table
  else {
    const viewBytes = resolve(need('view'));
    if (!viewBytes) throw new SprWError(`view ${sp.view} not found`);
    cfg = W.parseWire(new TextDecoder().decode(viewBytes));
  }
  const cam = W.camera(cfg);
  const png = resolve(need('png'));
  if (!png) throw new SprWError(`png ${sp.png} not found`);
  const img = decodeImage(png, sp.png);
  const rgb = img.rgba || img.rgb, ch = img.rgba ? 4 : 3;
  const key = parseInt(sp.key || '000000', 16);
  const thr = sp.threshold === undefined ? 96 : sp.threshold;
  const np = need('phases'), na = sp.angles || 1;
  const amap = sp.angle_map || DEFAULT_MAP[na];
  const scales = need('scales');
  const height = need('height');
  const ns = scales.length;
  if (!(ns >= 1 && ns <= 16)) throw new SprWError('scales: 1 ... 16 distances');
  const ppb = cfg.mode === W.MODE_HIRES ? 8 : 4;
  const images = [], index = new Uint8Array(np * na * ns).fill(0xFE);
  const pix = (x, y) => {
    const o = (y * img.width + x) * ch;
    if (ch === 4 && rgb[o + 3] < 128) return -1;
    if (((rgb[o] << 16) | (rgb[o + 1] << 8) | rgb[o + 2]) === key) return -1;
    return 0.299 * rgb[o] + 0.587 * rgb[o + 1] + 0.114 * rgb[o + 2] >= thr ? 1 : 0;
  };
  for (const im of d.image || []) {
    const [bx, by, bw, bh] = im.box, [fx, fy] = im.foot;
    for (let s = 0; s < ns; s++) {
      const rows = cam.fy * height / scales[s];
      const sy = rows / bh, sx = sy / cfg.aspect;
      const w = Math.max(1, Math.round(bw * sx)), h = Math.round(bh * sy);
      if (h < 2) continue;
      const wb = Math.ceil(w / ppb);
      if (wb > 127) throw new SprWError(`image ${bw} x ${bh}, scale ${s}: ${wb} bytes wide > 127 (W4 line masks)`);
      const data = new Uint8Array(wb * h * 2);
      for (let v = 0; v < h; v++) {
        for (let u = 0; u < w; u++) {
          const p = pix(bx + Math.min(bw - 1, Math.floor((u + 0.5) / sx)), by + Math.min(bh - 1, Math.floor((v + 0.5) / sy)));
          if (p < 0) continue;
          const q = v * wb * 2 + Math.floor(u / ppb);
          const bits = ppb === 8 ? 0x80 >> (u & 7) : 0xC0 >> (2 * (u & 3));
          data[q] |= bits;
          if (p) data[q + wb] |= bits;
        }
      }
      index[((im.phase * na) + (im.angle || 0)) * ns + s] = images.length;
      images.push({ w: wb, h, fx: Math.min(255, Math.round(fx * sx)), fy: Math.min(255, Math.round(fy * sy)), data });
    }
  }
  if (images.length > 253) throw new SprWError(`${images.length} images > 253`);
  const thrW = scales.map((z, s) => Math.min(65535, Math.round(cam.k / (s + 1 < ns ? Math.sqrt(z * scales[s + 1]) : z * 1.4))));
  const oIdx = 16 + 2 * ns, oDir = oIdx + index.length, oDat = oDir + 6 * images.length;
  const total = oDat + images.reduce((a, im) => a + im.data.length, 0);
  const c = new Uint8Array(total);
  c.set([0x53, 0x57, 2, cfg.mode, na, np, ns, images.length, ...amap, oIdx & 255, oIdx >> 8, oDir & 255, oDir >> 8]);
  thrW.forEach((t, s) => { c[16 + 2 * s] = t & 255; c[17 + 2 * s] = t >> 8; });
  c.set(index, oIdx);
  let o = oDat;
  images.forEach((im, n) => {
    c.set([im.w, im.h, im.fx, im.fy, o & 255, o >> 8], oDir + 6 * n);
    c.set(im.data, o);
    o += im.data.length;
  });
  const load = sp.load === undefined ? 0x5000 : sp.load;
  const bytes = new Uint8Array(total + 2);
  bytes[0] = load & 255; bytes[1] = load >> 8;
  bytes.set(c, 2);
  return { bytes, content: c, info: { name: sp.name || 'sprite', images: images.length, total, load, thr: thrW } };
}
