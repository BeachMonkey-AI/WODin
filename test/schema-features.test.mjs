// The seven optional fields taught by examples/schema-features.json:
//   1 section cue (block cue line, pre-existing)   5 set loadUnit / loadPer
//   2 section layout "flat"                        6 section / exercise rest
//   3 section cues "once"                          7 format.style "tabata"
//   4 exercise sides
// Each must draw what it promises, leave the result as documented, and be
// rejected by validate when malformed. Compatibility for plans WITHOUT them is
// test/compat.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateFormat, describeFormat, restRefText, sidesQualifier, loadUnitText, loadUnitResult,
  isFlatLayout, cuesOnce, onceCueMovements, exerciseSides, roundsOf, buildSectionResult,
  seedSectionState, prescriptionText
} from '../src/format.js';
import { openPage } from './helpers/page.mjs';

const root = new URL('../', import.meta.url);
const plan = JSON.parse(readFileSync(new URL('examples/schema-features.json', root), 'utf8'));
const clone = x => JSON.parse(JSON.stringify(x));
const sec = id => clone(plan.sections.find(s => s.id === id));
const wodOf = (...sections) => ({ workoutId: 'sf-test', sections });
const count = (s, needle) => s.split(needle).length - 1;
const problems = s => validateFormat(s).problems;
const warnings = s => validateFormat(s).warnings;
// One section's markup: from its rule to the next section's rule.
const sectionHtml = (html, name) => {
  const a = html.indexOf(`<div class="sec-head">${name}</div>`);
  assert.ok(a >= 0, `section ${name} drawn`);
  const b = html.indexOf('<div class="sec-head">', a + 1);
  return html.slice(a, b < 0 ? html.indexOf('<section class="close">') : b);
};
const clean = r => { const { submittedAt, ...rest } = r; return rest; };

test('the example validates with no problems and no warnings', () => {
  for (const s of plan.sections) assert.deepEqual(validateFormat(s), { problems: [], warnings: [] }, s.name);
});

test('the example uses all seven features', () => {
  const S = plan.sections;
  assert.ok(S.some(s => s.cue && s.format), 'block cue under a format header');
  assert.ok(S.some(s => s.layout === 'flat' && s.display === 'checklist'), 'flat warm-up checklist');
  assert.ok(S.some(s => s.cues === 'once' && s.format.rounds > 1), 'cues once over many rounds');
  assert.ok(S.some(s => (s.exercises || []).some(e => e.sides > 1)), 'exercise sides');
  const sets = S.flatMap(s => (s.exercises || []).flatMap(e => e.sets));
  assert.ok(sets.some(x => x.loadUnit === 'kg'), 'a kg set');
  assert.ok(sets.some(x => x.loadPer === 'hand'), 'a per-hand set');
  assert.ok(S.some(s => s.rest !== undefined), 'rest on a section');
  assert.ok(S.some(s => (s.exercises || []).some(e => e.rest !== undefined)), 'rest on an exercise');
  assert.ok(S.some(s => s.format?.type === 'intervals' && s.format.style === 'tabata'), 'intervals, style tabata');
});

/* ── 1. block cue ───────────────────────────────────────────── */

test('1 block cue: drawn directly under the auto format header', async () => {
  const html = sectionHtml((await openPage(plan)).html(), 'Conditioning');
  assert.match(html, /<div class="fmt-eyebrow">CONDITIONING · INTERVALS · TABATA STYLE · 10 ROUNDS<\/div>\s*<p class="fmt-line">40s work \/ 20s rest × 10<\/p>\s*<\/div><p class="cue sec-cue">10 rounds, 40s on, 20s off, Tabata style\.<\/p>/);
});

/* ── 2. layout "flat" ───────────────────────────────────────── */

test('2 flat: one round drawn as a list — no caption, round header or round tick', async () => {
  const html = sectionHtml((await openPage(plan)).html(), 'Warm-up');
  assert.match(html, /class="rounds rounds-flat"/);
  for (const gone of ['rounds-cap', 'round-head', 'data-round-check', 'data-round-toggle', 'Round 1', '1 of 1']) {
    assert.equal(count(html, gone), 0, gone);
  }
  assert.equal(count(html, 'data-mv-check="warmup:0:'), 3, 'each checklist line keeps its checkbox');
  assert.ok(isFlatLayout(plan.sections[0]));
});

