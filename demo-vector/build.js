#!/usr/bin/env node
// Vector demo game (demo-vector/README.md; started 2026-11-29 as a copy of demo/wire at tag dbew-0.1): builds
// build/demo-vector/ with the disk vector-demo-NNN.d81 (NNN = build index, see below).
//   node demo-vector/build.js [--view FILE] [--nostyles] [--keys STRING]   (view default demo-vector/view.toml, maps MAPS below)
//   --nosprites no goblins: demo.bas without the @S: lines (W3 sprite set, SPRITESET, object list); default: sprites on, goblin.sw
//               (placed by the data packing below, built from build/demo/art/goblin.png which this script generates with DBE's makeGoblinPng) on the disk
//   --nostyles  DWG without the [styles] table (until W2 exists in the assembly renderer)
//   --nocolor   DWG without the [color] table (W5 depth colours; the view then stays white on black)
//   --blitz     Blitz! compilation (improved runtime, --fastmath auto; disk vector-demo-blitz-NNN.d81)
// Build index (user request 2026-11-29): every build from the command line gets the next index (counter in
// demo-vector/.build-index, not in git, survives a deleted build/); it is in the disk file name and the disk name
// ("vector demo NNN"). Test builds (build() from vice_demo.js: key hook, trap exit) keep their fixed names.
//   --keys S    key hook build for tests: demo.bas takes the keys from S (W S A D Q E T, no X) instead of GETKEY and ends
//               with the debug cartridge ($D7FF = 0) when they are used up (disk vector-demo-keys.d81)
// Files: boot (VDC-BASIC v3 boot loader with RUN"DEMO"), vdcbasic3, dbe0.2.stub, dbe0.2.keys (keyboard helper), dbew.lib, dbew.lo, dbew.ini (set-up loader), dbew.x (bank 1 $2000), dbew.am (automap module, bank 1 right behind dbew.x; the address follows from the build), demo (demo.bas
// tokenized from $4001), demo.dmp / up.dmp / down.dmp (the levels, map.toml / map-up.toml / map-down.toml, one common DMP slot), wire.dwg. The bank 1 data (DWG, DMP slot, sprite set) is packed behind dbew.am; the addresses are generated (line 16 of demo.bas).
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as W from '../tools/js/core/wire.js';
import * as SW from '../tools/js/core/wspr.js';
import * as M from '../tools/js/core/map.js';
import { makeGoblinPng, tok, bootPrg, VDC, VERSION, findNode, findBlitzc } from '../demo/build.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
export const OUT = join(ROOT, 'build', 'demo-vector');
export const LIBDIR = process.env.DBEW_BUILD || join(ROOT, 'build', 'wire');   // dbew.lib / dbew.lo / dbew.ini / wlib.lbl (env DBEW_BUILD: another build)

/** Next build index (demo-vector/.build-index holds the last one). */
export function nextIndex() {
  const f = join(HERE, '.build-index');
  const n = (existsSync(f) ? parseInt(readFileSync(f, 'utf8'), 10) || 0 : 0) + 1;
  writeFileSync(f, `${n}\n`);
  return n;
}

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status) throw new Error(`${cmd} ${args.join(' ')}: rc ${r.status}`);
}

// Bank 1 data area of the game (memory plan phase 3, review 2 S2): it starts right behind dbew.am, which the lib links
// directly behind dbew.x (wlib.cfg AMAP); the frame buffer starts at $8000.
const DATA_END = 0x8000;
// VRAM slots for the levels' DMPs (VCOPY): free VRAM after the attributes of page 1, below the position-line font
const VSLOT_BASE = 36864, VSLOT_END = 40960;   // $9000-$9FFF (demo.bas line 100 fills $8000-$8FFF)

