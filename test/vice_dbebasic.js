#!/usr/bin/env node
// DBE BASIC extension dbebasic in VICE x128 (docs/specs/B1-basic-extension.md section 8, tests 1 and 2). One run, event
// driven (breakpoint $0B00 = checkpoint "poke 2816,96:sys 2816" of the listing, debug cartridge exit; the timeout is
// only a guard), VDC-BASIC v3 (BOOT) + dbebasic + the dbew lib (double build) + the demo-vector data:
//   1. install: SYS 14336 gives A = 0, a second SYS 14336 A = 1 (no chaining to itself); VDC-BASIC keeps working
//   2. equivalence: pass A calls every lib function in its SYS / POKE / RREG form, pass B the same sequence with the
//      keywords (every statement, DCELL, DPAR inside parameters, defaults, DOBJ partial fields, lib error codes); after
//      every step the listing logs the parameter block $0C00-$0C0F, A / X / Y (pass B: DERR(0) / DRX(0) / DRY(0), and
//      DPAR(0 ... 3) checked against the block) and $0C50-$0C5C; at the end of each pass the monitor dumps the whole VRAM
//      (bank vdc). Both passes start from the same state (VRAM filled with $5A, dbew.ini and the DMP loaded, DINIT).
//   3. errors: no-bracket DERR is ?SYNTAX ERROR (spec section 5 fallback), parameter range / syntax errors, lib codes
//      without BASIC error
//   4. round trip: the listing's lines 1000-1999 (every keyword, VDC-BASIC and BASIC 7 keywords around them) are LISTed
//      to a SEQ file and compared with the source; then the monitor types them again through the keyboard buffer (the
//      C128 tokenises them with the hooks) and the program text must stay byte-identical to bastok.py's.
// Usage: node test/vice_dbebasic.js [--port N] [--no-build] [--keep] [--verbose]   (--verbose: A / X / Y / P0-P3 of every step)
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as vs from './lib/vice.js';
import * as L from '../tools/js/core/dbewlayout.js';
import { loadProject } from '../tools/js/cli/dbew-project.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const OUT = join(ROOT, 'build', 'vice', 'dbebasic');
const LIBDIR = join(ROOT, 'build', 'wire');
const TOKENS = join(ROOT, 'engine', 'dbebasic.txt');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const TMO = 180;
const LOG0 = 0x7000, LOGLEN = 0xC00, REC = 32;

const run = (cmd, a, o = {}) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', ...o });
  if (r.error || r.status) { console.error(`Error (${r.error ? r.error.code : r.status}): ${cmd} ${a.join(' ')}\n${r.stdout || ''}${r.stderr || ''}`); process.exit(1); }
  return r;
};

// ------------------------------------------------------------------ the listing
// SYS form helpers: P slot s = value v (only the slots the keyword writes), a lib call with RREG
const P = (slots) => Object.entries(slots).map(([s, v]) => `s=${s}:v=${v}:gosub 9400`).join(':');
const SYS = (f, x = 0, y = 0) => `sys 3331,${f},${x},${y}:rreg a,x,y`;