test('2 flat: without layout the same section draws the usual round wrapper', async () => {
  const { layout, ...plain } = sec('warmup');
  const html = sectionHtml((await openPage(wodOf(plain))).html(), 'Warm-up');
  assert.equal(count(html, 'rounds-flat'), 0);
  assert.match(html, /<div class="rounds-cap">Rounds<\/div>/);
  assert.match(html, /1 of 1/);
});

test('2 flat: ticks record exactly as without layout — movements, then the round', async () => {
  const { layout, ...plain } = sec('warmup');
  const results = [];
  for (const s of [sec('warmup'), plain]) {
    const page = await openPage(wodOf(s));
    page.tick({ mvCheck: 'warmup:0:0' }, true);
    page.tick({ mvCheck: 'warmup:0:2' }, true);
    const partial = clean(await page.result());
    page.tick({ mvCheck: 'warmup:0:1' }, true);
    results.push([partial, clean(await page.result())]);
  }
  assert.deepEqual(results[0], results[1], 'flat and non-flat give the same result');
  const [partial, full] = results[0];
  assert.equal(partial.sections.warmup.rounds[0].done, false);
  assert.deepEqual(partial.sections.warmup.rounds[0].movements.map(m => m.done), [true, false, true]);
  assert.equal(full.sections.warmup.rounds[0].done, true, 'last movement tick closes the round');
});

test('2 flat: also for a metcon with inputs, whose movement boxes stay', async () => {
  const metcon = { id: 'm', name: 'Metcon', layout: 'flat', format: { type: 'for_time', score: 'time' },
    rounds: [{ movements: [{ movement: 'Thruster', kind: 'weight_reps', load: 95, reps: 21 }, { movement: 'Pull-up', kind: 'reps', reps: 21 }] }] };
  assert.deepEqual(validateFormat(metcon), { problems: [], warnings: [] });
  const page = await openPage(wodOf(metcon));
  const html = sectionHtml(page.html(), 'Metcon');
  assert.equal(count(html, 'round-head'), 0);
  assert.match(html, /id="rm-m-0-0-load" value="95"/);
  assert.match(html, /class="sw"/, 'the existing stopwatch is still drawn');
});

test('2 flat: validate rejects bad values and any section that is not exactly one round', () => {
  for (const bad of ['stacked', 'Flat', true, 1, null]) {
    assert.match(problems({ ...sec('warmup'), layout: bad }).join(), /layout: .* is not one of flat/, JSON.stringify(bad));
  }
  assert.match(problems({ ...sec('conditioning'), layout: 'flat' }).join(), /exactly one round — its rounds expand to 10/);
  assert.match(problems({ ...sec('warmup'), format: { type: 'amrap', capSec: 300 }, display: undefined, layout: 'flat' }).join(), /amrap/);
  assert.match(problems({ ...sec('strength'), layout: 'flat' }).join(), /has no rounds/);
  const shown = { name: 'x', layout: 'flat', display: 'rounds', format: { type: 'for_time' },
    rounds: [{ movements: [{ movement: 'Burpee', kind: 'reps', reps: 10 }] }] };
  assert.match(problems(shown).join(), /display "rounds"/);
});

test('2 flat: a rejected layout draws the usual rounds', async () => {
  const s = { ...sec('conditioning'), layout: 'flat' };
  assert.equal(isFlatLayout(s), false);
  const html = sectionHtml((await openPage(wodOf(s))).html(), 'Conditioning');
  assert.equal(count(html, 'rounds-flat'), 0);
  assert.match(html, /1 of 10/);
});

/* ── 3. cues "once" ─────────────────────────────────────────── */

// The example's conditioning block also draws its rounds as a list
// (roundDisplay, test/followups.test.mjs); without it the rounds keep their
// boxes, which is what the cues-once checks below look inside.
const inputsSec = () => { const { roundDisplay, ...s } = sec('conditioning'); return s; };

