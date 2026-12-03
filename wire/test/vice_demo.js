#!/usr/bin/env node
// Demo test of the wireframe demo (demo/wire/demo.bas, docs/specs/W1-wireframe.md): boots build/demo/wire/dbew-demo.d81 in x128
// (VDC-BASIC boot -> demo.bas -> stub, dbew.lib), drives a key tour and compares both VRAM pages with the model at every prompt.
//
// Usage: node wire/test/vice_demo.js [--keys WSAD...] [--styles] [--blitz] [--port N] [--timeout S] [--no-build]
//                                    [--z64k [--shots DIR] [--at 0,1,3]] [--game DIR (default demo/wire; demo-vector)]
//   Default: DWG without [styles] (--styles: styled DWG of demo/wire/view.toml, W2) and without goblins (--sprites: W3, the 3 goblins
//   (--nodraw: goblins move and block in the model but are not drawn: checks demo.bas and the object list against a lib without
//   sprite drawing) of demo.bas with SW set at $4800: the model draws them (render(..., scene)), a blocked MOVE also steps them and redraws).
//   VICE flow (as test/vice_demo.js of DBE): the harness stops at the Kernal GETIN ($FFE4); at the prompt of demo.bas (BASIC line
//   2000, empty keyboard buffer) it reads the 32 KB of VRAM (`bank vdc`), pg_show, and compares with the model; then it writes the
//   next key into the keyboard buffer ($034A, count $D0). Event driven; the end is the last prompt (quit). Port 6640-6644.
//   Model: MOVE = tools/js/core/move.js; frames = wire.js render() with animPose (k = 1 ... n, then k = 0; adaptive step frames:
//   n and the poses from stats.blits of the last final view, animFrames / animPose with nspr); a blocked MOVE
//   (X <> 0) draws nothing (demo.bas line 2110); both pages as in the transfer (page extents); the frame around the view
//   (VDR 14,14,292,148 and 12,12,296,152 on both pages) is the outline model `frame()`; W5: attributes $8000-$8FFF white
//   (demo.bas line 100), every VIEW writes the attribute cells of the view on its page (render().attr).
//   --burst N  type-ahead: N keys at once into the Kernal keyboard buffer per prompt; the model runs them in order and drops
//            the rest of the group after a blocked move (demo.bas empties the buffer then)
//   --z64k   no monitor: key hook disks (build.js --keys), one Z64K run per checkpoint (keys up to it), the VDC frame at the end
//            is dumped by wire/test/Z64KShot.java (reflection) and written as PNG to DIR (default build/demo/wire/shots).
//   --stop   RUN/STOP held down from the first prompt on (after every keyboard scan of the Kernal IRQ, $F65D: $91 = $7F);
//            demo-vector ignores it (STOP vector $0328 -> $0FFD), so the tour must still reach every prompt.
//   --esc    at the first prompt one RUN/STOP press is emulated in the Kernal matrix scan (SCNKEY $C576 / $C5A5: row 7,
//            column 7); the keyboard buffer must then hold ESC (27) and nothing else; ends there (no tour).
//   demo-vector (E2, 2026-12-01): the model also runs the events of game.res (texts in the message area, hit points,
//            tile changes, teleports, flag door locks, the BASIC hook; demo.bas 7100-8510, the arrays of
//            tools/js/core/dbewres.js compile) and draws the text rows below the view (position line, HP, message area:
//            VMP with the VDC character ROM font, which the program copies to VRAM 40960; compared too). The damage of a
//            trap is random (RND): the model reads the new HP from the screen and checks the range. --tour events: a tour
//            that triggers every event kind. --dry: the model alone (no VICE): prints the tour path and the messages.
//   demo-vector (E3, 2026-12-03): items on the floor (content byte, ITEMSET of it%(i,1), every sprite set of the build),
//            "you see" on a step onto an item, G take (SETITEM, the view again), I inventory popup (VRAM compared) and
//            use / equip by digit, door lock by item, give; --tour items plays them.
// Time per key: monitor stopwatch from the key to the next prompt (clocks = us at 1 MHz; the demo runs the moves with FAST).
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as W from '../../tools/js/core/wire.js';
import * as R from '../../tools/js/core/dbewres.js';

/** Lines of a text in the message area of demo.bas (7400, 7450-7480: 2 lines of 36 characters, a longer text breaks at
 *  the last space within the first 37 characters); null if it does not fit. Template only: the editor knows no layout. */
export function wrap(s, cols = 36, lines = 2) {
  const out = [];
  let t = String(s);
  while (t.length > cols) {
    if (out.length >= lines - 1) return null;
    const j = t.lastIndexOf(' ', cols);
    if (j < 1) return null;
    out.push(t.slice(0, j));
    t = t.slice(j + 1);
  }
  out.push(t);
  return out;
}
import { move } from '../../tools/js/core/move.js';
import { amapDraw, amapReveal } from '../../tools/js/core/amap.js';
import { encodePng } from '../../tools/js/core/io/png.js';
import * as vs from '../../test/lib/vice.js';
// --game DIR: the demo folder (build.js, demo.bas; default demo/wire, e.g. demo-vector for the vector demo game)
const GAME = process.argv.includes('--game') ? process.argv[process.argv.indexOf('--game') + 1] : join('demo', 'wire');
const db = await import(new URL(`../../${GAME}/build.js`, import.meta.url).href);
import { GoblinSim } from '../../test/vice_demo.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(HERE));   // (also used by GAME above through import.meta.url)
const GETIN = 0xFFE4;
const PAGES = [0x0000, 0x4000];
const ATTRS = [0x8000, 0x8800];                         // W5: attribute areas of the pages (demo.bas: SCREENSET P2 / P3)
const VTOP = 0x9000;
const VECTOR = GAME.includes('demo-vector');            // the vector demo game: text rows and events are modelled (E2)
const DUMP_END = VECTOR ? 0xA300 : VTOP;                // dumped VRAM: bitmaps, attributes, (vector) level slots and font
const SLOTS = [0x9000, 0xA000];                         // VRAM level slots (VCOPY): not compared
const FONT_AT = 0xA000;                                 // demo.bas line 100: the 96-character font of the text rows (40960)
const TEXTROW = 166;                                   // rows TEXTROW-199 of both pages: text below the frame (modelled only for demo-vector)
const TEXTSKIP = !VECTOR;                               // compared VRAM: $0000-$8FFF (bitmaps and attributes), vector: also the text rows and the font
const ACTION = { W: 0, S: 1, A: 2, D: 3, Q: 4, E: 5, T: 6 };
// tour: moves, blocked moves (walls ahead / behind / aside), turns, turn around
const TOUR = 'WWWWSSADADQWWEETWWWQDQWWAAWDDSEEWWWWTWWSSSDAQWAAEWDTWWWWWWSSSA';
// --tour levels (demo-vector, 2026-11-30): ladder down and back up, stairs down and back, stairs up and back, ladder up and
// back down (maps of demo-vector/game.toml); every link asks first (popup, demo.bas 6900): Y after each, once N (stairs down)
// --tour automap (demo-vector, 2026-11-30): walks through the yard and along the corridors, key M (automap popup over the view,
// demo.bas 6800-6820) at several places, closed by space; the popup is compared with tools/js/core/amap.js
const AM_TOUR = 'M ' + 'WWWW' + 'M ' + 'QWWEWWW' + 'M ' + 'TWWWWWWQ' + 'M ' + 'WWWWW' + 'M ';
// --tour levelmap (2026-12-01, levels kept in VRAM by VCOPY): automap, stairs down and back up, automap again (the seen
// cells of the main level must have survived the round trip), then down again (the lower level comes back from VRAM)
const LM_TOUR = 'M ' + 'QWWY' + 'M ' + 'WTWY' + 'M ' + 'WTWY' + 'M ';
const LEVEL_TOUR = 'QWWY' + 'WTWY' + 'WWWEWQWWWWWQWWEWWQW' + 'NWY' + 'TWY' + 'QWWEWWWWWWWQWY' + 'TWY' + 'EWWWWWWWQWWWWQWWWWWEWWWQWWWY' + 'WTWY';
// --tour events (demo-vector, E2, 2026-12-01): every event kind of game.toml: the sign (use), up the west corridor past
// the once text (3,9) to the magic barrier at 8,2 (blocked: the plate is up), back past the once text (nothing now), the
// dart trap, the fountain (heal), the pressure plate (flag plate on), up again through the barrier, the secret wall at 9,4
// (use) and a look into the yard, back down to the teleport at 1,14 (into the closed east corridor), the BASIC hook at
// 18,8, the teleport back at 18,9, the ladder up (question Y), the lever on the level above (use: the gate at 14,7 of the
// main level opens when the player comes back), the ladder down, through the open gate
// --tour items (demo-vector, E3, 2026-12-03): G on an empty cell, onto the potion in the start room (5,12: "you see"),
// take it, the inventory (I, closed by X), over the pressure plate (5,11: the barrier at 8,2 opens) to the dart trap
// (4,10), the potion used (I 1), up past the once text (3,9) and through the barrier to the rusty key at 8,3 (take), back
// and east to the ladder up at 9,8 (Y); on the level above north into the locked door at 7,3 (the key opens it and is used
// up; this step is blocked), through it to the chest at 7,1 (give: leather armour), equip it (I 1), the inventory again
// (I X), back down the ladder (Y), east and through the door at 13,6 into the yard to the short sword at 16,3 (take,
// equip: I 1), the inventory with both (I X)
const IT_TOUR = 'G' + 'QWQWWW' + 'G' + 'IX' + 'QWWQW' + 'I1' + 'WEWWWWWQWWEWWWWEWWWWWWWEWW' + 'G'
  + 'QQWWQWWWWWWWQWWWWQWWWWWEWWWQWWW' + 'Y' + 'QW' + 'WWWW' + 'I1' + 'IX' + 'QQWWWW' + 'Y'
  + 'QWWWWQWWWWWEWWW' + 'G' + 'I1' + 'IX';
