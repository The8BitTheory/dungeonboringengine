// dbew game project (tools/js/core/project.js, docs/specs/E1-dbew-editor.md 2.1 / E0): parse, validate, write, accessors,
// editor model; converter (tools/js/cli/dbew-convert.js).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../core/project.js';
import * as M from '../core/map.js';
import * as W from '../core/wire.js';
import * as SW from '../core/wspr.js';
import { convert } from '../cli/dbew-convert.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const GAME = join(ROOT, 'demo-vector', 'game.toml');
const sha = (b) => createHash('sha256').update(b).digest('hex');

const TILES = `
[tiles.wall]
index = 0
walls = 1
flags = ["solid", "blocksight", "occluding", "automap"]

[tiles.floor]
index = 1
floor = 1
ceiling = 1
`;
const MAPTXT = (name, start, legendExtra = '') => `format = "dbemap"
version = 1

[map]
name = "${name}"
start = ${start}
dir = "E"
outside = "wall"
${TILES}
[legend]
"#" = "wall"
"." = "floor"
${legendExtra}
[layers]
tiles = """
#####
#...#
#####
"""
`;
const VIEW = `[viewport]
mode = "double"
width_px = 288
height = 144   # view height
fov = 65
depth = 4
`;

/** A small valid project (two maps sharing one tile set). */
const SMALL = `format = "dbewgame"
version = 1

[game]
title = "t"
start_map = "a"

[view.viewport]
mode = "double"
width_px = 288
height = 144
fov = 65
depth = 4

[tilesets.ts.wall]
index = 0
walls = 1
flags = ["solid", "blocksight", "occluding", "automap"]

[tilesets.ts.floor]
index = 1
floor = 1
ceiling = 1

[maps.a]
file = "a.dmp"
tileset = "ts"
start = [1, 1]
dir = "E"
outside = "wall"
tiles = '''
#####
#...#
#####
'''

[maps.a.legend]
"#" = "wall"
"." = "floor"
"x" = { tile = "floor", events = [{ type = 128, param = 1 }] }

[maps.b]
file = "b.dmp"
tileset = "ts"
start = [1, 1]
dir = "W"
outside = "floor"
tiles = '''
###
#.#
###
'''

[maps.b.legend]
"#" = "wall"
"." = "floor"
`;

describe('demo-vector/game.toml', () => {
  const text = readFileSync(GAME, 'utf8');
  const { data, comments } = P.parseWithComments(text);

  test('valid, written back unchanged (comments kept), round trip', () => {
    assert.deepEqual(P.validate(data), []);
    assert.equal(P.toToml(data, comments), text);
    assert.deepEqual(P.parse(P.toToml(data)), data);
    assert.deepEqual(P.parseWithComments(P.toToml(data, comments)).comments, comments);
  });

  test('levels: three maps sharing one tile set', () => {
    assert.deepEqual(P.levels(data), [['demo.dmp', 'main'], ['up.dmp', 'up'], ['down.dmp', 'down']]);
    assert.deepEqual(Object.keys(data.tilesets), ['dungeon']);
  });

  // build 040 (HEAD d888d0d, 2026-12-01, before E0): DMPs at the DMP slot $5998, DWG at $420C, goblin.sw at $5CAC
  test('DMPs, DWG and sprite set identical to the separate files of build 040', () => {
    const dmp = (id) => sha(M.toDmp(P.mapOf(data, id), 22936));
    assert.equal(dmp('main'), 'f2d976d67ce58d24691d69ba1b890c72fe43901b61a847ece553944922ad0551');
    assert.equal(dmp('up'), '426d226ae7270cbc97565162ed9d04993554c00ab34628f73f079a0c99f713e5');
    assert.equal(dmp('down'), '49377d7aa3bbe075099673e33e493496257839f8393848007896748fa7762f52');
    const cfg = P.wireCfg(data);
    cfg.load = 16908;
    assert.equal(sha(W.bakeDwg(cfg).bytes), 'fab98a9aab27fb3553f093a12ca4dc2b3b383fafd376bf6de234eb7c49ae8ed1');
    const sw = SW.buildSw(P.spriteInput(data, 'goblin'), (p) => new Uint8Array(readFileSync(join(dirname(GAME), p))));
    sw.bytes[0] = 23724 & 255; sw.bytes[1] = 23724 >> 8;
    assert.equal(sha(sw.bytes), '76126409ad04dac9a281e1b1c5f76d3c3856934ae9d6da9569b712992dd22bfd');
  });

  test('viewToml is the view as a standalone view.toml', () => {
    assert.deepEqual(W.parseWire(P.viewToml(data, comments)), P.wireCfg(data));
    assert.match(P.viewToml(data, comments), /^\[viewport\]$/m);
  });
});

