// Core logic of the dbew editor (docs/specs/E1-dbew-editor.md, phase E1): selection model (gridsel.js), cell view of
// the maps with copy / paste / resize (mapcells.js) on the editor model, bank 1 layout and checks (dbewlayout.js, shared
// with tools/js/cli/dbew-build.js), the VDC page of the 3D view (wpage.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../core/project.js';
import * as W from '../core/wire.js';
import * as C from '../core/mapcells.js';
import * as L from '../core/dbewlayout.js';
import * as G from '../core/wpage.js';
import { Selection } from '../core/gridsel.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const GAME = join(ROOT, 'demo-vector', 'game.toml');
const TEXT = readFileSync(GAME, 'utf8');
const resolve = (rel) => { const f = join(ROOT, 'demo-vector', rel); return existsSync(f) ? new Uint8Array(readFileSync(f)) : null; };

/** Set the cells of a map through the editor model (as the editor does): one undo step. */
function setCells(pr, id, changes) {
  const r = C.apply(pr.data.maps[id], changes);
  pr.transaction('cells', () => { for (const k of ['tiles', 'legend', 'events', 'marks']) pr.set(['maps', id, k], r[k]); });
}

describe('selection (gridsel.js)', () => {
  test('click, drag, Ctrl toggle, Shift rectangle, all / none', () => {
    const s = new Selection(5, 4);
    s.click(6);
    assert.deepEqual(s.list(), [6]);
    s.down(6); s.move(13); s.up();                      // (1,1) .. (3,2)
    assert.deepEqual(s.list(), [6, 7, 8, 11, 12, 13]);
    s.click(0, { ctrl: true });                         // add one
    assert.deepEqual(s.list(), [0, 6, 7, 8, 11, 12, 13]);
    s.click(7, { ctrl: true });                         // remove one
    assert.deepEqual(s.list(), [0, 6, 8, 11, 12, 13]);
    s.down(12, { ctrl: true }); s.move(13); s.up();     // Ctrl + drag starting on a selected cell removes
    assert.deepEqual(s.list(), [0, 6, 8, 11]);
    s.down(18, { ctrl: true }); s.move(19); s.up();     // ... else adds
    assert.deepEqual(s.list(), [0, 6, 8, 11, 18, 19]);
    s.click(2);
    s.click(11, { shift: true });                       // rectangle from the last clicked cell (2) to (1, 2)
    assert.deepEqual(s.list(), [1, 2, 6, 7, 11, 12]);
    s.click(13, { shift: true });                       // the anchor stays
    assert.deepEqual(s.list(), [2, 3, 7, 8, 12, 13]);
    s.all(); assert.equal(s.size, 20);
    s.none(); assert.equal(s.size, 0);
  });
});

