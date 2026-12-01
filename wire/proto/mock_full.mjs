#!/usr/bin/env node
// Usage: node wire/proto/mock_full.mjs OUTDIR [x,y,v]   (mock_a1.png, mock_a2.png, mock_b.png; 2026-11-30)
// Mockups of a full game screen for the DCEX jam 2026 limit (logical resolution < 100 000 pixels, <= 64 colours):
//   A1  320 x 200 logical (double mode everywhere, 64 000 px): view, party panel right, messages below, automap popup
//   A2  320 x 200 logical: view, automap + compass right top, compact party below it, messages below
//   B   640 x 152 hires (97 280 px, letterboxed): view (double pixels), party + messages right with 80-column text
// View from the model (demo-vector), tiles from assets/limited-dc-jam-2025 (1 bit per tile), font = VDC set 2.
// Output 640 x 400 (VDC bitmap with doubled lines), colours = VDC RGBI through the attribute cells (8 x 8).
import { readFileSync, writeFileSync } from 'node:fs';
const R = new URL('../../', import.meta.url).pathname;
const W = await import(R + 'tools/js/core/wire.js');
const M = await import(R + 'tools/js/core/map.js');
const { encodePng, decodePng } = await import(R + 'tools/js/core/io/png.js');
const { loadProject } = await import(R + 'tools/js/cli/dbew-project.js');
const PR = loadProject(R + 'demo-vector/game.toml');
const OUT = process.argv[2];
const ROM = readFileSync(process.env.HOME + '/.local/share/vice/C128/chargen-390059-01.bin');
const RGBI = [[0,0,0],[85,85,85],[0,0,170],[85,85,255],[0,170,0],[85,255,85],[0,170,170],[85,255,255],[170,0,0],[255,85,85],[170,0,170],[255,85,255],[170,85,0],[255,255,85],[170,170,170],[255,255,255]];
const WHITE = 15, LGREY = 14, DGREY = 1, RED = 9, BLUE = 3;
const cfg = PR.wire();
const d = W.parseDwg(W.bakeDwg(cfg).content);
const m = PR.map('main');
const tile = W.mapAccess(m);

// 12 x 12 asset tile -> 1-bit rows; method: 'otsu' (luminance threshold), 'sil' (alpha), 'nodark' (alpha minus dark outline)
function loadTile(name, method = 'otsu') {
  const p = decodePng(readFileSync(R + 'assets/limited-dc-jam-2025/tiles/individual/' + name + '.png'));
  const n = p.width * p.height, L = [], op = [];
  for (let i = 0; i < n; i++) { const o = i * 4; op.push(p.rgba[o + 3] >= 128); L.push(0.299 * p.rgba[o] + 0.587 * p.rgba[o + 1] + 0.114 * p.rgba[o + 2]); }
  let t = 0;
  if (method === 'otsu') {
    const v = L.filter((_, i) => op[i]); let best = -1;
    for (let c = 1; c < 256; c++) {
      const a = v.filter((x) => x < c), b = v.filter((x) => x >= c); if (!a.length || !b.length) continue;
      const ma = a.reduce((s, x) => s + x, 0) / a.length, mb = b.reduce((s, x) => s + x, 0) / b.length;
      const s = a.length * b.length * (ma - mb) ** 2; if (s > best) { best = s; t = c; }
    }
  } else if (method === 'nodark') t = 70;
  const bits = op.map((o, i) => o && L[i] >= t);
  return { w: p.width, h: p.height, bit: (x, y) => bits[y * p.width + x] };
}