describe('accessors match the separate files', () => {
  test('mapOf = M.loadsToml, wireCfg = W.parseWire, spriteInput -> buildSw', () => {
    const p = P.parse(SMALL);
    assert.deepEqual(P.mapOf(p, 'a'), M.loadsToml(MAPTXT('a', '[1, 1]', '"x" = { tile = "floor", events = [{ type = 128, param = 1 }] }'), 'x'));
    assert.deepEqual(W.parseWire(P.viewToml(p)), W.parseWire(VIEW));
    assert.deepEqual(P.wireCfg(p), W.parseWire(VIEW));
    const q = structuredClone(p);
    q.sprites = { s: { png: 'x.png', phases: 1, scales: [2], height: 0.5, image: [] } };
    const si = P.spriteInput(q, 's');
    assert.equal(si.sprite.name, 's');
    assert.deepEqual(si.sprite.view, p.view);
  });
});

describe('validate', () => {
  const bad = (edit, re) => {
    const p = P.parse(SMALL);
    edit(p);
    const errs = P.validate(p);
    assert.ok(errs.some((e) => re.test(e)), `expected ${re}, got ${JSON.stringify(errs)}`);
  };
  test('readable messages', () => {
    bad((p) => { p.game.start_map = 'zz'; }, /game\.start_map: unknown map "zz"/);
    bad((p) => { p.maps.a.tileset = 'nope'; }, /maps\.a\.tileset: unknown tile set "nope"/);
    bad((p) => { p.maps.a.outside = 'lava'; }, /maps\.a\.outside: unknown tile "lava" \(tile set ts\)/);
    bad((p) => { p.maps.b.legend['.'] = 'lava'; }, /maps\.b\.legend "\.": unknown tile "lava"/);
    bad((p) => { p.maps.b.legend.x = { tile: 'lava' }; }, /maps\.b\.legend "x": unknown tile "lava"/);
    bad((p) => { p.tilesets.ts.floor.index = 0; }, /tilesets\.ts\.floor: index 0 duplicate \(also wall\)/);
    bad((p) => { p.maps.b.file = 'A.DMP'; }, /maps\.b\.file "A\.DMP": duplicate \(also maps\.a\)/);
    bad((p) => { p.maps.b.file = 'wire.dwg'; }, /reserved disk file name/);
    bad((p) => { p.maps['1x'] = p.maps.b; }, /maps\.1x: id must start with a letter/);
    bad((p) => { p.maps.a.tiles = '#####\n#.?.#\n#####\n'; }, /maps\.a: map row 2, column 3: character '\?' not in the legend/);
    bad((p) => { p.view.viewport.fov = 10; }, /view: fov = 10/);
    bad((p) => { p.game.colour = 1; }, /game: unknown key "colour"/);
    bad((p) => { p.format = 'dbemap'; }, /format "dbemap"/);
    bad((p) => { delete p.maps; }, /no map/);
  });
  test('parse throws ProjectError with all messages; duplicate keys are TOML errors', () => {
    assert.throws(() => P.parse(SMALL.replace('start_map = "a"', 'start_map = "q"')), (e) => e instanceof P.ProjectError && /unknown map "q"/.test(e.message) && e.errors.length === 1);
    assert.throws(() => P.parse(SMALL.replace('[maps.b]', '[maps.a]')), (e) => e instanceof P.ProjectError && /TOML syntax error/.test(e.message));
    assert.doesNotThrow(() => P.parse(SMALL.replace('start_map = "a"', 'start_map = "q"'), { validate: false }));
  });
});

