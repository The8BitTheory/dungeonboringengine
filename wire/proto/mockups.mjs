#!/usr/bin/env node
// Usage: node wire/proto/mockups.mjs OUTDIR   (mock_popup.png, mock_journal.png; 2026-11-30, user chose the popup)
// Mockups of the level-change question: popup over the view vs. journal area right of it (640 x 200 VDC bitmap,
// shown with doubled lines). View from the model (demo-vector), frame and position line as demo.bas, font = VDC set 2.
import { readFileSync, writeFileSync } from 'node:fs';
const R = new URL('../../', import.meta.url).pathname;   // repository root
const W = await import(R + 'tools/js/core/wire.js');
const M = await import(R + 'tools/js/core/map.js');
const { encodePng } = await import(R + 'tools/js/core/io/png.js');
const OUT = process.argv[2];
const ROM = readFileSync(process.env.HOME + '/.local/share/vice/C128/chargen-390059-01.bin');
const RGBI = [[0,0,0],[85,85,85],[0,0,170],[85,85,255],[0,170,0],[85,255,85],[0,170,170],[85,255,255],[170,0,0],[255,85,85],[170,0,170],[255,85,255],[170,85,0],[255,255,85],[170,170,170],[255,255,255]];
const cfg = W.parseWire(readFileSync(R + 'demo-vector/view.toml', 'utf8'));
const d = W.parseDwg(W.bakeDwg(cfg).content);
const m = M.loadsToml(readFileSync(R + 'demo-vector/map.toml', 'utf8'), 'map');
const tile = W.mapAccess(m);

function screen(x, y, v) {
  const px = new Uint8Array(640 * 200), at = new Uint8Array(80 * 25).fill(15);
  const set = (X, Y) => { if (X >= 0 && X < 640 && Y >= 0 && Y < 200) px[Y * 640 + X] = 1; };
  const rect = (x0, y0, w, h) => { for (let i = 0; i <= w; i++) { set(x0 + i, y0); set(x0 + i, y0 + h); } for (let j = 0; j <= h; j++) { set(x0, y0 + j); set(x0 + w, y0 + j); } };
  rect(14, 14, 292, 148); rect(12, 12, 296, 152);
  const r = W.render(d, tile, { x, y, v, pose: 0 });
  for (let ly = 0; ly < d.vh; ly++) for (let lx = 0; lx < d.nc; lx++) {
    if ((r.bitmap[ly * d.vw + (lx >> 2)] >> (6 - 2 * (lx & 3))) & 3) { set(16 + 2 * lx, 16 + ly); set(17 + 2 * lx, 16 + ly); }
  }
  for (let cr = 0; cr < d.color.ah; cr++) for (let c = 0; c < d.vw; c++) at[(2 + cr) * 80 + 2 + c] = r.attr[cr * d.vw + c] & 15;
  return { px, at, set, rect };
}
function text(S, col, row, s, color = 15, yoff = 0) {          // VMP: 8 x 8 glyphs, byte column col, pixel row
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    const sc = c >= 65 && c <= 90 ? c : c >= 32 && c < 64 ? c : 32;    // set 2: screen codes 32-63, 65-90 (capitals)
    for (let k = 0; k < 8; k++) {
      const b = ROM[0x800 + sc * 8 + k];
      for (let j = 0; j < 8; j++) S.px[(row + k) * 640 + (col + i) * 8 + j] = (b >> (7 - j)) & 1;
    }
    S.at[(row >> 3) * 80 + col + i] = color;
  }
}
function fill(S, col0, row0, cols, rows, val) { for (let y = row0; y < row0 + rows; y++) for (let x = col0 * 8; x < (col0 + cols) * 8; x++) S.px[y * 640 + x] = val; }
function png(S, file) {
  const rgb = new Uint8Array(640 * 400 * 3);
  for (let y = 0; y < 400; y++) for (let x = 0; x < 640; x++) {
    const Y = y >> 1, c = S.px[Y * 640 + x] ? RGBI[S.at[(Y >> 3) * 80 + (x >> 3)]] : [0, 0, 0];
    rgb.set(c, (y * 640 + x) * 3);
  }
  writeFileSync(file, encodePng({ width: 640, height: 400, rgb }));
}
const pos = (S, x, y, dir) => { text(S, 2, 176, 'X'); text(S, 4, 176, String(x).padStart(2)); text(S, 8, 176, 'Y'); text(S, 10, 176, String(y).padStart(2)); text(S, 14, 176, dir); };

// A: popup over the lower part of the view (cell-aligned: 8 x 8; the covered area saved / restored by VDC block copies)
{
  const S = screen(1, 3, 3);
  pos(S, 1, 3, 'W');
  const c0 = 6, r0 = 112, cols = 28, rows = 32;            // byte columns 6-33, lines 112-143 (4 cell rows)
  fill(S, c0, r0, cols, rows, 0);
  for (let x = c0 * 8 + 2; x < (c0 + cols) * 8 - 2; x++) { S.px[(r0 + 2) * 640 + x] = 1; S.px[(r0 + rows - 3) * 640 + x] = 1; }
  for (let y = r0 + 2; y < r0 + rows - 2; y++) { S.px[y * 640 + c0 * 8 + 2] = 1; S.px[y * 640 + (c0 + cols) * 8 - 3] = 1; }
  for (let cr = r0 >> 3; cr < (r0 + rows) >> 3; cr++) for (let c = c0; c < c0 + cols; c++) S.at[cr * 80 + c] = 15;
  text(S, c0 + 2, r0 + 8, 'A STAIRCASE LEADS DOWN.');
  text(S, c0 + 2, r0 + 16, 'GO DOWN?  (Y/N)', 13);
  png(S, OUT + '/mock_popup.png');
}
// B: journal right of the view (byte columns 40-77, lines 16-159, frame like the view), newest line at the bottom
{
  const S = screen(1, 3, 3);
  pos(S, 1, 3, 'W');
  S.rect(334, 14, 292, 148); S.rect(332, 12, 296, 152);
  const lines = [['YOU WAKE UP IN A HALL.', 1], ['', 1], ['A GOBLIN GROWLS IN THE YARD.', 1], ['', 1],
    ['THE CORRIDOR ENDS AT A', 14], ['STAIRCASE GOING DOWN.', 14], ['', 14], ['A STAIRCASE LEADS DOWN.', 15], ['GO DOWN?  (Y/N)', 13]];
  const top = 160 - 8 - 8 * lines.length;
  lines.forEach(([t, c], i) => text(S, 42, top + 8 * i, t, c));
  png(S, OUT + '/mock_journal.png');
}
console.log('ok');
