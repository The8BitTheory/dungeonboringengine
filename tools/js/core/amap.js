// Automap module of dbew (wire/amap.s, file dbew.am; 2026-11-30): normative model. The asm writes exactly these bytes.
//
// Double mode (320 x 200 logical): one map cell = one 8 x 8 logical glyph = 16 native pixels (2 VRAM bytes) x 8 lines,
// i.e. two attribute cells of the same colour. The window of W x H cells is centred on the player (cell column
// px - (W >> 1), row py - (H >> 1)); cells outside the map are glyph 0 (blank).
// Glyph of a cell: mode 1 ("seen only") and content bit 6 clear -> 0; else tile automap_char if <> 0, else 1 (wall)
// for flag AUTOMAP, 2 (floor) otherwise. Content bit 7 (marker) ORs glyph 11 over it (colour of glyph 11).
// The player cell shows glyph 12 + direction (N E S W) instead.
// Marking (AMDRAW, mode 1): mark radius r = 1 ... 254: every map cell with |x - px| <= r and |y - py| <= r gets bit 6;
// r = 255 (AM_REVEAL): the cells the player sees (amapReveal: 5 columns, own row + 4 ahead, BLOCKSIGHT blocks).

export const AM_BLANK = 0, AM_WALL = 1, AM_FLOOR = 2, AM_MARK = 11, AM_PLAYER = 12;
// Built-in glyph table: 16 glyphs x 8 rows (bit 7 = left logical pixel), then 16 colours (VDC RGBI).
// 0 unknown, 1 wall, 2 floor, 3 abyss, 4 door, 5 window, 6 grating, 7 stairs down, 8 stairs up, 9 ladder down,
// 10 ladder up, 11 marker (ORed), 12-15 player N E S W.
export const AM_GLYPHS = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0xFE, 0xFE, 0xFE, 0xFE, 0xFE, 0xFE, 0xFE, 0],
  [0, 0, 0, 0x10, 0, 0, 0, 0],
  [0xAA, 0x54, 0xAA, 0x54, 0xAA, 0x54, 0xAA, 0],
  [0, 0x7C, 0x44, 0x44, 0x44, 0x7C, 0, 0],
  [0xFE, 0x82, 0x82, 0x82, 0x82, 0x82, 0xFE, 0],
  [0xAA, 0xAA, 0xAA, 0xAA, 0xAA, 0xAA, 0xAA, 0],
  [0, 0xFE, 0x7C, 0x38, 0x10, 0, 0, 0],
  [0, 0, 0x10, 0x38, 0x7C, 0xFE, 0, 0],
  [0x44, 0x7C, 0x44, 0x7C, 0x44, 0x7C, 0x44, 0],
  [0x44, 0x7C, 0x44, 0x7C, 0x44, 0x7C, 0x44, 0],
  [0x82, 0x44, 0x28, 0x10, 0x28, 0x44, 0x82, 0],
  [0x10, 0x38, 0x7C, 0xFE, 0x38, 0x38, 0x38, 0],
  [0x10, 0x18, 0xFC, 0xFE, 0xFC, 0x18, 0x10, 0],
  [0x38, 0x38, 0x38, 0xFE, 0x7C, 0x38, 0x10, 0],
  [0x10, 0x30, 0x7E, 0xFE, 0x7E, 0x30, 0x10, 0],
];
export const AM_COLORS = [0, 14, 1, 1, 15, 14, 14, 15, 15, 15, 15, 15, 15, 15, 15, 15];

/** Glyph table bytes (16 x 8 rows + 16 colours = 144 bytes), the format of AMINIT P0. */
export function amapTable(glyphs = AM_GLYPHS, colors = AM_COLORS) {
  return Uint8Array.from([...glyphs.flat(), ...colors]);
}

