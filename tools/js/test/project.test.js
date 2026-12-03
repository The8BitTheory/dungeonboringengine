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
import { convert, toE2 } from '../cli/dbew-convert.js';
import * as R from '../core/dbewres.js';
import * as L from '../core/dbewlayout.js';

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
"x" = "floor"

[[maps.a.events]]
at = [2, 1]
kind = "link"
map = "b"
to = [1, 1]
link = "ladder_down"

[[maps.a.events]]
at = [3, 1]
kind = "text"
trigger = "use"
needs_flag = "f"
text = "hello"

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

[[maps.b.events]]
at = [1, 1]
kind = "switch"
sets_flag = "f"
changes = [{ map = "a", at = [3, 1], tiles = ["floor", "wall"] }]
text = "hello"

[texts.hello]
text = "hello world"

[flags.f]
start = true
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

  // build 040 (HEAD d888d0d, 2026-12-01, before E0): DWG at $420C, goblin.sw at $5CAC; the DMPs (slot $5998) changed with
  // E2 (2026-12-01): event records type = kind code, param = local index, the demo events and the gate at 14,7; E3
  // (2026-12-03): main: the item numbers of its four item cells (key 1, potion 2, sword 3, gem 4; all 1 before), up: the
  // locked door at 7,3, the closet 7,1-7,2 and their two events (E2: main a575edc1..., up 72f2f07c...)
  test('DWG and sprite set identical to the separate files of build 040; DMPs of E3', () => {
    const dmp = (id) => sha(M.toDmp(P.mapOf(data, id), 22936));
    assert.equal(dmp('main'), 'a10f9592830941601901e53d879427e45af23d3b679f42814366e17093642118');
    assert.equal(dmp('up'), 'ea7511affe24b7950c0cbba9021972f73e5360ac3fcf5d0085640af13fde6454');
    assert.equal(dmp('down'), 'e4d28f081c91ef55e47ba8ad6ad19885acaf549fe79a6dbefe1fadf52de6c15b');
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
    // E2: the typed events become DMP records (type = kind code, param = local index)
    assert.deepEqual(P.mapOf(p, 'a'), M.loadsToml(MAPTXT('a', '[1, 1]', '"x" = "floor"').replace('[layers]', '[[events]]\nat = [2, 1]\ntype = 4\nparam = 0\n\n[[events]]\nat = [3, 1]\ntype = 1\nparam = 1\n\n[layers]'), 'x'));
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
    // E2: texts, flags, events
    bad((p) => { p.maps.a.events[0].map = 'zz'; }, /maps\.a\.events\[1\]\.map: unknown map "zz"/);
    bad((p) => { p.maps.a.events[0].to = [9, 1]; }, /maps\.a\.events\[1\]\.to = \[x, y\] inside map b \(3 x 3\)/);
    bad((p) => { p.maps.a.events[0].link = 'rope'; }, /\.link "rope": stairs_down, stairs_up/);
    bad((p) => { p.maps.a.events[1].text = 'nope'; }, /events\[2\]\.text: unknown text "nope"/);
    bad((p) => { p.maps.a.events[1].needs_flag = 'g'; }, /events\[2\]\.needs_flag: unknown flag "g"/);
    bad((p) => { p.maps.a.events[1].kind = 'spell'; }, /unknown kind "spell"/);
    bad((p) => { p.maps.a.events[1].at = [5, 1]; }, /events\[2\]: at = \[x, y\] inside the map \(5 x 3\)/);
    bad((p) => { p.maps.a.events[1].param = 3; }, /raw event \(type \/ param\)/);
    bad((p) => { p.maps.a.legend.x = { tile: 'floor', events: [{ type: 128, param: 1 }] }; }, /events in the legend are not used any more/);
    bad((p) => { p.maps.b.events[0].changes[0].tiles = ['floor', 'lava']; }, /changes\[1\]\.tiles: unknown tile "lava"/);
    bad((p) => { delete p.maps.b.events[0].sets_flag; }, /a switch needs sets_flag/);
    bad((p) => { p.maps.a.events[0].trigger = 'use'; }, /a link event has trigger "enter"/);
    bad((p) => { p.texts.hello.text = 'back\\slash'; }, /texts\.hello: character "\\\\" cannot be shown/);
    bad((p) => { p.flags.f.start = 1; }, /flags\.f\.start: true or false expected/);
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
    assert.deepEqual(pr.usedBy('map', 'a'), [['game', 'start_map'], ['maps', 'b', 'events', 0, 'changes', 0, 'map']]);
    assert.deepEqual(pr.usedBy('map', 'b'), [['maps', 'a', 'events', 0, 'map']]);
    assert.deepEqual(pr.usedBy('text', 'hello'), [['maps', 'a', 'events', 1, 'text'], ['maps', 'b', 'events', 0, 'text']]);
    assert.deepEqual(pr.usedBy('flag', 'f'), [['maps', 'a', 'events', 1, 'needs_flag'], ['maps', 'b', 'events', 0, 'sets_flag']]);
    assert.deepEqual(pr.usedBy('tileset', 'ts'), [['maps', 'a', 'tileset'], ['maps', 'b', 'tileset']]);
    assert.deepEqual(pr.usedBy('tile', 'ts.floor'), [['maps', 'a', 'legend', '.'], ['maps', 'a', 'legend', 'x'], ['maps', 'b', 'outside'], ['maps', 'b', 'legend', '.'],
      ['maps', 'b', 'events', 0, 'changes', 0, 'tiles', 0]]);
    const before = pr.toToml();
    pr.rename('map', 'a', 'start');
    assert.deepEqual(Object.keys(pr.data.maps), ['start', 'b']);
    assert.equal(pr.data.game.start_map, 'start');
    pr.rename('tile', 'ts.floor', 'ground');
    assert.equal(pr.data.maps.b.outside, 'ground');
    assert.equal(pr.data.maps.start.legend.x, 'ground');
    assert.deepEqual(pr.data.maps.b.events[0].changes[0], { map: 'start', at: [3, 1], tiles: ['ground', 'wall'] });
    assert.deepEqual(Object.keys(pr.data.tilesets.ts), ['wall', 'ground']);
    pr.rename('tileset', 'ts', 'dungeon');
    pr.rename('map', 'b', 'second');
    assert.equal(pr.data.maps.start.events[0].map, 'second');
    pr.rename('text', 'hello', 'greeting');
    pr.rename('flag', 'f', 'door');
    assert.deepEqual([pr.data.maps.start.events[1].text, pr.data.maps.second.events[0].text, pr.data.maps.start.events[1].needs_flag], ['greeting', 'greeting', 'door']);
    assert.deepEqual(Object.keys(pr.data.texts), ['greeting']);
    assert.deepEqual(pr.comments['["maps","second","dir"]'], { after: ' w' });
    assert.deepEqual(pr.validate(), []);
    assert.deepEqual(P.mapOf(pr.data, 'start').cells, P.mapOf(P.parse(SMALL), 'a').cells);
    assert.throws(() => pr.rename('map', 'start', 'second'), /exists already/);
    assert.throws(() => pr.rename('map', 'start', '9'), /id must start/);
    for (let i = 0; i < 6; i++) assert.ok(pr.undo());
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

describe('events, texts, flags, game.res (dbewres.js, E2)', () => {
  test('E2 upgrade of the E1 demo: the link events give the rows of the former DATA lines 650 ... (build 041)', () => {
    const p = P.parse(readFileSync(GAME, 'utf8'));
    const c = R.compile(p);
    const rows = c.events.filter((e) => e.kind === 'link').map((e) => [e.map, ...e.row.slice(6)].filter((_, i) => i !== 5 || true));
    const got = rows.map((r) => [r[0], r[1], r[2], r[3], r[4], r[5]].join(',')).sort();
    // L.linkData of demo-vector/game.toml before E2 (HEAD 1a4bd29): 651 ... 658 data map, cell, target map, cell, dir, kind
    const old = ['0,60,2,21,1,0', '2,20,0,61,1,1', '0,8,1,22,3,1', '1,23,0,28,2,0', '0,262,2,56,255,2', '2,56,0,262,255,3', '0,169,1,57,255,3', '1,57,0,169,255,2'].sort();
    assert.deepEqual(got, old);
    assert.deepEqual(c.arrays.ma, ['demo.dmp', 'up.dmp', 'down.dmp']);
  });
  test('toE2: type-128 pairs -> link events with the target of links(), enemy events -> monster placeholders', () => {
    const e1 = P.parse(SMALL.replace(/\[\[maps\.a\.events\]\][^]*?(?=\n\[maps\.b\])/, '').replace(/\[\[maps\.b\.events\]\][^]*$/, '')
      .replace('"x" = "floor"', '"x" = { tile = "floor", events = [{ type = 128, param = 1 }] }')
      .replace("#...#\n#####\n'''\n\n[maps.a.legend]", "#.x.#\n#####\n'''\n\n[maps.a.legend]")
      .replace("#.#\n###\n'''\n\n[maps.b.legend]\n\"#\" = \"wall\"\n\".\" = \"floor\"", "#x#\n###\n'''\n\n[maps.b.legend]\n\"#\" = \"wall\"\n\".\" = \"floor\"\n\"x\" = { tile = \"floor\", events = [{ type = 128, param = 1 }] }"), { validate: false });
    e1.maps.a.events = [{ at: [3, 1], type: 'enemy', param: 2 }];
    const p = toE2(e1);
    assert.deepEqual(p.maps.a.events, [{ at: [2, 1], kind: 'link', map: 'b', to: [1, 1], dir: 'keep', link: 'ladder_down' }, { at: [3, 1], kind: 'monster', param: 2 }]);
    assert.deepEqual(p.maps.b.events, [{ at: [1, 1], kind: 'link', map: 'a', to: [2, 1], dir: 'keep', link: 'ladder_down' }]);
    assert.equal(p.maps.a.legend.x, 'floor');
    assert.deepEqual(P.validate(p), []);
    const bad = structuredClone(e1);
    bad.maps.a.legend.x.events.push({ type: 3, param: 1 });
    assert.throws(() => toE2(bad), /raw event other than a level link/);
  });
  test('compile: arrays, DMP records, problems', () => {
    const p = P.parse(SMALL);
    const c = R.compile(p);
    assert.deepEqual(c.arrays.tx, ['hello world']);
    assert.deepEqual(c.arrays.fl, [1]);
    assert.deepEqual(c.arrays.eo, [0, 2, 3]);
    assert.deepEqual(c.arrays.ev, [
      [4, 1, 0, -1, -1, 0, 7, 1, 4, 255, 2],            // link: map b, cell 4 (1,1 in 3 wide), keep, ladder down
      [1, 2, 0, 0, -1, 0, 8, 0, 0, 0, 0],               // text (use), needs flag 0, text 0
      [5, 2, 0, -1, 0, 1, 4, 0, 1, 0, 0]]);             // switch (use), sets flag 0, change 0, 1 change, text 0
    assert.deepEqual(c.arrays.ch, [[0, 8, 1, 0]]);      // map a, cell 8 (3,1), floor (1) <-> wall (0)
    assert.deepEqual(c.arrays.ma, ['a.dmp', 'b.dmp']);
    assert.deepEqual(R.dmpEvents(p, 'a'), [{ at: [2, 1], type: 4, param: 0 }, { at: [3, 1], type: 1, param: 1 }]);
    assert.deepEqual(c.problems, []);
    const q = structuredClone(p);
    q.texts.hello.text = 'x'.repeat(40);
    q.flags.unused = { start: false };
    assert.deepEqual(R.compile(q).problems.map((x) => x.msg), ['flags.unused: not used by any event']);
  });
  test('game.res bytes: header for the DIM line, integers hi / lo first index fastest, texts with 2 spare bytes', () => {
    const c = R.compile(P.parse(SMALL));
    const b = R.resBytes(c);
    assert.deepEqual([...b.slice(0, 4)], [0x44, 0x52, 1, 11]);
    // entries: tx$ (T, X+$80, 1 dim, max 0), fl% (F+$80, L+$80), ev% (2 dims: 2, 10), eo% (max 2), ch% (0, 3), ma$ (max 1)
    assert.deepEqual([...b.slice(4, 34)], [0x54, 0xD8, 1, 0, 0, 0xC6, 0xCC, 1, 0, 0, 0xC5, 0xD6, 2, 2, 10, 0xC5, 0xCF, 1, 2, 0, 0xC3, 0xC8, 2, 0, 3, 0x4D, 0xC1, 1, 1, 0]);
    // E3: in$ (I, N+$80, max 0), it% (I+$80, T+$80, 2 dims: 0, 1), ix$ (2 dims: 0, 0), sa% (max 0), sf$ (max 0)
    assert.deepEqual([...b.slice(34, 59)], [0x49, 0xCE, 1, 0, 0, 0xC9, 0xD4, 2, 0, 1, 0x49, 0xD8, 2, 0, 0, 0xD3, 0xC1, 1, 0, 0, 0x53, 0xC6, 1, 0, 0]);
    let o = 59;
    const hello = R.petText('hello world');
    assert.deepEqual([...b.slice(o, o + 14)], [11, ...hello, 0, 0]); o += 14;
    assert.deepEqual([...b.slice(o, o + 2)], [0, 1]); o += 2;                   // fl%(0) = 1
    assert.deepEqual([...b.slice(o, o + 6)], [0, 4, 0, 1, 0, 5]); o += 6;       // ev%(0..2, 0): kinds 4, 1, 5 (first index fastest)
    o += 2 * 3 * 10;
    assert.deepEqual([...b.slice(o, o + 6)], [0, 0, 0, 2, 0, 3]); o += 6;       // eo%
    assert.deepEqual([...b.slice(o, o + 8)], [0, 0, 0, 8, 0, 1, 0, 0]); o += 8; // ch%(0, 0 ... 3)
    assert.deepEqual([...b.slice(o, o + 16)], [5, 0x41, 0x2E, 0x44, 0x4D, 0x50, 0, 0, 5, 0x42, 0x2E, 0x44, 0x4D, 0x50, 0, 0]); o += 16;
    // no items, no sprite sets: in$(0) = "", it%(0, 0) = 0, it%(0, 1) = -1 (no set), ix$(0, 0) = "", sa%(0) = 0, sf$(0) = ""
    assert.deepEqual([...b.slice(o)], [0, 0, 0, 0, 0, 0xFF, 0xFF, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.equal(R.arrayBytes(c), (7 + 3) + (7 + 2) + (9 + 2 * 33) + (7 + 6) + (9 + 8) + (7 + 6) + (7 + 3) + (9 + 4) + (9 + 3) + (7 + 2) + (7 + 3));
    const prg = R.resPrg(c, 0x6878);
    assert.deepEqual([...prg.slice(0, 2)], [0x78, 0x68]);
  });
  test('texts: screen codes', () => {
    assert.deepEqual(R.petText('Ab 1!'), [65, 66, 32, 49, 33]);
    assert.equal(R.petText('a_b'), null);
  });
  test('layout: game.res behind the sprite set, in the budget; checks', () => {
    const p = P.parse(readFileSync(GAME, 'utf8'));
    const lay = L.layout(p, { resolve: (r) => new Uint8Array(readFileSync(join(dirname(GAME), r))) });
    assert.equal(lay.mem.res, lay.mem.sw + lay.sws.reduce((n, [, s]) => n + s.content.length, 0));   // E3: all sets packed
    assert.equal(lay.mem.end, lay.mem.res + lay.mem.resLen);
    assert.equal(lay.res.prg.length - 2, lay.mem.resLen);
    assert.deepEqual(lay.errors, []);
  });
});

describe('items (dbewres.js, E3)', () => {
  /** SMALL with two items, extra fields, a sprite set, an item on the floor, a lock by item and a give event. */
  const items = () => {
    const p = P.parse(SMALL);
    p.game.item_fields = [{ name: 'damage', type: 'int', default: 1 }, { name: 'info', type: 'text', default: '' }, { name: 'heal', type: 'int' }];
    p.sprites = { s0: { png: 'x.png', phases: 1, scales: [2], height: 0.5, image: [] }, k: { png: 'x.png', phases: 1, scales: [2], height: 0.2, image: [] } };
    p.items = { key: { name: 'old key', kind: 'key', sprite: 'k', info: 'opens' }, sword: { kind: 'weapon', damage: 5 } };
    p.maps.a.legend.x = { tile: 'floor', item: 'key' };
    p.maps.a.tiles = p.maps.a.tiles.replace('#...#', '#..x#');
    p.maps.b.events.push({ at: [1, 1], kind: 'lock', item: 'key', consume: true, text: 'hello' }, { at: [1, 1], kind: 'give', item: 'sword' });
    return p;
  };
  test('valid; legend item by id -> content byte = item number; arrays in$ it% ix$ sa% sf$; lock / give rows', () => {
    const p = items();
    assert.deepEqual(P.validate(p), []);
    assert.equal(P.mapOf(p, 'a').content[1 * 5 + 3], 1);   // key = first item
    const c = R.compile(p, { spriteAt: { s0: 0x5000, k: 0x5800 } });
    assert.deepEqual(c.arrays.in, ['', 'old key', 'sword']);   // name defaults to the id
    assert.deepEqual(c.arrays.it, [[0, -1, 0, 0], [4, 1, 1, 0], [1, -1, 5, 0]]);   // kind, set, damage (default 1), heal (default 0)
    assert.deepEqual(c.arrays.ix, [[''], ['opens'], ['']]);
    assert.deepEqual(c.arrays.sa, [0x5000, 0x5800]);
    assert.deepEqual(c.arrays.sf, ['s0.sw', 'k.sw']);
    assert.deepEqual(c.events.filter((e) => e.map === 1).map((e) => e.row.slice(7)), [[0, 1, 0, 0], [-1, 0, 1, 1], [2, -1, 0, 0]]);
    assert.deepEqual(c.events.filter((e) => e.map === 1).map((e) => e.row[0]), [5, 7, 10]);
    const d = R.dims(c);
    assert.deepEqual([d.in, d.it, d.ix, d.sa, d.sf], [[2, 0], [2, 3], [2, 0], [1, 0], [1, 0]]);
    // ix$ is the only 2-dimensional string array: two text fields -> elements in BASIC order (first index fastest)
    const q = items();
    q.game.item_fields.push({ name: 'note', type: 'text', default: 'n' });
    const cq = R.compile(q), b = R.resBytes(cq);
    const s = [...b].map((x) => String.fromCharCode(x)).join('');
    assert.ok(s.includes('\x00\x00\x00\x05OPENS\x00\x00\x00\x00\x00\x00\x00\x00\x01N\x00\x00\x01N\x00\x00'));   // k = 0: '', OPENS, ''; k = 1: '' (item 0), N, N
  });
  test('validation messages', () => {
    const bad = (f, re) => { const p = items(); f(p); const errs = P.validate(p); assert.ok(errs.some((x) => re.test(x)), `${re}: ${errs.join(' | ')}`); };
    bad((p) => { p.items.key.kind = 'food'; }, /items\.key\.kind "food": weapon, armour/);
    bad((p) => { p.items.key.sprite = 'nope'; }, /items\.key\.sprite: unknown sprite set "nope"/);
    bad((p) => { p.items.key.power = 3; }, /items\.key: unknown key "power" \(no such extra field/);
    bad((p) => { p.items.key.damage = 'x'; }, /items\.key\.damage: integer/);
    bad((p) => { p.items.key.info = 3; }, /items\.key\.info: text/);
    bad((p) => { p.game.item_fields.push({ name: 'kind', type: 'int' }); }, /a fixed field of the items/);
    bad((p) => { p.game.item_fields.push({ name: 'damage', type: 'int' }); }, /"damage": duplicate/);
    bad((p) => { p.game.item_fields[0].type = 'float'; }, /\.type: "int" or "text" expected/);
    bad((p) => { p.maps.a.legend.x.item = 3; }, /item 3: an item id expected \(since E3/);
    bad((p) => { p.maps.a.legend.x.item = 'gold'; }, /legend "x": unknown item "gold"/);
    bad((p) => { p.maps.b.events[1].flag = 'f'; }, /a lock needs a flag or an item, not both/);
    bad((p) => { p.maps.b.events[2].item = 'gold'; }, /events\[3\]\.item: unknown item "gold"/);
    bad((p) => { for (let i = 0; i < 62; i++) p.items[`i${i}`] = { kind: 'misc' }; }, /64 items \(at most 63/);
  });
  test('usedBy / rename of items and sprites update the legend, the events and the floor sprites', () => {
    const pr = new P.Project(items());
    assert.deepEqual(pr.usedBy('item', 'key'), [['maps', 'a', 'legend', 'x', 'item'], ['maps', 'b', 'events', 1, 'item']]);
    assert.deepEqual(pr.usedBy('sprite', 'k'), [['items', 'key', 'sprite']]);
    pr.rename('item', 'key', 'rusty');
    assert.deepEqual(Object.keys(pr.data.items), ['rusty', 'sword']);   // order (= item numbers) kept
    assert.equal(pr.data.maps.a.legend.x.item, 'rusty');
    assert.equal(pr.data.maps.b.events[1].item, 'rusty');
    pr.rename('sprite', 'k', 'keypic');
    assert.equal(pr.data.items.rusty.sprite, 'keypic');
    assert.deepEqual(pr.validate(), []);
    pr.undo(); pr.undo();
    assert.deepEqual(pr.data, items());
  });
  test('the demo: items, item_fields written inline, round trip', () => {
    const text = readFileSync(GAME, 'utf8');
    assert.match(text, /^item_fields = \[\n  \{ name = "damage", type = "int", default = 0 \},$/m);
    const p = P.parse(text);
    const c = R.compile(p);
    assert.deepEqual(c.arrays.in, ['', 'rusty key', 'healing potion', 'short sword', 'leather armour', 'blue gem']);
    assert.deepEqual(c.arrays.it.map((r) => r.slice(0, 2)), [[0, -1], [4, 1], [3, 2], [1, 3], [2, -1], [5, 4]]);
    assert.deepEqual(R.itemSets(p).slice(0, 7), [0, 2, 3, 4, 0, 5, 0]);   // ITEMSET of the template: it%(i,1) + 1
  });
});
