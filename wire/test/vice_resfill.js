#!/usr/bin/env node
// RESFILL test (lib function 21, set-up loader dbew.ini; docs/specs/W1-wireframe.md "RESFILL", E1 spec 5.1): the real
// dbew lib in x128, the game.res of demo-vector/game.toml (tools/js/core/dbewres.js, as the builder packs it), a test
// program with the template's fixed DIM line, then RESFILL; the program checks every element (DATA lines generated from
// the compiled arrays), string operations and garbage collection on the resource texts, new scalars after the fill
// (interpreted: the array area moves), assigning to an element, and the error codes: wrong magic (A = 1), an array that is
// not dimensioned (A = 12, X = entry), another shape (A = 13, X = entry); the 2 spare bytes behind the texts are the only
// bytes of game.res that may change. Exit code through the debug cartridge ($D7FF): 0 = all checks passed (1 ... 199:
// the failing check, 200 + er: BASIC error). Event driven (VICE ends through the cartridge; the timeout is only a guard).
//
// Usage: node wire/test/vice_resfill.js [--blitz] [--port N] [--keep]     (port 6640-6644, DBE_VICE_PORT)
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as vs from '../../test/lib/vice.js';
import * as R from '../../tools/js/core/dbewres.js';
import * as L from '../../tools/js/core/dbewlayout.js';
import { loadProject } from '../../tools/js/cli/dbew-project.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const BLITZ = args.includes('--blitz');
const OUT = join(ROOT, 'build', 'resfill', BLITZ ? 'blitz' : 'basic');
const LIBDIR = join(ROOT, 'build', 'wire');
const TMO = 120;

const run = (cmd, a) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8' });
  if (r.error || r.status) { console.error(`Error (${r.error ? r.error.code : r.status}): ${cmd} ${a.join(' ')}\n${r.stdout || ''}${r.stderr || ''}`); process.exit(1); }
  return r;
};
const lit = (s) => String(s).toLowerCase();            // listing text -> PETSCII capitals (the tokenizer maps a-z to $41 ...)