describe('cells (mapcells.js)', () => {
  test('decode / encode of the demo maps gives the record unchanged', () => {
    const p = P.parse(TEXT);
    for (const [id, rec] of Object.entries(p.maps)) {
      const d = C.decode(rec);
      const e = C.encode(rec, d.w, d.h, d.cells);
      for (const k of ['tiles', 'legend', 'events', 'marks']) assert.deepEqual(e[k], rec[k], `${id}.${k}`);
    }
    const d = C.decode(p.maps.main);
    assert.equal(d.w, 20); assert.equal(d.h, 16);
    assert.deepEqual(d.cells[3 * 20 + 8], { tile: 'corridor', item: 'rusty_key', events: [], mark: false, seen: false });   // E3: items by id
    assert.deepEqual(d.cells[3 * 20].events, [{ kind: 'link', map: 'down', to: [1, 2], dir: 'E', link: 'stairs_down' }]);   // E2 typed events
    assert.deepEqual(d.cells[1 * 20 + 12].events, [{ kind: 'monster', param: 3 }]);
  });

  test('set a tile on a rectangle, undo restores the text', () => {
    const pr = P.Project.fromToml(TEXT);
    const s = new Selection(20, 16);
    s.down(2 * 20 + 2); s.move(3 * 20 + 4); s.up();
    const d = C.decode(pr.data.maps.main);
    setCells(pr, 'main', new Map(s.list().map((i) => [i, { ...d.cells[i], tile: 'courtyard' }])));
    const rows = pr.data.maps.main.tiles.split('\n');
    assert.equal(rows[2], '#.,,,###.##,,,,,,,,F');
    assert.equal(rows[3], '>.,,,###k##,,,,,h,,#');
    assert.equal(pr.validate().length, 0);
    assert.equal(pr.map('main').cells[2 * 20 + 3], 2);   // courtyard has index 2
    pr.undo();
    assert.equal(pr.toToml(), TEXT);
  });

  test('item, events, marker: new legend characters, [[events]] and [[marks]]', () => {
    const pr = P.Project.fromToml(TEXT);
    const d = C.decode(pr.data.maps.main);
    const i = 1 * 20 + 2;                               // corridor
    setCells(pr, 'main', new Map([[i, { ...d.cells[i], item: 'short_sword', events: [{ kind: 'text', text: 'sign' }], mark: true }]]));
    const rec = pr.data.maps.main;
    const ch = Array.from(rec.tiles.split('\n')[1])[2];
    assert.deepEqual(rec.legend[ch], { tile: 'corridor', item: 'short_sword' });
    assert.deepEqual(rec.events.at(-1), { at: [2, 1], kind: 'text', text: 'sign' });
    assert.deepEqual(rec.marks, [{ at: [2, 1] }]);
    const m = pr.map('main');
    assert.equal(m.content[i], 0x80 | 3);               // short_sword = third item: number 3
    assert.ok(m.events.some((e) => e.cell === i && e.type === 1));   // DMP record: kind code 1 (text)
    // back to a plain corridor: the new character is unused and removed, the list entries go
    setCells(pr, 'main', new Map([[i, d.cells[i]]]));
    assert.equal(pr.toToml(), TEXT);
  });

  test('copy / paste keeps tiles and entries (a link cell keeps its legend character)', () => {
    const pr = P.Project.fromToml(TEXT);
    const d = C.decode(pr.data.maps.main);
    const s = new Selection(20, 16);
    s.down(2 * 20); s.move(3 * 20 + 1); s.up();         // (0,2) .. (1,3): wall, corridor / stairs down (link 1), corridor
    const clip = C.copy(d.cells, 20, s.cells);
    assert.equal(clip.w, 2); assert.equal(clip.h, 2);
    const ch = C.paste(clip, 18, 14, 20, 16);           // clipped at the right / bottom edge: 4 cells, all inside
    assert.deepEqual([...ch.keys()], [14 * 20 + 18, 14 * 20 + 19, 15 * 20 + 18, 15 * 20 + 19]);
    setCells(pr, 'main', ch);
    const rows = pr.data.maps.main.tiles.split('\n');
    assert.equal(rows[14].slice(18), '#.');
    assert.equal(rows[15].slice(18), '>.');
    assert.equal(C.paste(clip, 19, 15, 20, 16).size, 1);
  });

  test('resize cuts and fills, events outside go, start is clamped', () => {
    const p = P.parse(TEXT);
    const r = C.resize(p.maps.main, 12, 18, 'wall');
    const rows = C.rowsOf(r.tiles);
    assert.equal(rows.length, 18); assert.equal(rows[0].length, 12);
    assert.equal(rows[17].join(''), '############');
    assert.equal(r.events.length, 12);                  // 5 [[events]] lie at x >= 12 (monsters, BASIC hook, teleport back)
    assert.ok(r.events.every((e) => e.at[0] < 12 && e.at[1] < 18));
    assert.deepEqual(r.start, [2, 11]);
    assert.deepEqual(C.resize(p.maps.main, 2, 2, 'wall').start, [1, 1]);
  });
});

