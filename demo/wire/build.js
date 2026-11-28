#!/usr/bin/env node
// Wireframe demo (docs/specs/W1-wireframe.md): builds build/demo/wire/ with the disk dbew-demo.d81.
//   node demo/wire/build.js [--view FILE] [--nostyles] [--keys STRING]   (view default demo/wire/view.toml)
//   --nostyles  DWG without the [styles] table (until W2 exists in the assembly renderer)
//   --keys S    key hook build for tests: demo.bas takes the keys from S (W S A D Q E T, no X) instead of GETKEY and ends
//               with the debug cartridge ($D7FF = 0) when they are used up (disk dbew-demo-keys.d81)
// Files: boot (VDC-BASIC v3 boot loader with RUN"DEMO"), vdcbasic3, dbe0.2.stub, dbew.lib, dbew.lo, demo (demo.bas
// tokenized from $4001), demo.dmp ($4000), wire.dwg ($6000).
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import { tok, bootPrg, VDC, VERSION } from '../build.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
export const OUT = join(ROOT, 'build', 'demo', 'wire');

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status) throw new Error(`${cmd} ${args.join(' ')}: rc ${r.status}`);
}

/** Builds all files; returns {disk, files, cfg, dwg, map}. */
export function build({ view = join(HERE, 'view.toml'), out = OUT, nostyles = false, keys = null, disk: diskName = null, libs = true } = {}) {
  mkdirSync(out, { recursive: true });
  if (libs) {                                           // libs = false: use the existing build/dbe*.stub and build/wire/dbew.lib
    sh('sh', [join(ROOT, 'engine', 'build.sh')]);
    sh('sh', [join(ROOT, 'wire', 'build.sh')]);
  }
  const cfg = W.parseWire(readFileSync(view, 'utf8'));
  if (nostyles) cfg.styles = null;
  const dwg = W.bakeDwg(cfg);
  if (cfg.load !== 0x6000) throw new Error(`demo.bas expects the DWG at $6000 (load = ${cfg.load})`);
  const m = M.loadsToml(readFileSync(join(ROOT, 'demo', 'demo.toml'), 'utf8'), 'demo.toml');
  const files = { 'demo.dmp': join(out, 'demo.dmp'), 'wire.dwg': join(out, 'wire.dwg') };
  writeFileSync(files['demo.dmp'], M.toDmp(m, 0x4000));
  writeFileSync(files['wire.dwg'], dwg.bytes);
  const prog = join(out, 'demo.prg');
  let bas = join(HERE, 'demo.bas');
  if (keys !== null) {
    bas = join(out, 'demo-keys.bas');
    writeFileSync(bas, keyHook(readFileSync(join(HERE, 'demo.bas'), 'utf8'), keys));
  }
  tok(bas, prog, '0x4001');
  const boot = bootPrg(out);
  const disk = join(out, diskName || (keys !== null ? 'dbew-demo-keys.d81' : 'dbew-demo.d81'));
  if (existsSync(disk)) rmSync(disk);
  sh('c1541', ['-format', 'dbew demo,01', 'd81', disk, '-write', boot, 'boot', '-write', join(VDC, 'vdcbasic3.bin'), 'vdcbasic3',
    '-write', join(ROOT, 'build', `dbe${VERSION}.stub`), `dbe${VERSION}.stub`,
    '-write', join(ROOT, 'build', 'wire', 'dbew.lib'), 'dbew.lib', '-write', join(ROOT, 'build', 'wire', 'dbew.lo'), 'dbew.lo', '-write', prog, 'demo',
    ...Object.entries(files).flatMap(([n, p]) => ['-write', p, n])]);
  return { disk, files, cfg, dwg, map: m };
}

/** Key hook: line 2000 reads the next key of the list (ks$), the end of the list ends VICE/Z64K through $D7FF. */
function keyHook(text, keys) {
  return text.replace('2000 poke 208,0:getkey k$', `2000 if ki>len(ks$) then bank 15:wait 54784,32:wait 54784,32,32:wait 54784,32:wait 54784,32,32:poke dec("d7ff"),0:end\n2005 k$=mid$(ks$,ki,1):ki=ki+1`)
    .replace('1 poke 57,0:poke 58,64:clr:trap 9000', `1 poke 57,0:poke 58,64:clr:trap 9000:ks$="${keys}":ki=1`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const a = process.argv.slice(2);
  const view = a.includes('--view') ? a[a.indexOf('--view') + 1] : undefined;
  const r = build({ view, nostyles: a.includes('--nostyles'), keys: a.includes('--keys') ? a[a.indexOf('--keys') + 1] : null });
  console.log(`${r.disk}: DWG ${r.dwg.info.total} bytes, ${r.cfg.widthPx} x ${r.cfg.height}`);
}