// [keyword form, SYS form]; a single string = glue code, the same in both passes (not logged)
export const CASES = [
  ['dinit', 'sys 3328:rreg a,x,y'],
  ['dres mr', `${P({ 0: 'mr' })}:${SYS(21)}`],
  ['dmap md', `${P({ 0: 'md', 1: 0 })}:${SYS(1)}`],
  ['dmap md,,0', `${P({ 0: 'md', 1: 0 })}:${SYS(1, 0)}`],
  ['dmap md,wc,1', `${P({ 0: 'md', 1: 'wc' })}:${SYS(1, 1)}`],
  'c0=peek(3072)+256*peek(3073):d0=peek(3074):w=x:h=y',
  ['dsetpos dpar(0),dpar(1)', `${P({ 0: 'peek(3072)+256*peek(3073)' })}:${SYS(2, 'peek(3074)')}`],
  ['dgeom mg', `${P({ 0: 'mg', 1: 65535 })}:${SYS(12)}`],
  ['dgeom mg,65535', `${P({ 0: 'mg', 1: 65535 })}:${SYS(12)}`],
  ['dscreen 0,16384,1', `${P({ 0: 0, 1: 16384, 2: 0, 3: 0 })}:${SYS(15, 1)}`],
  ['dscreen 0,16384,0,32768,34816', `${P({ 0: 0, 1: 16384, 2: 32768, 3: 34816 })}:${SYS(15, 0)}`],
  ['dsprites 0,ms', `${P({ 0: 'ms', 1: 0 })}:${SYS(9, 0)}`],
  ['dsprites 0,ms,0', `${P({ 0: 'ms', 1: 0 })}:${SYS(9, 0)}`],
  ['daminit 1', `${P({ 0: 0 })}:${SYS(17, 1, 0)}`],
  ['daminit 1,255,0', `${P({ 0: 0 })}:${SYS(17, 1, 255)}`],
  ['dsound 0,2', `${SYS(20, 0, 2)}`],
  ['dsound 1', `${SYS(20, 1, 3)}`],
  ['dobjn 2', 'poke 3152,2'],
  ['dobj 0,c0+1,0,255,1,4', 'poke 3153,(c0+1)-256*int((c0+1)/256):poke 3154,int((c0+1)/256):poke 3155,0:poke 3156,255:poke 3157,1:poke 3158,4'],
  ['dobj 1,c0+w,0,3,2,132', 'poke 3159,(c0+w)-256*int((c0+w)/256):poke 3160,int((c0+w)/256):poke 3161,0:poke 3162,3:poke 3163,2:poke 3164,132'],
  ['dobj 1,c0+w+1', 'poke 3159,(c0+w+1)-256*int((c0+w+1)/256):poke 3160,int((c0+w+1)/256)'],
  ['dobj 1,c0+w+1,0,255', 'poke 3159,(c0+w+1)-256*int((c0+w+1)/256):poke 3160,int((c0+w+1)/256):poke 3161,0:poke 3162,255'],
  ['dobj 1,c0+5,,,3', 'poke 3159,(c0+5)-256*int((c0+5)/256):poke 3160,int((c0+5)/256):poke 3163,3'],
  ['dobj 0,c0+1,,7,,132', 'poke 3153,(c0+1)-256*int((c0+1)/256):poke 3154,int((c0+1)/256):poke 3156,7:poke 3158,132'],
  ['dobj 0,c0+1,0,255,,4', 'poke 3153,(c0+1)-256*int((c0+1)/256):poke 3154,int((c0+1)/256):poke 3155,0:poke 3156,255:poke 3158,4'],
  ['dsetpos c0+0*dcell(c0+1),d0', `${P({ 0: 'c0+1' })}:${SYS(5)}:${P({ 0: 'c0' })}:${SYS(2, 'd0')}`],
  ['dview', SYS(4, 0, 0)],
  ['damdraw 0,0,0,65535', `${P({ 0: 0, 1: 65535 })}:${SYS(18, 0, 0)}`],
  ['damdraw 0,0', SYS(18, 0, 0)],
  ['damdraw 0,0,,65535', `${P({ 1: 65535 })}:${SYS(18, 0, 0)}`],
  ['dview 0,1', SYS(4, 0, 1)],
  ['dview ,1', SYS(4, 0, 1)],
  ['dview:damdraw 0,0', `${SYS(4, 0, 0)}:${SYS(18, 0, 0)}`],
  ['dmove 0', SYS(3, 0)],
  'n=peek(3078)',
  ['for k=1 to dpar(3):dview k:next:dview', 'for k=1 to n:sys 3331,4,k,0:next:sys 3331,4,0,0:rreg a,x,y'],
  ['dmove 5', SYS(3, 5)],
  'n=peek(3078)',
  ['for k=1 to dpar(3):dview k:next:dview', 'for k=1 to n:sys 3331,4,k,0:next:sys 3331,4,0,0:rreg a,x,y'],
  ['dmove 1', SYS(3, 1)],
  ['dmove 2', SYS(3, 2)],
  ['dmove 3', SYS(3, 3)],
  ['dmove 4', SYS(3, 4)],
  ['dmove 6', SYS(3, 6)],
  'n=peek(3078)',
  ['for k=1 to dpar(3):dview k:next:dview', 'for k=1 to n:sys 3331,4,k,0:next:sys 3331,4,0,0:rreg a,x,y'],
  // the converter keeps only the results read before the next call (B1c follow-up): rreg,zx / rregza / rreg,,zy (the
  // DCELL outside the map in front leaves A = 6, X = 7: a missing RREG would read those)
  't=dcell(c0+w*h)',
  ['dmove 1:dobj 1,drx(0)+1:dview', `${SYS(3, 1)}:poke 3159,x+1:poke 3160,0:${SYS(4)}`],
  't=dcell(c0+w*h)',
  ['dview:dobj 1,c0,derr(0)+1:dview 0,1', `${SYS(4)}:poke 3159,c0-256*int(c0/256):poke 3160,int(c0/256):poke 3161,a+1:${SYS(4, 0, 1)}`],
  ['dmove 3:dobj 1,c0,,dry(0):dview', `${SYS(3, 3)}:poke 3159,c0-256*int(c0/256):poke 3160,int(c0/256):poke 3162,y:${SYS(4)}`],
  ['damdraw 18,18,1282,32930', `${P({ 0: 1282, 1: 32930 })}:${SYS(18, 18, 18)}`],
  ['damdraw 18,18,17666,0', `${P({ 0: 17666, 1: 0 })}:${SYS(18, 18, 18)}`],
  ['damdraw 18,18,1282', `${P({ 0: 1282 })}:${SYS(18, 18, 18)}`],
  ['damdraw 18,18', SYS(18, 18, 18)],
  ['t=dcell(c0)', `${P({ 0: 'c0' })}:${SYS(5)}:t=x`],
  ['t=dcell(c0+w*h)', `${P({ 0: 'c0+w*h' })}:${SYS(5)}:t=x`],
  ['dsetcell c0+1,t', `${P({ 0: 'c0+1' })}:${SYS(6, 't')}`],
  ['dsetcell 60000,1', `${P({ 0: 60000 })}:${SYS(6, 1)}`],
  ['dsetitem c0+2,5', `${P({ 0: 'c0+2' })}:${SYS(16, 5, 0)}`],
  ['dsetitem c0+2,3,192', `${P({ 0: 'c0+2' })}:${SYS(16, 3, 192)}`],
  ['dsetitem 65535,3', `${P({ 0: 65535 })}:${SYS(16, 3, 0)}`],
  ['ditem 5,1', SYS(10, 5, 1)],
  ['ditem 64,1', SYS(10, 64, 1)],
  ['dsetpos c0,d0', `${P({ 0: 'c0' })}:${SYS(2, 'd0')}`],
  ['dsetpos 65535,1', `${P({ 0: 65535 })}:${SYS(2, 1)}`],
  ['dvcopy 0,md,45056,vl', `${P({ 0: 'md', 1: 45056, 2: 'vl' })}:${SYS(19, 0)}`],
  ['dvcopy 1,sc,45056,vl', `${P({ 0: 'sc', 1: 45056, 2: 'vl' })}:${SYS(19, 1)}`],
  ['dvcopy 0,sc,46080,vl', `${P({ 0: 'sc', 1: 46080, 2: 'vl' })}:${SYS(19, 0)}`],
  ['dvcopy 2,sc,46080,vl', `${P({ 0: 'sc', 1: 46080, 2: 'vl' })}:${SYS(19, 2)}`],
  ['dlib 5,0,0,c0', `${P({ 0: 'c0' })}:${SYS(5)}`],
  ['dlib 5,,,c0+1', `${P({ 0: 'c0+1' })}:${SYS(5)}`],
  'poke 3074,7:poke 3075,0:poke 3076,9:poke 3077,1:poke 3078,11:poke 3079,2',
  ['dlib 7', SYS(7)],
  ['dlib 3,5', SYS(3, 5)],
  ['dlib 2,2,0,c0', `${P({ 0: 'c0' })}:${SYS(2, 2)}`],
  ['dlib 16,1,64,c0+3,1,2,3', `${P({ 0: 'c0+3', 1: 1, 2: 2, 3: 3 })}:${SYS(16, 1, 64)}`],
  ['dview', SYS(4, 0, 0)],
  ['damdraw 0,0,0', `${P({ 0: 0 })}:${SYS(18, 0, 0)}`],
];