const EV_TOUR = 'WEWQ ' + 'TWWQWWWWWQWWEWWWWEWWWWWWWEW'
  + 'EWWWWWWWQWWWWQWWEWWWWW' + 'QWWQ ' + 'TW'
  + 'EWWEWWWWWWQWWEWWWWEWWWWWWWEWWWQ '
  + 'WWW' + 'TWWW' + 'EWWW' + 'QWWWWWWW' + 'QWWWW' + 'QWW' + 'EWWWWWWWWW' + 'EWW'
  + 'WEWW'
  + 'WEWWQWWWWWWWEWWWEWWWQWWWY'
  + 'W ' + 'TWY'
  + 'TWWWWQWEWW';

const args = process.argv.slice(2);
const opt = (n, d = null) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const flag = (n) => args.includes(`--${n}`);
/** Sprite tour: shortest key path (W, Q, E) from the start to the first goblin route (13, 3) facing north, then turns and steps
 *  among the goblins (their routes are in demo.bas 620-640), so that goblins are seen, pass by and block. */
function spriteTour(map) {
  const goal = (c, v) => c === 3 * map.width + 13 && v === 0;
  const seen = new Map([[`${map.start},${map.direction}`, '']]);
  let q = [[map.start, map.direction]];
  while (q.length) {
    const nq = [];
    for (const [c, v] of q) {
      const path = seen.get(`${c},${v}`);
      if (goal(c, v)) return path + 'WWSSQEWWAADDEEQWTWWWSSWWQQWWEWSWWQWWWWEEWSSAD';
      for (const k of 'WQE') {
        const m = move(map, c, v, [], ACTION[k]);
        if (m.x !== 0 || seen.has(`${m.pos},${m.dir}`)) continue;
        seen.set(`${m.pos},${m.dir}`, path + k);
        nq.push([m.pos, m.dir]);
      }
    }
    q = nq;
  }
  throw new Error('no path to the goblin area');
}

const TOURS = { levels: LEVEL_TOUR, automap: AM_TOUR, levelmap: LM_TOUR, events: EV_TOUR, items: IT_TOUR };
let KEYS = (opt('keys', TOURS[opt('tour')] || TOUR)).toUpperCase();
const STYLES = flag('styles');
const STOPKEY = flag('stop');                           // --stop: RUN/STOP held down all the time (Kernal UDTIM: $91 = $7F after every scan, $F65D); the game must ignore it
const STOPSCAN = 0xF65D;                                // rts of the Kernal keyboard scan, right after sta $91 (kernal 318020-05)
const SOUND = flag('sound');                            // --sound: per prompt the step / turn sounds (watch on SID voice 3 frequency hi, $D40F) against the model
const ESCKEY = flag('esc');                             // --esc: one RUN/STOP press emulated in the Kernal matrix scan at the first prompt; expects ESC (27) in the keyboard buffer
const SCAN_ANY = 0xC576, SCAN_BIT = 0xC5A5;             // kernal 318020-05 SCNKEY: cpx #$FF after ldx $DC01 (any key?), bit loop head (A = column bits, Y = key index)
const BLITZ = flag('blitz');                            // Blitz! compilation of demo.bas (no BASIC line in $3B/$3C: every GETIN with an empty buffer is the prompt)
const SPRITES = flag('sprites');                      // W3: goblins (default off until the assembly renderer draws sprites)
const BURST = parseInt(opt('burst', '1'), 10);    // --burst N: N keys at once into the keyboard buffer (type-ahead; a blocked move empties it)
let GROUPS = [];
const TMO = parseInt(opt('timeout', flag('z64k') ? '1200' : '600'), 10);
const hex = (v, n = 4) => v.toString(16).padStart(n, '0');

// ------------------------------------------------------------------ model
/** Frame of demo.bas line 120: VDR x,y,w,h as outlines (one pixel wide), 640 x 200 bitmap, stride 80. */
function frame(vram, base) {
  const rect = (x, y, w, h) => {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
      if (yy === y || yy === y + h - 1 || xx === x || xx === x + w - 1) vram[base + yy * 80 + (xx >> 3)] |= 0x80 >> (xx & 7);
    }
  };
  rect(14, 14, 292, 148);
  rect(12, 12, 296, 152);
}

let SWSETS = [];                                       // parsed sprite sets of the build (W3; E3: set s = order of [sprites])
const DEMO_BAS = join(ROOT, GAME, 'demo.bas');
const toObjs = (bytes) => bytes.map((b) => ({ cell: b[0] | (b[1] << 8), set: b[2], dir: b[3], phase: b[4], flags: b[5], hidden: false, noblock: false }));

const DXY = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const STEPDIR = [0, 2, 3, 1];                           // W S A D: direction of the step relative to the view

