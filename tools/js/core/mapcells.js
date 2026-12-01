// Cell view of a map of a dbew game project (docs/specs/E1-dbew-editor.md 4; editor phase E1). No DOM, no fs.
//
// A [maps.ID] record keeps its grid as text plus a legend (one character per cell; the character's legend entry gives
// the tile and the item; E0 / E1 legend entries could also carry raw events), the [[maps.ID.events]] list (events by
// `at`; since E2 typed events with a kind, tools/js/core/dbewres.js) and [[maps.ID.marks]] (automap bits).
// The editor works on cell values instead:
//   cell = {tile: tile name, item: 0 ... 63, events: [event record without `at`] (legend events first (E0 / E1 only),
//           then the [[events]] of the cell in file order), mark: automap marker (content bit 7), seen: seen bit (bit 6)}
// decode(rec) gives the cells; encode(rec, w, h, cells) writes them back with as little change to the text as possible:
// a cell keeps its character when that still fits, else an existing legend character whose entry matches (tile, item
// and a prefix of the cell's events) is taken, else a new character (map.js LEGEND_POOL); the events not carried by the
// character go to [[events]] (entries of unchanged cells stay where they are); characters that are no longer used after
// the change are removed from the legend (unused entries written by hand stay).
import { LEGEND_POOL } from './map.js';

const isTable = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : isTable(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v));
/** Event record without its cell (`at`); raw E0 / E1 events keep {type, param}. */
const ev = (e) => {
  if (e.kind === undefined && e.type !== undefined) return e.param === undefined ? { type: e.type } : { type: e.type, param: e.param };
  const { at, ...r } = e;
  return clone(r);
};
const evKey = (e) => (e.kind === undefined && e.type !== undefined ? JSON.stringify([e.type, e.param === undefined ? 0 : e.param]) : canon(ev(e)));
const sameEvents = (a, b) => a.length === b.length && a.every((e, i) => evKey(e) === evKey(b[i]));

/** Legend entry -> {tile, item, events}. */
export function entryOf(v) {
  if (typeof v === 'string') return { tile: v, item: 0, events: [] };
  if (!isTable(v)) return { tile: undefined, item: 0, events: [] };
  return { tile: v.tile, item: v.item || 0, events: (v.events || []).map(ev) };
}

/** Grid rows (arrays of characters) of the tiles text. */
export function rowsOf(text) {
  const rows = String(text || '').split('\n');
  if (rows.length && rows[0] === '') rows.shift();
  if (rows.length && rows[rows.length - 1] === '') rows.pop();
  return rows.map((r) => Array.from(r));
}

/** Map record -> {w, h, chars: [[ch]] (rows), cells: [cell] (row by row)}. Unknown characters give tile undefined. */
export function decode(rec) {
  const chars = rowsOf(rec.tiles);
  const h = chars.length, w = h ? chars[0].length : 0;
  const legend = isTable(rec.legend) ? rec.legend : {};
  const cells = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const e = entryOf(legend[chars[y][x]]);
      cells.push({ tile: e.tile, item: e.item, events: e.events.map((q) => ({ ...q })), mark: false, seen: false });
    }
  }
  const inMap = (at) => Array.isArray(at) && at[0] >= 0 && at[1] >= 0 && at[0] < w && at[1] < h;
  for (const e of Array.isArray(rec.events) ? rec.events : []) if (inMap(e.at)) cells[e.at[1] * w + e.at[0]].events.push(ev(e));
  for (const mk of Array.isArray(rec.marks) ? rec.marks : []) {
    if (!inMap(mk.at)) continue;
    const c = cells[mk.at[1] * w + mk.at[0]];
    if (mk.mark !== false) c.mark = true;
    if (mk.seen === true) c.seen = true;
  }
  return { w, h, chars, cells };
}

/** The cell values equal (tile, item, events, marks)? */
export function sameCell(a, b) {
  return a.tile === b.tile && (a.item || 0) === (b.item || 0) && sameEvents(a.events || [], b.events || [])
    && !!a.mark === !!b.mark && !!a.seen === !!b.seen;
}

const markEntry = (x, y, c) => {
  if (!c.mark && !c.seen) return null;
  const e = { at: [x, y] };
  if (!c.mark) e.mark = false;
  if (c.seen) e.seen = true;
  return e;
};

/**
 * Write cells (w x h, row by row) into map record rec. Returns the new values of {tiles, legend, events, marks}
 * (undefined: delete the key). Throws if the legend runs out of characters.
 */