test('3 cues once: each cue drawn once, above the rounds; rounds carry none', async () => {
  const html = sectionHtml((await openPage(wodOf(inputsSec()))).html(), 'Conditioning');
  assert.equal(count(html, 'Snap the hips'), 1);
  assert.equal(count(html, 'Step back if the pace drops'), 1);
  assert.equal(count(html, '<span class="tag">Hinge</span>'), 1);
  assert.equal(count(html, '<div class="rounds-cap">Cues</div>'), 0, 'no Cues caption');
  assert.ok(html.indexOf('<div class="rounds cues-once">') >= 0);
  assert.ok(html.indexOf('<div class="rounds cues-once">') < html.indexOf('<div class="rounds-cap">Rounds</div>'));
  const rounds = html.slice(html.indexOf('<div class="rounds-cap">Rounds</div>'));
  assert.equal(count(rounds, '<p class="cue">'), 0, 'no cue repeated inside a round');
  assert.match(rounds, /data-mv-check="conditioning:0:0"/, 'checkbox kept');
  assert.match(rounds, /id="rm-conditioning-0-0-load" value="24"/, 'load input kept');
  assert.match(rounds, /id="rm-conditioning-0-0-reps"/, 'reps input kept');
});

test('3 cues once: without it the cue repeats in the open round, as today', async () => {
  const { cues, ...plain } = inputsSec();
  const html = sectionHtml((await openPage(wodOf(plain))).html(), 'Conditioning');
  assert.equal(count(html, 'cues-once'), 0);
  assert.equal(count(html, 'Snap the hips'), 1, 'in the open round');
  const rounds = html.slice(html.indexOf('<div class="rounds-cap">Rounds</div>'));
  assert.match(rounds, /<p class="cue"><span class="tag">Hinge<\/span> · Snap the hips/);
});

test('3 cues once: result and digest are unchanged', async () => {
  const { cues, ...plain } = inputsSec();
  const out = [];
  for (const s of [inputsSec(), plain]) {
    const page = await openPage(wodOf(s));
    page.tick({ roundCheck: 'conditioning:0' }, true);
    out.push([page.digest(), clean(await page.result())]);
  }
  assert.deepEqual(out[0], out[1]);
});

test('3 cues once: works on a derived emom, tag and slot included', async () => {
  const emom = { id: 'e', name: 'EMOM', cues: 'once', format: { type: 'emom', rounds: 6, intervalSec: 60 },
    exercises: [
      { movement: 'Kettlebell swing', kind: 'reps', intervalSlot: 'A', cue: 'Hips, not arms.', sets: [{ reps: 15 }] },
      { movement: 'Burpee', kind: 'reps', intervalSlot: 'B', tag: 'Engine', sets: [{ reps: 8 }] }
    ] };
  assert.deepEqual(validateFormat(emom), { problems: [], warnings: [] });
  assert.ok(cuesOnce(emom));
  assert.deepEqual(onceCueMovements(emom).map(m => m.movement), ['Kettlebell swing', 'Burpee']);
  const html = sectionHtml((await openPage(wodOf(emom))).html(), 'EMOM');
  assert.equal(count(html, 'Hips, not arms.'), 1);
  assert.equal(count(html, '<span class="tag">Engine</span>'), 1);
});

test('3 cues once: validate rejects bad values, warns where it changes nothing', () => {
  for (const bad of ['twice', 'Once', true, 0]) {
    assert.match(problems({ ...sec('conditioning'), cues: bad }).join(), /cues: .* is not one of once/, JSON.stringify(bad));
  }
  assert.match(warnings({ ...sec('strength'), cues: 'once' }).join(), /only changes round movements/);
  const amrap = { name: 'x', cues: 'once', format: { type: 'amrap', capSec: 600, score: 'rounds_reps' },
    rounds: [{ movements: [{ movement: 'Burpee', kind: 'reps', reps: 10, cue: 'Chest to floor.' }] }] };
  assert.match(warnings(amrap).join(), /already draws each movement once/);
});

/* ── 4. exercise sides ──────────────────────────────────────── */

