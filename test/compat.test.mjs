// Every field added by the schema-cues change (layout, cues, rest, exercise
// sides, loadUnit / loadPer, format.style) is optional. A plan that uses none
// of them must draw, digest and emit exactly what origin/main (458276d) did.
// test/snapshots/baseline.json was captured from that code, before any source
// change, by test/helpers/snapshot.mjs — markup, digest and result for every
// shipped example, plus the same with the session timer and every section
// stopwatch started and with every set / round / movement ticked.
// One change to an old plan is agreed and defined below (SIDES_BOX): the reps
// box of lower-b-warmup-inputs' sided round movement gains its "/side"
// qualifier. The baseline file itself is never edited for it.
//
// Regenerate the baseline ONLY from a main checkout, never from this branch:
//   node --input-type=module -e "import {captureAll} from './test/helpers/snapshot.mjs'; \
//     import {writeFileSync} from 'node:fs'; \
//     writeFileSync('test/snapshots/baseline.json', JSON.stringify(await captureAll(), null, 1) + '\n')"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { captureAll, BASELINE_EXAMPLES } from './helpers/snapshot.mjs';

const baseline = JSON.parse(readFileSync(new URL('./snapshots/baseline.json', import.meta.url), 'utf8'));
const now = await captureAll();

// The existing timers: the sticky session bar, the section stopwatch, and the
// per-set rest count-up under a ticked set. Their markup is pulled out and
// compared on its own, so a timer regression names itself.
const timerBar = h => (h.match(/<div class="timer">[\s\S]*?\n {4}<\/div>/) || [''])[0];
const stopwatches = h => [...h.matchAll(/<div class="sw">[\s\S]*?<\/div>/g)].map(m => m[0]);
const setRests = h => [...h.matchAll(/<span class="set-rest"[^>]*>[^<]*<\/span>/g)].map(m => m[0]);

/* The ONE agreed change to an old plan. The rule is "the original examples stay
 * byte-identical where they don't use loadPer / sides". Of the nine, only
 * lower-b-warmup-inputs draws an input box under a sides field: its round
 * movement "World's greatest stretch" (kind reps, sides 2), whose reps box now
 * follows the field-qualifier rule: "reps" with "/side" under it, in a u-fit
 * row. baseline.json is left as main captured it; the expected markup is
 * derived from it here by rewriting exactly that one box and nothing else. Every
 * other example, every digest and result, and every timer stay byte-identical
 * to the untouched baseline. */
const SIDES_BOX = { 'lower-b-warmup-inputs.json': 'rm-warmup-0-2-reps' };
const HTML_KEYS = ['html', 'tickedHtml', 'sessionTimerHtml', 'stopwatchHtml', 'setTickHtml'];
const OLD_ROW = '<div class="mv-fields k-reps">';
const NEW_ROW = '<div class="mv-fields k-reps u-fit">';
const OLD_UNIT = '<span class="unit">reps</span>';
const NEW_UNIT = '<span class="unit">reps<span class="uq">/side</span></span>';
// [start, end] of the one mv-fields row that holds input `id`, whole.
const rowSpan = (html, id) => {
  const i = html.indexOf(`id="${id}"`);
  assert.ok(i >= 0 && html.indexOf(`id="${id}"`, i + 1) < 0, `${id} drawn exactly once`);
  const a = html.lastIndexOf('<div class="mv-fields', i);
  const b = html.indexOf('</label></div>', i) + '</label></div>'.length;
  const row = html.slice(a, b);
  assert.equal(row.split('<input').length - 1, 1, 'the row holds that one input and no other');
  return [a, b];
};
const allowSidesBox = (html, id) => {
  const [a, b] = rowSpan(html, id);
  const row = html.slice(a, b);
  assert.equal(row.split(OLD_ROW).length - 1, 1);
  assert.equal(row.split(OLD_UNIT).length - 1, 1);
  return html.slice(0, a) + row.replace(OLD_ROW, NEW_ROW).replace(OLD_UNIT, NEW_UNIT) + html.slice(b);
};
// A rendering where the box is not drawn at all (the ticked round collapses to
// its summary line) gets no allowance: it must equal the baseline outright.
const drawsBox = (html, id) => typeof html === 'string' && html.includes(`id="${id}"`);
const expected = (f, k) => SIDES_BOX[f] && HTML_KEYS.includes(k) && drawsBox(baseline[f][k], SIDES_BOX[f])
  ? allowSidesBox(baseline[f][k], SIDES_BOX[f]) : baseline[f][k];