/** Double a glyph row: bit 7 - i -> bits 15 - 2i and 14 - 2i; returns [left byte, right byte]. */
export function dbl(b) {
  let w = 0;
  for (let i = 0; i < 8; i++) if (b & (0x80 >> i)) w |= 0xC000 >> (2 * i);
  return [w >> 8, w & 255];
}

/** AMDRAW marking: sets bit 6 of the content of every map cell within the Chebyshev radius r (content changed in place). */
export function amapMark(m, px, py, r) {
  for (let y = py - r; y <= py + r; y++) for (let x = px - r; x <= px + r; x++) {
    if (x >= 0 && y >= 0 && x < m.width && y < m.height) m.content[y * m.width + x] |= 0x40;
  }
}

/** View-based reveal (AMINIT Y = 255, 2026-12-01): frustum of rows f = 0 (the player's row) ... 4 ahead and columns
 *  s = -2 ... +2 (left to right). AM_RAYS: per target cell (f, s) the cells the segment from the centre of the player's cell
 *  to the target's centre crosses (singles: each must let the view through) and the corner pairs it passes exactly
 *  between (blocked only if both block); exact grid traversal, generated once and frozen here (the asm has the same table). */
export const AM_VDEPTH = 4, AM_VHALF = 2, AM_REVEAL = 255;
export const AM_RAYS = [
  // [f, s, singles [[f, s] ...], corner pairs [[[f, s], [f, s]] ...]]
  [0, -1, [], []], [0, 1, [], []], [0, -2, [[0, -1]], []], [0, 2, [[0, 1]], []],
  [1, 0, [], []], [1, -1, [], [[[1, 0], [0, -1]]]], [1, 1, [], [[[1, 0], [0, 1]]]],
  [1, -2, [[0, -1], [1, -1]], []], [1, 2, [[0, 1], [1, 1]], []],
  [2, 0, [[1, 0]], []], [2, -1, [[1, 0], [1, -1]], []], [2, 1, [[1, 0], [1, 1]], []],
  [2, -2, [[1, -1]], [[[1, 0], [0, -1]], [[2, -1], [1, -2]]]], [2, 2, [[1, 1]], [[[1, 0], [0, 1]], [[2, 1], [1, 2]]]],
  [3, 0, [[1, 0], [2, 0]], []], [3, -1, [[1, 0], [2, -1]], [[[2, 0], [1, -1]]]], [3, 1, [[1, 0], [2, 1]], [[[2, 0], [1, 1]]]],
  [3, -2, [[1, 0], [1, -1], [2, -1], [2, -2]], []], [3, 2, [[1, 0], [1, 1], [2, 1], [2, 2]], []],
  [4, 0, [[1, 0], [2, 0], [3, 0]], []], [4, -1, [[1, 0], [2, 0], [2, -1], [3, -1]], []], [4, 1, [[1, 0], [2, 0], [2, 1], [3, 1]], []],
  [4, -2, [[1, 0], [1, -1], [2, -1], [3, -1], [3, -2]], []], [4, 2, [[1, 0], [1, 1], [2, 1], [3, 1], [3, 2]], []],
];
const FWD = [[0, -1], [1, 0], [0, 1], [-1, 0]];      // N E S W: step forward

/**
 * Marks (content bit 6) the cells the player at (px, py) looking in dir sees, and returns the 5 x 5 grid (rows f, columns
 * s + 2; 1 = seen) for tests. Transparent = inside the map and no BLOCKSIGHT (tile flag 2): walls block; windows, gratings,
 * open doors and the abyss do not. A cell is seen if its ray (AM_RAYS) is clear: every single transparent and no corner
 * pair with both cells opaque. An opaque cell (wall) is also seen if it shares a side with a seen transparent cell of the
 * frustum (its face is in view); nothing behind it is. Cells outside the map are never seen and block.
 */
