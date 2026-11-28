#!/usr/bin/env node
// Wireframe demo (docs/specs/W1-wireframe.md): builds build/demo/wire/ with the disk dbew-demo.d81.
//   node demo/wire/build.js [--view FILE]     (default demo/wire/view.toml)
// Files: boot (VDC-BASIC v3 boot loader with RUN"DEMO"), vdcbasic3, dbe0.2.stub, dbew.lib, demo (demo.bas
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
export function build({ view = join(HERE, 'view.toml'), out = OUT } = {}) {
  mkdirSync(out, { recursive: true });
  sh('sh', [join(ROOT, 'engine', 'build.sh')]);
  sh('sh', [join(ROOT, 'wire', 'build.sh')]);
  const cfg = W.parseWire(readFileSync(view, 'utf8'));
  const dwg = W.bakeDwg(cfg);
  if (cfg.load !== 0x6000) throw new Error(`demo.bas expects the DWG at $6000 (load = ${cfg.load})`);
  const m = M.loadsToml(readFileSync(join(ROOT, 'demo', 'demo.toml'), 'utf8'), 'demo.toml');
  const files = { 'demo.dmp': join(out, 'demo.dmp'), 'wire.dwg': join(out, 'wire.dwg') };
  writeFileSync(files['demo.dmp'], M.toDmp(m, 0x4000));
  writeFileSync(files['wire.dwg'], dwg.bytes);
  const prog = join(out, 'demo.prg');
  tok(join(HERE, 'demo.bas'), prog, '0x4001');
  const boot = bootPrg(out);
  const disk = join(out, 'dbew-demo.d81');
  if (existsSync(disk)) rmSync(disk);
  sh('c1541', ['-format', 'dbew demo,01', 'd81', disk, '-write', boot, 'boot', '-write', join(VDC, 'vdcbasic3.bin'), 'vdcbasic3',
    '-write', join(ROOT, 'build', `dbe${VERSION}.stub`), `dbe${VERSION}.stub`,
    '-write', join(ROOT, 'build', 'wire', 'dbew.lib'), 'dbew.lib', '-write', prog, 'demo',
    ...Object.entries(files).flatMap(([n, p]) => ['-write', p, n])]);
  return { disk, files, cfg, dwg, map: m };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const a = process.argv.slice(2);
  const view = a.includes('--view') ? a[a.indexOf('--view') + 1] : undefined;
  const r = build({ view });
  console.log(`${r.disk}: DWG ${r.dwg.info.total} bytes, ${r.cfg.widthPx} x ${r.cfg.height}`);
}