// lines 1000-1999: never executed; LIST round trip and keyboard round trip (typed again at the end)
const ROUND = [
  'dinit:dmap md,wc,1:dgeom mg:dgeom mg,65535:dres mr',
  'dscreen 0,16384,0,32768,34816:dsprites 0,ms,0',
  'daminit 1,255,0:dsound 1,3:dsetpos c,d:dmove 0:dview:dview 1,1:damdraw 0,0',
  'damdraw 18,18,mb,mt:dsetcell c,t:dsetitem c,v,64:ditem 5,1',
  'dvcopy 0,md,45056,vl:dobjn 2:dobj 0,c,0,255,1,4:dlib 5,0,0,c',
  'dobj 0,c,,,1:dview ,1:dmap md,,1:dlib 5,,,c:damdraw 0,0,,65535',
  'a=derr(0)+drx(0)*dry(0):b=dpar(3):t=dcell(c)',
  'if derr(0) then print dpar(0):else print"ok"',
  'rgw 26,240:vmw 1,2:a=rgd(26)+vmd(5):disp 0:attr 32768:vmf 0,0,100',
  'vmc 0,1,2:rtv 1,2,3:vtr 1,2,3:syn:crsr 0:vcs 1,2,3:rxv 1,2:vdm 0,1,80',
  'do:loop until dec("ff")=255:draw 1,0,0:dclose:dsave"x":dload"x"',
  'directory:dopen#1,"x":dverify"x":dclear:def fn a(x)=x',
  'dx(0)=1:dy(1)=2:dr=3:d=dr+dx(1)',
  'print "dmove 3 in a string":data dview,1,derr',
  'rem dmap inside rem stays text',
  'gosub 9500:sys 3331,4,0,0:rreg a,x,y',
];

