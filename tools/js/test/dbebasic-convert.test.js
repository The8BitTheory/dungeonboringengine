// DBE keyword converter for Blitz! (tools/js/core/dbebasic.js, docs/specs/B1-basic-extension.md section 8, test 3,
// node part): the converter's keyword table against the descriptors of engine/dbebasic.s, the converted text of every
// keyword (defaults, slots that keep their value, folding), result functions, DCELL hoisting, strings / REM / DATA left
// alone, and the refusals. The VICE part (converted listing interpreted and compiled = keyword run) is
// test/vice_dbebasic_blitz.js. Keywords: VDC-BASIC's "BASIC V7.0 VDC.txt" (VDCBASIC_DIR) + engine/dbebasic.txt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convert, uses, STATEMENTS, FUNCTIONS, ConvertError } from '../core/dbebasic.js';
import { loadTokens } from '../cli/dbebasic.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const tokens = loadTokens();
const R = 'rregza,zx,zy';
/** Converted body of one line (every RREG kept: prune false). */
const cv = (body) => convert(`10 ${body}`, { tokens, prune: false }).text.replace(/^10 /, '');
const refused = (body, re) => assert.throws(() => cv(body), (e) => e instanceof ConvertError && e.line === '10' && re.test(e.message), body);

test('keyword table = descriptors of engine/dbebasic.s', () => {
  const src = readFileSync(join(ROOT, 'engine', 'dbebasic.s'), 'latin1');
  const FN = { F_INIT: 'init', F_OBJN: 'objn', F_OBJ: 'obj', F_LIB: 'lib' };
  const DEF = { D_FFFF: 65535, D_3: 3, D_KEEP: 'keep' };
  const desc = [...src.matchAll(/^d_\w+:\s+\.byte\s+(.*)$/gm)].map((m) => {
    const [f, cnt, ...sl] = m[1].split(',').map((x) => x.trim());
    const n = parseInt(cnt.replace('$', ''), 16), req = n >> 4;
    assert.equal(sl.length, n & 15);
    return [FN[f] || parseInt(f, 10), req, sl.map((x, i) => {
      const [slot, d] = x.split('|').map((y) => y.trim());
      const name = slot.replace('S_', '');
      return i < req ? [name] : [name, d ? DEF[d] : 0];
    })];
  });
  assert.deepEqual(STATEMENTS.map(([, f, req, slots]) => [f, req, slots]), desc);
  const kw = (re) => [...re.exec(src)[1].matchAll(/kw\s+"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(STATEMENTS.map((s) => s[0]), kw(/^stab:([\s\S]*?)\.byte\s+0$/m));
  assert.deepEqual(FUNCTIONS, kw(/^ftab:([\s\S]*?)\.byte\s+0$/m));
});

test('every statement: P slots, X / Y, defaults, kept slots', () => {
  const P = (a, v) => [`poke${a + 1},${v}*.00390625`, `poke${a},${v}-256*peek(${a + 1})`];
  const K = (a, v) => [`poke${a},${v & 255}`, `poke${a + 1},${v >> 8}`];
  const cases = [
    ['dinit', ['sys3328', R]],
    ['dmap md', [...P(3072, 'md'), ...K(3074, 0), 'sys3331,1,0,0', R]],
    ['dmap md,wc,1', [...P(3072, 'md'), ...P(3074, 'wc'), 'sys3331,1,1,0', R]],
    ['dgeom mg', [...P(3072, 'mg'), ...K(3074, 65535), 'sys3331,12,0,0', R]],
    ['dscreen 0,16384,1', [...K(3072, 0), ...K(3074, 16384), ...K(3076, 0), ...K(3078, 0), 'sys3331,15,1,0', R]],
    ['dscreen a,b,0,c,d', [...P(3072, 'a'), ...P(3074, 'b'), ...P(3076, 'c'), ...P(3078, 'd'), 'sys3331,15,0,0', R]],
    ['dsprites 0,ms', [...P(3072, 'ms'), ...K(3074, 0), 'sys3331,9,0,0', R]],
    ['dres mr', [...P(3072, 'mr'), 'sys3331,21,0,0', R]],
    ['daminit 1', [...K(3072, 0), 'sys3331,17,1,0', R]],
    ['daminit m,r,g', [...P(3072, 'g'), 'sys3331,17,m,r', R]],
    ['dsound 1', ['sys3331,20,1,3', R]],
    ['dsound on,2', ['sys3331,20,on,2', R]],
    ['dsetpos pc,dr', [...P(3072, 'pc'), 'sys3331,2,dr,0', R]],
    ['dmove ac', ['sys3331,3,ac,0', R]],
    ['dview', ['sys3331,4,0,0', R]],
    ['dview k,1', ['sys3331,4,k,1', R]],
    ['damdraw 0,0', ['sys3331,18,0,0', R]],
    ['damdraw 0,0,mb', [...P(3072, 'mb'), 'sys3331,18,0,0', R]],
    ['damdraw 18,18,mb,mt', [...P(3072, 'mb'), ...P(3074, 'mt'), 'sys3331,18,18,18', R]],
    ['dsetcell c,t', [...P(3072, 'c'), 'sys3331,6,t,0', R]],
    ['dsetitem c,v', [...P(3072, 'c'), 'sys3331,16,v,0', R]],
    ['dsetitem c,v,192', [...P(3072, 'c'), 'sys3331,16,v,192', R]],
    ['ditem 5,1', ['sys3331,10,5,1', R]],
    ['dvcopy 1,sc,45056,vl', [...P(3072, 'sc'), ...K(3074, 45056), ...P(3076, 'vl'), 'sys3331,19,1,0', R]],
    ['dobjn 2', ['poke3152,2']],
    ['dobjn n', ['poke3152,n']],
    ['dobj 1,c', [...P(3159, 'c')]],
    ['dobj 0,c,0,255,1,4', [...P(3153, 'c'), 'poke3155,0', 'poke3156,255', 'poke3157,1', 'poke3158,4']],
    ['dobj 15,c,s', [...P(3243, 'c'), 'poke3245,s']],
    ['dobj i,c', ['z0%=3153+6*i', 'pokez0%+1,c*.00390625', 'pokez0%,c-256*peek(z0%+1)']],
    ['dlib 7', ['sys3331,7,0,0', R]],
    ['dlib 5,0,0,c', [...P(3072, 'c'), 'sys3331,5,0,0', R]],
    ['dlib f,x,y,a,b,0,65535', [...P(3072, 'a'), ...P(3074, 'b'), ...K(3076, 0), ...K(3078, 65535), 'sys3331,f,x,y', R]],
  ];
  for (const [src, want] of cases) assert.equal(cv(src), want.join(':'), src);
  const seen = new Set(cases.map(([s]) => s.split(' ')[0].toUpperCase()));
  for (const [w] of STATEMENTS) assert.ok(seen.has(w), `${w} not covered`);
});

test('arguments: constants folded, expressions through helpers, memory readers before the first POKE', () => {
  assert.equal(cv('dsetcell 1000,3'), `poke3072,232:poke3073,3:sys3331,6,3,0:${R}`);
  assert.equal(cv('dsetcell 300.7,3'), `poke3072,44:poke3073,1:sys3331,6,3,0:${R}`);
  assert.equal(cv('dsetcell c0+1,t+1'), `z0=c0+1:poke3073,z0*.00390625:poke3072,z0-256*peek(3073):sys3331,6,t+1,0:${R}`);
  assert.equal(cv('dsetcell a%,t'), `poke3073,a%*.00390625:poke3072,a%-256*peek(3073):sys3331,6,t,0:${R}`);
  // X reads the block: evaluated before the POKE of P0 (the extension evaluates all parameters first)
  assert.equal(cv('dsetpos 5,dpar(0)'), `z0=(peek(3072)+256*peek(3073)):poke3072,5:poke3073,0:sys3331,2,z0,0:${R}`);
  assert.equal(cv('dsetpos dpar(0),dpar(1)'), 'z0=(peek(3072)+256*peek(3073)):z1=(peek(3074)+256*peek(3075)):'
    + `poke3073,z0*.00390625:poke3072,z0-256*peek(3073):sys3331,2,z1,0:${R}`);
  assert.equal(cv('dmove peek(5)'), `sys3331,3,peek(5),0:${R}`);   // no POKE in front: no helper
  assert.equal(cv('dobj 1,c,peek(5)'), 'z0=peek(5):poke3160,c*.00390625:poke3159,c-256*peek(3160):poke3161,z0');
  assert.equal(cv('dobj i+1,c'), 'z0%=3153+6*(i+1):pokez0%+1,c*.00390625:pokez0%,c-256*peek(z0%+1)');
});

test('result functions', () => {
  assert.equal(cv('a=derr(0)+drx(0)*dry(0)'), 'a=za+zx*zy');
  assert.equal(cv('if derr(0) then 9100'), 'if za then 9100');
  assert.equal(cv('e1=dpar(2):pc=dpar(0)'), 'e1=(peek(3076)+256*peek(3077)):pc=(peek(3072)+256*peek(3073))');
  assert.equal(cv('x=dpar(k)'), 'x=(peek(3072+2*k)+256*peek(3073+2*k))');
  assert.equal(cv('x=dpar(k+1)'), 'x=(peek(3072+2*(k+1))+256*peek(3073+2*(k+1)))');
  assert.equal(cv('x=drx(0)or 1'), 'x=zx or 1');                 // "zxor" would be X + XOR
  assert.equal(cv('for k=1 to dpar(3):dview k:next'), `for k=1 to (peek(3078)+256*peek(3079)):sys3331,4,k,0:${R}:next`);
});

test('DCELL: called in front of its statement', () => {
  const D = (v) => `poke3073,${v}*.00390625:poke3072,${v}-256*peek(3073):sys3331,5,0,0:${R}`;
  assert.equal(cv('t=dcell(c)'), `${D('c')}:t=zx`);
  assert.equal(cv('t=dcell(c+w*h)'), `z0=c+w*h:poke3073,z0*.00390625:poke3072,z0-256*peek(3073):sys3331,5,0,0:${R}:t=zx`);
  assert.equal(cv('u=dcell(a)+dcell(b)'), `${D('a')}:z0=zx:${D('b')}:u=z0+zx`);
  assert.equal(cv('u=dcell(dcell(a))'), `${D('a')}:z0=zx:${D('z0')}:u=zx`);
  assert.equal(cv('if dcell(c)=1 then dmove 1:else dview'), `${D('c')}:if zx=1 then sys3331,3,1,0:${R}:else sys3331,4,0,0:${R}`);
  assert.equal(cv('a=1:t=dcell(c)'), `a=1:${D('c')}:t=zx`);
  assert.equal(cv('t=dcell(c)+drx(0)'), `${D('c')}:t=zx+zx`);   // DRX behind DCELL reads the DCELL's X in both forms
  assert.equal(cv('dsetcell c,dcell(c)+1'), `${D('c')}:${D('c').replace(/:sys.*$/, '')}:sys3331,6,zx+1,0:${R}`);
  assert.equal(cv('x=dpar(dcell(c))'), `${D('c')}:x=(peek(3072+2*zx)+256*peek(3073+2*zx))`);
});

test('strings, REM, DATA and lines without keywords stay as they are', () => {
  const src = ['# comment dmove 1', '', '10 print "dmove 3 in a string":data dview,1,derr', '20 rem dmap inside rem',
    '30 dx(0)=1:dy(1)=2:dr=3:d=dr+dx(1)', '40   poke 3072,1 : sys 3331,4,0,0'].join('\n');
  const r = convert(src, { tokens, prune: false });
  assert.equal(r.text, src);
  assert.deepEqual(r.lines, []);
  assert.equal(cv('print "dmove":dview:rem dview'), `print "dmove":sys3331,4,0,0:${R}:rem dview`);
  assert.deepEqual(uses(`${src}\n50 dview\n60 a=derr(0)`, { tokens }), [50, 60]);
});

test('refusals with the line number', () => {
  refused('za=1', /reserved/);
  refused('x=1:zx1=2', /zx1/);
  refused('z0=1', /reserved/);
  refused('print z9', /reserved/);
  refused('if a then t=dcell(c)', /THEN \/ ELSE/);
  refused('if a then 100:else t=dcell(c)', /THEN \/ ELSE/);
  refused('a=drx(0)+dcell(c)', /in front of a DCELL/);
  refused('dsetpos dpar(0),dcell(c)', /in front of a DCELL/);
  refused('do while dcell(c)=1', /DO statement/);
  refused('def fn a(x)=dcell(x)', /DEF statement/);
  refused('print dmove', /does not start a statement/);
  refused('dmove 1 dview', /two DBE statements/);
  refused('dmove', /1 parameter/);
  refused('dmove 1,2', /1 parameter/);
  refused('dsetcell ,1', /empty parameter 1/);
  refused('dobj 1,,3', /empty parameter 2/);
  refused('dobj 1,c,', /comma at the end/);
  refused('dmove ,', /comma at the end/);
  refused('dmap "x"', /string/);
  refused('a=derr', /bracket/);
  refused('a=dpar(4)', /0 \.\.\. 3/);
  refused('dmove 256', /0 \.\.\. 255/);
  refused('dsetcell 65536,1', /0 \.\.\. 65535/);
  refused('dobj 16,0', /object/);
  refused('dobjn 17', /0 \.\.\. 16/);
  refused('dmove 1 rem x', /REM/);
  refused('if a then dmove 1 else dview', /ELSE/);
  refused('t=dcell(a)+dcell(b)+dcell(c)+dcell(d):dmap md:dmap wc', /bytes/);
  assert.throws(() => convert('dmove 1', { tokens }), /no line number/);
});

test('empty optional parameters (B1-12): default, kept slots and DOBJ fields not written', () => {
  const P = (a, v) => [`poke${a + 1},${v}*.00390625`, `poke${a},${v}-256*peek(${a + 1})`];
  const K = (a, v) => [`poke${a},${v & 255}`, `poke${a + 1},${v >> 8}`];
  const cases = [
    ['dobj g,c,,,ph', ['z0%=3153+6*g', 'pokez0%+1,c*.00390625', 'pokez0%,c-256*peek(z0%+1)', 'pokez0%+4,ph']],
    ['dobj 1,c,,7', [...P(3159, 'c'), 'poke3162,7']],
    ['dobj 0,c,,,,4', [...P(3153, 'c'), 'poke3158,4']],
    ['dobj 0,c,1,,,', null],
    ['dmap md,,1', [...P(3072, 'md'), ...K(3074, 0), 'sys3331,1,1,0', R]],
    ['dgeom mg,', null],
    ['dview ,1', ['sys3331,4,0,1', R]],
    ['dsound 1,', null],
    ['dsetitem c,v,', null],
    ['damdraw 0,0,,65535', [...K(3074, 65535), 'sys3331,18,0,0', R]],
    ['dlib 5,,,c', [...P(3072, 'c'), 'sys3331,5,0,0', R]],
    ['dlib 4,1,,,,,7', [...K(3078, 7), 'sys3331,4,1,0', R]],
    ['dscreen 0,16384,1,,34816', [...K(3072, 0), ...K(3074, 16384), ...K(3076, 0), ...K(3078, 34816), 'sys3331,15,1,0', R]],
  ];
  for (const [src, want] of cases) {
    if (want) assert.equal(cv(src), want.join(':'), src);
    else refused(src, /comma at the end/);
  }
  // the extension takes the same forms: an empty optional parameter is the default, as if it were not given
  assert.equal(cv('dmap md,,0'), cv('dmap md'));
  assert.equal(cv('daminit 1,,0'), cv('daminit 1'));
});

test('RREG only for the results that may be read (prune, B1c follow-up)', () => {
  const run = (src) => convert(src, { tokens }).text.split('\n');
  /** RREG behind the first DVIEW of a program ('' = none, else e.g. 'za,zx,zy', ',zx'). */
  const first = (prog) => { const m = /sys3331,4,0,0(?::rreg([^:\n]*))?/.exec(run(prog.join('\n')).join('\n')); return m[1] || ''; };
  // the template's main step: DMOVE keeps X only (mx = DRX), DVIEW frames, DVIEW and DAMDRAW 0,0 none
  const o = run(['10 trap 900', '20 getkey k$:if k$="x" then end', '30 dmove 1:mx=drx(0):if mx then 20', '40 n=dpar(3):if n>0 then for k=1 to n:dview k:next',
    '50 dview:damdraw 0,0:gosub 500:goto 20', '500 print dpar(0):return', '900 print "error";er:end'].join('\n'));
  assert.equal(o[2], '30 sys3331,3,1,0:rreg,zx:mx=zx:if mx then 20');
  assert.equal(o[3], '40 n=(peek(3078)+256*peek(3079)):if n>0 then for k=1 to n:sys3331,4,k,0:next');
  assert.equal(o[4], '50 sys3331,4,0,0:sys3331,18,0,0:gosub 500:goto 20');
  const cases = [
    [['10 trap 900', '20 dview:dview', '900 print derr(0):end'], 'za'],          // the TRAP target reads DERR: an error may happen anywhere
    [['10 dview', '20 if derr(0) then end'], 'za'],                            // the next line
    [['10 dview:gosub 100', '20 print drx(0):end', '100 return'], ',zx'],       // behind a GOSUB that returns
    [['10 dview:goto 30', '20 dview', '30 print dry(0)'], ',,zy'],             // behind GOTO
    [['10 gosub 100:end', '100 print derr(0)+dry(0):return', '200 dview:goto 100'], 'za,,zy'],
    [['10 dview:gosub 100:end', '100 print derr(0):return'], 'za'],            // inside the subroutine
    [['10 for i=1 to 2:print drx(0)+dry(0):dview:next'], ',zx,zy'],            // NEXT loops back
    [['10 for i=1 to 2', '20 if a then print derr(0)', '30 for j=1 to 2:dview:next:next'], 'za'],   // NEXT of the outer loop
    [['10 dview:if a then dview', '20 print derr(0)'], 'za'],                  // the false branch of an IF
    [['10 dview:if a then dview:else print derr(0)'], 'za'],                   // an ELSE part
    [['10 gosub 100:print derr(0)+drx(0)+dry(0)', '20 gosub 200:end', '100 dview:return', '200 return'], 'za,zx,zy'],   // RETURN reaches every return point
    [['10 dview:dview:if derr(0) then end'], ''],                              // the next call comes first
    [['10 if a then mx=1:else dmove 1:mx=drx(0)', '20 dview:goto 10'], ''],    // the THEN part does not reach the ELSE part
    [['10 dview:on a goto 20,30', '20 end', '30 print derr(0)'], 'za'],
    [['10 dview:run 30', '20 end', '30 print derr(0)'], 'za'],
    [['10 dview:do:print derr(0):dview:loop'], 'za'],
    [['10 dview:dview:resume next'], 'za,zx,zy'],                              // give up: RESUME, COLLISION, BEGIN / BEND
    [['10 dview:dview:collision 1,500'], 'za,zx,zy'],
    [['10 dview:dview:if a then begin:bend'], 'za,zx,zy'],
  ];
  for (const [prog, want] of cases) assert.equal(first(prog), want, prog.join(' / '));
  // DCELL always keeps everything (its value is zx)
  assert.ok(run('10 t=dcell(c):dview:dview')[0].includes(`sys3331,5,0,0:${R}:t=zx`));
  assert.deepEqual([convert('10 dview:dview', { tokens }).dropped, convert('10 dview:print drx(0)', { tokens }).partial], [2, 1]);
  assert.equal(convert('10 dview:dview', { tokens, prune: false }).dropped, 0);
});
