#!/usr/bin/env node
// dbew game builder (docs/specs/E1-dbew-editor.md 9 / 10 E0; generic successor of the former demo-vector/build.js):
// builds a game disk from a dbew game project (one TOML, tools/js/core/project.js).
//   node tools/js/cli/dbew-build.js GAME.toml [--blitz] [--nosprites] [--nostyles] [--nocolor] [--keys STRING]
//        [--view FILE] [--program FILE] [--out DIR] [--no-index]
//   --blitz      Blitz! compilation (improved runtime, --fastmath auto; disk STEM-blitz-NNN.d81)
//   --nosprites  program without the @S: lines (sprite sets, SPRITESET, object list; the @N: lines instead), no sprite sets on the disk
//                (lines marked @I: exist only in the interpreted program, e.g. loading the DBE keyword extension dbebasic;
//                --blitz removes them, the compiled program gets the keywords converted and needs no extension)
//   --nostyles   DWG without the [view.styles] tables; --nocolor: DWG without [view.color] (white on black)
//   --keys S     key hook build for tests: the program takes the keys from S (W S A D Q E T, no X) instead of GETKEY and ends
//                with the debug cartridge ($D7FF = 0) when they are used up (disk STEM-keys.d81)
//   --view FILE  another view (a view.toml or a project's [view]) instead of the project's [view]
//   --program FILE  another BASIC program instead of [game] program (M1: the tutorial steps tutorial/steps/NN-*.bas build
//                against one project); the disk file is still called demo
//   --out DIR    output folder (default build/<folder of GAME.toml>)
//   --no-index   no build index (comparison builds; the counter stays as it is)
// Build index (user request 2026-11-29): every build from the command line gets the next index (counter in .build-index next
// to GAME.toml, not in git, survives a deleted build/); it is in the disk file name and the disk name ("TITLE NNN").
// build() (tests: vice_demo.js through demo-vector/build.js) takes no index unless one is given.
// Disk: boot (VDC-BASIC v3 boot loader with RUN"DEMO"), vdcbasic3, [dbebasic (interpreted, when the program uses DBE keywords)], dbe0.2.stub, dbe0.2.keys (keyboard helper), dbew.lib,
// dbew.lo, dbew.ini (set-up loader), dbew.x (bank 1 $2000), dbew.am (automap module, bank 1 right behind dbew.x), demo
// ([game] program tokenized from $4001), the levels ([maps.*] file, one common DMP slot), wire.dwg, the sprite sets (ID.sw; E3: all of
// them, set s = order in [sprites], addresses and files in sa%() / sf$() of game.res),
// game.res (texts, flags, events, map files: tools/js/core/dbewres.js; E2, RESFILL fills the arrays of the template).
// The bank 1 data (DWG, DMP slot, sprite sets, game.res) is packed behind dbew.am; the addresses go into the program
// (line 16 @mem: md DMP, mg DWG, ms sprite set, mr game.res, vb / vl VRAM level slots).
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as W from '../core/wire.js';
import * as L from '../core/dbewlayout.js';
import * as P from '../core/project.js';
import { loadProject, viewTomlOf } from './dbew-project.js';
import { tok, bootPrg, VDC, VERSION, findNode, findBlitzc } from '../../../demo/build.js';
import { convert, uses, ConvertError } from '../core/dbebasic.js';
import { loadTokens } from './dbebasic.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const LIBDIR = process.env.DBEW_BUILD || join(ROOT, 'build', 'wire');   // dbew.lib / dbew.lo / dbew.ini / wlib.lbl (env DBEW_BUILD: another build)
/** Default output folder of a project: build/<folder of the project file>. */
export const outDirOf = (projectPath) => join(ROOT, 'build', basename(dirname(resolve(projectPath))));

/** Next build index of a project (.build-index next to the project file holds the last one). */
export function nextIndex(projectPath) {
  const f = join(dirname(resolve(projectPath)), '.build-index');
  const n = (existsSync(f) ? parseInt(readFileSync(f, 'utf8'), 10) || 0 : 0) + 1;
  writeFileSync(f, `${n}\n`);
  return n;
}

function sh(cmd, args) {
  const r = spawnSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status) throw new Error(`${cmd} ${args.join(' ')}: rc ${r.status}`);
}

/** Builds all files of project (path of GAME.toml); returns {disk, files, cfg, dwg, map, maps, sw (the first sprite set),
 *  sws ([[id, set]] all sprite sets in set order, E3), sprites, index, mem, project, res: {compiled (dbewres.compile), prg (game.res)}}. */
