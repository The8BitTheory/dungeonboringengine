#!/usr/bin/env node
// VICE test of the tutorial steps of the manual (docs/manual/, spec docs/specs/M1-manual.md 7): builds a step
// (tutorial/build.js), boots it in x128 and plays the tour of tutorial/steps.json, one key per prompt.
//
// Usage: node wire/test/vice_tutorial.js [--step N] [--blitz] [--port N] [--timeout S] [--shots DIR] [--collection FILE] [--no-build]
//   --step N    one step (default: all steps, interpreted); --blitz: compiled with Blitz! (the keywords converted)
//   --shots DIR screenshots of the checkpoints that name one ("shot"): VICE's own rendering of the VDC (80-column window,
//               monitor command screenshot), cropped to the left half of the 640 x 200 screen (320 x 200: the view,
//               the position line and the message area) and doubled in height (VDC pixels are twice as high as wide). The emulator leaves warp mode for 4 Kernal IRQs so that it renders a frame.
//   --port N    VICE monitor port (default DBE_VICE_PORT, else 6645; range 6645-6649, never 6510)
//   --collection FILE  the steps from a collection disk (build/manual/tutorial-NNN.d81 of tutorial/build.js --all): its BOOT
//               runs (it ends with NEW, line 50), then the test types RUN"STEPn" (as rU"STEPn", the keyboard buffer
//               holds 10 keys); the checks use the step's own build
//   --verbose   one line per prompt (pose, popup, result); env VT_TRACE=1: every monitor stop
// Event driven: breakpoints at the Kernal GETIN ($FFE4), at the BASIC error vector ($0300) and, from the first prompt
// on, at the BASIC main loop (vector $0302: the program has ended). A prompt is a GETIN with an empty keyboard buffer
// ($D0 = 0) at BASIC line 2000 or 6950 (Blitz!: every such GETIN). Any other stop after the first prompt fails: a GETIN
// at another line, a BASIC error, the end of the program before the tour is used up. The timeout is only a guard.
// Keys go into the keyboard buffer ($034A, count $D0). The tour ends with X; the program must then end.
//
// Checked at every prompt where steps.json declares no popup: the shown page (bitmap rows 0-175, the attribute cells)
// against the model page (tools/js/core/wpage.js: the frame and the final view of wire.js render() at the lib's pose,
// with the map and its content layer read from the DMP in bank 1, items drawn from step "items" on); the position line
// against the pose ("posline"; "hp": the HP field shows 1 ... 20). At the checkpoints (steps.json "checkpoints", "at" =
// prompt number, 0 = the first prompt): "map" (the level by its DMP header), "pose" [x, y, "NESW"], "msg" (text of the
// message area, "" = empty), "hp" [min, max], "cells" {"x,y": tile id}, "popup" ("automap": the popup against
// tools/js/core/amap.js; "question", "inventory": not compared with the view), "screen" [[pixel row, byte column,
// text], ...] (text cells of the shown page), "shot" (file name without .png). Text cells are matched against the font
// the program copied to VRAM 40960 (8 rows per character, code n at 40960 + 8 (n - 32)).
import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import * as WP from '../../tools/js/core/wpage.js';
import { encodePng, decodePng } from '../../tools/js/core/io/png.js';
import * as vs from '../../test/lib/vice.js';
import * as T from '../../tutorial/build.js';
import { LIBDIR } from '../../tools/js/cli/dbew-build.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const GETIN = 0xFFE4;
const PAGES = [0x0000, 0x4000];
const FONT = 40960;
const DUMP_END = 0xA300;
const TEXTROW = 176;                                  // rows 176-199: position line and message area (checked as text)
const args = process.argv.slice(2);
const opt = (n, d = null) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const flag = (n) => args.includes(`--${n}`);
const BLITZ = flag('blitz');
const TMO = parseInt(opt('timeout', '300'), 10);
const SHOTS = opt('shots') ? resolve(opt('shots')) : null;
const COLLECTION = opt('collection') ? resolve(opt('collection')) : null;
const DIRS = 'NESW';

/** Labels of the lib build (wlib.lbl, VICE format): pos, vdir, pg_show. */
function labels(path) {
  const l = {};
  for (const line of readFileSync(path, 'latin1').split('\n')) {
    const m = /^al ([0-9A-Fa-f]+) \.(\w+)$/.exec(line.trim());
    if (m) l[m[2]] = parseInt(m[1], 16);
  }
  return l;
}

