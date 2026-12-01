#!/usr/bin/env node
// Wireframe demo (docs/specs/W1-wireframe.md): builds build/demo/wire/ with the disk dbew-demo.d81.
//   node demo/wire/build.js [--view FILE] [--nostyles] [--keys STRING]   (view default demo/wire/view.toml)
//   --nosprites no goblins: demo.bas without the @S: lines (W3 sprite set, SPRITESET, object list); default: sprites on, goblin.sw
//               ($4800, built from build/demo/art/goblin.png which this script generates with DBE's makeGoblinPng) on the disk
//   --nostyles  DWG without the [styles] table (until W2 exists in the assembly renderer)
//   --nocolor   DWG without the [color] table (W5 depth colours; the view then stays white on black)
//   --blitz     Blitz! compilation (improved runtime, --fastmath auto; disk dbew-demo-blitz.d81)
//   --keys S    key hook build for tests: demo.bas takes the keys from S (W S A D Q E T, no X) instead of GETKEY and ends
//               with the debug cartridge ($D7FF = 0) when they are used up (disk dbew-demo-keys.d81)
// Files: boot (VDC-BASIC v3 boot loader with RUN"DEMO"), vdcbasic3, dbe0.2.stub, dbew.lib, dbew.lo, dbew.ini (set-up loader), dbew.x (bank 1 $2000), demo (demo.bas
// tokenized from $4001), demo.dmp ($4000), wire.dwg ($6000).
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as W from '../../tools/js/core/wire.js';
import * as SW from '../../tools/js/core/wspr.js';
import { makeGoblinPng } from '../build.js';
import * as M from '../../tools/js/core/map.js';
import { tok, bootPrg, VDC, VERSION, findNode, findBlitzc } from '../build.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
export const OUT = join(ROOT, 'build', 'demo', 'wire');
export const LIBDIR = process.env.DBEW_BUILD || join(ROOT, 'build', 'wire');   // dbew.lib / dbew.lo / dbew.ini / wlib.lbl (env DBEW_BUILD: another build)

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status) throw new Error(`${cmd} ${args.join(' ')}: rc ${r.status}`);
}