export function build({ project, view = null, out = null, nostyles = false, nocolor = false, keys = null, disk: diskName = null, libs = true, sprites = true, trapexit = false, blitz = false, index = null, dbebasic = 'auto', program = null } = {}) {
  const pr = loadProject(project);
  const game = pr.data.game;
  out = out || outDirOf(pr.path);
  mkdirSync(out, { recursive: true });
  if (libs) {                                           // libs = false: use the existing build/dbe*.stub and build/wire/dbew.lib
    sh('sh', [join(ROOT, 'engine', 'build.sh')]);
    sh('sh', [join(ROOT, 'wire', 'build.sh')]);
  }
  const cfg = view ? W.parseWire(viewTomlOf(view)) : pr.wire();
  if (nostyles) cfg.styles = null;
  if (nocolor) cfg.color = null;
  // bank 1 data area, packed (memory plan phase 3): tools/js/core/dbewlayout.js (shared with the editor); the addresses
  // go into line 16 (@mem)
  if (P.mapIds(pr.data)[0] !== game.start_map) throw new Error(`game.start_map ${game.start_map}: must be the first map (the program starts on level 0)`);
  const lay = L.layout(pr.data, { cfg, am: L.amOf(readFileSync(join(LIBDIR, 'dbew.am'))), sprites, resolve: pr.resolve });
  if (lay.errors.length) throw new Error(lay.errors[0]);
  const { mem, dwg, maps } = lay;
  const m = maps[0][1];
  const files = { 'wire.dwg': join(out, 'wire.dwg') };
  for (const [f, b] of lay.dmps) { files[f] = join(out, f); writeFileSync(files[f], b); }
  for (const [id, s] of lay.sws) {
    const name = `${id}.sw`;
    files[name] = join(out, name);
    writeFileSync(files[name], s.bytes);
  }
  const sw = lay.sws.length ? lay.sws[0][1] : null;
  writeFileSync(files['wire.dwg'], dwg.bytes);
  files['game.res'] = join(out, 'game.res');
  writeFileSync(files['game.res'], lay.res.prg);
  const prog = join(out, 'demo.prg');
  const progSrc = program ? resolve(program) : join(pr.dir, game.program || 'demo.bas');   // program: path (absolute or relative to the working directory)
  let text = readFileSync(progSrc, 'utf8')
    .split('\n').filter((l) => !(sprites ? l.startsWith('@N:') : l.startsWith('@S:')) && !(blitz && l.startsWith('@I:')))
    .map((l) => l.replace(/^@[SNI]:/, '')).join('\n');
  if (/@links/.test(text)) throw new Error('program: line 650 data @links is gone since E2 (the level links are link events in game.res)');
  if (!/^16 @mem$/m.test(text)) throw new Error('program: line 16 (memory layout placeholder) missing');
  text = text.replace(/^16 @mem$/m, `16 md=${mem.dmp}:mg=${mem.dwg}:ms=${mem.sw}:mr=${mem.res}:vb=${L.VSLOT_BASE}:vl=${mem.dmpSlot}`);
  if (keys !== null) text = keyHook(text, keys);
  if (trapexit) {                                       // tests: an error ends the emulator through the debug cartridge: exit code = BASIC error number (9000) or 100 + a / ds (9100)
    text = text.replace('9000 trap:slow:', '9000 trap:slow:bank 15:poke dec("d7ff"),er:').replace('9100 trap:slow:', '9100 trap:slow:bank 15:poke dec("d7ff"),100+a:');
  }
  const bas = join(out, 'demo-prep.bas');
  writeFileSync(bas, text);
  // DBE keywords (B1): Blitz! gets them converted to POKE / SYS / RREG (tools/js/core/dbebasic.js, before blitzprep);
  // the interpreted program needs the extension: dbebasic = 'auto' puts build/dbebasic on the disk when the program
  // uses a keyword (the template loads it in its @I: lines 12-13: BLOAD"DBEBASIC",B0 and SYS 14336 after VDC-BASIC), true always
  const dbeLines = uses(text, { tokens: loadTokens() });
  if (blitz) {
    const conv = join(out, 'demo-dbe.bas');
    try { writeFileSync(conv, convert(text, { tokens: loadTokens() }).text); } catch (e) {
      if (e instanceof ConvertError) throw new Error(`program ${basename(progSrc)}: ${e.message}`);
      throw e;
    }
    compileBlitz(out, conv, prog);
  } else tok(bas, prog, '0x4001');
  const withDbe = !blitz && (dbebasic === true || (dbebasic === 'auto' && dbeLines.length > 0));
  const boot = bootPrg(out);
  const nnn = index === null ? '' : String(index).padStart(3, '0');
  const stem = game.disk || basename(pr.dir);
  const title = game.title || stem;
  const disk = join(out, diskName || `${stem}${keys !== null ? '-keys' : ''}${blitz ? '-blitz' : ''}${nnn ? `-${nnn}` : ''}.d81`);
  if (existsSync(disk)) rmSync(disk);
  sh('c1541', ['-format', `${title}${nnn ? ` ${nnn}` : ''},01`, 'd81', disk, '-write', boot, 'boot', '-write', join(VDC, 'vdcbasic3.bin'), 'vdcbasic3',
    '-write', join(ROOT, 'build', `dbe${VERSION}.stub`), `dbe${VERSION}.stub`,
    '-write', join(ROOT, 'build', `dbe${VERSION}.keys`), `dbe${VERSION}.keys`,
    '-write', join(LIBDIR, 'dbew.lib'), 'dbew.lib', '-write', join(LIBDIR, 'dbew.lo'), 'dbew.lo', '-write', join(LIBDIR, 'dbew.ini'), 'dbew.ini', '-write', join(LIBDIR, 'dbew.x'), 'dbew.x', '-write', join(LIBDIR, 'dbew.am'), 'dbew.am', ...(withDbe ? ['-write', join(ROOT, 'build', 'dbebasic'), 'dbebasic'] : []), '-write', prog, 'demo',
    ...Object.entries(files).flatMap(([n, p]) => ['-write', p, n])]);
  return { disk, files, cfg, dwg, map: m, maps, sw, sws: lay.sws, sprites, index, mem, project: pr, res: lay.res };
}