async function pickPort() {
  const p0 = parseInt(opt('port', process.env.DBE_VICE_PORT || '6645'), 10);
  for (const p of [p0, 6645, 6646, 6647, 6648, 6649]) if (p >= 6645 && p <= 6649 && await vs.portFree(p)) return p;
  console.error('no free VICE monitor port in 6645-6649');
  process.exit(2);
}

// ------------------------------------------------------------------ text cells
/** Text of n character cells at pixel row `row`, byte column `col` of the page at base (font: VRAM 40960). */
function textAt(vram, base, row, col, n) {
  let s = '';
  for (let i = 0; i < n; i++) {
    let ch = '?';
    for (let c = 0; c < 96 && ch === '?'; c++) {
      let ok = true;
      for (let r = 0; r < 8 && ok; r++) ok = vram[base + (row + r) * 80 + col + i] === vram[FONT + c * 8 + r];
      if (ok) ch = String.fromCharCode(c + 32);
    }
    s += ch;
  }
  return s.toLowerCase();
}
const two = (n) => ` ${n}`.slice(-2);

// ------------------------------------------------------------------ screenshot
/** VICE screenshot (PNG of the VDC canvas with its border) -> the left half (320 x 200) of the 640 x 200 screen, doubled in height. The screen's
 *  top-left corner is found from the outer frame of the view (native pixel 12, 12; drawn by line 120 of every step). */
function cropShot(src, dst) {
  const img = decodePng(readFileSync(src));
  const { width: w, height: h, rgba: data } = img;
  const ch = 4;
  const lit = (x, y) => { const o = (y * w + x) * ch; return data[o] + data[o + 1] + data[o + 2] > 300; };
  let fx = -1, fy = -1;
  for (let y = 0; y < h && fy < 0; y++) for (let x = 0; x < w; x++) if (lit(x, y)) { fx = x; fy = y; break; }
  if (fy < 0) throw new Error(`screenshot ${src}: empty`);
  const x0 = fx - 12, y0 = fy - 12;
  const SW = 320;                                      // the game uses the left half of the screen
  const rgb = new Uint8Array(SW * 400 * 3);
  for (let y = 0; y < 200; y++) for (let x = 0; x < SW; x++) {
    const sx = x0 + x, sy = y0 + y;
    if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
    const o = (sy * w + sx) * ch;
    for (const yy of [2 * y, 2 * y + 1]) rgb.set([data[o], data[o + 1], data[o + 2]], (yy * SW + x) * 3);
  }
  writeFileSync(dst, encodePng({ width: SW, height: 400, rgb }));
}