export function encode(rec, w, h, cells) {
  const old = decode(rec);
  const legend = clone(isTable(rec.legend) ? rec.legend : {});
  const entries = () => Object.entries(legend).map(([ch, v]) => [ch, entryOf(v)]);
  let ents = entries();
  const oldChar = (x, y) => (x < old.w && y < old.h ? old.chars[y][x] : undefined);
  const pick = (c, prefer) => {
    let best = null, bestLen = -1;
    for (const [ch, e] of ents) {
      if (e.tile !== c.tile || e.item !== (c.item || 0) || e.events.length > c.events.length) continue;
      if (!e.events.every((q, i) => evKey(q) === evKey(c.events[i]))) continue;
      if (e.events.length > bestLen || (e.events.length === bestLen && ch === prefer)) { best = ch; bestLen = e.events.length; }
    }
    if (best !== null) return [best, bestLen];
    const used = new Set(Object.keys(legend));
    const ch = Array.from(LEGEND_POOL).find((k) => !used.has(k) && !/\d/.test(k));   // digits: integer-like keys reorder in JS objects
    if (ch === undefined) throw new Error('legend: no free character left');
    legend[ch] = c.item ? { tile: c.tile, item: c.item } : c.tile;
    ents = entries();
    return [ch, 0];
  };
  const chars = [], keepEv = new Set(), keepMk = new Set(), addEv = [], addMk = [];
  const oldEv = Array.isArray(rec.events) ? rec.events : [], oldMk = Array.isArray(rec.marks) ? rec.marks : [];
  const at = (e) => (Array.isArray(e.at) ? `${e.at[0]},${e.at[1]}` : '');
  for (let y = 0; y < h; y++) {
    const row = [];
    for (let x = 0; x < w; x++) {
      const c = cells[y * w + x];
      const prev = oldChar(x, y);
      const [ch, n] = pick(c, prev);
      row.push(ch);
      const rest = c.events.slice(n);
      const k = `${x},${y}`;
      const mine = oldEv.filter((e) => at(e) === k);
      if (sameEvents(mine, rest)) keepEv.add(k);
      else for (const e of rest) addEv.push({ at: [x, y], ...ev(e) });
      const was = x < old.w && y < old.h ? old.cells[y * old.w + x] : { mark: false, seen: false };
      if (!!was.mark === !!c.mark && !!was.seen === !!c.seen && oldMk.some((e) => at(e) === k)) keepMk.add(k);
      else { const e = markEntry(x, y, c); if (e) addMk.push(e); }
    }
    chars.push(row);
  }
  // legend characters used before and not any more
  const usedNow = new Set(chars.flat()), usedBefore = new Set(old.chars.flat());
  for (const ch of usedBefore) if (!usedNow.has(ch)) delete legend[ch];
  const text = String(rec.tiles || '');
  const lead = text.startsWith('\n') ? '\n' : '', trail = text.endsWith('\n') || !text ? '\n' : '';
  const events = [...oldEv.filter((e) => keepEv.has(at(e))).map(clone), ...addEv];
  const marks = [...oldMk.filter((e) => keepMk.has(at(e))).map(clone), ...addMk];
  return {
    tiles: lead + chars.map((r) => r.join('')).join('\n') + trail,
    legend,
    events: events.length ? events : undefined,
    marks: marks.length ? marks : undefined,
  };
}

/** Apply changes (Map or object: cell index -> cell value) to rec; result as encode(). */
export function apply(rec, changes) {
  const d = decode(rec);
  const cells = d.cells.slice();
  for (const [i, c] of changes instanceof Map ? changes : Object.entries(changes)) cells[+i] = c;
  return encode(rec, d.w, d.h, cells);
}

/** Copy the cells of sel (cell indices) of a w-wide grid: {w, h, cells} of the bounding box, null = not selected. */
export function copy(cells, w, sel) {
  const idx = [...sel];
  if (!idx.length) return null;
  const xs = idx.map((i) => i % w), ys = idx.map((i) => Math.floor(i / w));
  const x0 = Math.min(...xs), y0 = Math.min(...ys), cw = Math.max(...xs) - x0 + 1, ch = Math.max(...ys) - y0 + 1;
  const out = new Array(cw * ch).fill(null);
  for (const i of idx) out[(Math.floor(i / w) - y0) * cw + (i % w) - x0] = clone(cells[i]);
  return { w: cw, h: ch, cells: out };
}

/** Changes (Map cell index -> cell) of pasting clip with its top left corner at (x, y) into a w x h grid (clipped). */
export function paste(clip, x, y, w, h) {
  const res = new Map();
  if (!clip) return res;
  for (let cy = 0; cy < clip.h; cy++) {
    for (let cx = 0; cx < clip.w; cx++) {
      const c = clip.cells[cy * clip.w + cx];
      const X = x + cx, Y = y + cy;
      if (c && X >= 0 && Y >= 0 && X < w && Y < h) res.set(Y * w + X, clone(c));
    }
  }
  return res;
}

/** Resize rec to nw x nh (cut at the right / bottom, new cells get tile fill): {tiles, legend, events, marks, start}. */
export function resize(rec, nw, nh, fill) {
  const d = decode(rec);
  const cells = [];
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      cells.push(x < d.w && y < d.h ? d.cells[y * d.w + x] : { tile: fill, item: 0, events: [], mark: false, seen: false });
    }
  }
  const r = encode(rec, nw, nh, cells);
  const st = Array.isArray(rec.start) ? rec.start : [0, 0];
  r.start = [Math.min(st[0], nw - 1), Math.min(st[1], nh - 1)];
  return r;
}