test('4 sides: the qualifier is "/side" for any count above 1, nothing for 1', () => {
  assert.equal(sidesQualifier(2), '/side');
  assert.equal(sidesQualifier(3), '/side', 'any count above 1 reads per side');
  assert.equal(sidesQualifier(1), '', 'sides 1 adds nothing');
  assert.equal(sidesQualifier(null), '');
  assert.equal(sidesQualifier(1.5), '');
  assert.equal(exerciseSides({ sides: 2 }), 2);
  assert.equal(exerciseSides({ sides: 0 }), null);
});

test('4 sides: set rows hold the per-side value with "/side" under the unit, and draw no total', async () => {
  const html = (await openPage(plan)).html();
  const bss = html.slice(html.indexOf('data-ex="bss"'), html.indexOf('data-ex="suitcase"'));
  assert.match(bss, /id="bss.s1-reps" value="8"/, 'the input is the per-side prescription');
  assert.equal(count(bss, '<span class="unit">reps<span class="uq">/side</span></span>'), 2);
  assert.equal(count(bss, '<span class="unit">lb<span class="uq">/hand</span></span>'), 2);
  assert.equal(count(bss, 'class="set k-weight_reps u-fit'), 2);
  const carry = html.slice(html.indexOf('data-ex="suitcase"'));
  assert.equal(count(carry, '<span class="unit">ft<span class="uq">/side</span></span>'), 2, 'distance per side');
  assert.equal(count(carry, '<span class="unit">reps<span class="uq">/side</span></span>'), 2, 'reps per side');
  for (const h of [bss, carry]) {
    assert.doesNotMatch(h, /set-sides|\(\d+[^)]*\/side\)/, 'no total line');
    assert.doesNotMatch(h, /\b(16|200)\b/, 'no doubled value anywhere');
  }
});

test('4 sides: sides 1 draws exactly what no sides draws', async () => {
  const base = { name: 'S', exercises: [{ id: 'x', movement: 'Lunge', kind: 'reps', sets: [{ reps: 8 }] }] };
  const one = clone(base); one.exercises[0].sides = 1;
  assert.equal((await openPage(wodOf(one))).html(), (await openPage(wodOf(base))).html());
});

test('4 sides: each log entry carries sides; the digest says /side', async () => {
  const page = await openPage(plan);
  const r = await page.result();
  assert.equal(r.log['bss.s1'].sides, 2);
  assert.equal(r.log['bss.s1'].reps, 8, 'reps logged per side');
  assert.equal(r.log['suitcase.s1'].distance, 100);
  assert.equal(r.log['dbbench.s1'].sides, undefined, 'no sides, no key');
  assert.match(page.digest(), /Bulgarian split squat\s+30 lb\/hand×8\/side, 30 lb\/hand×8\/side/);
});

test('4 sides: validate takes an integer of 1 or more, and no longer warns', () => {
  const ex = e => ({ name: 'x', exercises: [{ movement: 'Lunge', kind: 'reps', sets: [{ reps: 8 }], ...e }] });
  for (const bad of [0, -1, 1.5, '2', null]) {
    assert.match(problems(ex({ sides: bad })).join(), /sides must be an integer of 1 or more/, JSON.stringify(bad));
  }
  assert.deepEqual(validateFormat(ex({ sides: 2 })), { problems: [], warnings: [] });
  assert.deepEqual(validateFormat(ex({ sides: 1 })), { problems: [], warnings: [] });
});

test('4 sides: in a derived emom it becomes the round movement dose', () => {
  const emom = { name: 'E', format: { type: 'emom', rounds: 4, intervalSec: 60 },
    exercises: [{ movement: 'Single-arm kettlebell row', kind: 'reps', sides: 2, sets: [{ reps: 6 }] }] };
  assert.equal(roundsOf(emom)[0].movements[0].sides, 2);
});

/* ── 5. loadUnit / loadPer ──────────────────────────────────── */

test('5 load unit: suffix text, never converted', () => {
  assert.equal(loadUnitText({ loadUnit: 'kg' }), 'kg');
  assert.equal(loadUnitText({ loadPer: 'hand' }), 'lb/hand');
  assert.equal(loadUnitText({ loadPer: 'hand' }, { load: 'kg' }), 'kg/hand');
  assert.equal(loadUnitText({ loadUnit: 'kg', loadPer: 'bell' }), 'kg/bell');
  assert.deepEqual(loadUnitResult({}), {});
  assert.deepEqual(loadUnitResult({ loadUnit: 'kg', loadPer: 'hand' }), { loadUnit: 'kg', loadPer: 'hand' });
  assert.equal(prescriptionText({ kind: 'weight_reps', load: 24, loadUnit: 'kg', reps: 10 }), '24 kg × 10');
  assert.equal(prescriptionText({ kind: 'weight_reps', load: 24, reps: 10 }), '24 × 10', 'unchanged without it');
});