// ------------------------------------------------------------------ VICE run
async function runStep(s, build, port, disk = build.disk, runName = null) {
  const boot = join(build.out, 'boot.prg');
  let typed = false;
  const lbl = labels(join(LIBDIR, 'wlib.lbl'));
  const md = build.mem.dmp, slot = build.mem.dmpSlot;
  const keys = s.tour;
  const shotAt = new Map((s.checkpoints || []).filter((c) => c.shot).map((c) => [c.at, c.shot]));
  const res = { prompts: [], fail: null, ended: false };
  const tmpd = join(build.out, 'vt');
  mkdirSync(tmpd, { recursive: true });
  const vramf = join(tmpd, 'vram.bin'), dmpf = join(tmpd, 'dmp.bin');
  const script = async (m) => {
    // BASIC 7 ROM: error handler (vector $0300) and main loop (vector $0302); checked at the first prompt. The vectors
    // are not set yet when the monitor connects (VICE has just been reset), so the ROM addresses are used.
    const errAt = 0x4D3F, mainAt = 0x4DC6;
    let errRt = -1;                                        // Blitz!: its runtime's error handler (vector $0300 at the first prompt)
    const prog = readFileSync(join(build.out, 'demo.prg')).subarray(2, 18);
    const romIn = async () => { await m.cmd('bank cpu'); const cr = (await m.mem(0xFF00))[0]; await m.cmd('bank ram00'); return !(cr & 2); };
    const stepLoaded = async () => Buffer.from(await m.mem(0x4001, prog.length)).equals(prog);
    await m.bp(errAt);
    await m.bp(mainAt);
    let bpGet = await m.bp(GETIN);
    let i = 0, armed = false;
    for (;;) {
      let pc;
      try { [pc] = await m.go(); } catch (e) {
        if (e instanceof vs.Exited) { res.fail ||= 'VICE ended'; return; }
        throw e;
      }
      await m.cmd('bank ram00');
      if (process.env.VT_TRACE) console.log(`stop $${pc.toString(16)} line ${(await m.mem(0x3B, 2)).join(',')} nd ${(await m.mem(0xD0))[0]} armed ${armed} i ${i}`);
      if ((pc === errAt || pc === mainAt) && !(await romIn())) continue;   // RAM code at the same address (Blitz!)
      if (pc === errAt || pc === errRt) {
        const x = await m.regX();
        if (x >= 128) continue;                            // X = $80: READY goes through the error handler
        const [lo, hi] = await m.mem(0x3B, 2);
        res.fail = `BASIC error ${x} in line ${lo | (hi << 8)} (after ${i} keys)`;
        res.dump = await dumpScreen(m, lbl);
        m.send('quit\n');
        return;
      }
      if (pc === mainAt && !(await stepLoaded())) {        // the boot program
        const [b0, b1] = await m.mem(0x3B, 2);
        if (runName && !typed && (b0 | (b1 << 8)) === 50) {   // collection disk: BOOT ended (line 50 NEW); type rU"STEPn" + RETURN
          const t = [0x52, 0xD5, 0x22, ...[...runName].map((c) => c.charCodeAt(0)), 0x22, 0x0D];
          await m.cmd(`> 034a ${t.map((b) => b.toString(16).padStart(2, '0')).join(' ')}`);
          await m.cmd(`> 00d0 ${t.length.toString(16).padStart(2, '0')}`);
          typed = true;
        }
        continue;
      }
      if (pc === mainAt) {                                 // back in direct mode: the step has ended
        if (i < keys.length) res.fail = `the program ended after ${i} of ${keys.length} keys`;
        else res.ended = true;
        if (res.fail) res.dump = await dumpScreen(m, lbl);
        m.send('quit\n');
        return;
      }
      if (pc !== GETIN) continue;
      if ((await m.mem(0xD0))[0]) continue;                // a key is waiting: GETIN fetches it
      const [l0, l1] = await m.mem(0x3B, 2);
      const line = l0 | (l1 << 8);
      if (!BLITZ && ![2000, 6950].includes(line)) {
        if (!armed) continue;                              // before the first prompt (boot)
        res.fail = `GETIN in line ${line} with an empty keyboard buffer (after ${i} keys)`;
        res.dump = await dumpScreen(m, lbl);
        m.send('quit\n');
        return;
      }
      if (!armed) {
        const v = await m.mem(0x300, 4);
        const ve = v[0] | (v[1] << 8);
        if ((v[2] | (v[3] << 8)) !== mainAt || (ve !== errAt && !BLITZ)) { res.fail = `BASIC vectors $0300 / $0302 changed: ${v.map((b) => b.toString(16)).join(' ')}`; m.send('quit\n'); return; }
        if (ve !== errAt) { errRt = ve; await m.bp(errRt); }
        armed = true;
      }
      if (i >= keys.length) { res.fail = `prompt after the last key (the tour must end the program with X)`; m.send('quit\n'); return; }
      // prompt i: pose, shown page, DMP (bank 1), VRAM
      await m.cmd('bank ram01');
      const pv = await m.mem(lbl.pos, 3), show = (await m.mem(lbl.pg_show))[0];
      if (existsSync(dmpf)) rmSync(dmpf);
      await m.cmd(`bsave "${dmpf}" 0 ${md.toString(16)} ${(md + slot - 1).toString(16)}`);
      await m.cmd('bank vdc');
      if (existsSync(vramf)) rmSync(vramf);
      await m.cmd(`bsave "${vramf}" 0 0000 ${(DUMP_END - 1).toString(16)}`);
      await m.cmd('bank ram00');
      res.prompts.push({ i, line, pos: pv[0] | (pv[1] << 8), dir: pv[2], show, vram: new Uint8Array(readFileSync(vramf)), dmp: new Uint8Array(readFileSync(dmpf)) });
      if (SHOTS && shotAt.has(i)) {                        // leave warp for 4 Kernal IRQs so that VICE renders frames, then take its VDC screenshot
        await m.cmd('warp off');
        const iv = await m.mem(0x314, 2);
        await m.cmd(`del ${bpGet}`);
        const b = await m.bp(iv[0] | (iv[1] << 8));
        for (let k = 0; k < 4; k++) await m.go();
        await m.cmd(`del ${b}`);
        const raw = join(tmpd, 'shot.png');
        if (existsSync(raw)) rmSync(raw);
        await m.cmd(`screenshot "${raw}" 2`);
        await m.cmd('warp on');
        await m.cmd('bank ram00');
        mkdirSync(SHOTS, { recursive: true });
        cropShot(raw, join(SHOTS, `${shotAt.get(i)}.png`));
        res.shots = (res.shots || 0) + 1;
        bpGet = await m.bp(GETIN);
      }
      const k = keys[i];
      await m.cmd(`> 034a ${k.charCodeAt(0).toString(16).padStart(2, '0')}`);
      await m.cmd('> 00d0 01');
      i++;
    }
  };
  const a = ['-default', '-warp', '-sounddev', 'dummy', '-debugcart', '-80col', '-VDC64KB', '-drive8type', '1581', '+drive8truedrive', '-trapdevice8',
    '-8', disk, '-autostartprgmode', '1', '-autostart', boot, '-limitcycles', '3000000000'];
  const [, rc] = await vs.runVice(a, port, TMO, script);
  res.rc = rc;
  return res;
}