function program(c, mr, bad) {
  const a = c.arrays, d = R.dims(c);
  const L0 = [];
  const add = (s) => L0.push(s);
  const fill = (p0, eb) => `p0=${p0}:poke 3072,p0-256*int(p0/256):poke 3073,int(p0/256):sys 3331,21,0,0:rreg a,x,y:e=${eb}`;
  add('1 poke 57,0:poke 58,32:clr:trap 9000:e=0');
  add('10 bank 15:bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.ini",b1,u8:bload"dbew.x",b1,u8:if ds<>0 then e=90:goto 990');
  add('20 sys 3328:rreg a,x,y:if a<>0 then e=91:goto 990');
  add(`30 mr=${mr}:bload"game.res",b1,u8:bload"bad.res",b1,u8:if ds<>0 then e=92:goto 990`);
  add('35 aa=1:bb$="b"+"c"');
  // the fixed DIM lines of the template (demo-vector/demo.bas lines 44 (E2) and 45 (E3: items, sprite sets))
  add('39 bank 1:dim in$(peek(mr+37)),it%(peek(mr+42),peek(mr+43)),ix$(peek(mr+47),peek(mr+48)),sa%(peek(mr+52)),sf$(peek(mr+57)):bank 15');
  add('40 bank 1:dim tx$(peek(mr+7)),fl%(peek(mr+12)),ev%(peek(mr+17),10),eo%(peek(mr+22)),ch%(peek(mr+27),3),ma$(peek(mr+32)):bank 15');
  add(`50 ${fill(bad.magic, 1)}:if a<>1 then 990`);
  add(`52 ${fill(mr, 2)}:if a<>0 or x<>${R.ARRAYS.length} or y<>0 then e=e+a:goto 990`);
  add('55 e=0:cc=3:dd$="d"+"e":ee%=5:ff=6:gg$=tx$(0)+"!":eb=10:gosub 500:if e then 990');
  const nt = d.tx[0] + 1, nm = d.ma[0] + 1;
  add(`60 for i=1 to 300:t$=tx$(i-int(i/${nt})*${nt})+str$(i):u$=u$+left$(ma$(i-int(i/${nm})*${nm}),2):if len(u$)>150 then u$=""`);
  add('61 next:fr=fre(1):eb=20:gosub 500:if e then 990');
  add(`65 tx$(${d.tx[0]})="changed"+"!":if tx$(${d.tx[0]})<>"changed!" then e=30:goto 990`);
  add('66 for i=1 to 200:t$=t$+"z":if len(t$)>100 then t$=""');
  add('67 next:fr=fre(1):c1=1:eb=40:gosub 500:if e then 990');
  add(`70 ${fill(bad.noarr, 60)}:if a<>12 or x<>${bad.noarrAt} then e=e+1:goto 990`);
  add(`72 ${fill(bad.shape, 62)}:if a<>13 or x<>${bad.shapeAt} then e=e+1:goto 990`);
  add('80 e=0:bank 15:poke 2816,96:sys 2816:goto 990');   // checkpoint: the monitor dumps game.res (breakpoint $0B00)
  // checks: every element against the DATA lines 1000 ...
  add('500 restore 1000:for i=0 to ' + d.tx[0] + ':read t$:if i=' + d.tx[0] + ' and c1 then t$="changed!"');
  add('505 if tx$(i)<>t$ then e=eb+1');
  add('506 next:for i=0 to ' + d.fl[0] + ':read v:if fl%(i)<>v then e=eb+2');
  // Blitz!: ev% by a positional checksum instead of DATA (E3, 2026-12-03: with the item arrays the DATA of every element
  // made the Blitz! compiler stop with ?ILLEGAL QUANTITY (int 328xx), a limit of its DATA area; interpreted: every element)
  const n1 = d.ev[0] + 1, evSum = Array.from({ length: 11 }, (_, k) => Array.from({ length: n1 }, (_, i) => ((a.ev[i] ? a.ev[i][k] : 0) + 2) * (k * n1 + i + 1))).flat().reduce((x, y) => x + y, 0);
  if (BLITZ) {
    add(`510 next:s=0:for k=0 to 10:for i=0 to ${d.ev[0]}:s=s+(ev%(i,k)+2)*(k*${n1}+i+1)`);
    add(`512 next:next:if s<>${evSum} then e=eb+3`);
    add('515 for i=0 to ' + d.eo[0] + ':read v:if eo%(i)<>v then e=eb+4');
  } else {
    add('510 next:for k=0 to 10:for i=0 to ' + d.ev[0] + ':read v:if ev%(i,k)<>v then e=eb+3');
    add('515 next:next:for i=0 to ' + d.eo[0] + ':read v:if eo%(i)<>v then e=eb+4');
  }
  add('520 next:for k=0 to 3:for i=0 to ' + d.ch[0] + ':read v:if ch%(i,k)<>v then e=eb+5');
  add('525 next:next:for i=0 to ' + d.ma[0] + ':read t$:if ma$(i)<>t$ then e=eb+6');
  add('526 next:for i=0 to ' + d.in[0] + ':read t$:if in$(i)<>t$ then e=eb+8');
  add('527 next:for k=0 to ' + d.it[1] + ':for i=0 to ' + d.it[0] + ':read v:if it%(i,k)<>v then e=eb+9');
  add('528 next:next:for k=0 to ' + d.ix[1] + ':for i=0 to ' + d.ix[0] + ':read t$:if ix$(i,k)<>t$ then e=eb+10');
  add('529 next:next:for i=0 to ' + d.sa[0] + ':read v,t$:if sa%(i)<>v or sf$(i)<>t$ then e=eb+11');
  add('530 next:if aa<>1 or bb$<>"bc" then e=eb+7');
  add('535 return');
  add('990 bank 15:poke dec("d7ff"),e:end');
  const data = [];
  const pad = (arr, n, z) => Array.from({ length: n + 1 }, (_, i) => (arr[i] === undefined ? z : arr[i]));
  for (const t of pad(a.tx, d.tx[0], '')) data.push(`"${lit(t)}"`);
  for (const v of pad(a.fl, d.fl[0], 0)) data.push(String(v));
  if (!BLITZ) for (let k = 0; k <= 10; k++) for (const r of pad(a.ev, d.ev[0], null)) data.push(String(r ? r[k] : 0));
  for (const v of a.eo) data.push(String(v));
  for (let k = 0; k <= 3; k++) for (const r of pad(a.ch, d.ch[0], null)) data.push(String(r ? r[k] : 0));
  for (const t of pad(a.ma, d.ma[0], '')) data.push(`"${lit(t)}"`);
  for (const t of a.in) data.push(`"${lit(t)}"`);                                   // E3
  for (let k = 0; k <= d.it[1]; k++) for (const r of a.it) data.push(String(r[k]));
  for (let k = 0; k <= d.ix[1]; k++) for (const r of a.ix) data.push(`"${lit(r[k] ?? '')}"`);
  for (let i = 0; i <= d.sa[0]; i++) data.push(String(a.sa[i] ?? 0), `"${lit(a.sf[i] ?? '')}"`);
  for (let i = 0, n = 1000; i < data.length; n++) {
    let line = `${n} data `, first = true;
    while (i < data.length && line.length + data[i].length < 70) { line += (first ? '' : ',') + data[i++]; first = false; }
    add(line);
  }
  add('9000 e=200+er:goto 990');
  return L0.join('\n') + '\n';
}