test('5 load unit: set rows draw the unit; the result and digest keep it', async () => {
  const page = await openPage(plan);
  const html = page.html();
  // loadPer is a field qualifier: the unit (and the placeholder) is "kg", with
  // "/bell" small under it in the same box.
  assert.match(html, /id="kbfs.s1-load" value="24" placeholder="kg"[\s\S]*?<span class="unit">kg<span class="uq">\/bell<\/span><\/span>/);
  assert.match(html, /id="dbbench.s1-load" value="40" placeholder="lb"[\s\S]*?<span class="unit">lb<span class="uq">\/hand<\/span><\/span>/);
  assert.match(html, /id="suitcase.s1-load" value="53" placeholder=""[\s\S]*?<span class="unit">lb<\/span>/, 'plain sets keep units.load');
  const r = await page.result();
  assert.deepEqual([r.log['kbfs.s1'].load, r.log['kbfs.s1'].loadUnit, r.log['kbfs.s1'].loadPer], [24, 'kg', 'bell']);
  assert.deepEqual([r.log['dbbench.s1'].load, r.log['dbbench.s1'].loadUnit, r.log['dbbench.s1'].loadPer], [40, undefined, 'hand']);
  assert.ok(!('loadUnit' in r.log['suitcase.s1']) && !('loadPer' in r.log['suitcase.s1']));
  assert.match(page.digest(), /Double kettlebell front squat\s+24 kg\/bell×6, 24 kg\/bell×6, 28 kg\/bell×6/);
});

test('5 load unit: an added set keeps the unit of the set it copies', async () => {
  const page = await openPage(plan);
  page.click({ hooks: { '[data-add]': { add: 'kbfs' } } });
  assert.match(page.html(), /id="kbfs.a1-load" value="28" placeholder="kg"[\s\S]*?<span class="unit">kg<span class="uq">\/bell<\/span><\/span>/);
  assert.equal((await page.result()).log['kbfs.a1'].loadUnit, 'kg');
});

test('5 load unit: round movements draw and record it too', async () => {
  const page = await openPage(wodOf(inputsSec()));
  assert.match(page.html(), /id="rm-conditioning-0-0-load" value="24" placeholder="kg"/);
  const st = seedSectionState(plan.sections[2]);
  const swing = buildSectionResult(plan.sections[2], st).rounds[0].movements[0];
  assert.deepEqual([swing.load, swing.loadUnit], [24, 'kg']);
  const goblet = buildSectionResult(plan.sections[0], seedSectionState(plan.sections[0])).rounds[0].movements[2];
  assert.equal(goblet.checkOnly, true, 'a check-only line still records no values');
  assert.ok(!('loadUnit' in goblet));
});

test('5 load unit: validate rejects unknown units and qualifiers', () => {
  const ex = set => ({ name: 'x', exercises: [{ movement: 'Goblet squat', kind: 'weight_reps', sets: [{ reps: 8, load: 24, ...set }] }] });
  for (const bad of ['kgs', 'KG', 'pounds', 24, null]) {
    assert.match(problems(ex({ loadUnit: bad })).join(), /loadUnit .* is not one of lb, kg/, JSON.stringify(bad));
  }
  for (const bad of ['hands', 'foot', '', true]) {
    assert.match(problems(ex({ loadPer: bad })).join(), /loadPer .* is not one of hand/, JSON.stringify(bad));
  }
  const round = m => ({ name: 'x', format: { type: 'circuit' }, rounds: [{ movements: [{ movement: 'Goblet squat', kind: 'weight_reps', reps: 8, ...m }] }] });
  assert.match(problems(round({ loadUnit: 'stone' })).join(), /loadUnit "stone"/);
  assert.match(problems(round({ loadPer: 'paw' })).join(), /loadPer "paw"/);
  assert.deepEqual(validateFormat(ex({ loadUnit: 'kg', loadPer: 'hand' })), { problems: [], warnings: [] });
});

