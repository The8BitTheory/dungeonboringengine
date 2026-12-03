// DBE BASIC extension (engine/dbebasic.s, docs/specs/B1-basic-extension.md section 8, test 1, static part): the keyword
// tables of the source against the token file engine/dbebasic.txt, the token ranges and bytes, the table order, and that
// no DBE keyword is the beginning of a BASIC 7 or VDC-BASIC keyword (dbebasic matches before VDC-BASIC and the ROM).
// The BASIC 7 + VDC-BASIC keywords come from VDC-BASIC's "BASIC V7.0 VDC.txt" (VDCBASIC_DIR, default ~/git/vdc-basic).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const VDC = process.env.VDCBASIC_DIR || join(homedir(), 'git', 'vdc-basic');
const VDCTOK = join(VDC, 'BASIC V7.0 VDC.txt');

/** Token file (C64 Studio format, as bastok.py reads it) -> [[keyword, bytes as hex string], ...] in file order. */
function tokenFile(path) {
  const out = [];
  let header = false;
  for (const raw of readFileSync(path, 'latin1').split('\n')) {
    const line = raw.trim();
    if (line === 'ExOpcodes') break;
    if (!header) { header = line.startsWith('Token;'); continue; }
    if (!line || line.startsWith('#')) continue;
    const [w, b] = line.split(';');
    out.push([w.toUpperCase(), b.toLowerCase()]);
  }
  return out;
}

/** Keyword tables of engine/dbebasic.s: {stab: [...], ftab: [...]} (kw lines; a .byte line inside a table = placeholder). */
function sourceTables() {
  const src = readFileSync(join(ROOT, 'engine', 'dbebasic.s'), 'latin1').split('\n');
  const t = {};
  let cur = null;
  for (const line of src) {
    const lab = /^(stab|ftab):/.exec(line);
    if (lab) { cur = t[lab[1]] = []; }
    if (!cur) continue;
    const kw = /\bkw\s+"([A-Z]+)"/.exec(line);
    if (kw) { cur.push(kw[1]); continue; }
    const b = /\.byte\s+(.*?)\s*(;|$)/.exec(line);
    if (b) {
      if (b[1].trim() === '0') { cur = null; continue; }   // terminator
      cur.push(null);                                     // placeholder
    }
  }
  return t;
}

const DBE = tokenFile(join(ROOT, 'engine', 'dbebasic.txt'));
const SRC = sourceTables();

test('token file matches the keyword tables of the source (token = first token + index)', () => {
  const want = [];
  SRC.stab.forEach((k, i) => { if (k) want.push([k, (0xFE50 + i).toString(16)]); });
  SRC.ftab.forEach((k, i) => { if (k) want.push([k, (0xCE20 + i).toString(16)]); });
  assert.deepEqual(DBE, want);
  assert.equal(SRC.stab.length, 19);
  assert.equal(SRC.ftab.length, 7);
});

test('tokens in the DBE ranges, second byte below $80 and not $00, $20, $22 or $3A', () => {
  for (const [k, b] of DBE) {
    const v = parseInt(b, 16), hi = v >> 8, lo = v & 255;
    if (hi === 0xFE) assert.ok(lo >= 0x50 && lo <= 0x6F, `${k} ${b}: statement range $FE50-$FE6F`);
    else assert.ok(hi === 0xCE && lo >= 0x20 && lo <= 0x2F, `${k} ${b}: function range $CE20-$CE2F`);
    // $20: CHRGET skips spaces, also when BASIC fetches the second byte of a token; $22 / $3A: statement skip, ELSE search
    assert.ok(lo < 0x80 && ![0x00, 0x20, 0x22, 0x3A].includes(lo), `${k} ${b}: second byte`);
  }
});

test('keywords: prefix D, at least three letters, unique', () => {
  const names = DBE.map(([k]) => k);
  assert.equal(new Set(names).size, names.length);
  for (const k of names) assert.match(k, /^D[A-Z]{2,}$/);
});

test('table order: a keyword that begins another comes after it (first match wins)', () => {
  // the tokeniser tries the statement table, then the function table: the order is statements, functions
  const order = [...SRC.stab, ...SRC.ftab].filter(Boolean);
  order.forEach((a, i) => order.forEach((b, j) => {
    if (i !== j && b.startsWith(a)) assert.ok(i > j, `${a} begins ${b} and must come after it`);
  }));
});

test('no DBE keyword is the beginning of a BASIC 7 or VDC-BASIC keyword', { skip: !existsSync(VDCTOK) && `${VDCTOK} missing` }, () => {
  const basic = tokenFile(VDCTOK).map(([k]) => k);
  assert.ok(basic.includes('PRINT') && basic.includes('RGW') && basic.includes('VMD'), 'BASIC 7 and VDC-BASIC keywords read');
  for (const [k] of DBE) {
    for (const b of basic) assert.ok(!b.startsWith(k), `${k} is the beginning of ${b}`);
  }
  // the reverse (a BASIC keyword that begins a DBE keyword, e.g. DO / DOBJ) is harmless: dbebasic matches first,
  // and bastok.py takes the longest match; both give the DBE token
});