function compileBlitz(bas, prg) {
  const prep = join(OUT, 't-blitz.bas'), src = join(OUT, 't-src.prg'), cdir = join(OUT, 'blitz');
  run('python3', ['-B', join(vs.VDC, 'test', 'blitzprep.py'), bas, prep]);
  vs.tok(prep, src);
  rmSync(cdir, { recursive: true, force: true });
  const r = run(vs.findNode(), [vs.findBlitzc(), src, cdir, '--name', 'T', '--runtime', 'improved', '--fastmath', 'auto']);
  console.log(r.stdout.trim());
  writeFileSync(prg, readFileSync(join(cdir, 'c.prg')));
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  run('sh', [join(ROOT, 'engine', 'build.sh')]);
  run('sh', [join(ROOT, 'wire', 'build.sh')]);
  const pr = loadProject(join(ROOT, 'demo-vector', 'game.toml'));
  const lay = L.layout(pr.data, { am: L.amOf(readFileSync(join(LIBDIR, 'dbew.am'))), resolve: pr.resolve });
  const c = lay.res.compiled, mr = lay.mem.res, res = lay.res.prg;
  // bad resources behind game.res: wrong magic, an entry of an array the program has not dimensioned (name "zz$"),
  // an entry with another size (fl% one element more)
  const body = R.resBytes(c);
  const badAt = mr + body.length + 16;
  const noarr = body.slice(); noarr[4 + 5 * 3] = 0x5A; noarr[4 + 5 * 3 + 1] = 0x5A | 0x80;   // entry 3 (eo%) -> "ZZ$"
  const shape = body.slice(); shape[4 + 5 * 1 + 3]++;                                       // entry 1 (fl%): max index + 1
  const magic = body.slice(); magic[0] = 0x45;
  const parts = [magic, noarr, shape];
  const bad = { magic: badAt, noarr: badAt + body.length, shape: badAt + 2 * body.length, noarrAt: 3, shapeAt: 1 };
  const badPrg = new Uint8Array(2 + 3 * body.length);
  badPrg[0] = badAt & 255; badPrg[1] = badAt >> 8;
  parts.forEach((b, i) => badPrg.set(b, 2 + i * body.length));
  writeFileSync(join(OUT, 'game.res'), res);
  writeFileSync(join(OUT, 'bad.res'), badPrg);
  const bas = join(OUT, 't.bas'), prg = join(OUT, 't.prg');
  writeFileSync(bas, program(c, mr, bad));
  if (BLITZ) compileBlitz(bas, prg); else vs.tok(bas, prg, '0x4001');
  const boot = vs.makeBoot(OUT);
  const disk = join(OUT, 'resfill.d81');
  if (existsSync(disk)) rmSync(disk);
  run('c1541', ['-format', 'resfill,01', 'd81', disk, '-write', boot, 'boot', '-write', join(vs.VDC, 'vdcbasic3.bin'), 'vdcbasic3', '-write', prg, 't',
    '-write', join(ROOT, 'build', 'dbe0.2.stub'), 'dbe0.2.stub', '-write', join(LIBDIR, 'dbew.lo'), 'dbew.lo', '-write', join(LIBDIR, 'dbew.lib'), 'dbew.lib',
    '-write', join(LIBDIR, 'dbew.ini'), 'dbew.ini', '-write', join(LIBDIR, 'dbew.x'), 'dbew.x', '-write', join(OUT, 'game.res'), 'game.res', '-write', join(OUT, 'bad.res'), 'bad.res']);
  console.log(`${BLITZ ? 'Blitz!' : 'interpreted'}: game.res ${res.length - 2} bytes at bank 1 $${mr.toString(16)} (${c.events.length} events, ${c.texts.length} texts, ${c.flags.length} flags, ${c.changes.length} changes, ${c.maps.length} maps, ${c.items.length} items, ${c.sprites.length} sprite sets; arrays ${R.arrayBytes(c)} bytes)`);
  const port = parseInt(opt('port', process.env.DBE_VICE_PORT || '6640'), 10);
  if (!(port >= 6640 && port <= 6644) || !(await vs.portFree(port))) { console.error(`port ${port}: not free or outside 6640-6644`); process.exit(2); }
  let dump = null;
  const script = async (m) => {                        // checkpoint $0B00 (line 80): dump game.res; then the cartridge exit
    await m.bp(0x0B00);
    for (;;) {
      let pc;
      try { [pc] = await m.go(); } catch (e) { if (e instanceof vs.Exited) return; throw e; }
      if (pc === 0x0B00) { await m.cmd('bank ram01'); dump = await m.mem(mr, res.length - 2); await m.cmd('bank cpu'); }
    }
  };
  const a = ['-default', '-warp', '-sounddev', 'dummy', '-debugcart', '-80col', '-drive8type', '1581', '+drive8truedrive', '-trapdevice8',
    '-8', disk, '-autostartprgmode', '1', '-autostart', boot, '-limitcycles', '600000000'];
  const t0 = Date.now();
  const [, rc] = await vs.runVice(a, port, TMO, script);
  // only the 2 spare bytes behind each text may have changed (U16)
  const spare = new Set();
  { let o = 4 + 5 * R.ARRAYS.length; const d = R.dims(c);
    for (const [nm, type, nd] of R.ARRAYS) {
      const n = (d[nm][0] + 1) * (nd === 2 ? d[nm][1] + 1 : 1);
      if (type === '%') { o += 2 * n; continue; }
      for (let i = 0; i < n; i++) { const len = body[o]; spare.add(o + 1 + len); spare.add(o + 2 + len); o += len + 3; }
    } }
  const changed = dump ? [...dump].map((v, i) => [v, i]).filter(([v, i]) => v !== body[i]).map(([, i]) => i) : null;
  const outside = changed ? changed.filter((i) => !spare.has(i)) : null;
  console.log(dump ? `game.res after the test: ${changed.length} bytes changed, ${outside.length} outside the spare bytes${outside.length ? ` (${outside.slice(0, 8).join(', ')})` : ''}` : 'no checkpoint dump');
  console.log(`VICE exit code ${rc} after ${((Date.now() - t0) / 1000).toFixed(1)} s (0 = all checks passed; 1 ... 199 failing check, 200 + er BASIC error)`);
  if (!args.includes('--keep')) for (const f of ['resfill.d81', 't-src.prg', 'boot.bas']) rmSync(join(OUT, f), { force: true });
  const ok = rc === 0 && dump && !outside.length;
  console.log(ok ? 'PASS' : 'FAIL');
  process.exit(ok ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