/** Builds all files; returns {disk, files, cfg, dwg, map}. */
export function build({ view = join(HERE, 'view.toml'), out = OUT, nostyles = false, nocolor = false, keys = null, disk: diskName = null, libs = true, sprites = true, trapexit = false, blitz = false, index = null } = {}) {
  mkdirSync(out, { recursive: true });
  if (libs) {                                           // libs = false: use the existing build/dbe*.stub and build/wire/dbew.lib
    sh('sh', [join(ROOT, 'engine', 'build.sh')]);
    sh('sh', [join(ROOT, 'wire', 'build.sh')]);
  }
  const cfg = W.parseWire(readFileSync(view, 'utf8'));
  if (nostyles) cfg.styles = null;
  if (nocolor) cfg.color = null;
  // bank 1 data area, packed (memory plan phase 3): behind dbew.am (load address + length of the file), the DWG, one DMP slot for
  // the largest level (all levels load there), the sprite set(s); the addresses go into demo.bas line 16 (@mem)
  const maps = MAPS.map(([f, src]) => [f, M.loadsToml(readFileSync(join(HERE, src), 'utf8'), src)]);
  const m = maps[0][1];
  const amf = readFileSync(join(LIBDIR, 'dbew.am'));
  const mem = { am: amf[0] | (amf[1] << 8) };
  mem.dwg = mem.am + amf.length - 2;
  cfg.load = mem.dwg;
  const dwg = W.bakeDwg(cfg);
  mem.dmp = mem.dwg + dwg.content.length;
  const dmps = maps.map(([f, mm]) => [f, M.toDmp(mm, mem.dmp)]);
  mem.dmpSlot = Math.max(...dmps.map(([, b]) => b.length - 2));
  mem.sw = mem.dmp + mem.dmpSlot;
  const files = { 'wire.dwg': join(out, 'wire.dwg') };
  for (const [f, b] of dmps) { files[f] = join(out, f); writeFileSync(files[f], b); }
  let sw = null;
  if (sprites) {                                        // goblin set: png from the DBE demo build, SW v1 at mem.sw
    const png = join(ROOT, 'build', 'demo', 'art', 'goblin.png');
    mkdirSync(dirname(png), { recursive: true });
    makeGoblinPng(png);
    const tomlPath = join(HERE, 'goblin.toml');
    sw = SW.buildSw(readFileSync(tomlPath, 'utf8'), (p) => { const f = join(dirname(tomlPath), p); return existsSync(f) ? new Uint8Array(readFileSync(f)) : null; });
    sw.bytes[0] = mem.sw & 255; sw.bytes[1] = mem.sw >> 8;   // SW content has no absolute addresses: only the load address moves
    files['goblin.sw'] = join(out, 'goblin.sw');
    writeFileSync(files['goblin.sw'], sw.bytes);
  }
  mem.end = mem.sw + (sw ? sw.content.length : 0);
  if (mem.end > DATA_END) throw new Error(`bank 1 data area overflow: ends at $${mem.end.toString(16)} (limit $${DATA_END.toString(16)})`);
  mem.free = DATA_END - mem.end;
  writeFileSync(files['wire.dwg'], dwg.bytes);
  const prog = join(out, 'demo.prg');
  let text = readFileSync(join(HERE, 'demo.bas'), 'utf8')
    .split('\n').filter((l) => !(sprites ? l.startsWith('@N:') : l.startsWith('@S:'))).map((l) => l.replace(/^@[SN]:/, '')).join('\n');
  if (!/^650 data @links$/m.test(text)) throw new Error('demo.bas: line 650 (link table placeholder) missing');
  if (!/^16 @mem$/m.test(text)) throw new Error('demo.bas: line 16 (memory layout placeholder) missing');
  // VRAM slots of the levels (VCOPY, demo.bas 7010-7016): one DMP slot per level from 36864 ($9000, behind the area
  // line 100 fills), below the font at 40960
  if (VSLOT_BASE + maps.length * mem.dmpSlot > VSLOT_END) throw new Error(`VRAM level slots: ${maps.length} x ${mem.dmpSlot} bytes do not fit in ${VSLOT_BASE}-${VSLOT_END - 1}`);
  text = text.replace(/^16 @mem$/m, `16 md=${mem.dmp}:mg=${mem.dwg}:ms=${mem.sw}:vb=${VSLOT_BASE}:vl=${mem.dmpSlot}`);
  text = text.replace(/^650 data @links$/m, linkData(maps));
  if (keys !== null) text = keyHook(text, keys);
  if (trapexit) {                                       // tests: an error ends the emulator through the debug cartridge: exit code = BASIC error number (9000) or 100 + a / ds (9100)
    text = text.replace('9000 trap:slow:', '9000 trap:slow:bank 15:poke dec("d7ff"),er:').replace('9100 trap:slow:', '9100 trap:slow:bank 15:poke dec("d7ff"),100+a:');
  }
  const bas = join(out, 'demo-prep.bas');
  writeFileSync(bas, text);
  if (blitz) compileBlitz(out, bas, prog);
  else tok(bas, prog, '0x4001');
  const boot = bootPrg(out);
  const nnn = index === null ? '' : String(index).padStart(3, '0');
  const disk = join(out, diskName || `vector-demo${keys !== null ? '-keys' : ''}${blitz ? '-blitz' : ''}${nnn ? `-${nnn}` : ''}.d81`);
  if (existsSync(disk)) rmSync(disk);
  sh('c1541', ['-format', `vector demo${nnn ? ` ${nnn}` : ''},01`, 'd81', disk, '-write', boot, 'boot', '-write', join(VDC, 'vdcbasic3.bin'), 'vdcbasic3',
    '-write', join(ROOT, 'build', `dbe${VERSION}.stub`), `dbe${VERSION}.stub`,
    '-write', join(ROOT, 'build', `dbe${VERSION}.keys`), `dbe${VERSION}.keys`,
    '-write', join(LIBDIR, 'dbew.lib'), 'dbew.lib', '-write', join(LIBDIR, 'dbew.lo'), 'dbew.lo', '-write', join(LIBDIR, 'dbew.ini'), 'dbew.ini', '-write', join(LIBDIR, 'dbew.x'), 'dbew.x', '-write', join(LIBDIR, 'dbew.am'), 'dbew.am', '-write', prog, 'demo',
    ...Object.entries(files).flatMap(([n, p]) => ['-write', p, n])]);
  return { disk, files, cfg, dwg, map: m, maps, sw, sprites, index, mem };
}