/** Text rows of the shown page and the pose, for a failure report. */
async function dumpScreen(m, lbl) {
  await m.cmd('bank ram01');
  const show = (await m.mem(lbl.pg_show))[0];
  await m.cmd('bank vdc');
  const v = await m.mem(PAGES[show & 1] + 176 * 80, 80 * 24);
  const f = await m.mem(FONT, 768);
  await m.cmd('bank ram00');
  const vram = new Uint8Array(65536);
  vram.set(v, PAGES[show & 1] + 176 * 80); vram.set(f, FONT);
  return [176, 184, 192].map((r) => textAt(vram, PAGES[show & 1], r, 0, 40).trimEnd());
}

// ------------------------------------------------------------------ checks
function check(s, build, res) {
  const d = W.parseDwg(build.dwg.content);
  const scr = s.screen || {};
  const sets = scr.items ? [...build.sws.map(([, sw]) => W.parseSw(sw.content)), ...new Array(8).fill(null)].slice(0, 8) : null;
  const it = build.res.compiled.arrays.it;
  const tiles = build.project.data.tilesets[build.project.data.maps[build.project.data.game.start_map].tileset];
  const tileIndex = (id) => { const t = tiles[id]; if (!t) throw new Error(`steps.json: unknown tile ${id}`); return t.index; };
  const levels = build.maps.map(([f, mp]) => [f, mp]);
  const ids = Object.keys(build.project.data.maps);
  const cps = new Map((s.checkpoints || []).map((c) => [c.at, c]));
  const errs = [];
  for (const p of res.prompts) {
    const e = [];
    const cp = cps.get(p.i) || {};
    const m = M.fromDmp(new Uint8Array([0, 0, ...p.dmp]));
    const x = p.pos % m.width, y = Math.floor(p.pos / m.width), base = PAGES[p.show & 1];
    // level by its DMP header (size, start, direction)
    const lv = levels.findIndex(([, mp]) => mp.width === m.width && mp.height === m.height && mp.start === m.start && mp.direction === m.direction);
    if (cp.map !== undefined && ids[lv] !== cp.map) e.push(`map ${ids[lv] ?? '?'} <> ${cp.map}`);
    if (cp.pose && (cp.pose[0] !== x || cp.pose[1] !== y || cp.pose[2] !== DIRS[p.dir])) e.push(`pose ${x},${y},${DIRS[p.dir]} <> ${cp.pose.join(',')}`);
    if (cp.cells) for (const [k, id] of Object.entries(cp.cells)) {
      const [cx, cy] = k.split(',').map(Number);
      if (m.cells[cy * m.width + cx] !== tileIndex(id)) e.push(`cell ${k}: tile ${m.cells[cy * m.width + cx]} <> ${id}`);
    }
    if (!cp.popup || cp.popup === 'automap') {            // the shown page against the model
      const scene = sets ? { objs: [], sets, mapW: m.width, mapH: m.height, itemSet: Array.from({ length: 64 }, (_, k) => (k > 0 && k < it.length ? it[k][1] + 1 : 0)), content: (cx, cy) => m.content[cy * m.width + cx], itemPhase: 0 } : null;
      const r = W.render(d, W.mapAccess(m), { x, y, v: p.dir, pose: 0 }, scene);
      const pg = WP.page(d, r);
      if (cp.popup === 'automap') WP.automap(d, pg, m, x, y, p.dir, 1);
      let n = 0, first = -1;
      for (let a = 0; a < TEXTROW * 80; a++) if (p.vram[base + a] !== pg.bm[a]) { n++; if (first < 0) first = a; }
      if (n) e.push(`bitmap ${n} bytes differ from the model${cp.popup ? ' (automap popup)' : ''}, first at row ${Math.floor(first / 80)} byte ${first % 80}`);
      const ab = 0x8000 + (p.show & 1) * 0x800;
      let na = 0;
      for (let a = 0; a < 2000; a++) if (p.vram[ab + a] !== pg.at[a]) na++;
      if (na) e.push(`attributes: ${na} cells differ from the model`);
    }
    if (!cp.popup && scr.posline) {
      const t = textAt(p.vram, base, 176, 0, 40);
      const want = `  x ${two(x)}  y ${two(y)}  ${'nesw'[p.dir]}`;
      if (t.slice(0, 15) !== want) e.push(`position line "${t.slice(0, 15)}" <> "${want}"`);
      if (scr.hp) {
        const hp = parseInt(t.slice(35, 37), 10);
        if (t.slice(32, 34) !== 'hp' || !(hp >= 1 && hp <= 20)) e.push(`hp field "${t.slice(32, 37)}"`);
        if (cp.hp && !(hp >= cp.hp[0] && hp <= cp.hp[1])) e.push(`hp ${hp} not in ${cp.hp.join(' ... ')}`);
      }
    }
    if (cp.msg !== undefined) {
      const t = `${textAt(p.vram, base, 184, 2, 36).trim()} ${textAt(p.vram, base, 192, 2, 36).trim()}`.trim();
      if (t !== cp.msg.toLowerCase()) e.push(`message "${t}" <> "${cp.msg}"`);
    }
    if (cp.screen) for (const [row, col, want] of cp.screen) {
      const t = textAt(p.vram, base, row, col, want.length);
      if (t !== want.toLowerCase()) e.push(`text at row ${row} byte ${col}: "${t}" <> "${want}"`);
    }
    p.note = { x, y, dir: DIRS[p.dir], map: ids[lv] ?? '?', popup: cp.popup || '' };
    if (e.length) errs.push([p.i, e]);
  }
  return errs;
}