// Screen: hires bitmap 640 x 200 + attributes 80 x 25. xs = hires pixels per logical pixel (A: 2, B: 1), oy = line offset.
function screen(xs, oy = 0) {
  const px = new Uint8Array(640 * 200), at = new Uint8Array(80 * 25).fill(LGREY);
  const S = { px, at, xs, oy };
  S.set = (x, y, v = 1) => { for (let k = 0; k < xs; k++) { const X = x * xs + k, Y = y + oy; if (X >= 0 && X < 640 && Y >= 0 && Y < 200) px[Y * 640 + X] = v; } };
  S.hline = (x0, x1, y) => { for (let x = x0; x <= x1; x++) S.set(x, y); };
  S.vline = (x, y0, y1) => { for (let y = y0; y <= y1; y++) S.set(x, y); };
  S.rect = (x0, y0, x1, y1) => { S.hline(x0, x1, y0); S.hline(x0, x1, y1); S.vline(x0, y0, y1); S.vline(x1, y0, y1); };
  S.box = (x0, y0, x1, y1) => { S.rect(x0, y0, x1, y1); S.rect(x0 + 2, y0 + 2, x1 - 2, y1 - 2); };   // double line frame
  S.clear = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) S.set(x, y, 0); };
  // colour of logical rectangle (whole attribute cells it touches)
  S.color = (x0, y0, x1, y1, c) => {
    for (let r = (y0 + oy) >> 3; r <= (y1 + oy) >> 3; r++) for (let col = (x0 * xs) >> 3; col <= (x1 * xs + xs - 1) >> 3; col++) at[r * 80 + col] = c;
  };
  // text: 8 x 8 glyphs of VDC set 2, each glyph pixel = one logical pixel (A: 16 hires wide, B: 8)
  S.text = (x, y, s, c = WHITE) => {
    for (let i = 0; i < s.length; i++) {
      const ch = s.toUpperCase().charCodeAt(i), sc = ch >= 65 && ch <= 90 ? ch : ch >= 32 && ch < 64 ? ch : 32;
      for (let k = 0; k < 8; k++) { const b = ROM[0x800 + sc * 8 + k]; for (let j = 0; j < 8; j++) S.set(x + i * 8 + j, y + k, (b >> (7 - j)) & 1); }
    }
    S.color(x, y, x + 8 * s.length - 1, y + 7, c);
  };
  // tile at logical (x, y), scale sc; in B (xs 1) tiles are drawn with doubled columns (wx = 2)
  S.tile = (t, x, y, sc = 1, c = null, wx = 1) => {
    for (let ty = 0; ty < t.h; ty++) for (let tx = 0; tx < t.w; tx++) if (t.bit(tx, ty))
      for (let a = 0; a < sc * wx; a++) for (let b = 0; b < sc; b++) S.set(x + tx * sc * wx + a, y + ty * sc + b);
    if (c !== null) S.color(x, y, x + t.w * sc * wx - 1, y + t.h * sc - 1, c);
  };
  // 3D view (double model: NC logical columns) at logical (x, y) of a double layout; in B at hires x*2 handled by caller
  S.view = (x, y, pos, hx) => {
    const r = W.render(d, tile, { ...pos, pose: 0 });
    for (let ly = 0; ly < d.vh; ly++) for (let lx = 0; lx < d.nc; lx++)
      if ((r.bitmap[ly * d.vw + (lx >> 2)] >> (6 - 2 * (lx & 3))) & 3) {
        if (xs === 2) S.set(x + lx, y + ly); else { S.set(hx + 2 * lx, y + ly); S.set(hx + 2 * lx + 1, y + ly); }
      }
    const c0 = xs === 2 ? (x * 2) >> 3 : hx >> 3, r0 = (y + oy) >> 3;
    for (let cr = 0; cr < d.color.ah; cr++) for (let c = 0; c < d.vw; c++) at[(r0 + cr) * 80 + c0 + c] = r.attr[cr * d.vw + c] & 15;
  };
  return S;
}
function png(S, file) {
  const rgb = new Uint8Array(640 * 400 * 3);
  for (let y = 0; y < 400; y++) for (let x = 0; x < 640; x++) {
    const Y = y >> 1, c = S.px[Y * 640 + x] ? RGBI[S.at[(Y >> 3) * 80 + (x >> 3)]] : [0, 0, 0];
    rgb.set(c, (y * 640 + x) * 3);
  }
  writeFileSync(file, encodePng({ width: 640, height: 400, rgb }));
}