// ------------------------------------------------------------------ text rows (demo-vector)
// Font: the VDC character set that RST 2 loads is the C128 character ROM (VICE default C128_CHARGEN_NAME); demo.bas line 100
// copies characters 32 ... 127 of its second half (8 pattern rows each) to VRAM 40960, VCS 40960,1,8: code n = glyph n - 32.
const CHARGEN = join(process.env.HOME || '', '.local', 'share', 'vice', 'C128', 'chargen-390059-01.bin');
let ROMFONT = null;
function romFont() {
  if (!ROMFONT) {
    const rom = readFileSync(CHARGEN);
    ROMFONT = new Uint8Array(96 * 8);
    for (let c = 0; c < 96; c++) for (let r = 0; r < 8; r++) ROMFONT[c * 8 + r] = rom[0x800 + (32 + c) * 8 + r];
  }
  return ROMFONT;
}
/** PETSCII codes of a listing string (lowercase letters are capitals $41 ...), as VMP gets them. */
const petLit = (s) => [...String(s)].map((ch) => { const c = ch.charCodeAt(0); return c >= 97 && c <= 122 ? c - 32 : c; });
/** demo.bas line 9600 / 9650: the right two characters of STR$(n) (n >= 0: a leading space). */
const two = (n) => ` ${n}`.slice(-2);
class Model {
  constructor(d, map, maps = null, links = null) {
    this.d = d; this.map = map;
    this.maps = maps; this.links = links; this.mi = 0;  // levels (demo-vector): maps of the build, link ends (build.js links)
    this.gs = SPRITES ? new GoblinSim(DEMO_BAS, map.width) : null;   // routes of demo.bas, one step per key
    this.objs = this.gs ? toObjs(this.gs.objects()) : [];
    this.scene = SPRITES && !flag('nodraw') ? { objs: this.objs, sets: [...SWSETS, ...new Array(8).fill(null)].slice(0, 8), mapW: map.width, mapH: map.height } : null;
    this.levels = 0;
    this.tile = W.mapAccess(map);
    this.am = null;                                     // automap (demo-vector): seen bits per cell, popup save area
    this.amc = map.content.slice();                     // content layer of the loaded DMP (AMDRAW marks bit 6, radius 1)
    this.mi0 = 0;                                       // index of the current level (for its VRAM copy)
    this.vram = new Uint8Array(65536);
    for (const b of PAGES) frame(this.vram, b);
    this.vram.fill(15, 0x8000, 0x9000);                 // demo.bas line 100: VMF 32768,15,4096
    this.ext = [null, null]; this.ok = [false, false]; this.show = 0;
    this.pos = map.start; this.dir = map.direction;
    this.views = 0;
    this.nbl = 0;                                       // sprites blitted in the last final view (adaptive step frames)
    this.reduced = 0; this.steps = 0;                   // moved step keys with the reduced frame count / all
    this.res = null;                                    // demo-vector (E2): compiled events (tools/js/core/dbewres.js compile)
    this.log = [];                                      // events that ran (for the printout)
  }

  /** Events of game.res (E2): the arrays as RESFILL fills them, the state demo.bas keeps (flags, hp, pending changes). */
  setRes(res) {
    const a = res.arrays;
    this.res = res;
    this.ev = a.ev.map((r) => r.slice()); this.fl = a.fl.slice(); this.eo = a.eo; this.ch = a.ch; this.tx = a.tx;
    this.cq = new Array(a.ch.length).fill(-1);          // cq%() - 1: tile waiting for its level
    this.hm = 20; this.hp = 20; this.mf = false;        // demo.bas line 47
    this.trap = null;                                   // a trap ran in this key: [hp before, min, max] (RND: read back from the screen)
    this.font = romFont();
    this.vram.set(this.font, FONT_AT);                  // line 100
    this.vmp2(14082, 'x'); this.vmp2(14088, 'y'); this.vmp2(14112, 'hp');   // line 125
    // E3: items (in$, it%), the inventory of demo.bas (iv%() 8 slots, ew / ea equipped weapon / armour); items on the floor
    // are drawn from the content layer of the level (amc: seen bits and items, SETITEM) with ITEMSET = it%(i,1) + 1 (line 224)
    this.inn = a.in; this.it = a.it; this.iv = new Array(8).fill(0); this.ew = 0; this.ea = 0; this.ip = null;
    if (this.scene) {
      this.scene.itemSet = new Array(64).fill(0);
      a.it.forEach((r, i) => { if (i > 0 && i < 64) this.scene.itemSet[i] = r[1] + 1; });
      this.scene.content = (x, y) => this.amc[y * this.map.width + x];
      this.scene.itemPhase = 0;
    }
  }

  /** First free inventory slot (demo.bas 7640) or -1; slot of item i (7650) or -1. */
  freeSlot() { return this.iv.indexOf(0); }

  /** G (demo.bas 7600): the item of the own cell into the first free slot, SETITEM clears it (seen bits kept), the view again (7590). */
  take() {
    const ci = this.amc[this.pos] & 63;
    if (!ci) { this.message('there is nothing to take here.'); return { moved: false, frames: 0, used: true }; }
    const j = this.freeSlot();
    if (j < 0) { this.message('your pack is full.'); return { moved: false, frames: 0, used: true }; }
    this.iv[j] = ci; this.amc[this.pos] &= 0xC0;
    this.log.push(`take ${this.inn[ci]}`);
    const q = this.xy(this.pos); this.view(...this.render(q.x, q.y, this.dir, 0, true)); this.mark(); this.posLine();
    this.message(`you take the ${this.inn[ci]}.`);
    return { moved: false, frames: 1, used: true };
  }

  /** I (demo.bas 6700-6720): the inventory popup over the view on both pages (the covered area is restored by the next key). */
  inventory() {
    this.ip = this.vram.slice();
    for (const pg of [0, 1]) {
      for (let r = 0; r < 144; r++) this.vram.fill(0, PAGES[pg] + 1282 + r * 80, PAGES[pg] + 1282 + r * 80 + 36);
      for (let r = 0; r < 18; r++) this.vram.fill(15, ATTRS[pg] + 162 + r * 80, ATTRS[pg] + 162 + r * 80 + 36);
    }
    const row = (r, t) => this.vmp2(1282 + r * 640 + 1, petLit(String(t).slice(0, 34)));
    row(0, 'inventory');
    this.iv.forEach((i, s) => row(2 + s, `${s + 1} ${i ? this.inn[i] : '-'}`));
    row(11, `weapon: ${this.ew ? `${this.inn[this.ew]} (dmg ${this.it[this.ew][2]})` : '-'}`);
    row(12, `armour: ${this.ea ? `${this.inn[this.ea]} (arm ${this.it[this.ea][3]})` : '-'}`);
    row(14, '1-8: use / equip'); row(15, 'other key: close');
    return { moved: false, frames: 0, amap: true };
  }

  /** The key after I (demo.bas 6730-6790): close the popup, then a digit uses / equips its slot. */
  invKey(k) {
    this.vram = this.ip; this.ip = null;
    const s = k.charCodeAt(0) - 49, i = s >= 0 && s <= 7 ? this.iv[s] : 0;
    if (!i) return { moved: false, frames: 0, answer: true };
    const n = this.inn[i];
    switch (this.it[i][0]) {
      case 1: this.iv[s] = this.ew; this.ew = i; this.message(`weapon: ${n}`); break;
      case 2: this.iv[s] = this.ea; this.ea = i; this.message(`armour: ${n}`); break;
      case 3: this.iv[s] = 0; this.hp = Math.min(this.hm, this.hp + this.it[i][4]); this.vmp2(14115, two(this.hp)); this.message(`you use the ${n}.`); break;
      default: this.message(`you cannot use the ${n} here.`);
    }
    return { moved: false, frames: 0, answer: true };
  }

