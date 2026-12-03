#!/usr/bin/env node
// DBE keyword converter for Blitz! (tools/js/core/dbebasic.js, docs/specs/B1-basic-extension.md section 7):
//   node tools/js/cli/dbebasic.js in.bas out.bas
// The keywords come from VDC-BASIC's "BASIC V7.0 VDC.txt" (VDCBASIC_DIR, default ~/git/vdc-basic) and engine/dbebasic.txt.
// Exit code 2 with the line number when the listing cannot be converted.
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTokenFile, convert, ConvertError } from '../core/dbebasic.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const DBE_TOKENS = join(ROOT, 'engine', 'dbebasic.txt');
export const VDC_TOKENS = join(process.env.VDCBASIC_DIR || join(homedir(), 'git', 'vdc-basic'), 'BASIC V7.0 VDC.txt');

let cache = null;
/** Keyword table of BASIC 7 + VDC-BASIC + DBE (as bastok.py --tokens engine/dbebasic.txt sees it). */
export function loadTokens() {
  if (!cache) cache = parseTokenFile(readFileSync(DBE_TOKENS, 'latin1'), parseTokenFile(readFileSync(VDC_TOKENS, 'latin1')));
  return cache;
}

/** Converts the listing file src into dst; returns the numbers of the converted lines. */
export function convertFile(src, dst) {
  const r = convert(readFileSync(src, 'utf8'), { tokens: loadTokens() });
  writeFileSync(dst, r.text);
  return r.lines;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [src, dst] = process.argv.slice(2);
  if (!src || !dst) { console.error('usage: dbebasic.js in.bas out.bas'); process.exit(2); }
  try {
    const n = convertFile(src, dst);
    console.log(`${n.length} lines converted`);
  } catch (e) {
    if (e instanceof ConvertError) { console.error(`${src}: ${e.message}`); process.exit(2); }
    throw e;
  }
}