/** Builds all files; returns {disk, files, cfg, dwg, map}. */
export function build({ view = join(HERE, 'view.toml'), out = OUT, nostyles = false, nocolor = false, keys = null, disk: diskName = null, libs = true, sprites = true, trapexit = false, blitz = false } = {}) {
  mkdirSync(out, { recursive: true });
  if (libs) {                                           // libs = false: use the existing build/dbe*.stub and build/wire/dbew.lib
    sh('sh', [join(ROOT, 'engine', 'build.sh')]);
    sh('sh', [join(ROOT, 'wire', 'build.sh')]);
  }
  const cfg = W.parseWire(readFileSync(view, 'utf8'));
  if (nostyles) cfg.styles = null;
  if (nocolor) cfg.color = null;
  const dwg = W.bakeDwg(cfg);
  if (cfg.load !== 0x6000) throw new Error(`demo.bas expects the DWG at $6000 (load = ${cfg.load})`);
  // the wireframe view draws no floor, so the abyss of the chamber (x 14-17, y 8-9) would look like free floor: in the wire
  // demo it is walkable floor (user decision 2026-11-29)
  const mapText = readFileSync(join(ROOT, 'demo', 'demo.toml'), 'utf8');
  const wireMap = mapText.replace('":" = "abyss"', '":" = "corridor"');
  if (wireMap === mapText) throw new Error('demo.toml: legend ":" = "abyss" not found');
  const m = M.loadsToml(wireMap, 'demo.toml');
  const files = { 'demo.dmp': join(out, 'demo.dmp'), 'wire.dwg': join(out, 'wire.dwg') };
  let sw = null;
  if (sprites) {                                        // goblin set: png from the DBE demo build, SW v1 at $4800
    const png = join(ROOT, 'build', 'demo', 'art', 'goblin.png');
    mkdirSync(dirname(png), { recursive: true });
    makeGoblinPng(png);
    const tomlPath = join(HERE, 'goblin.toml');
    sw = SW.buildSw(readFileSync(tomlPath, 'utf8'), (p) => { const f = join(dirname(tomlPath), p); return existsSync(f) ? new Uint8Array(readFileSync(f)) : null; });
    files['goblin.sw'] = join(out, 'goblin.sw');
    writeFileSync(files['goblin.sw'], sw.bytes);
  }
  writeFileSync(files['demo.dmp'], M.toDmp(m, 0x4000));
  writeFileSync(files['wire.dwg'], dwg.bytes);
  const prog = join(out, 'demo.prg');
  let text = readFileSync(join(HERE, 'demo.bas'), 'utf8')
    .split('\n').filter((l) => !(sprites ? l.startsWith('@N:') : l.startsWith('@S:'))).map((l) => l.replace(/^@[SN]:/, '')).join('\n');
  if (keys !== null) text = keyHook(text, keys);
  if (trapexit) {                                       // tests: an error ends the emulator through the debug cartridge: exit code = BASIC error number (9000) or 100 + a / ds (9100)
    text = text.replace('9000 trap:slow:', '9000 trap:slow:bank 15:poke dec("d7ff"),er:').replace('9100 trap:slow:', '9100 trap:slow:bank 15:poke dec("d7ff"),100+a:');
  }
  const bas = join(out, 'demo-prep.bas');
  writeFileSync(bas, text);
  if (blitz) compileBlitz(out, bas, prog);
  else tok(bas, prog, '0x4001');
  const boot = bootPrg(out);
  const disk = join(out, diskName || `dbew-demo${keys !== null ? '-keys' : ''}${blitz ? '-blitz' : ''}.d81`);
  if (existsSync(disk)) rmSync(disk);
  sh('c1541', ['-format', 'dbew demo,01', 'd81', disk, '-write', boot, 'boot', '-write', join(VDC, 'vdcbasic3.bin'), 'vdcbasic3',
    '-write', join(ROOT, 'build', `dbe${VERSION}.stub`), `dbe${VERSION}.stub`,
    '-write', join(LIBDIR, 'dbew.lib'), 'dbew.lib', '-write', join(LIBDIR, 'dbew.lo'), 'dbew.lo', '-write', join(LIBDIR, 'dbew.ini'), 'dbew.ini', '-write', join(LIBDIR, 'dbew.x'), 'dbew.x', '-write', prog, 'demo',
    ...Object.entries(files).flatMap(([n, p]) => ['-write', p, n])]);
  return { disk, files, cfg, dwg, map: m, sw, sprites };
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

/** Key hook: line 2000 reads the next key of the list (ks$), the end of the list ends VICE/Z64K through $D7FF. */
function keyHook(text, keys) {
  if (!/^2000 getkey k\$$/m.test(text) || !/^1 poke 57,0:poke 58,\d+:clr:trap 9000$/m.test(text)) {
    throw new Error('keyHook: lines 1 / 2000 of demo.bas changed, the key hook would not apply (the program would wait for keys)');
  }
  return text.replace('2000 getkey k$', `2000 if ki>len(ks$) then bank 15:wait 54784,32:wait 54784,32,32:wait 54784,32:wait 54784,32,32:poke dec("d7ff"),0:end\n2005 k$=mid$(ks$,ki,1):ki=ki+1`)
    .replace(/^1 (poke 57,0:poke 58,\d+:clr:trap 9000)$/m, (l) => `${l}:ks$="${keys}":ki=1`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const a = process.argv.slice(2);
  const view = a.includes('--view') ? a[a.indexOf('--view') + 1] : undefined;
  const r = build({ view, nostyles: a.includes('--nostyles'), nocolor: a.includes('--nocolor'), sprites: !a.includes('--nosprites'), keys: a.includes('--keys') ? a[a.indexOf('--keys') + 1] : null, blitz: a.includes('--blitz') });
  console.log(`${r.disk}: DWG ${r.dwg.info.total} bytes, ${r.cfg.widthPx} x ${r.cfg.height}${r.cfg.color ? ', colours' : ''}`);
}