export function amapReveal(m, px, py, dir) {
  const [fx, fy] = FWD[dir & 3], rx = -fy, ry = fx;   // right = forward turned clockwise
  const at = (f, s) => [px + f * fx + s * rx, py + f * fy + s * ry];
  const inMap = (x, y) => x >= 0 && y >= 0 && x < m.width && y < m.height;
  const tr = (f, s) => { const [x, y] = at(f, s); return inMap(x, y) && !(m.tiles[m.cells[y * m.width + x]].flags & 2); };
  const vis = Array.from({ length: AM_VDEPTH + 1 }, () => new Array(2 * AM_VHALF + 1).fill(0));
  vis[0][AM_VHALF] = 1;
  for (const [f, s, single, pairs] of AM_RAYS) {
    const [x, y] = at(f, s);
    if (!inMap(x, y)) continue;
    if (single.every(([a, b]) => tr(a, b)) && pairs.every(([[a, b], [c, d]]) => tr(a, b) || tr(c, d))) vis[f][s + AM_VHALF] = 1;
  }
  for (const [f, s] of AM_RAYS) {                     // walls next to a seen transparent cell
    const [x, y] = at(f, s);
    if (!inMap(x, y) || tr(f, s) || vis[f][s + AM_VHALF]) continue;
    if ([[f - 1, s], [f + 1, s], [f, s - 1], [f, s + 1]].some(([a, b]) => a >= 0 && a <= AM_VDEPTH && Math.abs(b) <= AM_VHALF
      && vis[a][b + AM_VHALF] === 1 && tr(a, b))) vis[f][s + AM_VHALF] = 2;
  }
  for (let f = 0; f <= AM_VDEPTH; f++) for (let s = -AM_VHALF; s <= AM_VHALF; s++) {
    const [x, y] = at(f, s);
    if (vis[f][s + AM_VHALF]) { vis[f][s + AM_VHALF] = 1; m.content[y * m.width + x] |= 0x40; }
  }
  return vis;
}

/** Glyph index and marker of a cell (see the header). */
export function amapCell(m, x, y, mode) {
  if (x < 0 || y < 0 || x >= m.width || y >= m.height) return { g: AM_BLANK, mk: false };
  const c = m.content[y * m.width + x];
  if (mode === 1 && !(c & 0x40)) return { g: AM_BLANK, mk: false };
  const t = m.tiles[m.cells[y * m.width + x]];
  const g = t.automapChar ? t.automapChar & 15 : (t.flags & 16 ? AM_WALL : AM_FLOOR);
  return { g, mk: !!(c & 0x80) };
}

/**
 * AMDRAW: W x H cells around (px, py), direction dir (0 N ... 3 W), mode 0 (all) / 1 (seen only).
 * Returns bitmap rows (8 H rows of 2 W bytes) and attribute rows (H rows of 2 W bytes); table = amapTable() bytes.
 */
export function amapDraw(m, px, py, dir, W, H, mode, table = amapTable()) {
  const bm = new Uint8Array(16 * W * H), at = new Uint8Array(2 * W * H);
  const x0 = px - (W >> 1), y0 = py - (H >> 1);
  for (let cy = 0; cy < H; cy++) for (let cx = 0; cx < W; cx++) {
    const x = x0 + cx, y = y0 + cy;
    let { g, mk } = amapCell(m, x, y, mode);
    if (x === px && y === py) { g = AM_PLAYER + (dir & 3); mk = false; }
    const col = table[128 + (mk ? AM_MARK : g)];
    for (let r = 0; r < 8; r++) {
      const b = table[8 * g + r] | (mk ? table[8 * AM_MARK + r] : 0);
      const [l, rr] = dbl(b);
      bm[(cy * 8 + r) * 2 * W + 2 * cx] = l;
      bm[(cy * 8 + r) * 2 * W + 2 * cx + 1] = rr;
    }
    at[cy * 2 * W + 2 * cx] = col;
    at[cy * 2 * W + 2 * cx + 1] = col;
  }
  return { bm, at };
}
