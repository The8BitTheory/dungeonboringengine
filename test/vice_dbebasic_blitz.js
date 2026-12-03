#!/usr/bin/env node
// DBE keyword converter (tools/js/core/dbebasic.js, docs/specs/B1-basic-extension.md section 8, test 3) in VICE x128:
// the keyword pass of test/vice_dbebasic.js (CASES: every statement, defaults, DOBJ partial fields, DCELL and DPAR inside
// parameters, lib error codes) runs three times from the same state, and all three must give the same log (after every
// step: parameter block $0C00-$0C0F, DERR(0) / DRX(0) / DRY(0), $0C50-$0C5C; DPAR(0 ... 3) checked against the block in
// the program) and the same VRAM:
//   key   the keyword listing interpreted, dbebasic installed (the reference)
//   conv  the listing converted (convert(), as dbew-build.js --blitz does), interpreted, dbebasic not installed
//   blitz the converted listing through blitzprep.py, bastok.py and blitzc (improved runtime, fast math auto, image 2
//         at $4001), as dbew-build.js --blitz builds the demo
// Event driven: checkpoint "poke 2816,96:sys 2816" (breakpoint $0B00) before and after the pass (the monitor dumps the
// log at bank 0 $E000 and the VRAM and reads the stopwatch), debug cartridge exit code; the timeout is only a guard.
// Usage: node test/vice_dbebasic_blitz.js [--port N] [--no-build] [--only key,conv,blitz] [--keep]
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as vs from './lib/vice.js';
import * as L from '../tools/js/core/dbewlayout.js';
import { loadProject } from '../tools/js/cli/dbew-project.js';
import { convert } from '../tools/js/core/dbebasic.js';
import { loadTokens } from '../tools/js/cli/dbebasic.js';
import { CASES } from './vice_dbebasic.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const OUT = join(ROOT, 'build', 'vice', 'dbebasic-blitz');
const LIBDIR = join(ROOT, 'build', 'wire');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const MODES = opt('only', 'key,conv,blitz').split(',');
const TMO = 120;
const LOG0 = 0xE000, REC = 32;                          // bank 0, above every program and the fast-math tables, below $FC00

const run = (cmd, a, o = {}) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', ...o });
  if (r.error || r.status) { console.error(`Error (${r.error ? r.error.code : r.status}): ${cmd} ${a.join(' ')}\n${r.stdout || ''}${r.stderr || ''}`); process.exit(1); }
  return r;
};

/** The keyword listing; install = load and install dbebasic (mode key). */
function listing(c, install) {
  const Lns = [];
  const add = (s) => Lns.push(s);
  add('1 poke 57,0:poke 58,32:clr:trap 9000:e=0');
  add('2 bank 15:if peek(dec("1c03"))<>dec("30") then e=90:goto 990');
  add(`3 md=${c.md}:mg=${c.mg}:ms=${c.ms}:mr=${c.mr}:wc=${c.wc}:sc=${c.sc}:vl=${c.vl}`);
  add('10 bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.x",b1,u8:if ds<>0 then e=91:goto 990');
  add('11 bload"dbew.am",b1,u8:bload"wire.dwg",b1,u8:bload"goblin.sw",b1,u8:bload"game.res",b1,u8:if ds<>0 then e=91:goto 990');
  if (install) add('12 bload"dbebasic",b0,u8:sys 14336:rreg a:if a<>0 then e=92:goto 990');
  add('15 bank 1:dim tx$(peek(mr+7)),fl%(peek(mr+12)),ev%(peek(mr+17),10),eo%(peek(mr+22)),ch%(peek(mr+27),3),ma$(peek(mr+32)):bank 15');
  add('16 rgo 28,16');
  add(`100 for k=3072 to 3247:poke k,0:next:vmf 0,90,65535:vmw 65535,90:bload"dbew.ini",b1,u8:bload"${c.dmp}",b1,u8:if ds<>0 then e=95:goto 990`);
  add(`110 lg=${LOG0}:poke 2816,96:sys 2816:gosub 4000`);
  add('120 poke 2816,96:sys 2816:goto 990');
  let n = 4000, steps = 0;
  for (const cs of CASES) {
    if (typeof cs === 'string') add(`${n++} ${cs}`);
    else { add(`${n++} ${cs[0]}:gosub 8100`); steps++; }
  }
  add(`${n} return`);
  add('8100 a=derr(0):x=drx(0):y=dry(0):for k=0 to 3:if dpar(k)<>peek(3072+2*k)+256*peek(3073+2*k) then e=96');
  add('8110 next:if e then 990');
  add('8120 bank 0:for k=0 to 15:poke lg+k,peek(3072+k):next:poke lg+16,a:poke lg+17,x:poke lg+18,y');
  add('8130 for k=0 to 12:poke lg+19+k,peek(3152+k):next:lg=lg+32:bank 15:return');
  add('990 bank 15:poke dec("d7ff"),e:end');
  add('9000 e=200+er:goto 990');
  return { text: Lns.sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).join('\n') + '\n', steps };
}

