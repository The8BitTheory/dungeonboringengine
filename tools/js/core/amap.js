// Automap module of dbew (wire/amap.s, file dbew.am; 2026-11-30): normative model. The asm writes exactly these bytes.
//
// Double mode (320 x 200 logical): one map cell = one 8 x 8 logical glyph = 16 native pixels (2 VRAM bytes) x 8 lines,
// i.e. two attribute cells of the same colour. The window of W x H cells is centred on the player (cell column
// px - (W >> 1), row py - (H >> 1)); cells outside the map are glyph 0 (blank).
// Glyph of a cell: mode 1 ("seen only") and content bit 6 clear -> 0; else tile automap_char if <> 0, else 1 (wall)
// for flag AUTOMAP, 2 (floor) otherwise. Content bit 7 (marker) ORs glyph 11 over it (colour of glyph 11).
// The player cell shows glyph 12 + direction (N E S W) instead.
// Marking (AMDRAW with mark radius r > 0, mode 1): every map cell with |x - px| <= r and |y - py| <= r gets bit 6.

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