test('baseline covers every pre-existing example', () => {
  assert.deepEqual(Object.keys(baseline).sort(), [...BASELINE_EXAMPLES].sort());
});

test('the allowed change is exactly one box in lower-b-warmup-inputs, in every rendering of it', () => {
  const f = 'lower-b-warmup-inputs.json', id = SIDES_BOX[f];
  let changed = 0;
  for (const k of HTML_KEYS) {
    if (!baseline[f][k]) continue;
    const before = baseline[f][k], after = now[f][k];
    if (!drawsBox(before, id)) {
      assert.equal(drawsBox(after, id), false, `${k}: still not drawn`);
      assert.equal(after, before, `${k}: box not drawn, so byte-identical`);
      continue;
    }
    assert.notEqual(after, before, `${k}: the sided box really changed`);
    // Outside that row the page is byte-identical to main ...
    const [a, b] = rowSpan(before, id);
    const [c, d] = rowSpan(after, id);
    assert.equal(after.slice(0, c), before.slice(0, a), `${k}: everything before the row`);
    assert.equal(after.slice(d), before.slice(b), `${k}: everything after the row`);
    // ... and inside it only the row class and the unit's qualifier differ.
    assert.equal(after.slice(c, d).replace(NEW_ROW, OLD_ROW).replace(NEW_UNIT, OLD_UNIT), before.slice(a, b), `${k}: the row`);
    changed++;
  }
  assert.ok(changed >= 1 && drawsBox(baseline[f].html, id), 'the plain page draws the box');
  // No other example is touched by the allowance, and the sided movement is the
  // only round movement with sides in any box-drawing baseline example.
  assert.deepEqual(Object.keys(SIDES_BOX), [f]);
  for (const g of BASELINE_EXAMPLES) {
    for (const k of HTML_KEYS) {
      if (g !== f && now[g][k] != null) assert.equal(now[g][k].includes('class="uq"'), false, `${g} ${k}`);
    }
  }
  assert.equal(now[f].html.split('class="uq"').length - 1, 1, 'one qualifier on the page');
});

for (const f of BASELINE_EXAMPLES) {
  test(`${f}: markup, digest and result are byte-identical to main (bar the one allowed box)`, () => {
    for (const k of ['html', 'digest', 'result', 'tickedHtml', 'tickedDigest', 'tickedResult']) {
      assert.deepEqual(now[f][k], expected(f, k), `${f} ${k}`);
    }
    for (const k of ['digest', 'result', 'tickedDigest', 'tickedResult']) {
      assert.deepEqual(now[f][k], baseline[f][k], `${f} ${k}: untouched by any allowance`);
    }
  });

  test(`${f}: existing timer markup is unchanged (session bar, stopwatch, set rest)`, () => {
    for (const k of ['sessionTimerHtml', 'stopwatchHtml', 'setTickHtml']) {
      assert.equal(now[f][k], expected(f, k), `${f} ${k}`);
    }
    assert.equal(timerBar(now[f].sessionTimerHtml), timerBar(baseline[f].sessionTimerHtml));
    assert.deepEqual(stopwatches(now[f].stopwatchHtml), stopwatches(baseline[f].stopwatchHtml));
    assert.deepEqual(setRests(now[f].setTickHtml), setRests(baseline[f].setTickHtml));
  });
}

test('the baseline really exercises the timers', () => {
  const all = Object.values(baseline);
  assert.ok(all.every(b => timerBar(b.sessionTimerHtml).includes('btn-timer running')), 'session timer started');
  assert.ok(all.some(b => stopwatches(b.stopwatchHtml).some(s => s.includes('sw-go running'))), 'a stopwatch started');
  assert.ok(all.some(b => setRests(b.setTickHtml).length === 1), 'a set rest count-up drawn');
});
