// Static checks of the manual (docs/manual/, spec docs/specs/M1-manual.md 7): listings in the chapters equal their files,
// the lines each step changes and the lines that differ from demo-vector/demo.bas are declared in tutorial/steps.json,
// the fixed template lines, every DBE keyword used or declared as not in the tutorial, Blitz!-safe names, relative links
// and images, every picture of img/ shown in a chapter, every editor screenshot of tools/shots.sh present, the "as of"
// line of every chapter, the presentation rule box and its wording. Runs in about a second:
//   cd tools/js && node --test test/manual.test.js
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, basLines, chapters, MANUAL, ROOT, TUTORIAL } from '../../../docs/manual/tools/sync.mjs';

const STEPS = JSON.parse(readFileSync(join(TUTORIAL, 'steps.json'), 'utf8'));
const demo = basLines(join(ROOT, 'demo-vector', 'demo.bas')).lines;
const steps = STEPS.steps.map((s) => ({ ...s, lines: basLines(join(TUTORIAL, 'steps', s.file)).lines, text: readFileSync(join(TUTORIAL, 'steps', s.file), 'utf8') }));
const md = Object.fromEntries(chapters().map((f) => [f, readFileSync(join(MANUAL, f), 'utf8')]));
const sameKeys = (obj, list) => assert.deepEqual(Object.keys(obj).map(Number).sort((a, b) => a - b), list);

describe('chapters and listings', () => {
  test('every marked listing / diff / demo comparison equals what sync.mjs makes of the files', () => {
    for (const [f, t] of Object.entries(md)) assert.equal(render(t), t, `${f} is out of date: node docs/manual/tools/sync.mjs`);
  });
  test('every step has its listing file, its chapter and its RUN command in the chapter', () => {
    steps.forEach((s, i) => {
      assert.equal(s.n, i + 1);
      assert.ok(md[s.chapter], `chapter ${s.chapter}`);
      assert.ok(md[s.chapter].includes(`RUN"${s.run}"`), `${s.chapter} names RUN"${s.run}"`);
      assert.ok(md[s.chapter].includes(i ? `<!-- diff: ${s.file} -->` : `<!-- listing: ${s.file} -->`), `${s.chapter} shows ${s.file}`);
    });
  });
  test('every chapter has its "as of" line', () => {
    for (const [f, t] of Object.entries(md)) assert.match(t.split('\n').slice(0, 5).join('\n'), /^As of /m, f);
  });
  test('relative links and images exist', () => {
    for (const [f, t] of Object.entries(md)) {
      for (const m of t.matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)) {
        const target = m[1].split('#')[0];
        if (!target || /^[a-z]+:/.test(target)) continue;
        assert.ok(existsSync(resolve(MANUAL, target)), `${f}: ${m[1]}`);
      }
    }
  });
  test('the screenshots named in steps.json are in img/ and shown in the chapters', () => {
    for (const s of steps) for (const c of s.checkpoints) {
      if (!c.shot) continue;
      assert.ok(existsSync(join(MANUAL, 'img', `${c.shot}.png`)), `img/${c.shot}.png (node wire/test/vice_tutorial.js --shots docs/manual/img)`);
      assert.ok(Object.values(md).some((t) => t.includes(`(img/${c.shot}.png)`)), `img/${c.shot}.png shown in a chapter`);
    }
  });
  test('every picture in img/ is shown in a chapter; every editor screenshot of tools/shots.sh is in img/', () => {
    for (const f of readdirSync(join(MANUAL, 'img')).filter((n) => n.endsWith('.png'))) {
      assert.ok(Object.values(md).some((t) => t.includes(`(img/${f})`)), `img/${f} shown in a chapter (or delete it)`);
    }
    const table = /TABLE='([^']*)'/.exec(readFileSync(join(MANUAL, 'tools', 'shots.sh'), 'utf8'))[1];
    const names = table.split('\n').map((l) => l.split('|')[0].trim()).filter(Boolean);
    assert.ok(names.length >= 10, 'screenshot table of shots.sh');
    for (const n of names) assert.ok(existsSync(join(MANUAL, 'img', `ed-${n}.png`)), `img/ed-${n}.png (docs/manual/tools/shots.sh ${n})`);
  });
});

