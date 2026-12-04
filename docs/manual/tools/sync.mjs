#!/usr/bin/env node
// Copies the tutorial listings into the chapters of the manual (spec docs/specs/M1-manual.md 2; precedent:
// ~/git/vdc-basic/docs/listings/sync.py), so the text always shows exactly what was tested.
//   node docs/manual/tools/sync.mjs           rewrites docs/manual/*.md in place
//   node docs/manual/tools/sync.mjs --check   changes nothing, exit code 1 when a chapter is out of date
// Markers (each followed by a fenced code block, whose content is replaced):
//   <!-- listing: 01-view.bas -->   the whole file tutorial/steps/01-view.bas (```basic block)
//   <!-- diff: 03-automap.bas -->   the lines of that step that are new or changed against the previous step, as a
//                                   ```diff block: "+ line" new, "- line" / "+ line" changed (old / new), "- line" removed
//   <!-- demo-diff -->              the last step against demo-vector/demo.bas: the lines that differ (with the reasons of
//                                   tutorial/steps.json) and the demo lines the tutorial leaves out (```text block)
// manual.test.js (tools/js/test) runs render() on every chapter and expects no change.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const MANUAL = dirname(HERE);
export const ROOT = dirname(dirname(MANUAL));
export const TUTORIAL = join(ROOT, 'tutorial');
export const STEPS = () => JSON.parse(readFileSync(join(TUTORIAL, 'steps.json'), 'utf8'));

/** Numbered lines of a listing: Map line number -> text without the @X: marker; tags: line number -> '@I:' etc. */
export function basLines(path) {
  const lines = new Map(), tags = new Map();
  for (const l of readFileSync(path, 'utf8').split('\n')) {
    const m = /^(@[SNI]:)?(\d+) /.exec(l);
    if (!m) continue;
    lines.set(Number(m[2]), l.slice((m[1] || '').length));
    if (m[1]) tags.set(Number(m[2]), m[1]);
  }
  return { lines, tags };
}

const stepPath = (file) => join(TUTORIAL, 'steps', file);

/** ```diff body of step file against the step before it in steps.json. */
export function stepDiff(file) {
  const steps = STEPS().steps;
  const k = steps.findIndex((s) => s.file === file);
  if (k < 1) throw new Error(`diff: ${file} is not a step after the first one`);
  const a = basLines(stepPath(steps[k - 1].file)).lines, b = basLines(stepPath(file)).lines;
  const nums = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y);
  const out = [];
  for (const n of nums) {
    if (a.get(n) === b.get(n)) continue;
    if (a.has(n)) out.push(`- ${a.get(n)}`);
    if (b.has(n)) out.push(`+ ${b.get(n)}`);
  }
  return out.join('\n') + '\n';
}

/** ```text body: the last step against demo-vector/demo.bas. */
export function demoDiff() {
  const st = STEPS(), last = st.steps[st.steps.length - 1];
  const t = basLines(stepPath(last.file)).lines;
  const d = basLines(join(ROOT, 'demo-vector', 'demo.bas'));
  const out = [`${last.file} against demo-vector/demo.bas`, '', 'Lines that differ (reason from tutorial/steps.json):'];
  for (const n of [...t.keys()].sort((x, y) => x - y)) {
    if (d.lines.get(n) === t.get(n)) continue;
    out.push(`  tutorial ${t.get(n)}`, `  demo     ${d.lines.get(n) ?? '(no such line)'}`, `           -> ${last.differs[String(n)] ?? '(no reason given)'}`);
  }
  out.push('', 'Demo lines the tutorial leaves out:');
  for (const n of [...d.lines.keys()].sort((x, y) => x - y)) {
    if (!t.has(n)) out.push(`  ${d.tags.get(n) || ''}${d.lines.get(n)}`);
  }
  return out.join('\n') + '\n';
}

const BLOCK = /(<!-- (listing|diff): ([\w.-]+) -->\n```)(\w*)\n[\s\S]*?\n?```/g;
const DEMO = /(<!-- demo-diff -->\n```)(\w*)\n[\s\S]*?\n?```/g;

/** The chapter text with every marked block filled in. */
export function render(text) {
  return text
    .replace(BLOCK, (all, head, kind, file) => {
      const body = kind === 'listing' ? readFileSync(stepPath(file), 'utf8') : stepDiff(file);
      return `<!-- ${kind}: ${file} -->\n\`\`\`${kind === 'listing' ? 'basic' : 'diff'}\n${body.endsWith('\n') ? body : body + '\n'}\`\`\``;
    })
    .replace(DEMO, () => `<!-- demo-diff -->\n\`\`\`text\n${demoDiff()}\`\`\``);
}

/** Chapter files of the manual (*.md in docs/manual). */
export const chapters = () => readdirSync(MANUAL).filter((f) => f.endsWith('.md')).sort();

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const check = process.argv.includes('--check');
  let stale = 0;
  for (const f of chapters()) {
    const p = join(MANUAL, f), text = readFileSync(p, 'utf8'), neu = render(text);
    if (neu === text) continue;
    stale++;
    if (check) console.log(`out of date: ${f}`);
    else { writeFileSync(p, neu); console.log(`updated ${f}`); }
  }
  process.exit(check && stale ? 1 : 0);
}