  /** VMP on both pages (page 1 = page 0 address + 16384), codes of a listing string or an array of codes. */
  vmp2(addr, s) {
    const codes = typeof s === 'string' ? petLit(s) : s;
    for (const base of [0, 16384]) {
      codes.forEach((c, i) => { for (let r = 0; r < 8; r++) this.vram[base + addr + i + r * 80] = this.font[(c - 32) * 8 + r]; });
    }
  }

  /** Position line (demo.bas 9600) and HP (9650): the fields are rewritten when they change, so writing all is the same. */
  posLine() {
    if (!this.res) return;
    const x = this.pos % this.map.width, y = Math.floor(this.pos / this.map.width);
    this.vmp2(14084, two(x)); this.vmp2(14090, two(y)); this.vmp2(14094, 'nesw'[this.dir]);
    this.vmp2(14115, two(this.hp));
  }

  /** Message area (demo.bas 7450-7480): clear lines 184-199 (bytes 2-37), the text wrapped into 2 lines. */
  clearMsg() { for (const base of [0, 16384]) for (let r = 0; r < 16; r++) this.vram.fill(0, base + 14722 + r * 80, base + 14722 + r * 80 + 36); this.mf = false; }

  message(t) {
    if (typeof t === 'number') { if (t < 0) return; t = this.tx[t]; }
    const lines = wrap(t);
    if (!lines) throw new Error(`message does not fit: ${t}`);
    this.clearMsg();
    this.vmp2(14722, R.petText(lines[0]));
    if (lines[1]) this.vmp2(15362, R.petText(lines[1]));
    this.mf = true;
    this.log.push(`"${t}"`);
  }

  /** Events of the current level at cell c with trigger tr, in the order demo.bas collects them: enter: the DMP records
   *  of the cell (sorted by kind code, then local index), use: the global order. */
  cellEvents(c, tr) {
    const list = [];
    for (let e = this.eo[this.mi]; e < this.eo[this.mi + 1]; e++) if (this.ev[e][6] === c) list.push(e);
    if (tr === 1) list.sort((a, b) => this.res.arrays.ev[a][0] - this.res.arrays.ev[b][0] || a - b);
    return list.slice(0, 8);
  }

  /** Dispatcher (demo.bas 7210-7390) of the events es with trigger tr; returns {rd, lj, lk, stop}. */
  dispatch(es, tr) {
    const o = { rd: false, lj: null, lk: null };
    for (const e of es) {
      const r = this.ev[e];
      if (r[1] !== tr) continue;
      const k = r[0];
      if (k === 0) continue;
      if (r[3] >= 0 && !this.fl[r[3]]) continue;
      let stop = false, kp = false;
      this.log.push(`${R.KIND_NAMES.find((n) => R.KINDS[n].code === k)}#${e}`);
      switch (k) {
        case 1: this.message(r[7]); break;
        case 2: this.trap = [this.hp, r[7], r[8]]; this.hp = Math.max(1, this.hp - r[7]); this.vmp2(14115, two(this.hp)); this.message(r[9]); break;   // HP fixed from the screen (fixTrap)
        case 3: {
          const d = r[9] === 255 ? this.dir : r[9];
          stop = true;
          if (r[7] !== this.mi) o.lj = { tmap: r[7], tcell: r[8], tdir: d };
          else { this.pos = r[8]; this.dir = d; o.rd = true; }
          break;
        }
        case 4: o.lk = { tmap: r[7], tcell: r[8], tdir: r[9], kind: r[10] }; stop = true; break;
        case 5: { const g = r[4]; this.fl[g] = 1 - this.fl[g]; for (let c = r[7]; c < r[7] + r[8]; c++) if (this.change(c, this.ch[c][2 + this.fl[g]])) o.rd = true; this.message(r[9]); break; }
        case 6: for (let c = r[7]; c < r[7] + r[8]; c++) if (this.change(c, this.ch[c][3])) o.rd = true; this.message(r[9]); break;
        case 7: break;
        case 8: this.hp = Math.min(this.hm, this.hp + r[7]); this.vmp2(14115, two(this.hp)); this.message(r[8]); break;
        case 9: if (r[7] === 1) this.message('a cold draught. (basic hook 1)'); break;   // demo.bas 8500
        case 10: {                                      // give (7395): first free slot; a full pack keeps the event
          const j = this.freeSlot();
          if (j < 0) { kp = true; this.message('your pack is full.'); } else { this.iv[j] = r[7]; this.message(r[8]); }
          break;
        }
        default:
      }
      if (r[4] >= 0 && k !== 5) this.fl[r[4]] = 1;
      if (r[2] && !kp) r[0] = 0;
      if (stop) break;
    }
    if (o.rd) { const q = this.xy(this.pos); this.view(...this.render(q.x, q.y, this.dir, 0, true)); this.mark(); this.posLine(); }   // 7590
    return o;
  }

  /** Tile change c to tile t (demo.bas 7550): this level at once (true: draw again), another one when it is entered. */
  change(c, t) {
    const [m, cell] = this.ch[c];
    if (m !== this.mi) { this.cq[c] = t; return false; }
    this.map.cells[cell] = t;
    return true;
  }

  /** Level entry (7500): the waiting tile changes of the level. */
  enter() {
    if (!this.res) return;
    this.cq.forEach((t, c) => { if (t >= 0 && this.ch[c][0] === this.mi) { this.map.cells[this.ch[c][1]] = t; this.cq[c] = -1; } });
  }

  /** The trap of the last key: HP from the screen (bytes 35-36 of line 176 on the shown page, matched against the font);
   *  must be hp before - min ... max (at least 1). Returns an error text or null. */
  fixTrap(vram, show) {
    if (!this.trap) return null;
    const [h0, lo, hi] = this.trap;
    this.trap = null;
    const ch = (i) => {
      for (let c = 0; c < 96; c++) {
        let ok = true;
        for (let r = 0; r < 8 && ok; r++) ok = vram[PAGES[show] + 14115 + i + r * 80] === this.font[c * 8 + r];
        if (ok) return String.fromCharCode(c + 32);
      }
      return '?';
    };
    const hp = parseInt((ch(0) + ch(1)).trim(), 10);
    const ok = Array.from({ length: hi - lo + 1 }, (_, d) => Math.max(1, h0 - lo - d)).includes(hp);
    if (!ok) return `trap: HP ${ch(0)}${ch(1)} on the screen, expected ${Math.max(1, h0 - hi)} ... ${Math.max(1, h0 - lo)}`;
    this.hp = hp;
    this.vmp2(14115, two(hp));
    return null;
  }

  /** One VIEW call (flip): bitmap through the page model, W5 attribute cells of the view. */
  view(bm, attr = null) {
    const d = this.d, hid = 1 - this.show;
    const prev = this.ok[hid] ? this.ext[hid] : null;
    const e = W.encodeVdc(bm, d.vw, d.vh, d.stride, prev, PAGES[hid] + d.origin);
    for (let r = 0; r < d.vh; r++) {
      const nw = e.ext[r];
      const pv = prev ? prev[r] : [0, d.vw];
      let a = nw ? nw[0] : d.vw, b = nw ? nw[1] : 0;
      if (pv) { a = Math.min(a, pv[0]); b = Math.max(b, pv[1]); }
      if (a >= b) continue;
      this.vram.set(bm.subarray(r * d.vw + a, r * d.vw + b), PAGES[hid] + d.origin + r * d.stride + a);
    }
    if (attr) for (let r = 0; r < d.color.ah; r++) this.vram.set(attr.subarray(r * d.vw, (r + 1) * d.vw), ATTRS[hid] + d.color.aoff + r * d.stride);
    this.ext[hid] = e.ext; this.ok[hid] = true; this.show = hid; this.views++;
    return e.acc;
  }