// ------------------------------------------------------------------ main
async function main() {
  const steps = opt('step') ? [parseInt(opt('step'), 10)] : T.STEPS.steps.map((s) => s.n);
  const port = await pickPort();
  let bad = 0;
  for (const [k, n] of steps.entries()) {
    const s = T.stepOf(n);
    const t0 = Date.now();
    const build = T.buildStep(n, { blitz: BLITZ, libs: !flag('no-build') && k === 0 });
    const t1 = Date.now();
    let res;
    if (COLLECTION) res = await runStep(s, build, port, COLLECTION, s.run);   // the step from the collection disk: BOOT, then RUN"STEPn" typed
    else res = await runStep(s, build, port);
    const errs = res.fail ? [] : check(s, build, res);
    const t2 = Date.now();
    if (flag('verbose') || res.fail || errs.length) {
      for (const p of res.prompts) {
        const e = errs.find(([i]) => i === p.i);
        console.log(`  ${String(p.i).padStart(3)} ${p.i > 0 ? s.tour[p.i - 1] : '-'} ${p.note ? `${p.note.map} ${p.note.x},${p.note.y} ${p.note.dir} ${p.note.popup}` : ''} ${e ? 'ERROR ' + e[1].join('; ') : 'ok'}`);
      }
    }
    if (res.fail) console.log(`  FAIL: ${res.fail}${res.dump ? `\n  screen: ${res.dump.map((l) => `"${l}"`).join(' / ')}` : ''}`);
    const ok = !res.fail && !errs.length && res.ended && res.prompts.length === s.tour.length;
    if (!ok) bad++;
    console.log(`step ${n}${BLITZ ? ' (Blitz!)' : ''}: ${ok ? 'ok' : 'FAIL'}, ${res.prompts.length} prompts, ${(s.checkpoints || []).length} checkpoints${res.shots ? `, ${res.shots} screenshots` : ''}; build ${((t1 - t0) / 1000).toFixed(1)} s, VICE + checks ${((t2 - t1) / 1000).toFixed(1)} s`);
  }
  process.exit(bad ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
