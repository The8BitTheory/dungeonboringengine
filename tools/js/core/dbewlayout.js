// Bank 1 data area and VRAM level slots of a dbew game (docs/specs/E1-dbew-editor.md 8; memory plan phase 3), level links,
// and the builder-level checks. One implementation for the builder (tools/js/cli/dbew-build.js) and the editor
// (tools/dbew-editor). No DOM, no fs: dbew.am (load address + length) and the sprite pictures come from the caller.
//
//   bank 1: dbew.x from $2000, dbew.am directly behind it (wlib.cfg AMAP), then packed: DWG, one DMP slot (the largest
//           level; all levels load there), the sprite sets in [sprites] order (SW content has no absolute addresses:
//           only the load address moves; E3: their addresses go into sa%() of game.res), game.res (texts, flags, events: tools/js/core/dbewres.js; E2, the texts stay there while
//           the game runs: the string elements of tx$ / ma$ point into it); the frame buffer starts at $8000 (DATA_END).
//   VRAM:   one DMP slot per level from $9000 (behind the attributes of page 1, demo.bas line 100) below the
//           position-line font at $A000 (VCOPY, demo.bas 7010-7016).
import * as W from './wire.js';
import * as SW from './wspr.js';
import * as M from './map.js';
import * as P from './project.js';
import * as R from './dbewres.js';

export const DATA_END = 0x8000;
export const VSLOT_BASE = 0x9000, VSLOT_END = 0xA000;
/** dbew.am of the lib build at f38ea93 (2026-12-01): load address and file length (with the 2 address bytes); the
 *  editor uses it when it cannot read build/wire/dbew.am. */
export const AM_ESTIMATE = Object.freeze({ load: 0x39FC, length: 2066 });
/** Lib limits (spec 8). */
export const LIMITS = Object.freeze({ spriteSets: 8, itemsPerMap: 63, objects: 15, eventParam: 255, links: 48 });
const LINK = 128;                                       // E0 / E1 raw event type of a level link (param = link number); links() below
/** BASIC variable memory the arrays of game.res may take before a warning (bank 1 $0400-$1FFF: 7 168 bytes; the demo
 *  measured about 3 030 used on 2026-12-01 before E2, so about 4 100 are free; the warning leaves room for the game). */
export const ARRAY_BUDGET = 2500;

/** dbew.am file bytes -> {load, length}. */
export const amOf = (bytes) => ({ load: bytes[0] | (bytes[1] << 8), length: bytes.length });

/**
 * Layout of project data p (plain project object). Options: cfg (wire.js cfg; default the project's [view]; its load
 * is set to the DWG address), am ({load, length} of dbew.am), sprites (include the sprite sets), resolve(rel) ->
 * Uint8Array | null (sprite pictures, relative to the project file; needed when sprites is on).
 * Returns {mem: {am, dwg, dmp, dmpSlot, sw, res, resLen, arrays, end, free}, cfg, dwg, maps ([[file, Map]]), dmps
 * ([[file, PRG bytes]]), sws ([[id, buildSw result with the load address set]]), res ({compiled: dbewres.compile
 * result, prg: game.res PRG bytes}), vslots: {base, end, n, size, used}, errors: [messages]}.
 * Errors do not stop the computation (the editor shows them); the builder throws the first one.
 */