// E0 / E1 level links (tools/js/core/dbewlayout.js; since E2 only for dbew-convert.js --e2)
export { links } from '../core/dbewlayout.js';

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
    throw new Error('keyHook: lines 1 / 2000 of the program changed, the key hook would not apply (the program would wait for keys)');
  }
  const end = 'bank 15:wait 54784,32:wait 54784,32,32:wait 54784,32:wait 54784,32,32:poke dec("d7ff"),0:end';
  if (/getkey/.test(text.replace(/^2000 getkey k\$$/m, '').replace(/^6950 getkey k\$:return$/m, ''))) {
    throw new Error('keyHook: a getkey of the program other than lines 2000 / 6950 (read keys through gosub 6950)');
  }
  if (/^6950 getkey k\$:return$/m.test(text)) text = text.replace('6950 getkey k$:return', `6950 if ki>len(ks$) then ${end}\n6955 k$=mid$(ks$,ki,1):ki=ki+1:return`);
  return text.replace('2000 getkey k$', `2000 if ki>len(ks$) then ${end}\n2005 k$=mid$(ks$,ki,1):ki=ki+1`)
    .replace(/^1 (poke 57,0:poke 58,\d+:clr:trap 9000)$/m, (l) => `${l}:ks$="${keys}":ki=1`);
}

/** Command line (also used by demo-vector/build.js): argv without the project path; returns the build result. */
export function cli(project, a) {
  const opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
  const r = build({
    project, view: opt('--view'), out: opt('--out'), nostyles: a.includes('--nostyles'), nocolor: a.includes('--nocolor'),
    sprites: !a.includes('--nosprites'), keys: a.includes('--keys') ? opt('--keys') : null, blitz: a.includes('--blitz'), program: opt('--program'),
    index: a.includes('--no-index') ? null : nextIndex(project),
  });
  console.log(`build ${r.index ?? '(no index)'}: ${r.disk}: DWG ${r.dwg.info.total} bytes, ${r.cfg.widthPx} x ${r.cfg.height}${r.cfg.color ? ', colours' : ''}`);
  { const x = (v) => '$' + v.toString(16).toUpperCase(), mm = r.mem; console.log(`bank 1 data: dbew.am ${x(mm.am)}, DWG ${x(mm.dwg)}, DMP slot ${x(mm.dmp)} (${mm.dmpSlot} bytes), sprite set ${x(mm.sw)}, game.res ${x(mm.res)} (${mm.resLen} bytes, arrays ${mm.arrays} bytes of BASIC variables), end ${x(mm.end)}, ${mm.free} bytes free to $8000`); }
  return r;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [project, ...a] = process.argv.slice(2);
  if (!project || project.startsWith('-')) {
    console.error('usage: dbew-build.js GAME.toml [--blitz] [--nosprites] [--nostyles] [--nocolor] [--keys S] [--view FILE] [--program FILE] [--out DIR] [--no-index]');
    process.exit(2);
  }
  cli(project, a);
}