function compileBlitz(dir, bas, prg) {
  const prep = join(dir, 't-blitz.bas'), src = join(dir, 't-src.prg'), cdir = join(dir, 'blitz');
  run('python3', ['-B', join(vs.VDC, 'test', 'blitzprep.py'), bas, prep]);
  vs.tok(prep, src);
  rmSync(cdir, { recursive: true, force: true });
  const r = run(vs.findNode(), [vs.findBlitzc(), src, cdir, '--name', 'T', '--runtime', 'improved', '--fastmath', 'auto']);
  console.log(`  ${r.stdout.trim()}`);
  writeFileSync(prg, readFileSync(join(cdir, 'c.prg')));
}

async function runMode(mode, c, files) {
  const dir = join(OUT, mode);
  mkdirSync(dir, { recursive: true });
  const { text, steps } = listing(c, mode === 'key');
  const bas = join(dir, 't.bas'), prg = join(dir, 't.prg');
  if (mode === 'key') writeFileSync(bas, text);
  else {
    const r = convert(text, { tokens: loadTokens() });
    writeFileSync(bas, r.text);
    console.log(`  converted ${r.lines.length} lines`);
  }
  if (mode === 'blitz') compileBlitz(dir, bas, prg); else vs.tok(bas, prg, '0x4001');
  const end = 0x4001 + readFileSync(prg).length - 2;
  if (end + 2048 >= LOG0) throw new Error(`${mode}: program ends at $${end.toString(16)}: overlaps the log area`);
  const boot = vs.makeBoot(dir);
  const disk = join(dir, 't.d81');
  if (existsSync(disk)) rmSync(disk);
  run('c1541', ['-format', 'dbebasic,01', 'd81', disk, ...[[boot, 'boot'], [join(vs.VDC, 'vdcbasic3.bin'), 'vdcbasic3'], [prg, 't'], ...files].flatMap(([p, n]) => ['-write', p, n])]);
  const port = await vs.choosePort(opt('port', null) === null ? null : parseInt(opt('port'), 10));
  let log = null, vram = null, cyc = [];
  const script = async (m) => {
    await m.bp(0x0B00);
    for (;;) {
      try { await m.go(); } catch (e) { if (e instanceof vs.Exited) return; throw e; }
      cyc.push(await vs.stopwatch(m));
      if (cyc.length === 2) {
        await m.cmd('bank ram');
        log = Buffer.from(await m.mem(LOG0, steps * REC));
        await m.cmd('bank vdc');
        vram = Buffer.from(await m.mem(0, 0x10000));
        await m.cmd('bank cpu');
      }
    }
  };
  const t0 = Date.now();
  const [, rc] = await vs.runVice(['-default', '-warp', '-sounddev', 'dummy', '-debugcart', '-VDC64KB', '-drive8type', '1581', '+drive8truedrive',
    '-trapdevice8', '-8', disk, '-autostartprgmode', '1', '-autostart', boot, '-limitcycles', '2000000000'], port, TMO, script);
  const passCyc = cyc.length >= 2 ? cyc[1] - cyc[0] : null;
  console.log(`${mode}: program $4001-$${end.toString(16)}, VICE port ${port}, exit code ${rc} after ${((Date.now() - t0) / 1000).toFixed(1)} s`
    + ` (0 = ok; 90-96 set-up / DPAR check, 200 + er BASIC error); pass ${passCyc === null ? '-' : `${passCyc} cycles`}`);
  if (!args.includes('--keep')) rmSync(disk, { force: true });
  return { rc, log, vram, passCyc, steps };
}