function listing(c) {
  const Lns = [];
  const add = (s) => Lns.push(s);
  add('1 poke 57,0:poke 58,32:clr:trap 9000:e=0:tp=0');
  add('2 bank 15:if peek(dec("1c03"))<>dec("30") then e=90:goto 990');
  add(`3 md=${c.md}:mg=${c.mg}:ms=${c.ms}:mr=${c.mr}:wc=${c.wc}:sc=${c.sc}:vl=${c.vl}:dm$="${c.dmp}"`);
  add('10 bload"dbebasic",b0,u8:bload"dbe0.2.stub",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.x",b1,u8:if ds<>0 then e=91:goto 990');
  add('11 bload"dbew.am",b1,u8:bload"wire.dwg",b1,u8:bload"goblin.sw",b1,u8:bload"game.res",b1,u8:if ds<>0 then e=91:goto 990');
  add('12 sys 14336:rreg a:if a<>0 then e=92:goto 990');
  add('13 sys 14336:rreg a:if a<>1 then e=93:goto 990');
  add('15 bank 1:dim tx$(peek(mr+7)),fl%(peek(mr+12)),ev%(peek(mr+17),10),eo%(peek(mr+22)),ch%(peek(mr+27),3),ma$(peek(mr+32)):bank 15');
  add('16 rgo 28,16:vmw 65535,77:if vmd(65535)<>77 then e=94:goto 990');
  add('20 open 8,8,8,"list,s,w":cmd 8:list 1000-1999:print#8:close 8');
  // the two passes
  add('100 for ps=0 to 1:for k=3072 to 3247:poke k,0:next:vmf 0,90,65535:vmw 65535,90:bload"dbew.ini",b1,u8:bload(dm$),b1,u8:if ds<>0 then e=95:goto 990');
  add(`110 lg=${LOG0}+${LOGLEN}*ps:if ps=0 then gosub 2000:else gosub 4000`);
  add('120 poke 2816,96:sys 2816:next');
  // errors (TRAP: te = expected ER, tq = number of expected errors seen)
  const errs = [['a=derr', 11], ['a=dpar(4)', 14], ['dmove 256', 14], ['dmove -1', 14], ['dobj 16,0', 14], ['dobjn 17', 14],
    ['dmove', 11], ['dmove 1,2', 11], ['dview 0,0,0', 11], ['dsetpos 65536,0', 14], ['a=dcell(70000)', 14], ['dlib 256', 14],
    ['dsetpos 1', 11], ['dsound 1;2', 11], ['dobj 1,0,', 11], ['dobj 1,,3', 11], ['dsetcell ,1', 11], ['dview ,', 11], ['dmap md,,', 11]];
  errs.forEach(([s, er], i) => add(`${600 + i} te=${er}:tq=0:tp=1:${s}:tp=0:if tq<>1 then e=${100 + i}:goto 990`));
  add('690 dsetpos 60000,0:if derr(0)<>6 then e=130:goto 990');
  add('700 print chr$(147);:poke 2816,96:sys 2816:bank 15:end');
  ROUND.forEach((s, i) => add(`${1000 + i} ${s}`));
  // pass A (SYS) at 2000, pass B (keywords) at 4000
  let nA = 2000, nB = 4000, steps = 0;
  for (const cs of CASES) {
    if (typeof cs === 'string') { add(`${nA++} ${cs}`); add(`${nB++} ${cs}`); continue; }
    add(`${nA++} ${cs[1]}:gosub 8000`);
    add(`${nB++} ${cs[0]}:gosub 8100`);
    steps++;
  }
  add(`${nA} return`);
  add(`${nB} return`);
  add('8000 bank 0:for k=0 to 15:poke lg+k,peek(3072+k):next:poke lg+16,a:poke lg+17,x:poke lg+18,y');
  add('8010 for k=0 to 12:poke lg+19+k,peek(3152+k):next:lg=lg+32:bank 15:return');
  add('8100 a=derr(0):x=drx(0):y=dry(0):for k=0 to 3:if dpar(k)<>peek(3072+2*k)+256*peek(3073+2*k) then e=96');
  add('8110 next:if e then 990');
  add('8120 goto 8000');
  add('9400 poke 3072+2*s,v-256*int(v/256):poke 3073+2*s,int(v/256):return');
  add('990 bank 15:poke dec("d7ff"),e:end');
  add('9000 if tp=0 then e=200+er:bank 15:poke 2832,el-256*int(el/256):poke 2833,int(el/256):poke 2817,96:sys 2817:goto 990');
  add('9010 if er<>te then e=150+er:bank 15:poke 2832,el-256*int(el/256):poke 2833,int(el/256):poke 2817,96:sys 2817:goto 990');
  add('9020 tq=tq+1:resume next');
  if (steps * REC > LOGLEN) throw new Error(`${steps} steps: log area too small`);
  return { text: Lns.sort((a, b) => parseInt(a, 10) - parseInt(b, 10)).join('\n') + '\n', steps };
}

