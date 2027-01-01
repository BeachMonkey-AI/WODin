// Unit qualifiers stand out: "/side" (an exercise's or movement's sides) and
// "/hand" "/arm" "/leg" "/side" "/bell" (loadPer) draw in the accent, semibold,
// both under the unit in a u-fit box (.uq) and inside dose text on the page
// (<span class="qual">): a dose beside a name, an AMRAP / display "rounds" Rx,
// a round line, a list bullet and a collapsed round's summary. Only the
// qualifier: never a movement name, a cue or a note, and never the plain text
// a digest, result or share carries. Pinned against
// test/fixtures/qualifier-text.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  listItemText, listItemParts, roundLineText, roundLineParts, roundSummary, roundSummaryParts,
  joinPart, joinParts, expandRounds
} from '../src/format.js';
import { openPage } from './helpers/page.mjs';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const fixture = JSON.parse(read('test/fixtures/qualifier-text.json'));
const css = read('src/app.css');
const units = fixture.units;
const sec = id => fixture.sections.find(s => s.id === id);
const count = (s, needle) => s.split(needle).length - 1;
const esc = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const Q = q => `<span class="qual">${q}</span>`;
const unwrap = h => h.replace(/<span class="qual">(\/(?:side|hand|arm|leg|bell))<\/span>/g, '$1');
// The markup of one section, from its heading to the next section's.
const secHtml = (html, id) => {
  const a = html.indexOf(`<div class="sec-head">${esc(sec(id).name)}</div>`);
  assert.ok(a >= 0, `section ${id} drawn`);
  const b = html.indexOf('<div class="sec-head">', a + 1);
  return html.slice(a, b < 0 ? undefined : b);
};
const items = h => [...h.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => m[1]);

test('fixture: validates clean from the CLI and carries no sink or credential', () => {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('cli/wodin.mjs', root)), 'validate',
    fileURLToPath(new URL('test/fixtures/qualifier-text.json', root))], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr.trim(), '');
  assert.doesNotMatch(read('test/fixtures/qualifier-text.json'), /sink|bearer|authorization|token/i);
});

test('the *Parts helpers join back to exactly the plain text', () => {
  for (const s of fixture.sections) {
    for (const r of expandRounds(s)) {
      assert.equal(joinParts(roundSummaryParts(r, units)), roundSummary(r, units));
      assert.equal(joinParts(roundLineParts(r, units)), roundLineText(r, units));
      for (const m of r.movements) assert.equal(joinPart(listItemParts(m, units)), listItemText(m, units));
    }
  }
  assert.equal(listItemText(sec('list').rounds[0].movements[0], units), 'Reverse lunge × 5/side');
  assert.equal(listItemText(sec('list').rounds[0].movements[1], units), 'Farmer carry 70 lb/hand × 100 ft');
});

test('round list: each bullet highlights its qualifier, never the name', async () => {
  const html = secHtml((await openPage(fixture)).html(), 'list');
  const li = items(html.slice(html.indexOf('rounds-list')));
  assert.deepEqual(li.slice(0, 3), [
    `Reverse lunge × 5${Q('/side')}`,
    `Farmer carry 70 lb${Q('/hand')} × 100 ft`,
    'Side/side shuffle × 10'
  ]);
  assert.equal(li.length, 6, 'two rounds of three');
  // Text content is exactly the escaped plain text, round by round.
  const ms = expandRounds(sec('list')).flatMap(r => r.movements);
  assert.deepEqual(li.map(unwrap), ms.map(m => esc(listItemText(m, units))));
});

test('round line: qualifiers wrapped inside the one-line round', async () => {
  const html = secHtml((await openPage(fixture)).html(), 'line');
  const lines = [...html.matchAll(/<span class="round-line-text">([\s\S]*?)<\/span>\s*<span class="check">/g)].map(m => m[1]);
  assert.equal(lines.length, 2);
  for (const [i, l] of lines.entries()) {
    assert.equal(l, `<span class="round-n">Round ${i + 1}</span> · Copenhagen plank 0:20${Q('/side')} · Dumbbell row 40 lb${Q('/hand')} × 10`);
  }
});

test('default rounds: the dose beside the name and the collapsed summary', async () => {
  const html = secHtml((await openPage(fixture)).html(), 'tree');
  assert.equal(count(html, `<span class="mv-rx mv-dose">1 × 35 × 8${Q('/side')}</span>`), 1, 'the open round');
  const sum = html.match(/<p class="round-sum">([\s\S]*?)<\/p>/);
  assert.ok(sum, 'round 2 is collapsed to its summary');
  assert.equal(sum[1], `Single-leg deadlift 1 × 35 × 8${Q('/side')} · Push-up 10`);
  assert.equal(unwrap(sum[1]), esc(roundSummary(expandRounds(sec('tree'))[1], units)));
});

test('AMRAP template: the read-only Rx highlights its qualifiers', async () => {
  const html = secHtml((await openPage(fixture)).html(), 'amrap');
  assert.match(html, new RegExp(`<span class="mv-rx">6${Q('/side')}</span>`));
  assert.match(html, new RegExp(`<span class="mv-rx">24 kg${Q('/bell')} × 12</span>`));
});

test('only qualifiers: cues, names and plain output are untouched', async () => {
  const page = await openPage(fixture);
  const html = page.html();
  // Every span is exactly one qualifier; none sits in a name, cue or link.
  assert.equal(count(html, 'class="qual"'), [...html.matchAll(/<span class="qual">\/(side|hand|arm|leg|bell)<\/span>/g)].length);
  assert.match(html, /Go 5\/side, slow on the way down\./, 'a cue keeps its "/side" plain');
  assert.doesNotMatch(html, /Side<span class="qual">/, 'a name is never marked up');
  assert.doesNotMatch(html, /href="[^"]*qual/);
  // list 2 rounds × 2 + line 2 × 2 + tree (dose + summary) 2 + amrap 2
  assert.equal(count(html, 'class="qual"'), 12);
  const digest = page.digest();
  assert.doesNotMatch(digest, /class=|<span/);
  assert.match(digest, /\/side/, 'the digest still says per side, as plain text');
  assert.doesNotMatch(JSON.stringify(await page.result()), /class=|<span/);
});

// One rule body per selector, as written in app.css.
const rule = sel => {
  const i = css.indexOf(`\n${sel} {`);
  assert.ok(i >= 0, `app.css has ${sel}`);
  return css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i));
};

test('css: qualifiers take the accent and weight only, never size or spacing', () => {
  assert.match(rule('.set.u-fit .field .uq, .mv-fields.u-fit .field .uq'), /color: var\(--accent\); font-weight: 600;/);
  assert.equal(rule('.qual').trim(), 'color: var(--accent); font-weight: 600;');
  // JetBrains Mono ships 400 and 500, so the mono Rx takes 500, not a faux bold.
  assert.equal(rule('.mv-rx .qual').trim(), 'font-weight: 500;');
  assert.match(read('styles/tokens.css'), /--accent:\s+#cdf24a;/);
  // Nothing else styles a qualifier: no done / ghost rule mutes it, no size.
  const others = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter(([, s]) => /\.qual\b|\.uq\b/.test(s));
  for (const [, s, body] of others) {
    assert.doesNotMatch(body, /opacity|font-size:(?!\s*9\.5px)|letter-spacing|margin|padding/, s.trim());
    assert.doesNotMatch(body, /color:\s*var\(--(ghost|faint|dim)\)/, s.trim());
  }
});
