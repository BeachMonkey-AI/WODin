// Ticking a completion checkbox re-renders #app, which removes the focused
// checkbox; Chromium then jumps the page to the top. The change delegate must
// blur the ticked box before that re-render, on every tick path.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openPage } from './helpers/page.mjs';

const load = f => JSON.parse(readFileSync(new URL('../examples/' + f, import.meta.url), 'utf8'));
const sets = load('set-rest-timer.json');
const warm = load('lower-b-warmup-inputs.json');
const plan = { ...sets, workoutId: 'scroll-jump', sections: [...sets.sections, ...warm.sections] };

const kinds = {
  set: { setDone: 'bench.s1' },
  skip: { skip: 'row' },
  movement: { mvCheck: 'warmup:0:0' },
  round: { roundCheck: 'warmup:0' }
};

for (const [kind, data] of Object.entries(kinds)) {
  test(`a ${kind} tick blurs the checkbox before the re-render, ticking and un-ticking`, async () => {
    const page = await openPage(plan);
    for (const checked of [true, false]) {
      const before = page.html();
      let blurredAt = null;
      page.tick(data, checked, { type: 'checkbox', blur() { blurredAt = page.html(); } });
      assert.equal(blurredAt, before, `${kind} ${checked}: blurred, and before #app was rebuilt`);
      assert.notEqual(page.html(), before, `${kind} ${checked}: the tick re-rendered`);
    }
  });
}
