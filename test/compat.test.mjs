// Every field added by the schema-cues change (layout, cues, rest, exercise
// sides, loadUnit / loadPer, format.style) is optional. A plan that uses none
// of them must draw, digest and emit exactly what origin/main (458276d) did.
// test/snapshots/baseline.json was captured from that code, before any source
// change, by test/helpers/snapshot.mjs — markup, digest and result for every
// shipped example, plus the same with the session timer and every section
// stopwatch started and with every set / round / movement ticked.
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

test('baseline covers every pre-existing example', () => {
  assert.deepEqual(Object.keys(baseline).sort(), [...BASELINE_EXAMPLES].sort());
});

for (const f of BASELINE_EXAMPLES) {
  test(`${f}: markup, digest and result are byte-identical to main`, () => {
    for (const k of ['html', 'digest', 'result', 'tickedHtml', 'tickedDigest', 'tickedResult']) {
      assert.deepEqual(now[f][k], baseline[f][k], `${f} ${k}`);
    }
  });

  test(`${f}: existing timer markup is unchanged (session bar, stopwatch, set rest)`, () => {
    for (const k of ['sessionTimerHtml', 'stopwatchHtml', 'setTickHtml']) {
      assert.equal(now[f][k], baseline[f][k], `${f} ${k}`);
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
