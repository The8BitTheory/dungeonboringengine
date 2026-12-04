#!/usr/bin/env node
// Tutorial game of the manual (docs/manual/, spec docs/specs/M1-manual.md 5): builds the steps tutorial/steps/NN-*.bas
// against the one project tutorial/game.toml with the generic builder tools/js/cli/dbew-build.js (--program).
//   node tutorial/build.js --step N [--blitz]   one step -> build/manual/tutorial-sN.d81 (--blitz: tutorial-sN-blitz.d81)
//   node tutorial/build.js --all                every step, then the collection disk build/manual/tutorial-NNN.d81
//   node tutorial/build.js                      same as --all
// The per-step disks boot straight into their step (RUN"BOOT" runs it as DEMO) and carry no build index. The
// collection disk holds the shared data and every step as STEP1 ... STEP8; its BOOT only installs VDC-BASIC, then the
// reader types RUN"STEP4" (the manual names the command per step). It gets the next build index (tutorial/.build-index,
// not in git) in its file name and disk name.
import { readFileSync, writeFileSync, existsSync, rmSync, copyFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as B from '../tools/js/cli/dbew-build.js';
import { tok, VDC, VERSION } from '../demo/build.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(HERE);
export const PROJECT = join(HERE, 'game.toml');
export const OUT = join(ROOT, 'build', 'manual');
/** steps.json: per step the listing, the chapter, the test tour and its checkpoints, the lines that differ. */
export const STEPS = JSON.parse(readFileSync(join(HERE, 'steps.json'), 'utf8'));
export const stepOf = (n) => {
  const s = STEPS.steps.find((x) => x.n === n);
  if (!s) throw new Error(`no step ${n} in tutorial/steps.json`);
  return s;
};

/** Builds step n (opts: blitz, libs); returns the builder result with disk = build/manual/tutorial-sN[-blitz].d81. */
export function buildStep(n, { blitz = false, libs = true } = {}) {
  const s = stepOf(n);
  const out = join(OUT, `s${n}${blitz ? '-blitz' : ''}`);
  const r = B.build({ project: PROJECT, program: join(HERE, 'steps', s.file), out, blitz, libs });
  const disk = join(OUT, `tutorial-s${n}${blitz ? '-blitz' : ''}.d81`);
  copyFileSync(r.disk, disk);
  rmSync(r.disk);
  return { ...r, disk, out };
}

/** Collection disk: shared data, every step (interpreted) as STEPn, BOOT without a program to run. */
export function buildCollection(index) {
  const results = STEPS.steps.map((s, i) => buildStep(s.n, { libs: i === 0 }));
  const r1 = results[0];
  for (const r of results) {
    if (JSON.stringify(r.mem) !== JSON.stringify(r1.mem)) throw new Error('the steps have different memory layouts (line 16)');
  }
  const nnn = String(index).padStart(3, '0');
  const disk = join(OUT, `tutorial-${nnn}.d81`);
  const boot = join(OUT, 'boot.bas');
  writeFileSync(boot, readFileSync(join(VDC, 'boot', 'boot.bas'), 'utf8'));   // ends with NEW: the reader runs a step
  tok(boot, join(OUT, 'boot.prg'));
  if (existsSync(disk)) rmSync(disk);
  const w = (p, n) => ['-write', p, n];
  const lib = B.LIBDIR;
  const args = ['-format', `dbew tutorial ${nnn},01`, 'd81', disk, ...w(join(OUT, 'boot.prg'), 'boot'), ...w(join(VDC, 'vdcbasic3.bin'), 'vdcbasic3'),
    ...w(join(ROOT, 'build', `dbe${VERSION}.stub`), `dbe${VERSION}.stub`), ...w(join(ROOT, 'build', `dbe${VERSION}.keys`), `dbe${VERSION}.keys`),
    ...['dbew.lib', 'dbew.lo', 'dbew.ini', 'dbew.x', 'dbew.am'].flatMap((f) => w(join(lib, f), f)), ...w(join(ROOT, 'build', 'dbebasic'), 'dbebasic'),
    ...results.flatMap((r, i) => w(join(r.out, 'demo.prg'), `step${STEPS.steps[i].n}`)),
    ...Object.entries(r1.files).flatMap(([n, p]) => w(p, n))];
  const c = spawnSync('c1541', args, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (c.status) throw new Error(`c1541: rc ${c.status}`);
  return { disk, results };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const a = process.argv.slice(2);
  const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  mkdirSync(OUT, { recursive: true });
  if (opt('--step')) {
    const r = buildStep(parseInt(opt('--step'), 10), { blitz: a.includes('--blitz') });
    console.log(`step ${opt('--step')}: ${r.disk}`);
  } else {
    const n = B.nextIndex(PROJECT);
    const { disk, results } = buildCollection(n);
    for (const [i, r] of results.entries()) console.log(`step ${STEPS.steps[i].n}: ${r.disk}`);
    console.log(`build ${n}: collection disk ${disk} (RUN"BOOT", then RUN"STEP1" ... RUN"STEP${STEPS.steps.length}")`);
  }
}