describe('presentation rule', () => {
  const BOX = '**Presentation is the game\'s choice.**';
  test('the box is in README.md and b4', () => {
    for (const f of ['README.md', 'b4-game-data.md']) {
      assert.ok(md[f].includes(BOX), `${f}: rule box`);
      assert.match(md[f], /the tutorial's \/ demo's choice, written in BASIC; change\s+(>\s+)?them in your game/, `${f}: wording`);
    }
  });
  test('no chapter makes the HUD, messages, hit points or popups engine or editor behaviour', () => {
    const bad = /\b(engine|editor|lib)\s+(shows|draws|prints|displays|writes|manages|handles)\s+(the\s+)?(message|hud|hit points|hp|popup|inventory|position line)/i;
    for (const [f, t] of Object.entries(md)) assert.doesNotMatch(t.replace(/```[\s\S]*?```/g, ''), bad, f);
  });
});

describe('steps', () => {
  test('changes: exactly the lines of the previous step that a step changes or removes, each with a reason', () => {
    steps.forEach((s, i) => {
      const prev = i ? steps[i - 1].lines : new Map();
      const changed = [...prev.keys()].filter((n) => s.lines.get(n) !== prev.get(n)).sort((a, b) => a - b);
      sameKeys(s.changes, changed);
      for (const r of Object.values(s.changes)) assert.ok(r.length > 5, `step ${s.n}: reason`);
    });
  });
  test('differs: exactly the lines that are not equal to demo-vector/demo.bas, each with a reason', () => {
    for (const s of steps) {
      const diff = [...s.lines.keys()].filter((n) => demo.get(n) !== s.lines.get(n)).sort((a, b) => a - b);
      sameKeys(s.differs, diff);
      for (const r of Object.values(s.differs)) assert.ok(r.length > 5, `step ${s.n}: reason`);
    }
  });
  test('lines 1, 16, 44, 45, 46 and 2000 equal the template where present; 1, 16 and 2000 in every step', () => {
    for (const s of steps) {
      for (const n of [1, 16, 2000]) assert.ok(s.lines.has(n), `step ${s.n}: line ${n}`);
      for (const n of [1, 16, 44, 45, 46, 2000]) if (s.lines.has(n)) assert.equal(s.lines.get(n), demo.get(n), `step ${s.n}: line ${n}`);
      assert.equal(s.lines.get(1), '1 poke 57,0:poke 58,32:clr:trap 9000');
      assert.equal(s.lines.get(16), '16 @mem');
      assert.equal(s.lines.get(2000), '2000 getkey k$');
    }
  });
  test('keys are read only in lines 2000 and 6950; lines in ascending order', () => {
    for (const s of steps) {
      for (const [n, l] of s.lines) if (/getkey/.test(l)) assert.ok([2000, 6950].includes(n), `step ${s.n}: getkey in line ${n}`);
      const nums = s.text.split('\n').map((l) => /^(?:@[SNI]:)?(\d+) /.exec(l)).filter(Boolean).map((m) => Number(m[1]));
      assert.deepEqual(nums, [...nums].sort((a, b) => a - b), `step ${s.n}: ascending`);
    }
  });
  test('Blitz!-safe names: no za zx zy z0-z9 q0-q9 outside strings', () => {
    for (const s of steps) for (const [n, l] of s.lines) {
      const code = l.replace(/"[^"]*"?/g, '""');
      assert.doesNotMatch(code.replace(/^\d+ /, ''), /(?<![a-z])(z[axy0-9]|q[0-9])/, `step ${s.n} line ${n}`);
    }
  });
  test('every DBE keyword is used by a step or declared as not in the tutorial', () => {
    const kw = readFileSync(join(ROOT, 'engine', 'dbebasic.txt'), 'utf8').split('\n')
      .map((l) => /^([A-Z]+);[0-9a-f]{4};/.exec(l)).filter(Boolean).map((m) => m[1]);
    assert.ok(kw.length >= 24, 'keywords read from engine/dbebasic.txt');
    const all = steps.map((s) => [...s.lines.values()].join('\n').replace(/"[^"]*"?/g, '""')).join('\n');
    for (const k of kw) {
      const used = new RegExp(`(?<![a-z])${k.toLowerCase()}(?![a-z])`).test(all);
      const declared = Object.prototype.hasOwnProperty.call(STEPS.notInTutorial, k);
      assert.ok(used !== declared, `${k}: ${used ? 'used and declared as not in the tutorial' : 'neither used nor declared'}`);
    }
  });
  test('the tours end with X and their checkpoints lie inside them', () => {
    for (const s of steps) {
      assert.ok(s.tour.endsWith('X'), `step ${s.n}`);
      for (const c of s.checkpoints) assert.ok(c.at >= 0 && c.at < s.tour.length, `step ${s.n}: checkpoint ${c.at}`);
    }
  });
});
