// Renders every shipped example through the real page and records what it
// draws and emits: the initial markup, the digest, the result, and the same
// again after every set / round / movement tick and with every timer started.
// test/compat.test.mjs compares this against test/snapshots/baseline.json,
// which was captured from origin/main (458276d) before the schema-cues change,
// so any byte that moves for a plan that does not use a new field fails.
//
// Time is pinned (Date.now) and intervals are stubbed so the capture is
// deterministic and no running clock keeps node alive. submittedAt is the one
// value taken from `new Date()` and is dropped.
import { readFileSync } from 'node:fs';
import { openPage } from './page.mjs';

export const BASELINE_EXAMPLES = [
  'athlete-1.json', 'athlete-a.json', 'format-test.json',
  'lower-b-warmup-checklist.json', 'lower-b-warmup-inputs.json',
  'metcon-rounds.json', 'minimal.json', 'routine-2-back-biceps.json',
  'set-rest-timer.json'
];

const NOW = 1767225600000; // 2026-01-01T00:00:00Z
const load = f => JSON.parse(readFileSync(new URL('../../examples/' + f, import.meta.url), 'utf8'));

const clean = r => { const { submittedAt, ...rest } = r; return rest; };

async function capture(plan) {
  const page = await openPage(plan);
  const out = { html: page.html() };
  out.digest = page.digest();
  out.result = clean(await page.result());

  // Timers: the session clock, then every section stopwatch.
  const timed = await openPage(plan);
  timed.click({ id: 'toggle' });
  out.sessionTimerHtml = timed.html();
  plan.sections.forEach((sec, i) => {
    if (sec.format?.score === 'time') {
      timed.click({ hooks: { '[data-sw]': { sec: sec.id || 'sec' + (i + 1), sw: 'go' } } });
    }
  });
  out.stopwatchHtml = timed.html();

  // Ticks: every set row (setCheck), every round, every movement of round 1.
  const ticked = await openPage(plan);
  const setRe = /data-set-done="([^"]+)"/g, roundRe = /data-round-check="([^"]+)"/g, mvRe = /data-mv-check="([^"]+):0:(\d+)"/g;
  for (const [, k] of ticked.html().matchAll(setRe)) ticked.tick({ setDone: k }, true);
  out.setTickHtml = ticked.html();
  for (const [, sid, j] of [...ticked.html().matchAll(mvRe)]) ticked.tick({ mvCheck: `${sid}:0:${j}` }, true);
  for (const [, ref] of [...ticked.html().matchAll(roundRe)]) ticked.tick({ roundCheck: ref }, true);
  out.tickedHtml = ticked.html();
  out.tickedDigest = ticked.digest();
  out.tickedResult = clean(await ticked.result());
  return out;
}

/** { [example file]: capture } for the given files, deterministically. */
export async function captureAll(files = BASELINE_EXAMPLES) {
  const realNow = Date.now, realSet = globalThis.setInterval, realDate = Date.prototype.toLocaleDateString;
  Date.now = () => NOW;
  globalThis.setInterval = () => 0;
  // The header date is toLocaleDateString(undefined, …): pin the locale so a
  // runner in another locale draws the same "Sun, Sep 13" the baseline holds.
  Date.prototype.toLocaleDateString = function (_locale, opts) { return realDate.call(this, 'en-US', opts); };
  try {
    const all = {};
    for (const f of files) all[f] = await capture(load(f));
    return all;
  } finally {
    Date.now = realNow;
    globalThis.setInterval = realSet;
    Date.prototype.toLocaleDateString = realDate;
  }
}