/* ── 6. rest reference ──────────────────────────────────────── */

test('6 rest: text as written, seconds as spans', () => {
  assert.equal(restRefText(180), '3:00');
  assert.equal(restRefText(90), '1:30');
  assert.equal(restRefText(45), '45s');
  assert.equal(restRefText('3+ min on heavies'), '3+ min on heavies');
  for (const none of [undefined, null, 0, -5, '', '  ', true]) assert.equal(restRefText(none), null, JSON.stringify(none));
});

test('6 rest: a reference line under the section header and the exercise cue — and no timer', async () => {
  const page = await openPage(plan);
  const html = page.html();
  assert.match(html, /<p class="cue sec-cue">Heavy but crisp\.[^<]*<\/p><p class="rest-ref"><span class="rest-k">Rest<\/span> 3\+ min on heavies<\/p>/);
  assert.match(html, /<p class="cue">Control the lowering; press together\.<\/p><p class="rest-ref"><span class="rest-k">Rest<\/span> 2:00<\/p>/);
  assert.match(html, /<p class="cue">Front shin vertical[^<]*<\/p><p class="rest-ref"><span class="rest-k">Rest<\/span> 1:30<\/p>/);
  // Display only: nothing that the tick loop repaints, no timer role.
  const refs = [...html.matchAll(/<p class="rest-ref">[\s\S]*?<\/p>/g)].map(m => m[0]);
  assert.equal(refs.length, 3);
  for (const r of refs) assert.doesNotMatch(r, /data-rest-at|role="timer"|data-sw/);
  assert.equal(count(html, 'data-rest-at'), 0, 'no count-up until a set is ticked');
  page.tick({ setDone: 'dbbench.s1' }, true);
  assert.equal(count(page.html(), 'data-rest-at'), 1, 'the existing set rest count-up, exactly as before');
});

test('6 rest: result carries nothing for it', async () => {
  const s = sec('strength');
  const bare = clone(s); delete bare.rest; bare.exercises.forEach(e => delete e.rest);
  const a = clean(await (await openPage(wodOf(s))).result());
  const b = clean(await (await openPage(wodOf(bare))).result());
  assert.deepEqual(a, b);
});

test('6 rest: validate takes positive seconds or non-empty text', () => {
  for (const bad of [0, -30, '', '  ', true, null, [90], { s: 90 }]) {
    assert.match(problems({ ...sec('strength'), rest: bad }).join(), /rest must be a positive number of seconds or a non-empty string/, JSON.stringify(bad));
    const s = sec('strength'); s.exercises[0].rest = bad;
    assert.match(problems(s).join(), /exercises\[0\]: rest must be/, JSON.stringify(bad));
  }
  const derived = { name: 'T', format: { type: 'tabata', rounds: 8, workSec: 20, restSec: 10 },
    exercises: [{ movement: 'Air squat', kind: 'reps', rest: 60, sets: [{ reps: null, athleteFills: 'reps' }] }] };
  assert.match(warnings(derived).join(), /rest is not drawn in a derived tabata/);
});

/* ── 7. format.style ────────────────────────────────────────── */

test('7 style: "Tabata style" joins the intervals header; nothing else changes', () => {
  const s = sec('conditioning');
  assert.equal(describeFormat(s).eyebrow, 'CONDITIONING · INTERVALS · TABATA STYLE · 10 ROUNDS');
  const { style, ...f } = s.format;
  const plain = { ...s, format: f };
  assert.equal(describeFormat(plain).eyebrow, 'CONDITIONING · INTERVALS · 10 ROUNDS');
  assert.equal(describeFormat(s).line, describeFormat(plain).line);
  assert.deepEqual(buildSectionResult(s, seedSectionState(s)), buildSectionResult(plain, seedSectionState(plain)));
});