async function main() {
  if (!args.includes('--no-build')) {
    run('sh', [join(ROOT, 'engine', 'build.sh')]);
    run('sh', [join(ROOT, 'wire', 'build.sh')], { env: { ...process.env, WMODES: 'd' } });
  }
  mkdirSync(OUT, { recursive: true });
  const pr = loadProject(join(ROOT, 'demo-vector', 'game.toml'));
  const lay = L.layout(pr.data, { am: L.amOf(readFileSync(join(LIBDIR, 'dbew.am'))), resolve: pr.resolve });
  const [dmpName, dmp] = lay.dmps[0], mm = lay.maps[0][1];
  const wc = (lay.mem.end + 255) & ~255, sc = wc + 2 * mm.width * mm.height;
  if (sc + lay.mem.dmpSlot > 0x8000) throw new Error('bank 1: no room for the working copy and the VCOPY scratch area');
  const c = { md: lay.mem.dmp, mg: lay.mem.dwg, ms: lay.mem.sw, mr: lay.mem.res, wc, sc, vl: lay.mem.dmpSlot, dmp: dmpName };
  writeFileSync(join(OUT, 'wire.dwg'), lay.dwg.bytes);
  writeFileSync(join(OUT, dmpName), dmp);
  writeFileSync(join(OUT, 'goblin.sw'), lay.sws[0][1].bytes);
  writeFileSync(join(OUT, 'game.res'), lay.res.prg);
  const files = [[join(ROOT, 'build', 'dbebasic'), 'dbebasic'], [join(ROOT, 'build', `dbe${vs.VERSION}.stub`), `dbe${vs.VERSION}.stub`],
    ...['dbew.lo', 'dbew.lib', 'dbew.ini', 'dbew.x', 'dbew.am'].map((f) => [join(LIBDIR, f), f]),
    ...['wire.dwg', dmpName, 'goblin.sw', 'game.res'].map((f) => [join(OUT, f), f])];
  const res = {};
  for (const mode of MODES) res[mode] = await runMode(mode, c, files);
  let bad = false;
  for (const mode of MODES) {
    const r = res[mode];
    if (r.rc !== 0 || !r.log || !r.vram) { console.log(`${mode}: exit code ${r.rc}, log ${r.log ? 'ok' : 'missing'}`); bad = true; }
  }
  const ref = res.key || res[MODES[0]];
  const steps = CASES.filter((cs) => typeof cs !== 'string');
  const hx = (b) => [...b].map((v) => v.toString(16).padStart(2, '0')).join(' ');
  for (const mode of MODES) {
    const r = res[mode];
    if (r === ref || !r.log || !ref.log) continue;
    let diff = 0;
    steps.forEach((cs, i) => {
      const ra = ref.log.subarray(i * REC, i * REC + REC), rb = r.log.subarray(i * REC, i * REC + REC);
      if (!ra.equals(rb)) { diff++; console.log(`  step ${i} differs: ${cs[0]}\n    key  ${hx(ra)}\n    ${mode.padEnd(4)} ${hx(rb)}`); }
    });
    let nv = 0;
    for (let i = 0; i < 0x10000; i++) if (ref.vram[i] !== r.vram[i]) nv++;
    console.log(`${mode} against key: ${steps.length - diff}/${steps.length} steps equal (parameter block, A/X/Y, object list); VRAM ${nv ? `${nv} bytes differ` : 'identical'}`);
    if (diff || nv) bad = true;
  }
  if (ref.vram) {
    const touched = [...ref.vram].filter((v) => v !== 0x5A).length;
    console.log(`reference VRAM: ${touched} bytes written by the pass`);
    if (touched < 1000) bad = true;
  }
  console.log(bad ? 'FAIL' : 'PASS');
  process.exit(bad ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