// automap: cells of cs x cs logical pixels; walls filled, abyss hatched, player as arrow tile
function automap(S, x0, y0, cs, px, py, dir, hx = 1) {
  for (let my = 0; my < m.height; my++) for (let mx = 0; mx < m.width; mx++) {
    const t = tile(mx, my), X = x0 + mx * cs * hx, Y = y0 + my * cs;
    if (t.name === 'wall' || t.name === 'window') { for (let a = 0; a < cs * hx; a++) for (let b = 0; b < cs; b++) if (a < (cs - 1) * hx && b < cs - 1) S.set(X + a, Y + b); }
    else if (t.name === 'abyss') { for (let a = 0; a < cs * hx; a++) for (let b = 0; b < cs; b++) if (((a / hx | 0) + b) % 2 === 0 && a < (cs - 1) * hx && b < cs - 1) S.set(X + a, Y + b); }
  }
  const X = x0 + px * cs * hx, Y = y0 + py * cs, c = (cs - 1) >> 1;   // player: small arrow
  for (let k = 0; k < cs - 1; k++) for (let a = 0; a < hx; a++) {
    const [ax, ay] = dir === 'N' ? [c, k] : dir === 'S' ? [c, k] : dir === 'E' ? [k, c] : [k, c];
    S.set(X + ax * hx + a, Y + ay);
  }
  const tip = { N: [[c - 1, 1], [c + 1, 1]], S: [[c - 1, cs - 3], [c + 1, cs - 3]], E: [[cs - 3, c - 1], [cs - 3, c + 1]], W: [[1, c - 1], [1, c + 1]] }[dir];
  for (const [ax, ay] of tip) for (let a = 0; a < hx; a++) S.set(X + ax * hx + a, Y + ay);
}

const party = [['ALDRIC', 'portraits-0', 14, 15, 3, 6], ['MIRA', 'portraits-1', 9, 12, 8, 10], ['BRAM', 'portraits-4', 15, 15, 0, 0], ['SELA', 'portraits-9', 6, 11, 11, 12]];
const heart = loadTile('heart-0', 'sil');
const msgs = [['YOU WAKE UP IN A COLD HALL.', DGREY], ['A GOBLIN GROWLS IN THE YARD.', LGREY], ['THE DOOR IS LOCKED.', LGREY], ['MIRA FINDS A RUSTY KEY.', WHITE]];
const [PX, PY, PV] = (process.argv[3] || '10,8,3').split(',').map(Number);   // view position (default: ladder ahead)
const POS = { x: PX, y: PY, v: PV }, PD = 'NESW'[PV];
const bar = (S, x, y, w, v, max, c, hx = 1) => { const f = Math.round(w * v / max); S.rect(x, y, x + w * hx + 1, y + 4); for (let i = 0; i < f * hx; i++) S.vline(x + 1 + i, y + 1, y + 3); S.color(x, y, x + w * hx + 1, y + 4, c); };

