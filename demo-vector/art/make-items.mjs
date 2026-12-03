#!/usr/bin/env node
// Floor pictures of the vector demo's items (E3, docs/specs/E1-dbew-editor.md 6.1): writes art/items.png, four 32 x 32
// pictures side by side (key, potion, sword, gem): white shapes with a black outline on the key colour 5555FF
// (transparent; [sprites.*] key), monochrome by luminance as wspr.js converts them. Run: node demo-vector/art/make-items.mjs
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePng } from '../../tools/js/core/io/png.js';

const W = 128, H = 32, KEY = [0x55, 0x55, 0xFF];
const mask = new Uint8Array(W * H);                    // 1 white, 2 black detail
const put = (x, y, v = 1) => { if (x >= 0 && y >= 0 && x < W && y < H) mask[y * W + x] = v; };
const rect = (x0, y0, x1, y1, v = 1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, v); };
const disc = (cx, cy, r, v = 1) => { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r) put(cx + x, cy + y, v); };
// key (x 0-31): ring, shaft, two teeth
disc(16, 8, 6); disc(16, 8, 2, 0); rect(15, 13, 17, 29); rect(18, 22, 22, 23); rect(18, 26, 21, 27);
// potion (x 32-63): cork, neck, round body, a black band
rect(45, 3, 50, 5); rect(46, 6, 49, 12); disc(48, 21, 9); rect(40, 18, 56, 18, 2);
// sword (x 64-95): blade, crossguard, grip, pommel
rect(79, 2, 81, 21); put(80, 1); rect(73, 22, 87, 24); rect(79, 25, 81, 28); disc(80, 30, 1);
// gem (x 96-127): crown and pavilion with facet lines
for (let y = 10; y <= 15; y++) rect(106 - (y - 10), y, 118 + (y - 10), y);
for (let y = 16; y <= 29; y++) { const h = Math.round((29 - y) * 11 / 13); rect(112 - h, y, 112 + h, y); }
rect(102, 16, 122, 16, 2); for (let y = 17; y <= 28; y++) put(112, y, 2);
const rgb = new Uint8Array(W * H * 3);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const m = mask[y * W + x];
    let c = KEY;
    if (m === 1) c = [255, 255, 255];
    else if (m === 2) c = [0, 0, 0];
    else if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => mask[(y + dy) * W + x + dx] === 1 && x + dx >= 0 && x + dx < W && y + dy >= 0 && y + dy < H)) c = [0, 0, 0];
    rgb.set(c, (y * W + x) * 3);
  }
}
const out = join(dirname(fileURLToPath(import.meta.url)), 'items.png');
writeFileSync(out, encodePng({ width: W, height: H, rgb }));
console.log(out);