  /** Object list as MOVE and VIEW see it: the goblins on the main level only (MAPINIT empties the list, demo.bas 7050). */
  mobjs() { return this.mi === 0 ? this.objs : []; }

  /** Link end at cell c of the current level, or null (demo.bas 7100). */
  link(c) {
    if (this.res) {                                     // demo.bas 7100: a link event of the blocked cell (active, needs flag on)
      let L = null;
      for (let e = this.eo[this.mi]; e < this.eo[this.mi + 1]; e++) {
        const r = this.ev[e];
        if (r[6] === c && r[0] === 4) L = r;
      }
      if (!L || (L[3] >= 0 && !this.fl[L[3]])) return null;
      return { tmap: L[7], tcell: L[8], tdir: L[9], kind: L[10] };
    }
    return this.links ? this.links.find((l) => l.map === this.mi && l.cell === c) || null : null;
  }

  /** Answer to the level question (demo.bas 6900-6950; the popup area is restored, VRAM as before): Y changes the level;
   *  else a blocked step (stairs) goes on as a blocked move (2112-2140), a ladder step is done. */
  answer(k) {
    const P = this.pend;
    this.pend = null;
    if (k === 'Y') { this.level(P.L); return { moved: true, frames: 1, level: true }; }
    if (P.use) return { moved: false, frames: 0, answer: true };
    if (P.blocked && this.gs) {                         // 2113 goblins step, 2140 final view
      this.gs.step(this.pos);
      this.objs = toObjs(this.gs.objects());
      const q = this.xy(this.pos);
      this.view(...this.render(q.x, q.y, this.dir, 0, true));
      return { moved: false, frames: 1, answer: true };
    }
    return { moved: false, frames: 0, answer: true };
  }

  /** Level change (demo.bas 7000-7070): the target map, SETPOS, one final view. */
  level(L) {
    this.mi = L.tmap; this.map = this.maps[L.tmap][1]; this.tile = W.mapAccess(this.map);
    this.pos = L.tcell; if (L.tdir !== 255) this.dir = L.tdir;
    (this.amcs ||= {})[this.mi0] = this.amc;              // demo.bas 7010: the level left goes to VRAM (VCOPY) with its seen bits
    this.amc = this.amcs[L.tmap] || this.map.content.slice(); this.mark();   // back from VRAM, or fresh from the disk (7065 marks)
    this.mi0 = L.tmap;
    if (this.scene) { this.scene.mapW = this.map.width; this.scene.mapH = this.map.height; }
    this.enter();                                       // 7035 -> 7500: tile changes waiting for this level
    const q = this.xy(this.pos);
    this.view(...this.render(q.x, q.y, this.dir, 0, true));
    this.posLine();                                     // 7070
    this.levels++;
  }

  render(x, y, v, pose, fin = false) {
    if (this.scene) this.scene.objs = this.mobjs();
    const r = W.render(this.d, this.tile, { x, y, v, pose }, this.scene);
    if (fin) this.nbl = r.stats.blits;                  // final view (VIEW k = 0)
    return [r.bitmap, r.attr];
  }
  xy(c) { return { x: c % this.map.width, y: Math.floor(c / this.map.width) }; }

  /** demo.bas line 230: first view, 231 AMDRAW 0 x 0 (marks). */
  start() { const p = this.xy(this.pos); this.view(...this.render(p.x, p.y, this.dir, 0, true)); this.mark(); this.posLine(); }

  /** AMDRAW 0 x 0 (demo.bas 231, 2140, 7065): mode 1, radius 1 around the player. */
  mark() { const p = this.xy(this.pos); amapReveal({ ...this.map, content: this.amc }, p.x, p.y, this.dir); }   // AMINIT Y = 255: what the player sees

  /** Automap popup (demo.bas 6800-6820): AMDRAW 18 x 18 on both pages over the view (bitmap +1282, attributes +162);
   *  the next key restores the saved area. */
  amap() {
    const p = this.xy(this.pos), m = { ...this.map, content: this.amc, tiles: this.map.tiles, cells: this.map.cells };
    const { bm, at } = amapDraw(m, p.x, p.y, this.dir, 18, 18, 1);
    this.am = this.vram.slice();
    for (const pg of [0, 1]) {
      for (let r = 0; r < 144; r++) this.vram.set(bm.subarray(r * 36, r * 36 + 36), PAGES[pg] + 1282 + r * 80);
      for (let r = 0; r < 18; r++) this.vram.set(at.subarray(r * 36, r * 36 + 36), ATTRS[pg] + 162 + r * 80);
    }
  }

  /** One key (lines 2020-2140); fast = keys still in the buffer at MOVE (demo-vector 2120: no intermediate frames then).
   *  Returns {moved, frames}. */
  key(k, fast = 0) {
    if (this.am) { this.vram = this.am; this.am = null; return { moved: false, frames: 0, answer: true }; }   // 6820: closed
    if (this.ip) return this.invKey(k);                 // 6730: the inventory popup closes
    if (this.pend) return this.answer(k);
    if (k === 'G' && this.res) return this.take();
    if (k === 'I' && this.res) return this.inventory();
    if (k === 'M' && VECTOR) { this.amap(); return { moved: false, frames: 0, amap: true }; }
    if (k === ' ' && this.res) return this.use();
    if (!(k in ACTION)) return { moved: false, frames: 0, ignored: true };
    const act = ACTION[k];
    const old = { ...this.xy(this.pos), v: this.dir };
    const [sx, sy] = DXY[(this.dir + STEPDIR[act & 3]) & 3];
    const front = this.pos + sx + sy * this.map.width;  // the cell the step goes to (demo.bas 7100 / 7150)
    let locked = false;
    if (this.res && act <= 3) {                         // 2105 / 7150: a door lock with its flag off blocks the step before MOVE
      for (let e = this.eo[this.mi]; e < this.eo[this.mi + 1]; e++) {
        const r = this.ev[e];
        if (r[0] !== 7 || r[6] !== front) continue;
        if (!r[9]) { if (!this.fl[r[7]]) { locked = true; this.log.push(`lock#${e}`); this.message(r[8]); } continue; }
        locked = true;                                  // 7170-7178: a lock by item blocks this step; with the item it opens
        const j = this.iv.indexOf(r[9]);
        this.log.push(`lock#${e}${j >= 0 ? ' open' : ''}`);
        if (j < 0) { this.message(r[8]); continue; }
        r[0] = 0; if (r[10]) this.iv[j] = 0;
        this.message(`you unlock it with the ${this.inn[r[9]]}.`);
      }
    }
    const mv = locked ? { x: 1, pos: this.pos, dir: this.dir } : move(this.map, this.pos, this.dir, this.mobjs(), act);   // MOVE sees the object list of the previous step
    if (this.links && act <= 3 && mv.x === 1 && !locked) {   // demo.bas 2111: a step into stairs changes the level at once
      const L = this.link(front);
      if (L) { this.pend = { L, blocked: true }; return { moved: false, frames: 0, popup: true }; }   // question first
    }
    const moved = mv.x === 0;
    if (moved && this.res && this.mf) this.clearMsg();  // 2117: a message stays until the next successful move
    if (moved) { this.pos = mv.pos; this.dir = mv.dir; this.mark(); }   // 2140 marks after the final view (idempotent)
    if (this.gs) {                                      // demo.bas 2112: goblins step after every key (blocked or not), then POKE
      this.gs.step(this.pos);
      this.objs = toObjs(this.gs.objects());
    }
    if (!moved) {
      if (!this.gs) return { moved: false, frames: 0 };   // line 2111: blocked, nothing is drawn
      const q = this.xy(this.pos);
      this.view(...this.render(q.x, q.y, this.dir, 0, true));
      return { moved: false, frames: 1 };
    }
    const neu = { ...this.xy(this.pos), v: this.dir };
    const nb = this.nbl;                                // MOVE: count of the last final view
    const n = fast && GAME.includes('demo-vector') ? 0 : W.animFrames(this.d, act, nb, fast);   // demo-vector 2120: keys waiting -> only the final view
    if (act <= 3) { this.steps++; if (W.adaptive(this.d, nb)) this.reduced++; }
    for (let k1 = 1; k1 <= n; k1++) {
      const p = W.animPose(this.d, act, old, neu, k1, nb, fast);
      this.view(...this.render(p.x, p.y, p.v, p.pose));
    }
    this.view(...this.render(neu.x, neu.y, neu.v, 0, true));
    this.posLine();                                     // 2140: 9600
    if (this.res) {                                     // 2140: the enter events of the new cell (7200), then 2144 / 2145
      if (act > 3) return { moved: true, frames: n + 1 };
      const ci = this.amc[this.pos] & 63;               // 2140 -> 7620: an item on the new cell (MOVE P1)
      if (ci) this.message(`you see: ${this.inn[ci]}. (g: take)`);
      const o = this.dispatch(this.cellEvents(this.pos, 1), 1);
      if (o.lj) { this.level(o.lj); return { moved: true, frames: n + 2, level: true }; }
      if (o.lk) { this.pend = { L: o.lk, blocked: false }; return { moved: true, frames: n + 1, popup: true }; }
      return { moved: true, frames: n + 1 + (o.rd ? 1 : 0) };
    }
    const L = act <= 3 ? this.link(this.pos) : null;   // demo.bas 2140: a step onto a ladder, after its frames
    if (L) { this.pend = { L, blocked: false }; return { moved: true, frames: n + 1, popup: true }; }   // question first
    return { moved: true, frames: n + 1 };
  }