describe('layout and checks (dbewlayout.js)', () => {
  test('bank 1 layout of the demo (E3, 2026-12-03: four item sprite sets, game.res with the item arrays)', () => {
    const p = P.parse(TEXT);
    const am = existsSync(join(ROOT, 'build', 'wire', 'dbew.am')) ? L.amOf(readFileSync(join(ROOT, 'build', 'wire', 'dbew.am'))) : L.AM_ESTIMATE;
    const lay = L.layout(p, { am, resolve });
    assert.deepEqual(lay.errors, []);
    // build 041 (E1): dmpSlot 788, sw 23724, end 26716, free 6052; E2 (build 042): res 26744, resLen 830, arrays 533, end 27574, free 5194
    assert.deepEqual(lay.mem, { am: 0x39FC, dwg: 16908, dmp: 22936, dmpSlot: 816, sw: 23752, res: 27638, resLen: 1229, arrays: 743, end: 28867, free: 3901 });
    assert.deepEqual(lay.sws.map(([id, s]) => [id, s.content.length]), [['goblin', 2992], ['key', 190], ['potion', 202], ['sword', 318], ['gem', 184]]);
    assert.deepEqual(lay.res.compiled.arrays.sa, [23752, 26744, 26934, 27136, 27454]);   // sa%(s): the packed sets
    assert.deepEqual(lay.vslots, { base: 0x9000, end: 0xA000, n: 3, size: 816, used: 3 * 816 });
    assert.equal(L.layout(p, { am, sprites: false }).mem.end, 23752 + 1229);
    assert.deepEqual(L.checks(p, { resolve }), []);
    assert.equal(lay.res.compiled.events.filter((e) => e.kind === 'link').length, 8);
  });

  test('builder-level problems', () => {
    const p = P.parse(TEXT);
    const q = structuredClone(p);
    q.game.start_map = 'up';
    assert.match(L.checks(q, { resolve })[0].msg, /must be the first map/);
    const r = structuredClone(p);
    r.maps.up.tiles = r.maps.up.tiles.replace('#..>', '#...');   // the stairs of a link event become floor
    assert.ok(L.checks(r, { resolve }).some((c) => /maps\.up: stairs_down link at 3,2 on a walkable cell/.test(c.msg) && c.at.map === 'up' && c.at.x === 3));
    const u = structuredClone(p);
    for (let i = 0; i < 9; i++) u.maps.main.events.push({ at: [2, 12], kind: 'text', text: 'sign' });
    assert.ok(L.checks(u, { resolve }).some((c) => c.level === 'error' && /9 events on cell 2,12/.test(c.msg)));
    const s = structuredClone(p);
    for (const n of ['a', 'b', 'c', 'd']) s.sprites[n] = structuredClone(s.sprites.key);
    assert.ok(L.checks(s, { resolve }).some((c) => c.level === 'error' && /9 sprite sets .* at most 8/.test(c.msg)));
    const t = structuredClone(p);                       // E3: an item on the floor without a floor sprite
    delete t.items.potion.sprite;
    assert.ok(L.checks(t, { resolve }).some((c) => c.level === 'warning' && /item potion lies on the floor at 5,12 but has no floor sprite/.test(c.msg) && c.at.x === 5 && c.at.y === 12));
  });
});

describe('VDC page (wpage.js)', () => {
  test('page of the start view: frame of demo.bas line 120, bitmap and attributes of render()', () => {
    const pr = P.Project.fromToml(TEXT);
    const d = W.parseDwg(W.bakeDwg(pr.wire()).content);
    const m = pr.map('main');
    const r = W.render(d, W.mapAccess(m), { x: m.start % m.width, y: Math.floor(m.start / m.width), v: m.direction, pose: 0 });
    const pg = G.page(d, r);
    const bit = (x, y) => (pg.bm[y * 80 + (x >> 3)] >> (7 - (x & 7))) & 1;
    assert.equal(bit(14, 14), 1); assert.equal(bit(14 + 291, 14 + 147), 1);   // VDR 14,14,292,148
    assert.equal(bit(12, 12), 1); assert.equal(bit(12 + 295, 12 + 151), 1);   // VDR 12,12,296,152
    assert.equal(bit(13, 13), 0);
    for (let y = 0; y < d.vh; y++) assert.deepEqual(pg.bm.subarray(1282 + y * 80, 1282 + y * 80 + d.vw), r.bitmap.subarray(y * d.vw, (y + 1) * d.vw));
    assert.equal(pg.at[0], 15);
    assert.deepEqual(pg.at.subarray(162, 162 + d.vw), r.attr.subarray(0, d.vw));
    assert.match(G.checksum(pg), /^[0-9a-f]{8}$/);
    assert.equal(G.rgba(pg, 0, 0, 16, 16).length, 16 * 32 * 4);
  });
});