test('7 style: validate rejects unknown styles, warns off intervals', () => {
  for (const bad of ['Tabata', 'emom', '', 1]) {
    assert.match(problems({ ...sec('conditioning'), format: { ...sec('conditioning').format, style: bad } }).join(),
      /style .* is not one of tabata/, JSON.stringify(bad));
  }
  const ft = { name: 'x', format: { type: 'for_time', style: 'tabata' }, rounds: [{ movements: [{ movement: 'Burpee', kind: 'reps', reps: 10 }] }] };
  assert.match(warnings(ft).join(), /meant for type "intervals"/);
});

/* ── CLI ────────────────────────────────────────────────────── */

test('wodin validate: the example passes clean; each bad value fails with its message', () => {
  const cli = fileURLToPath(new URL('cli/wodin.mjs', root));
  const run = f => spawnSync(process.execPath, [cli, 'validate', f], { encoding: 'utf8' });
  const ok = run(fileURLToPath(new URL('examples/schema-features.json', root)));
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stderr.trim(), '');

  const dir = mkdtempSync(join(tmpdir(), 'wodin-sf-'));
  try {
    const cases = [
      [p => { p.sections[1].exercises[2].sides = 0; }, /sides must be an integer of 1 or more/],
      [p => { p.sections[1].exercises[2].sides = 1.5; }, /sides must be an integer of 1 or more/],
      [p => { p.sections[1].exercises[0].sets[0].loadUnit = 'kgs'; }, /loadUnit "kgs" is not one of lb, kg/],
      [p => { p.sections[1].exercises[1].sets[0].loadPer = 'hands'; }, /loadPer "hands" is not one of/],
      [p => { p.sections[0].layout = 'grid'; }, /layout: "grid" is not one of flat/],
      [p => { p.sections[2].layout = 'flat'; }, /"flat" needs rounds that expand to exactly one round/],
      [p => { p.sections[2].cues = 'always'; }, /cues: "always" is not one of once/],
      [p => { p.sections[2].format.style = 'crossfit'; }, /style "crossfit" is not one of tabata/],
      [p => { p.sections[1].rest = true; }, /rest must be a positive number of seconds or a non-empty string/],
      [p => { p.sections[1].exercises[1].rest = -90; }, /rest must be a positive number of seconds or a non-empty string/]
    ];
    cases.forEach(([mutate, msg], i) => {
      const bad = clone(plan); mutate(bad);
      const f = join(dir, `bad-${i}.json`);
      writeFileSync(f, JSON.stringify(bad));
      const r = run(f);
      assert.equal(r.status, 1, `case ${i} should fail`);
      assert.match(r.stderr, msg, `case ${i}`);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/* ── schemas ────────────────────────────────────────────────── */

test('the schemas declare every new field, optional', () => {
  const wod = JSON.parse(readFileSync(new URL('schema/wod.schema.json', root), 'utf8'));
  const res = JSON.parse(readFileSync(new URL('schema/result.schema.json', root), 'utf8'));
  const d = wod.$defs;
  for (const k of ['rest', 'layout', 'cues', 'cue']) assert.ok(d.section.properties[k], `section.${k}`);
  assert.deepEqual(d.section.properties.layout.enum, ['flat']);
  assert.deepEqual(d.section.properties.cues.enum, ['once']);
  assert.deepEqual(d.format.properties.style.enum, ['tabata']);
  for (const k of ['sides', 'rest']) assert.ok(d.exercise.properties[k], `exercise.${k}`);
  for (const k of ['loadUnit', 'loadPer']) {
    assert.ok(d.set.properties[k], `set.${k}`);
    assert.ok(d.roundMovement.properties[k], `roundMovement.${k}`);
    assert.ok(res.$defs.entry.properties[k], `result entry.${k}`);
    assert.ok(res.$defs.roundMovement.properties[k], `result roundMovement.${k}`);
  }
  assert.deepEqual(d.loadUnit.enum, ['lb', 'kg']);
  assert.ok(res.$defs.entry.properties.sides);
  for (const [name, def] of [['section', d.section], ['exercise', d.exercise], ['set', d.set], ['format', d.format]]) {
    for (const k of ['rest', 'layout', 'cues', 'sides', 'loadUnit', 'loadPer', 'style']) {
      assert.ok(!(def.required || []).includes(k), `${name}.${k} is optional`);
    }
  }
});