  /** SPACE (demo.bas 2017, 7400): the use events of the cell in front. */
  use() {
    const [dx, dy] = DXY[this.dir];
    const x = (this.pos % this.map.width) + dx, y = Math.floor(this.pos / this.map.width) + dy;
    if (x < 0 || y < 0 || x >= this.map.width || y >= this.map.height) return { moved: false, frames: 0, ignored: true };
    const o = this.dispatch(this.cellEvents(y * this.map.width + x, 2), 2);
    if (o.lj) { this.level(o.lj); return { moved: true, frames: 1, level: true }; }
    if (o.lk) { this.pend = { L: o.lk, blocked: false, use: true }; return { moved: false, frames: o.rd ? 1 : 0, popup: true }; }
    return { moved: false, frames: o.rd ? 1 : 0, used: true };
  }
}

function setup() {
  const r = db.build({ nostyles: !STYLES, nocolor: flag('nocolor'), sprites: SPRITES, libs: !flag('no-build'), trapexit: true, blitz: BLITZ });
  return r;
}

// ------------------------------------------------------------------ VICE
async function pickPort() {
  const p0 = parseInt(opt('port', process.env.DBE_VICE_PORT || '6640'), 10);
  for (const p of [p0, 6640, 6641, 6642, 6643, 6644]) if (p >= 6640 && p <= 6644 && await vs.portFree(p)) return p;
  console.error('no free VICE monitor port in 6640-6644');
  process.exit(2);
}

function labels(path) {
  const l = {};
  for (const line of readFileSync(path, 'latin1').split('\n')) {
    const m = /^al ([0-9A-Fa-f]+) \.(\w+)$/.exec(line.trim());
    if (m) l[m[2]] = parseInt(m[1], 16);
  }
  return l;
}

async function runVice(disk, boot, port, outdir) {
  const lbl = labels(join(db.LIBDIR, 'wlib.lbl'));
  const res = { prompts: [], errors: [], keysSent: 0 };
  const vramf = join(outdir, 'vram.bin');
  const script = async (m) => {
    const ev = await m.mem(0x300, 2);
    const errAt = ev[0] | (ev[1] << 8);
    await m.bp(errAt);
    await m.bp(GETIN);
    let i = -1, press = 0, escArmed = false, escWait = 0, snd = [];          // press: scans left with the emulated RUN/STOP down
    for (;;) {
      let pc;
      try { [pc] = await m.go(); } catch (e) { if (e instanceof vs.Exited) return; throw e; }
      if (pc === errAt) {
        const [lo, hi] = await m.mem(0x3B, 2);
        res.errors.push([await m.regX(), lo | (hi << 8), i]);
        m.send('quit\n');
        return;
      }
      if (pc === STOPSCAN) { await m.cmd('> 0091 7f'); continue; }
      if (pc === SCAN_ANY) { if (press) await m.cmd('r x = 7f'); continue; }            // a key is down
      if (pc === SCAN_BIT) {                                                          // row 7 (Y = 56): column 7 = RUN/STOP down
        if (press) {
          const r = /\.;[0-9a-f]{4} ([0-9a-f]{2}) [0-9a-f]{2} ([0-9a-f]{2})/.exec(await m.cmd('r'));
          if (parseInt(r[2], 16) === 56) { await m.cmd(`r a = ${(parseInt(r[1], 16) & 0x7f).toString(16)}`); press--; }
        }
        continue;
      }
      if (SOUND && pc !== GETIN && pc !== STOPSCAN) {           // watchpoint: a store to $D40F (A = frequency hi)
        const ra = /\.;[0-9a-f]{4} ([0-9a-f]{2})/.exec(await m.cmd('r'));
        snd.push(ra[1] === '08' ? 'S' : ra[1] === '60' ? 'T' : '?' + ra[1]);
        continue;
      }
      if (escArmed && pc !== GETIN) {                             // --esc: watchpoint on NDX ($D0): a key was put in (or taken)
        await m.cmd('bank ram00');
        const nk = (await m.mem(0xD0))[0];
        if (nk) { res.escbuf = await m.mem(0x34A, nk); m.send('quit\n'); return; }
        continue;
      }
      if (pc !== GETIN) continue;
      await m.cmd('bank ram00');
      if (escArmed) {                                             // --esc: GETIN entry, before it takes a key: look at the buffer
        const nk = (await m.mem(0xD0))[0];
        if (nk || (press <= 0 && ++escWait > 50)) {              // a key arrived, or none 50 GETINs after the last emulated scan
          res.escbuf = nk ? await m.mem(0x34A, nk) : [];
          press = 0;
          m.send('quit\n');
          return;
        }
        continue;
      }
      if ((await m.mem(0xD0))[0]) continue;                       // a key is in the buffer: GETIN fetches it
      const [l0, l1] = await m.mem(0x3B, 2);
      if (!BLITZ && ![2000, 6950].includes(l0 | (l1 << 8))) continue;      // not a prompt of demo.bas (line 2000, level question 6950)
      const cyc = i >= 0 ? await vs.stopwatch(m) : 0;
      await m.cmd('bank ram01');
      const show = (await m.mem(lbl.pg_show, 1))[0];
      await m.cmd('bank vdc');
      if (existsSync(vramf)) rmSync(vramf);
      await m.cmd(`bsave "${vramf}" 0 0000 ${(DUMP_END - 1).toString(16)}`);
      await m.cmd('bank ram00');
      res.prompts.push({ i, cyc, show, vram: new Uint8Array(readFileSync(vramf)), snd: snd.join('') });
      res.zp = await m.mem(0x2F, 12);                             // VARTAB ARYTAB STREND FRETOP FRESPC MEMSIZ (BASIC 7 variables, bank 1)
      snd = [];
      if (SOUND && i < 0) await m.cmd('watch store d40f');   // from the first prompt on (SNDSET ran before)
      if (STOPKEY && i < 0) { const v = await m.mem(0x328, 2); res.stopvec = v[0] | (v[1] << 8); await m.bp(STOPSCAN); }   // held from the first prompt on (it would stop the boot)
      if (ESCKEY && i < 0) { press = 2; escArmed = true;   // held for 2 scans: one key (repeat starts much later)
        await m.bp(SCAN_ANY); await m.bp(SCAN_BIT); await m.cmd('watch store 00d0'); continue; }
      i++;
      if (i >= GROUPS.length) { m.send('quit\n'); return; }
      const g = GROUPS[i];
      await m.cmd(`> 034a ${[...g].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ')}`);
      await m.cmd(`> 00d0 ${g.length.toString(16).padStart(2, '0')}`);
      await m.cmd('stopwatch reset');
      res.keysSent++;
    }
  };
  const a = ['-default', '-warp', '-sounddev', 'dummy', '-debugcart', '-80col', '-VDC64KB', '-drive8type', '1581', '+drive8truedrive', '-trapdevice8',
    '-8', disk, '-autostartprgmode', '1', '-autostart', boot, '-limitcycles', '3000000000'];
  const [, rc] = await vs.runVice(a, port, TMO, script);
  res.rc = rc;
  return res;
}