export function layout(p, { cfg = null, am = AM_ESTIMATE, sprites = true, resolve = () => null } = {}) {
  const errors = [];
  cfg = cfg || P.wireCfg(p);
  const maps = P.levels(p).map(([f, id]) => [f, P.mapOf(p, id)]);
  const mem = { am: am.load };
  mem.dwg = mem.am + am.length - 2;
  cfg.load = mem.dwg;
  const dwg = W.bakeDwg(cfg);
  mem.dmp = mem.dwg + dwg.content.length;
  const dmps = maps.map(([f, mm]) => [f, M.toDmp(mm, mem.dmp)]);
  mem.dmpSlot = Math.max(...dmps.map(([, b]) => b.length - 2));
  mem.sw = mem.dmp + mem.dmpSlot;
  const sws = [];
  let at = mem.sw;
  const sprIds = sprites ? Object.keys(p.sprites || {}) : [];   // E3: all sets one after the other (set s = order; sa%(s) in game.res)
  if (sprIds.length > LIMITS.spriteSets) errors.push(`${sprIds.length} sprite sets (floor sprites of the items and monsters together): the lib takes at most ${LIMITS.spriteSets}`);
  const spriteAt = {};
  for (const id of sprIds) {
    let s;
    try { s = SW.buildSw(P.spriteInput(p, id), resolve); } catch (e) { errors.push(`sprites.${id}: ${e.message}`); continue; }
    s.bytes[0] = at & 255; s.bytes[1] = at >> 8;
    sws.push([id, s]);
    spriteAt[id] = at;
    at += s.content.length;
  }
  mem.res = at;                                         // game.res (E2)
  const compiled = R.compile(p, { spriteAt });
  for (const pr of compiled.problems) if (pr.level === 'error') errors.push(pr.msg);
  const prg = R.resPrg(compiled, mem.res);
  mem.resLen = prg.length - 2;
  mem.arrays = R.arrayBytes(compiled);
  at += mem.resLen;
  mem.end = at;
  if (mem.end > DATA_END) errors.push(`bank 1 data area overflow: ends at $${mem.end.toString(16)} (limit $${DATA_END.toString(16)})`);
  mem.free = DATA_END - mem.end;
  const vslots = { base: VSLOT_BASE, end: VSLOT_END, n: maps.length, size: mem.dmpSlot, used: maps.length * mem.dmpSlot };
  if (VSLOT_BASE + vslots.used > VSLOT_END) errors.push(`VRAM level slots: ${maps.length} x ${mem.dmpSlot} bytes do not fit in ${VSLOT_BASE}-${VSLOT_END - 1}`);
  return { mem, cfg, dwg, maps, dmps, sws, res: { compiled, prg }, vslots, errors };
}

/**
 * E0 / E1 level links (2026-11-30; since E2 only for the upgrade dbew-convert.js --e2, the game uses link events):
 * every link number occurs in exactly two maps (one event of type 128 each). Entry per link
 * end: map, cell, target map, target cell, target direction. Target: a walkable cell (ladder) is itself the target, the
 * direction stays (255); a SOLID cell (stairs, a wall tile) has exactly one walkable neighbour, the target, facing away
 * from the stairs. maps: [[disk file, Map]] in level order. Returns the DATA lines 650 ... (map names, then the entries).
 */
export function linkData(maps) {   // E0 / E1 (the DATA lines 650 ... of the former template)
  const rows = links(maps).map((l) => [l.map, l.cell, l.tmap, l.tcell, l.tdir, l.kind]);
  const lines = [`650 data ${maps.length},${maps.map(([f]) => `"${f}"`).join(',')},${rows.length}`];
  rows.forEach((r, n) => lines.push(`${651 + n} data ${r.join(',')}`));
  if (rows.length > LIMITS.links) throw new Error('too many level links');
  return lines.join('\n');
}

/** Link ends of the maps (see linkData): [{map, cell, tmap, tcell, tdir, kind}] (tdir 255: keep the direction; kind of
 *  the end itself, for the question of demo.bas: 0 stairs down (wall style 5), 1 stairs up (6), 2 ladder down (floor
 *  style 2), 3 ladder up (ceiling style 2)). */
export function links(maps) {
  const ends = new Map();
  maps.forEach(([, mm], mi) => {
    for (const e of mm.events) {
      if (e.type !== LINK) continue;
      if (!ends.has(e.param)) ends.set(e.param, []);
      ends.get(e.param).push([mi, e.cell]);
    }
  });
  const DXY = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const target = (mi, cell) => {
    const mm = maps[mi][1], w = mm.width, x = cell % w, y = Math.floor(cell / w);
    const solid = (t) => mm.tiles[t].flags & 1;
    if (!solid(mm.cells[cell])) return [cell, 255];
    const nb = DXY.map(([dx, dy], d) => [x + dx, y + dy, d]).filter(([a, b]) => a >= 0 && b >= 0 && a < w && b < mm.height && !solid(mm.cells[b * w + a]));
    if (nb.length !== 1) throw new Error(`${maps[mi][0]}: link at ${x},${y}: ${nb.length} walkable neighbours (need exactly 1)`);
    return [nb[0][1] * w + nb[0][0], nb[0][2]];
  };
  const rows = [];
  for (const [id, e] of [...ends].sort((a, b) => a[0] - b[0])) {
    if (e.length !== 2 || e[0][0] === e[1][0]) throw new Error(`link ${id}: needs one end in each of two maps (${e.length} found)`);
    for (const [a, b] of [[e[0], e[1]], [e[1], e[0]]]) {
      const [tcell, tdir] = target(b[0], b[1]);
      const t = maps[a[0]][1].tiles[maps[a[0]][1].cells[a[1]]];
      const kind = t.walls.includes(6) ? 1 : t.walls.includes(5) ? 0 : t.ceiling === 2 ? 3 : 2;
      rows.push({ map: a[0], cell: a[1], tmap: b[0], tcell, tdir, kind });
    }
  }
  return rows;
}