/** Maps of the demo: DMP file on the disk (all load into the one DMP slot, mem.dmp), TOML source; index 0 = the main level (start). */
export const MAPS = [['demo.dmp', 'map.toml'], ['up.dmp', 'map-up.toml'], ['down.dmp', 'map-down.toml']];
const LINK = 128;                                       // event type of a level link (param = link number, 1 ... 255)

/**
 * Level links (2026-11-30): every link number occurs in exactly two maps (one event of type 128 each). Entry per link
 * end: map, cell, target map, target cell, target direction. Target: a walkable cell (ladder) is itself the target, the
 * direction stays (255); a SOLID cell (stairs, a wall tile) has exactly one walkable neighbour, the target, facing away
 * from the stairs. Returns the DATA lines 650 ... (map names, then the entries).
 */
export function linkData(maps) {
  const rows = links(maps).map((l) => [l.map, l.cell, l.tmap, l.tcell, l.tdir, l.kind]);
  const lines = [`650 data ${maps.length},${maps.map(([f]) => `"${f}"`).join(',')},${rows.length}`];
  rows.forEach((r, n) => lines.push(`${651 + n} data ${r.join(',')}`));
  if (rows.length > 48) throw new Error('too many level links');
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

/** Blitz! compilation (image 2 at $4001, improved runtime, fast math auto) of the prepared listing bas into prog. */
function compileBlitz(out, bas, prog) {
  const node = findNode(), blitzc = findBlitzc();
  if (!blitzc) throw new Error('blitzc not found (BLITZC)');
  const prep = join(out, 'demo-blitz.bas'), src = join(out, 'demo-blitz-src.prg'), cdir = join(out, 'blitz');
  sh('python3', ['-B', join(VDC, 'test', 'blitzprep.py'), bas, prep]);
  tok(prep, src);
  rmSync(cdir, { recursive: true, force: true });
  const c = spawnSync(node, [blitzc, src, cdir, '--name', 'DEMO', '--runtime', 'improved', '--fastmath', 'auto'], { encoding: 'utf8' });
  const cprg = join(cdir, 'c.prg');
  const b = existsSync(cprg) ? readFileSync(cprg) : null;
  if (c.status || !b || b[0] !== 0x01 || b[1] !== 0x40) throw new Error(`Blitz! compiler rc ${c.status}: ${(c.stdout || '').trim()} ${(c.stderr || '').trim()}`);
  console.log((c.stdout || '').trim());
  writeFileSync(prog, b);
}

/** Key hook: lines 2000 (main loop) and 6950 (level question, if present) read the next key of the list (ks$); the end
 *  of the list ends VICE/Z64K through $D7FF. */
function keyHook(text, keys) {
  if (!/^2000 getkey k\$$/m.test(text) || !/^1 poke 57,0:poke 58,\d+:clr:trap 9000$/m.test(text)) {
    throw new Error('keyHook: lines 1 / 2000 of demo.bas changed, the key hook would not apply (the program would wait for keys)');
  }
  const end = 'bank 15:wait 54784,32:wait 54784,32,32:wait 54784,32:wait 54784,32,32:poke dec("d7ff"),0:end';
  if (/getkey/.test(text.replace(/^2000 getkey k\$$/m, '').replace(/^6950 getkey k\$:return$/m, ''))) {
    throw new Error('keyHook: a getkey of demo.bas other than lines 2000 / 6950 (read keys through gosub 6950)');
  }
  if (/^6950 getkey k\$:return$/m.test(text)) text = text.replace('6950 getkey k$:return', `6950 if ki>len(ks$) then ${end}\n6955 k$=mid$(ks$,ki,1):ki=ki+1:return`);
  return text.replace('2000 getkey k$', `2000 if ki>len(ks$) then ${end}\n2005 k$=mid$(ks$,ki,1):ki=ki+1`)
    .replace(/^1 (poke 57,0:poke 58,\d+:clr:trap 9000)$/m, (l) => `${l}:ks$="${keys}":ki=1`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const a = process.argv.slice(2);
  const view = a.includes('--view') ? a[a.indexOf('--view') + 1] : undefined;
  const r = build({ view, nostyles: a.includes('--nostyles'), nocolor: a.includes('--nocolor'), sprites: !a.includes('--nosprites'), keys: a.includes('--keys') ? a[a.indexOf('--keys') + 1] : null, blitz: a.includes('--blitz'), index: nextIndex() });
  console.log(`build ${r.index}: ${r.disk}: DWG ${r.dwg.info.total} bytes, ${r.cfg.widthPx} x ${r.cfg.height}${r.cfg.color ? ', colours' : ''}`);
  { const x = (v) => '$' + v.toString(16).toUpperCase(), mm = r.mem; console.log(`bank 1 data: dbew.am ${x(mm.am)}, DWG ${x(mm.dwg)}, DMP slot ${x(mm.dmp)} (${mm.dmpSlot} bytes), sprite set ${x(mm.sw)}, end ${x(mm.end)}, ${mm.free} bytes free to $8000`); }
}