function compare(r, d, map, maps = null, links = null, res = null) {
  const model = new Model(d, map, maps, links);
  if (res) model.setRes(res);
  model.start();
  const rows = [];
  let bad = 0, moved = 0, blocked = 0;
  const seen = { moved: new Set(), blocked: new Set() };
  for (const p of r.prompts) {
    let note = '', frames = 0, lv = false, pop = false, es = '';
    if (p.i >= 0) {
      const g = GROUPS[p.i];
      for (let gi = 0; gi < g.length; gi++) {            // demo.bas 2110: a blocked move empties the buffer (rest of the group)
        const k = g[gi];
        const o = model.key(k, gi < g.length - 1 ? 1 : 0);   // keys still waiting at MOVE: fast turn
        frames += o.frames;
        if (o.moved && 'WSADQET'.includes(k)) es += 'WSAD'.includes(k) ? 'S' : 'T';   // SNDSET: one sound per successful move
        if (o.level) { moved++; seen.moved.add(k); lv = true; break; }   // demo.bas 7040: keys typed ahead are dropped
        if (o.popup) { pop = true; if (o.moved) { moved++; seen.moved.add(k); } break; }   // 6900: question, buffer dropped
        if (o.answer || o.amap) break;                  // 6800 drops the keys typed ahead
        if (o.ignored || o.used) continue;
        if (o.moved) { moved++; seen.moved.add(k); } else { blocked++; seen.blocked.add(k); break; }
      }
    }
    const msg = [];
    if (model.res) { const t = model.fixTrap(p.vram, p.show); if (t) msg.push(t); }
    if (SOUND && es !== p.snd) msg.push(`sounds ${p.snd || '-'} <> model ${es || '-'}`);
    if (pop) {                                        // the popup is on screen: not modelled, not compared
      rows.push({ i: p.i, key: p.i >= 0 ? GROUPS[p.i] : '-', x: model.pos % model.map.width, y: Math.floor(model.pos / model.map.width), mi: model.mi, lv, pop, dir: model.dir, frames, ms: p.cyc / 1000, msg, ev: model.log.splice(0) });
      continue;
    }
    if (p.show !== model.show) msg.push(`pg_show ${p.show} <> ${model.show}`);
    let n = 0, first = -1;
    for (let a = 0; a < DUMP_END; a++) {
      if (a >= SLOTS[0] && a < SLOTS[1]) continue;      // VRAM level slots (VCOPY)
      if (TEXTSKIP && PAGES.some((b) => a >= b + TEXTROW * 80 && a < b + 200 * 80)) continue;   // text rows (reference demo: not modelled)
      if (p.vram[a] !== model.vram[a]) { n++; if (first < 0) first = a; }
    }
    if (n) msg.push(`VRAM ${n} bytes wrong, first $${hex(first)}: ${hex(p.vram[first], 2)} <> model ${hex(model.vram[first], 2)}`);
    bad += msg.length ? 1 : 0;
    rows.push({ i: p.i, key: p.i >= 0 ? GROUPS[p.i] : '-', x: model.pos % model.map.width, y: Math.floor(model.pos / model.map.width), mi: model.mi, lv, dir: model.dir, frames, ms: p.cyc / 1000, msg, ev: model.log.splice(0) });
  }
  return { rows, bad, moved, blocked, seen, reduced: model.reduced, nsteps: model.steps };
}

// ------------------------------------------------------------------ Z64K
const PAL = [[0, 0, 0], [85, 85, 85], [0, 0, 170], [85, 85, 255], [0, 170, 0], [85, 255, 85], [0, 170, 170], [85, 255, 255],
  [170, 0, 0], [255, 85, 85], [170, 0, 170], [255, 85, 255], [170, 85, 0], [255, 255, 85], [170, 170, 170], [255, 255, 255]];

/** Z64KShot raw (1024 x 320 little endian ints = colour indices) -> PNG: bounding box of the nonzero pixels,
 *  vertically doubled (a VDC pixel is 1 raster line of 2 high in the 640 x 200 mode, the frame is shown 1:1 x 2). */
function rawToPng(raw, png) {
  const b = readFileSync(raw);
  const w = 1024, h = 320;                              // raster of MOS8563.pixels (R0 = 127), no header (as dbe-crypt z64k_play.py)
  if (b.length < w * h * 4) throw new Error(`raw VDC frame: ${b.length} bytes, at least ${w * h * 4}`);
  const dv = new DataView(b.buffer, b.byteOffset);
  const px = (x, y) => dv.getInt32((y * w + x) * 4, true) & 15;
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) { x0 = 0; x1 = w - 1; y0 = 0; y1 = h - 1; }
  const W2 = x1 - x0 + 1 + 16, H2 = (y1 - y0 + 1 + 8);
  const rgb = new Uint8Array(W2 * H2 * 2 * 3);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const sx = x0 - 8 + x, sy = y0 - 4 + y;
    const c = sx >= 0 && sx < w && sy >= 0 && sy < h ? PAL[px(sx, sy)] : PAL[0];
    for (let k = 0; k < 2; k++) rgb.set(c, ((2 * y + k) * W2 + x) * 3);
  }
  writeFileSync(png, encodePng({ width: W2, height: H2 * 2, rgb }));
  return [W2, H2 * 2];
}

function z64kShot(keys, png, outdir, name) {
  const r = db.build({ nostyles: !STYLES, nocolor: flag('nocolor'), sprites: SPRITES, keys, out: outdir, libs: false });
  const raw = png.replace(/\.png$/, '.raw');
  if (existsSync(raw)) rmSync(raw);
  const py = join(HERE, 'z64k_shot.py');
  const p = spawnSync('python3', ['-B', py, r.disk, join(outdir, 'boot.prg'), raw, String(TMO)], { encoding: 'utf8' });
  return { rc: p.status, out: (p.stdout || '') + (p.stderr || ''), raw };
}