// ------------------------------------------------------------------ main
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
  const { text, steps } = listing(c);
  const bas = join(OUT, 't.bas'), prg = join(OUT, 't.prg');
  writeFileSync(bas, text);
  run('python3', ['-B', join(vs.VDC, 'test', 'bastok.py'), '--start', '0x4001', '--tokens', TOKENS, bas, prg]);
  const prog = readFileSync(prg);
  const progEnd = 0x4001 + prog.length - 2;
  if (progEnd >= LOG0) throw new Error(`program ends at $${progEnd.toString(16)}: overlaps the log area`);
  const boot = vs.makeBoot(OUT);
  const disk = join(OUT, 'dbebasic.d81');
  if (existsSync(disk)) rmSync(disk);
  const files = [[boot, 'boot'], [join(vs.VDC, 'vdcbasic3.bin'), 'vdcbasic3'], [prg, 't'], [join(ROOT, 'build', 'dbebasic'), 'dbebasic'],
    [join(ROOT, 'build', `dbe${vs.VERSION}.stub`), `dbe${vs.VERSION}.stub`], ...['dbew.lo', 'dbew.lib', 'dbew.ini', 'dbew.x', 'dbew.am'].map((f) => [join(LIBDIR, f), f]),
    ...['wire.dwg', dmpName, 'goblin.sw', 'game.res'].map((f) => [join(OUT, f), f])];
  run('c1541', ['-format', 'dbebasic,01', 'd81', disk, ...files.flatMap(([p, n]) => ['-write', p, n])]);
  const port = await vs.choosePort(opt('port', null) === null ? null : parseInt(opt('port'), 10));
  console.log(`listing ${text.split('\n').length - 1} lines, program $4001-$${progEnd.toString(16)}, ${steps} compared steps per pass; VICE port ${port}`);

  const vram = [], logs = [];
  let prog1 = null, prog2 = null, endPtr = null;
  const progMem = async (m) => {
    await m.cmd('bank ram');
    const e = await m.mem(0x1210, 2);
    const end = e[0] | (e[1] << 8);
    const d = await m.mem(0x4001, end - 0x4001);
    await m.cmd('bank cpu');
    return [end, Buffer.from(d)];
  };
  const script = async (m) => {
    await m.bp(0x0B00);
    await m.bp(0x0B01);                                // error checkpoint: line of the BASIC error in $0B10/$0B11
    for (let cp = 0; ; cp++) {
      let pc;
      try { [pc] = await m.go(); } catch (e) { if (e instanceof vs.Exited) return cp; throw e; }
      if (pc === 0x0B01) {
        const el = await m.mem(0x0B10, 2);
        console.log(`BASIC error in line ${el[0] | (el[1] << 8)}`);
        cp--;
        continue;
      }
      if (pc !== 0x0B00) throw new Error(`stop at $${pc.toString(16)}`);
      if (cp < 2) {                                    // end of pass A / B: VRAM and the log
        await m.cmd('bank vdc');
        vram.push(Buffer.from(await m.mem(0, 0x10000)));
        await m.cmd('bank ram');
        logs.push(Buffer.from(await m.mem(LOG0 + cp * LOGLEN, steps * REC)));
        await m.cmd('bank cpu');
      } else if (cp === 2) {                           // program as bastok.py tokenised it; type lines 1000-1999 again
        [endPtr, prog1] = await progMem(m);
        // keybuf: the rest of the monitor line is the text (no quotes around it); VICE queues it and feeds the C128
        for (const l of [...ROUND.map((t, i) => `${1000 + i} ${t}`), 'poke 2816,96:sys 2816']) await m.cmd(`keybuf ${l}\\n`);
      } else if (cp === 3) {                           // program after the C128 tokenised the typed lines
        [, prog2] = await progMem(m);
        await m.cmd('keybuf bank 15:poke 55295,0\\n');
      }
    }
  };
  const a = ['-default', '-warp', '-sounddev', 'dummy', '-debugcart', '-VDC64KB', '-drive8type', '1581', '+drive8truedrive', '-trapdevice8',
    '-8', disk, '-autostartprgmode', '1', '-autostart', boot, '-limitcycles', '2000000000'];
  const t0 = Date.now();
  const [cps, rc] = await vs.runVice(a, port, TMO, script);
  console.log(`VICE exit code ${rc} after ${((Date.now() - t0) / 1000).toFixed(1)} s, ${cps} checkpoints (0 = all in-program checks passed; 90-96 set-up / install / DPAR, 100-130 error cases, 150 + er wrong error, 200 + er BASIC error)`);
  let bad = rc !== 0 || cps !== 4;

  // 2. equivalence
  if (logs.length === 2) {
    const steps0 = CASES.filter((cs) => typeof cs !== 'string');
    let diff = 0;
    const hx = (b) => [...b].map((v) => v.toString(16).padStart(2, '0')).join(' ');
    steps0.forEach((cs, i) => {
      const ra = logs[0].subarray(i * REC, i * REC + REC), rb = logs[1].subarray(i * REC, i * REC + REC);
      if (args.includes('--verbose')) console.log(`  ${String(i).padStart(2)} A ${ra[16]} X ${ra[17]} Y ${ra[18]}  P0-P3 ${hx(ra.subarray(0, 8))}  ${cs[0]}`);
      if (!ra.equals(rb)) {
        diff++;
        console.log(`  step ${i} differs: ${cs[0]}\n    SYS     ${hx(ra)}\n    keyword ${hx(rb)}`);
      }
    });
    const distinct = new Set(steps0.map((_, i) => logs[0].subarray(i * REC + 16, i * REC + 19).toString('hex'))).size;
    console.log(`equivalence: ${steps0.length - diff}/${steps0.length} steps equal (parameter block, A/X/Y, object list; ${distinct} distinct A/X/Y)`);
    if (diff) bad = true;
  } else { console.log('equivalence: logs missing'); bad = true; }
  if (vram.length === 2) {
    let n = 0, first = -1;
    for (let i = 0; i < 0x10000; i++) if (vram[0][i] !== vram[1][i]) { n++; if (first < 0) first = i; }
    const touched = [...vram[0]].filter((v) => v !== 0x5A).length;
    console.log(`VRAM after pass A / B: ${n ? `${n} bytes differ, first at ${first}` : 'identical'} (64 KB, ${touched} bytes written by the passes)`);
    if (n || touched < 1000) bad = true;
  } else { console.log('VRAM: dumps missing'); bad = true; }

  // 4. round trip
  const list = join(OUT, 'list.txt');
  if (existsSync(list)) rmSync(list);
  spawnSync('c1541', [disk, '-read', 'list,s', list], { encoding: 'utf8' });
  if (existsSync(list)) {
    const got = readFileSync(list, 'latin1').split('\r').filter((l) => l.length);
    const want = ROUND.map((s, i) => `${1000 + i} ${s.toUpperCase()}`);
    const ok = JSON.stringify(got) === JSON.stringify(want);
    console.log(`LIST 1000-1999: ${ok ? `${want.length} lines equal to the source` : 'differs'}`);
    if (!ok) { bad = true; got.forEach((l, i) => { if (l !== want[i]) console.log(`  got  ${l}\n  want ${want[i]}`); }); }
  } else { console.log('LIST file missing'); bad = true; }
  if (prog1 && prog2) {
    const same1 = prog1.equals(prog.subarray(2, 2 + prog1.length)) && endPtr === progEnd;
    const same2 = prog2.equals(prog1);
    console.log(`program text in memory = bastok.py output: ${same1}; after typing lines 1000-${999 + ROUND.length} again on the C128: ${same2 ? 'byte-identical' : 'differs'}`);
    if (!same2) {
      for (let i = 0; i < Math.max(prog1.length, prog2.length); i++) {
        if (prog1[i] === prog2[i]) continue;
        let l = 0;                                     // line that contains the difference
        while (l + 4 < prog1.length) { const nx = (prog1[l] | (prog1[l + 1] << 8)) - 0x4001; if (nx > i || nx <= l) break; l = nx; }
        const hx = (b) => [...b].map((v) => v.toString(16).padStart(2, '0')).join(' ');
        console.log(`  first difference at $${(0x4001 + i).toString(16)}, line ${prog1[l + 2] | (prog1[l + 3] << 8)}\n    bastok.py ${hx(prog1.subarray(l, l + 48))}\n    C128      ${hx(prog2.subarray(l, l + 48))}`);
        break;
      }
    }
    if (!same1 || !same2) bad = true;
  } else { console.log('round trip: program dumps missing'); bad = true; }
  if (!args.includes('--keep')) rmSync(disk, { force: true });
  console.log(bad ? 'FAIL' : 'PASS');
  process.exit(bad ? 1 : 0);
}

// CASES is shared with test/vice_dbebasic_blitz.js (B1b: the keyword pass converted and compiled with Blitz!)
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