/**
 * Builder-level problems of project data p that the project validate() does not see (spec 8): start map first,
 * sprite sets, items on the floor without a sprite, level links, map warnings, lib limits, layout errors. Returns [{level: 'error' | 'warning', msg,
 * at: {map, x, y} | {tileset, tile} | null}]. Assumes validate(p) found no errors in the maps (else they are skipped).
 * opts: as layout(); lay: a layout() result to reuse.
 */
export function checks(p, opts = {}, lay = null) {
  const out = [];
  const add = (level, msg, at = null) => out.push({ level, msg, at });
  const ids = P.mapIds(p);
  if (ids.length && p.game?.start_map !== undefined && ids[0] !== p.game.start_map) {
    add('error', `game.start_map ${p.game.start_map}: must be the first map (the program starts on level 0)`, { map: p.game.start_map });
  }
  const itemIds = Object.keys(p.items || {});
  let maps;
  try { maps = P.levels(p).map(([f, id]) => [f, P.mapOf(p, id)]); } catch { return out; }
  maps.forEach(([, mm], mi) => {
    const id = ids[mi];
    for (const w of M.warningsFor(mm)) add('warning', `maps.${id}: ${w}`, { map: id });
    const items = mm.content.filter((c) => c & 0x3F).length;
    if (items > LIMITS.itemsPerMap) add('warning', `maps.${id}: ${items} cells with an item (lib limit ${LIMITS.itemsPerMap} items per map)`, { map: id });
    const noSpr = new Map();                            // E3: an item on the floor without a floor sprite is invisible
    mm.content.forEach((c, cell) => {
      const it = itemIds[(c & 0x3F) - 1];
      if (it && !p.items[it].sprite && !noSpr.has(it)) noSpr.set(it, cell);
    });
    for (const [it, cell] of noSpr) add('warning', `maps.${id}: item ${it} lies on the floor at ${cell % mm.width},${Math.floor(cell / mm.width)} but has no floor sprite (invisible)`, { map: id, x: cell % mm.width, y: Math.floor(cell / mm.width), item: it });
  });
  try {
    const l = lay || layout(p, opts);
    for (const e of l.errors) add('error', e);
    for (const w of l.res.compiled.problems) if (w.level !== 'error') add(w.level, w.msg, w.at);
    for (const w of l.res.compiled.problems) if (w.level === 'error' && w.at) { const q = out.find((o) => o.msg === w.msg); if (q) q.at = w.at; }
    if (l.mem.arrays > ARRAY_BUDGET) add('warning', `the arrays of game.res take ${l.mem.arrays} bytes of BASIC variable memory (more than ${ARRAY_BUDGET}; the variables end at $2000)`);
    // link events: the template asks its question by link kind; a stairs link (blocked step) needs a solid cell
    l.res.compiled.events.forEach((ev) => {
      if (ev.kind !== 'link') return;
      const mm = maps[ev.map][1], c = ev.row[6], solid = mm.tiles[mm.cells[c]].flags & 1;
      const stairs = ev.row[10] < 2;
      if (stairs !== !!solid) add('warning', `maps.${ids[ev.map]}: ${R.LINK_KINDS[ev.row[10]]} link at ${c % mm.width},${Math.floor(c / mm.width)} on a ${solid ? 'solid' : 'walkable'} cell (stairs: solid, the step is blocked; ladders: walkable)`, { map: ids[ev.map], x: c % mm.width, y: Math.floor(c / mm.width) });
    });
  } catch (e) { add('error', `layout: ${e.message}`); }
  return out;
}