// ------------------------------------------------------------------ main
async function main() {
  const build = setup();
  if (SPRITES) SWSETS = build.sws.map(([, s]) => W.parseSw(s.content));
  if (SPRITES && !opt('keys') && !opt('tour')) KEYS = spriteTour(build.map);
  const d = W.parseDwg(build.dwg.content);
  for (let a = 0; a < KEYS.length; a += BURST) GROUPS.push(KEYS.slice(a, a + BURST));
  console.log(`demo disk ${build.disk}: DWG ${build.dwg.info.total} bytes, ${build.cfg.widthPx} x ${build.cfg.height}${STYLES ? ' (with styles)' : ' (no styles)'}${build.cfg.color ? ', colours' : ''}${SPRITES ? ', goblins' : ', no sprites'}, ${KEYS.length} keys`);
  if (flag('dry')) {                                    // the model alone: path, events, messages (no VICE); --png FILE: the shown page at the end
    const lk0 = build.maps && db.links ? db.links(build.maps) : null;
    const model = new Model(d, build.map, build.maps, lk0);
    if (VECTOR && build.res) model.setRes(build.res.compiled);
    model.start();
    let i = 0;
    for (const g of GROUPS) {
      for (const k of g) model.key(k);
      i++;
      console.log(`${String(i).padStart(3)} ${g}  ${model.pos % model.map.width},${Math.floor(model.pos / model.map.width)} ${'NESW'[model.dir]} L${model.mi} hp ${model.hp ?? '-'}${model.pend ? ' (question)' : ''}  ${model.log.splice(0).join(' ')}`);
    }
    if (opt('png')) {
      const b = PAGES[model.show], rgb = new Uint8Array(640 * 400 * 3);
      for (let y = 0; y < 200; y++) for (let x = 0; x < 640; x++) {
        const on = model.vram[b + y * 80 + (x >> 3)] & (0x80 >> (x & 7));
        const at = model.vram[ATTRS[model.show] + (y >> 3) * 80 + (x >> 3)];
        const c = PAL[on ? at & 15 : (at >> 4) & 15];
        for (const yy of [2 * y, 2 * y + 1]) rgb.set(c, (yy * 640 + x) * 3);
      }
      writeFileSync(opt('png'), encodePng({ width: 640, height: 400, rgb }));
      console.log(`page ${model.show} of the model: ${opt('png')}`);
    }
    process.exit(0);
  }
  if (flag('z64k')) {
    const shots = opt('shots', join(db.OUT, 'shots'));
    mkdirSync(shots, { recursive: true });
    const at = (opt('at', '0,1,5')).split(',').map(Number);
    let fail = 0;
    for (const n of at) {
      const keys = KEYS.slice(0, n);
      const png = join(shots, `demo_${String(n).padStart(2, '0')}${keys ? '_' + keys.slice(-1) : ''}.png`);
      const dir = join(db.OUT, `z${n}`);
      mkdirSync(dir, { recursive: true });
      const r = z64kShot(keys, png, dir);
      if (r.rc !== 0 || !existsSync(r.raw)) { console.log(`Z64K ${n} keys: exit ${r.rc}\n${r.out.split('\n').slice(-6).join('\n')}`); fail++; continue; }
      const [w, h] = rawToPng(r.raw, png);
      console.log(`Z64K after ${n} keys (${keys || 'start'}): ${png} (${w} x ${h})`);
    }
    process.exit(fail ? 1 : 0);
  }
  const port = await pickPort();
  const dir = db.OUT;
  const res = await runVice(build.disk, join(dir, 'boot.prg'), port, dir);
  if (ESCKEY) {
    const b = res.escbuf || [];
    console.log(`RUN/STOP pressed once: keyboard buffer [${b.join(', ')}]`);
    const ok = b.length === 1 && b[0] === 27;
    console.log(ok ? 'RUN/STOP -> ESC (27) ok' : 'FAIL: RUN/STOP should type ESC (27)');
    process.exit(ok ? 0 : 1);
  }
  if (STOPKEY) console.log('RUN/STOP held: STOP vector at the first prompt $' + (res.stopvec ?? 0).toString(16).toUpperCase());
  if (res.errors.length) console.log(`BASIC error ${JSON.stringify(res.errors)}`);
  const exp = GROUPS.length + 1;
  if (res.prompts.length !== exp) console.log(`ERROR: ${res.prompts.length} prompts, expected ${exp}`);
  const lk = build.maps && db.links ? db.links(build.maps) : null;   // levels (demo-vector; E2: link events of game.res instead)
  const r0 = res;
  const { rows, bad, moved, blocked, seen, reduced, nsteps } = compare(res, d, build.map, build.maps, lk, VECTOR && build.res ? build.res.compiled : null);
  console.log(' #  key pos   dir frames  ms/key');
  for (const r of rows) {
    console.log(`${String(r.i + 1).padStart(2)}  ${r.key}   ${String(r.x).padStart(2)},${String(r.y).padEnd(2)} ${'NESW'[r.dir]}${lk ? ` L${r.mi}` : ''}   ${String(r.frames).padStart(3)}  ${r.ms.toFixed(0).padStart(7)}  ${r.msg.length ? 'ERROR ' + r.msg.join('; ') : 'ok'}${r.lv ? '  (level change)' : ''}${r.pop ? '  (question on screen, not compared)' : ''}${r.ev && r.ev.length ? `  [${r.ev.join(' ')}]` : ''}`);
  }
  const t = rows.filter((r) => r.frames > 0 && !r.lv && !r.pop).map((r) => r.ms);   // level changes (disk loads), questions not in the means
  const tm = rows.filter((r) => r.frames > 0 && !r.lv && !r.pop && 'WSAD'.includes(r.key)).map((r) => r.ms);
  const tt = rows.filter((r) => r.frames > 0 && !r.lv && !r.pop && 'QET'.includes(r.key)).map((r) => r.ms);
  const tl = rows.filter((r) => r.lv).map((r) => r.ms);
  if (r0.zp) {                                          // BASIC variable memory at the last prompt (bank 1 $0400 ... $1FFF, line 1)
    const w = (o) => r0.zp[o] | (r0.zp[o + 1] << 8), x = (v) => '$' + v.toString(16).toUpperCase().padStart(4, '0');
    console.log(`BASIC variables at the last prompt: scalars ${x(w(0))}-${x(w(2))} (${w(2) - w(0)} bytes), arrays -${x(w(4))} (${w(4) - w(2)} bytes), strings ${x(w(6))}-${x(w(10))} (${w(10) - w(6)} bytes), free ${w(6) - w(4)} bytes`);
  }
  if (tl.length) console.log(`level changes: ${tl.length}, ${tl.map((x) => x.toFixed(0)).join(' / ')} ms`);
  const mean = (a) => (a.reduce((x, y) => x + y, 0) / (a.length || 1)).toFixed(0);
  console.log(`adaptive step frames (adapt_sprites = ${d.adapt}): ${reduced} of ${nsteps} moved step keys reduced`);
  console.log(`moved ${moved}, blocked ${blocked} (moved: ${[...seen.moved].join('')}, blocked: ${[...seen.blocked].join('')}); time per animated key: mean ${mean(t)} ms, steps ${mean(tm)} ms, turns ${mean(tt)} ms`);
  console.log(bad || res.errors.length ? `${bad} prompts with errors` : `all ${rows.length} prompts equal to the model, VICE exit ${res.rc}`);
  process.exit(bad || res.errors.length || res.prompts.length !== exp ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