// ---- A1: 320 x 200, party panel right (4 x 36 lines), messages below, automap as popup over the view
function layoutA(withPopup) {
  const S = screen(2);
  S.box(0, 0, 319, 199); S.color(0, 0, 319, 199, LGREY);
  S.box(5, 5, 154, 154); S.view(8, 8, POS);
  S.box(157, 5, 314, 154);
  party.forEach(([nm, pt, hp, hpm, mp, mpm], i) => {
    const y = 16 + i * 32;                       // rows on the 8-line attribute grid: name, HP, MP
    S.tile(loadTile(pt, 'nodark'), 164, y, 2, LGREY);
    S.text(196, y, nm, WHITE);
    bar(S, 196, y + 10, 56, hp, hpm, RED); S.text(260, y + 8, String(hp).padStart(2) + '/' + hpm, LGREY);
    if (mpm) { bar(S, 196, y + 18, 56, mp, mpm, BLUE); S.text(260, y + 16, String(mp).padStart(2) + '/' + mpm, DGREY); }
    if (i < 3) { S.hline(164, 307, y + 28); S.color(164, y + 28, 307, y + 28, DGREY); }
  });
  S.box(5, 156, 314, 195);
  msgs.forEach(([t, c], i) => S.text(12, 160 + i * 8, t, c));
  if (withPopup) {                               // automap popup: covers the view, 6 x 6 cells (map 20 x 16 -> 120 x 96)
    S.clear(8, 8, 151, 151); S.color(8, 8, 151, 151, LGREY); S.box(10, 10, 149, 149);
    S.text(16, 16, 'MAP  LEVEL 1', WHITE);
    automap(S, 20, 32, 6, PX, PY, PD); S.color(20, 32, 139, 127, LGREY);
    S.text(16, 136, 'M: CLOSE', DGREY);
  }
  return S;
}
// ---- A2: 320 x 200, automap (4 x 4 cells) + compass right top, compact party (4 x 18 lines) below, messages below
function layoutA2() {
  const S = screen(2);
  S.box(0, 0, 319, 199); S.color(0, 0, 319, 199, LGREY);
  S.box(5, 5, 154, 154); S.view(8, 8, POS);
  S.box(157, 5, 314, 76);
  automap(S, 164, 10, 4, PX, PY, PD); S.color(164, 8, 243, 73, LGREY);
  S.tile(loadTile('compass-' + PV, 'otsu'), 264, 8, 2, WHITE);
  S.text(252, 40, 'X ' + String(PX).padStart(2), LGREY); S.text(252, 48, 'Y ' + String(PY).padStart(2), LGREY); S.text(252, 56, 'LV 1', LGREY);
  S.box(157, 79, 314, 154);
  party.forEach(([nm, pt, hp, hpm], i) => {
    const y = 88 + i * 16;
    S.tile(loadTile(pt, 'nodark'), 164, y, 1, LGREY);
    S.text(180, y + 2, nm, WHITE);
    for (let h = 0; h < 4; h++) if (h < Math.ceil(4 * hp / hpm)) S.tile(heart, 244 + h * 16, y, 1);
    S.color(244, y, 307, y + 11, RED);
  });
  S.box(5, 157, 314, 194);
  msgs.forEach(([t, c], i) => S.text(10, 161 + i * 8, t, c));
  return S;
}
// ---- B: 640 x 152 hires (letterbox lines 20-171), view left in double pixels, text 80-column on the right
function layoutB() {
  const S = screen(1, 20);                     // lines 20-171: view at screen line 24 (attribute row 3)
  S.color(0, 0, 639, 151, LGREY);
  S.box(3, 0, 300, 151); S.view(0, 4, POS, 8);   // view frame = screen edge (152 lines = 144 + 2 x 4)
  S.box(304, 0, 636, 101);
  party.forEach(([nm, pt, hp, hpm, mp, mpm], i) => {
    const y = 4 + i * 24;
    S.tile(loadTile(pt, 'nodark'), 312, y + 2, 1, LGREY, 2);
    S.text(344, y, nm, WHITE);
    bar(S, 344, y + 10, 80, hp, hpm, RED); S.text(432, y + 8, String(hp).padStart(2) + '/' + hpm, LGREY);
    if (mpm) { bar(S, 488, y + 10, 60, mp, mpm, BLUE); S.text(560, y + 8, String(mp).padStart(2) + '/' + mpm, DGREY); }
  });
  S.box(304, 104, 636, 151);
  msgs.forEach(([t, c], i) => S.text(312, 116 + i * 8, t, c));
  return S;
}
png(layoutA(true), OUT + '/mock_a1.png');
png(layoutA(false), OUT + '/mock_a1_nomap.png');
png(layoutA2(), OUT + '/mock_a2.png');
png(layoutB(), OUT + '/mock_b.png');
console.log('ok');