describe('writer and comments', () => {
  test('deterministic, round trip of data and comments', () => {
    const { data, comments } = P.parseWithComments(SMALL.replace('[maps.b]', '# level two\n# (small)\n[maps.b]   # header note').replace('dir = "W"', 'dir = "W"   # facing west'));
    const t = P.toToml(data, comments);
    assert.equal(P.toToml(P.parse(t), P.scanComments(t)), t);
    assert.deepEqual(P.parse(t), data);
    assert.deepEqual(comments['["maps","b"]'], { before: [' level two', ' (small)'], after: ' header note' });
    assert.deepEqual(comments['["maps","b","dir"]'], { after: ' facing west' });
    assert.match(t, /^# level two\n# \(small\)\n\[maps\.b\] +# header note$/m);
  });
  test('values: strings, multi-line text, long arrays, inline tables, arrays of tables, empty tables', () => {
    const o = { s: 'a "q" \\ b', t: 'x\ny\n', n: [1.5, -2, 0.25], long: Array.from({ length: 40 }, (_, i) => [i, 'v']), e: {}, a: [{ x: 1 }, { x: 2, y: { z: 3 } }], legend: { '#': { tile: 'w', events: [{ type: 1 }] } } };
    const t = P.stringify(o);
    assert.deepEqual(P.parse(t, { validate: false }), o);
    assert.match(t, /^\[\[a\]\]$/m);
    assert.match(t, /^"#" = \{ tile = "w", events = \[\{ type = 1 \}\] \}$/m);
  });
  test('comments below arrays of tables use data paths', () => {
    const t = '[[a]]\nx = 1\n\n# second\n[[a]]\nx = 2\n\n# sub of the second\n[a.y]\nz = 3   # z\n';
    assert.deepEqual(P.scanComments(t), { '["a",1]': { before: [' second'] }, '["a",1,"y"]': { before: [' sub of the second'] }, '["a",1,"y","z"]': { after: ' z' } });
    const { data, comments } = P.parseWithComments(t, { validate: false });
    assert.deepEqual(P.scanComments(P.stringify(data, comments)), comments);
  });
  test('comments in multi-line values: the comment of the closing line belongs to the key', () => {
    const c = P.scanComments('[a]\nx = [\n  1,  # inner\n  2,\n]   # end\ny = 1\n');
    assert.deepEqual(c, { '["a","x"]': { after: ' end' } });
  });
});

describe('Project (editor model)', () => {
  test('get / set / delete by path, change events, undo / redo', () => {
    const pr = new P.Project(P.parse(SMALL));
    const ev = [];
    const off = pr.subscribe((e) => ev.push(e));
    assert.deepEqual(pr.get('maps.a.start'), [1, 1]);
    pr.set(['maps', 'a', 'start'], [2, 1]);
    pr.set('game.title', 'new');
    assert.deepEqual(ev.map((e) => [e.path.join('.'), e.cause]), [['maps.a.start', 'set'], ['game.title', 'set']]);
    assert.deepEqual(ev[0].old, [1, 1]);
    pr.set('game.title', 'new');                        // no change: no event, no undo step
    assert.equal(ev.length, 2);
    assert.ok(pr.undo());
    assert.equal(pr.get('game.title'), 't');
    assert.equal(ev[2].cause, 'undo');
    assert.ok(pr.redo());
    assert.equal(pr.get('game.title'), 'new');
    pr.delete('maps.a');                                // delete + undo restores the level order
    assert.deepEqual(Object.keys(pr.data.maps), ['b']);
    pr.undo();
    assert.deepEqual(Object.keys(pr.data.maps), ['a', 'b']);
    pr.set(['maps', 'a', 'events'], [{ at: [1, 1], type: 1 }, { at: [2, 1], type: 2 }]);
    pr.delete(['maps', 'a', 'events', 0]);
    assert.deepEqual(pr.get('maps.a.events'), [{ at: [2, 1], type: 2 }]);
    pr.undo();
    assert.deepEqual(pr.get('maps.a.events').map((e) => e.type), [1, 2]);
    off();
    pr.set('game.title', 'x');
    assert.equal(ev.filter((e) => e.cause === 'set').length, 5);
    assert.equal(pr.redo(), false);                     // a new change clears redo
  });
  test('usedBy, rename with references (one undo step)', () => {
    const pr = new P.Project(P.parse(SMALL), { '["maps","b"]': { before: [' two'] }, '["maps","b","dir"]': { after: ' w' } });
    assert.deepEqual(pr.usedBy('map', 'a'), [['game', 'start_map']]);
    assert.deepEqual(pr.usedBy('tileset', 'ts'), [['maps', 'a', 'tileset'], ['maps', 'b', 'tileset']]);
    assert.deepEqual(pr.usedBy('tile', 'ts.floor'), [['maps', 'a', 'legend', '.'], ['maps', 'a', 'legend', 'x', 'tile'], ['maps', 'b', 'outside'], ['maps', 'b', 'legend', '.']]);
    const before = pr.toToml();
    pr.rename('map', 'a', 'start');
    assert.deepEqual(Object.keys(pr.data.maps), ['start', 'b']);
    assert.equal(pr.data.game.start_map, 'start');
    pr.rename('tile', 'ts.floor', 'ground');
    assert.equal(pr.data.maps.b.outside, 'ground');
    assert.deepEqual(pr.data.maps.start.legend.x, { tile: 'ground', events: [{ type: 128, param: 1 }] });
    assert.deepEqual(Object.keys(pr.data.tilesets.ts), ['wall', 'ground']);
    pr.rename('tileset', 'ts', 'dungeon');
    pr.rename('map', 'b', 'second');
    assert.deepEqual(pr.comments['["maps","second","dir"]'], { after: ' w' });
    assert.deepEqual(pr.validate(), []);
    assert.deepEqual(P.mapOf(pr.data, 'start').cells, P.mapOf(P.parse(SMALL), 'a').cells);
    assert.throws(() => pr.rename('map', 'start', 'second'), /exists already/);
    assert.throws(() => pr.rename('map', 'start', '9'), /id must start/);
    for (let i = 0; i < 4; i++) assert.ok(pr.undo());
    assert.equal(pr.toToml(), before);
    assert.equal(pr.undo(), false);
    pr.redo();
    assert.equal(pr.data.game.start_map, 'start');
  });
  test('transaction: several changes, one undo step', () => {
    const pr = new P.Project(P.parse(SMALL));
    pr.transaction('move start', () => { pr.set('maps.a.start', [3, 1]); pr.set('maps.a.dir', 'W'); });
    assert.equal(pr.undoStack.length, 1);
    pr.undo();
    assert.deepEqual([pr.get('maps.a.start'), pr.get('maps.a.dir')], [[1, 1], 'E']);
  });
});

describe('converter (dbew-convert.js)', () => {
  test('maps with identical tile tables share one tile set, comments move along', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dbewconv-'));
    try {
      const f = (n, t) => { writeFileSync(join(dir, n), t); return join(dir, n); };
      const other = MAPTXT('c', '[1, 1]').replace('ceiling = 1', 'ceiling = 2');
      const r = convert({
        out: join(dir, 'game.toml'), view: f('view.toml', VIEW), title: 'x', disk: 'x',
        maps: [{ id: 'a', file: 'a.dmp', src: f('a.toml', `# first map\n${MAPTXT('a', '[1, 1]')}`) },
          { id: 'b', file: 'b.dmp', src: f('b.toml', MAPTXT('b', '[2, 1]')) },
          { id: 'c', file: 'c.dmp', src: f('c.toml', other) }],
      });
      assert.deepEqual(r.tilesets, ['tiles', 'c']);
      const p = P.parse(r.text);
      assert.deepEqual([p.maps.a.tileset, p.maps.b.tileset, p.maps.c.tileset], ['tiles', 'tiles', 'c']);
      for (const [id, src] of [['a', 'a.toml'], ['b', 'b.toml'], ['c', 'c.toml']]) {
        assert.deepEqual(P.mapOf(p, id), M.loadsToml(readFileSync(join(dir, src), 'utf8'), src));
      }
      assert.deepEqual(P.wireCfg(p), W.parseWire(VIEW));
      assert.match(r.text, /^# first map\n\[maps\.a\]$/m);
      assert.match(r.text, /^height = 144 +# view height$/m);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
