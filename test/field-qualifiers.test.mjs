// Field qualifiers: one rule for every input box (load, reps, distance,
// duration). The number sits on the left; the unit is ghosted at the right,
// vertically centred; a plan's loadPer draws "/hand" (…) small under the load
// unit, and an exercise's sides above 1 draws "/side" under the reps,
// distance and duration units. The boxes hold per-hand / per-side values —
// exactly what the result logs — and no total ("16 (8/side)") is drawn.
// Pinned against Odin's live v4 plan (test/fixtures/lower-a-v4.json, its
// submission sink removed before it reached this repo).
//
// The mock page cannot see CSS, so the layout is also checked as geometry:
// app.css is read, and every qualified box's width is worked out at 320, 360
// and 390 px and compared with what its number, unit and qualifier need.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  validateFormat, fieldQualifiers, rowFits, sidesQualifier, loadQualifier,
  listItemText, roundLineText, doseText
} from '../src/format.js';
import { openPage } from './helpers/page.mjs';
import { BASELINE_EXAMPLES } from './helpers/snapshot.mjs';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const FIXTURE = 'test/fixtures/lower-a-v4.json';
const v4 = JSON.parse(read(FIXTURE));
const clone = x => JSON.parse(JSON.stringify(x));
const count = (s, needle) => s.split(needle).length - 1;
const wodOf = (...sections) => ({ workoutId: 'fq-test', units: { load: 'lb', distance: 'm' }, sections });
const cli = fileURLToPath(new URL('cli/wodin.mjs', root));
const exHtml = (html, id) => {
  const a = html.indexOf(`data-ex="${id}"`);
  assert.ok(a >= 0, `exercise ${id} drawn`);
  const b = html.indexOf('data-ex="', a + 1);
  return html.slice(a, b < 0 ? undefined : b);
};
const fieldOf = (html, id) => {
  const i = html.indexOf(`id="${id}"`);
  assert.ok(i >= 0, `input ${id} drawn`);
  const a = html.lastIndexOf('<label class="field', i);
  return html.slice(a, html.indexOf('</label>', i) + 8);
};
const unitHtml = (unit, q) => `<span class="unit">${unit}${q ? `<span class="uq">${q}</span>` : ''}</span>`;
const hasUnit = (html, id, unit, q) => assert.ok(fieldOf(html, id).includes(unitHtml(unit, q)), `${id}: ${unit}${q ? ' over ' + q : ''}\n${fieldOf(html, id)}`);

/* ── the v4 fixture ─────────────────────────────────────────── */

test('v4 fixture: validates (one known warning) and carries no sink or credential', () => {
  const r = spawnSync(process.execPath, [cli, 'validate', fileURLToPath(new URL(FIXTURE, root))], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  // The live plan carries rpe "hide" on its unscored cool-down; validate warns
  // about that and nothing else (the plan is kept exactly as Odin's coach wrote it).
  const warns = (r.stdout + r.stderr).split('\n').filter(l => l.includes('⚠'));
  assert.equal(warns.length, 1, warns.join('\n'));
  assert.match(warns[0], /sections\[3\]: rpe \/ benchmark on a section that is not a scored or rounds block/);
  assert.equal(v4.sink, undefined, 'the submission sink stays removed');
  assert.doesNotMatch(read(FIXTURE), /sink|bearer|authorization|token/i);
  for (const s of v4.sections) assert.deepEqual(validateFormat(s).problems, [], s.name);
});

test('v4 ex8 split squat: load 10 with lb over /hand, reps 8 with reps over /side, no total', async () => {
  const html = exHtml((await openPage(v4)).html(), 'ex8').split('<div class="pills">')[0];
  for (const s of ['s1', 's2', 's3']) {
    assert.match(fieldOf(html, `ex8.${s}-load`), /^<label class="field "[\s\S]*value="10"/);
    hasUnit(html, `ex8.${s}-load`, 'lb', '/hand');
    assert.match(fieldOf(html, `ex8.${s}-reps`), /value="8"/);
    hasUnit(html, `ex8.${s}-reps`, 'reps', '/side');
  }
  assert.equal(count(html, 'class="set k-weight_reps u-fit'), 3);
  assert.doesNotMatch(html, /set-sides|16|\(8\/side\)/, 'no total, no doubled value');
});

test('v4 ex10 landmine: sides only — plain lb, reps over /side; ex9 carry: lb over /hand, plain ft', async () => {
  const html = (await openPage(v4)).html();
  const lm = exHtml(html, 'ex10').split('<div class="pills">')[0];
  hasUnit(lm, 'ex10.s1-load', 'lb', '');
  hasUnit(lm, 'ex10.s1-reps', 'reps', '/side');
  assert.doesNotMatch(lm, /\b20\b/, 'no 20 (10/side)');
  const fc = exHtml(html, 'ex9');
  hasUnit(fc, 'ex9.s1-load', 'lb', '/hand');
  hasUnit(fc, 'ex9.s1-distance', 'ft', '');
  assert.equal(count(fc, 'class="set k-carry no-reps u-fit"'), 3);
  // The squat has neither field: its rows draw exactly as a plain plan's.
  const sq = exHtml(html, 'ex7');
  assert.equal(count(sq, 'u-fit'), 0);
  assert.equal(count(sq, 'class="uq"'), 0);
});

test('v4: the result stays per side and keeps loadPer and sides; the digest says so', async () => {
  const page = await openPage(v4);
  const r = await page.result();
  for (const s of ['s1', 's2', 's3']) {
    const e = r.log[`ex8.${s}`];
    assert.equal(e.load, 10); assert.equal(e.loadPer, 'hand'); assert.equal(e.reps, 8); assert.equal(e.sides, 2);
    assert.equal(e.asPlanned, true);
    assert.equal(r.log[`ex10.${s}`].reps, 10); assert.equal(r.log[`ex10.${s}`].sides, 2);
    assert.equal(r.log[`ex9.${s}`].loadPer, 'hand'); assert.equal(r.log[`ex9.${s}`].sides, undefined);
  }
  assert.match(page.digest(), /Dumbbell front-foot-elevated split squat\s+10 lb\/hand×8\/side, 10 lb\/hand×8\/side, 10 lb\/hand×8\/side/);
  assert.match(page.digest(), /Landmine rotation\s+25×10\/side/);
});

test('v4 warm-up checklist and metcon list: doses per side, never a total', async () => {
  const html = (await openPage(v4)).html();
  assert.match(html, /Knee-to-wall ankle rock[\s\S]*?1 × 10<span class="qual">\/side<\/span>/);
  assert.doesNotMatch(html, /20 \(10\/side\)|× 20\b/);
  assert.match(html, /Slam ball 20 lb × 6/);
  assert.match(html, /Ring row × 8/);
});

/* ── the rule, kind by kind ─────────────────────────────────── */

test('fieldQualifiers / rowFits: load qualifier only where there is a load box; /side on amounts', () => {
  assert.deepEqual(fieldQualifiers('weight_reps', { loadPer: 'hand' }, 2), { load: '/hand', amount: '/side' });
  assert.deepEqual(fieldQualifiers('carry', { loadPer: 'bell' }, null), { load: '/bell', amount: '' });
  assert.deepEqual(fieldQualifiers('reps', { loadPer: 'hand' }, 2), { load: '', amount: '/side' });
  assert.deepEqual(fieldQualifiers('time', {}, 3), { load: '', amount: '/side' }, 'sides 3 reads /side too');
  assert.equal(sidesQualifier(1), '');
  assert.equal(loadQualifier({ loadPer: 'leg' }), '/leg');
  assert.equal(rowFits('cardio', [{}], 2), true);
  assert.equal(rowFits('cardio', [{ loadPer: 'hand' }], null), false);
  assert.equal(rowFits('weight_reps', [{}], 1), false);
});

// [kind, set, boxes that carry "/side" with sides 2, boxes that never do]
const KINDS = [
  ['weight_reps', { reps: 12, load: 135 }, ['reps'], ['load']],
  ['reps', { reps: 15 }, ['reps'], []],
  ['time', { duration: '0:45' }, ['duration'], []],
  ['carry', { load: 53, distance: 100, distanceUnit: 'ft' }, ['distance'], ['load']],
  ['carry', { load: 53, reps: 2, distance: 100, distanceUnit: 'ft' }, ['reps', 'distance'], ['load']],
  ['cardio', { distance: 500, duration: '2:00', pace: '2:00/500m' }, ['distance', 'duration'], ['pace']]
];

for (const [kind, set, sided, plain] of KINDS) {
  for (const sides of [2, 3]) {
    test(`${kind} ${JSON.stringify(set)} sides ${sides}: "/side" under ${sided.join(' + ')}, prescription kept per side`, async () => {
      const sec = { id: 'a', name: 'A', exercises: [{ id: 'x', movement: 'Lift', kind, sides, sets: [clone(set), clone(set)] }] };
      const page = await openPage(wodOf(sec));
      const html = page.html();
      assert.equal(count(html, ` u-fit`), 2);
      for (const p of sided) {
        assert.match(fieldOf(html, `x.s1-${p}`), /<span class="uq">\/side<\/span><\/span>/, p);
        assert.match(fieldOf(html, `x.s1-${p}`), new RegExp(`value="${set[p]}"`), `${p} holds the per-side value`);
      }
      for (const p of plain) assert.doesNotMatch(fieldOf(html, `x.s1-${p}`), /class="uq"/, p);
      assert.doesNotMatch(html, /set-sides/);
      // A three-field carry and cardio draw their last box on a second line.
      const wraps = (kind === 'carry' && 'reps' in set) || kind === 'cardio';
      assert.equal(count(html, 'class="field row2"'), wraps ? 2 : 0);
      const r = await page.result();
      assert.equal(r.log['x.s1'].sides, sides);
      for (const p of sided) if (typeof set[p] === 'number') assert.equal(r.log['x.s1'][p], set[p]);
    });
  }
  test(`${kind} ${JSON.stringify(set)} with no sides and no loadPer: not u-fit, no qualifier, no row2`, async () => {
    const sec = { id: 'a', name: 'A', exercises: [{ id: 'x', movement: 'Lift', kind, sets: [clone(set)] }] };
    const html = (await openPage(wodOf(sec))).html();
    for (const needle of ['u-fit', 'class="uq"', 'row2']) assert.equal(count(html, needle), 0, needle);
  });
}

test('a blank, athlete-filled value in a qualified box still shows unit and qualifier', async () => {
  const sec = { id: 'a', name: 'A', exercises: [{ id: 'x', movement: 'Split squat', kind: 'weight_reps', sides: 2,
    sets: [{ reps: null, load: null, loadPer: 'hand' }] }] };
  const html = (await openPage(wodOf(sec))).html();
  hasUnit(html, 'x.s1-load', 'lb', '/hand');
  hasUnit(html, 'x.s1-reps', 'reps', '/side');
});

test('round movements follow the same rule: /hand under the load, /side under reps, distance, duration', async () => {
  const sec = { id: 'c', name: 'C', format: { type: 'circuit', rounds: 2 }, rounds: [{ movements: [
    { movement: 'Dumbbell lunge', kind: 'weight_reps', load: 25, loadPer: 'hand', reps: 8, sides: 2 },
    { movement: 'Side plank', kind: 'time', duration: '0:30', sides: 2 },
    { movement: 'Suitcase carry', kind: 'carry', load: 53, reps: 2, distance: 50, distanceUnit: 'ft', sides: 2 },
    { movement: 'Single-arm row', kind: 'cardio', distance: 250, duration: '1:00', sides: 2 },
    { movement: 'Lateral lunge', kind: 'reps', reps: 6, sides: 3 },
    { movement: 'Push-up', kind: 'reps', reps: 10 }
  ] }] };
  const page = await openPage(wodOf(sec));
  const html = page.html();
  hasUnit(html, 'rm-c-0-0-load', 'lb', '/hand');
  hasUnit(html, 'rm-c-0-0-reps', 'reps', '/side');
  hasUnit(html, 'rm-c-0-1-duration', 'mm:ss', '/side');
  hasUnit(html, 'rm-c-0-2-load', 'lb', '');
  hasUnit(html, 'rm-c-0-2-reps', 'reps', '/side');
  hasUnit(html, 'rm-c-0-2-distance', 'ft', '/side');
  assert.match(fieldOf(html, 'rm-c-0-2-distance'), /^<label class="field row2"/);
  hasUnit(html, 'rm-c-0-3-distance', 'm', '/side');
  hasUnit(html, 'rm-c-0-3-duration', 'mm:ss', '/side');
  assert.doesNotMatch(fieldOf(html, 'rm-c-0-3-pace'), /class="uq"/, 'pace never');
  assert.match(fieldOf(html, 'rm-c-0-3-duration'), /^<label class="field row2"/);
  hasUnit(html, 'rm-c-0-4-reps', 'reps', '/side');
  hasUnit(html, 'rm-c-0-5-reps', 'reps', '');
  for (const k of ['weight_reps', 'time', 'carry', 'cardio']) assert.equal(count(html, `class="mv-fields k-${k} u-fit"`), 1, k);
  assert.equal(count(html, 'class="mv-fields k-reps u-fit"'), 1, 'the sided reps line only');
  assert.equal(count(html, 'class="mv-fields k-reps"'), 1, 'push-up stays plain');
  // The dose beside the name still reads per side, the qualifier highlighted.
  assert.match(html, /<span class="mv-rx mv-dose">0:30<span class="qual">\/side<\/span><\/span>/);
  // The result is unchanged: per-side values, with sides and loadPer copied.
  const r = await page.result();
  const mv = r.sections.c.rounds[0].movements;
  assert.deepEqual([mv[0].load, mv[0].loadPer, mv[0].reps, mv[0].sides], [25, 'hand', 8, 2]);
  assert.deepEqual([mv[2].reps, mv[2].distance, mv[2].sides], [2, 50, 2]);
  assert.deepEqual([mv[4].reps, mv[4].sides], [6, 3]);
  assert.equal(mv[5].sides, undefined);
});

test('baseline examples: the only qualifier is the agreed /side on lower-b-warmup-inputs', async () => {
  for (const f of BASELINE_EXAMPLES) {
    const html = (await openPage(JSON.parse(read('examples/' + f)))).html();
    const want = f === 'lower-b-warmup-inputs.json' ? 1 : 0;
    assert.equal(count(html, 'class="uq"'), want, f);
    assert.equal(count(html, 'u-fit'), want, f);
    assert.equal(count(html, 'row2'), 0, f);
    if (want) hasUnit(html, 'rm-warmup-0-2-reps', 'reps', '/side');
  }
});

/* ── list / line / amrap text: per side, never totals ───────── */

test('list, line and dose text name the per-side value with /side, never a total', () => {
  const lunge = { movement: 'Lunge', kind: 'reps', reps: 8, sides: 2 };
  assert.equal(listItemText(lunge), 'Lunge × 8/side');
  assert.equal(listItemText({ ...lunge, sides: 3 }), 'Lunge × 8/side', 'any sides above 1');
  assert.equal(listItemText({ ...lunge, sides: 1 }), 'Lunge × 8');
  assert.equal(roundLineText({ movements: [lunge] }), 'Lunge 8/side');
  assert.equal(doseText(lunge), '8/side');
  assert.equal(listItemText({ movement: 'Suitcase carry', kind: 'carry', load: 53, loadPer: 'hand', distance: 50, distanceUnit: 'ft', sides: 2 }),
    'Suitcase carry 53 lb/hand × 50 ft/side');
  assert.equal(listItemText({ movement: 'Side plank', kind: 'time', duration: '0:30', sides: 2 }), 'Side plank 0:30/side');
});

test('roundDisplay list and its amrap template draw the per-side bullets', async () => {
  const movements = [{ movement: 'Lunge', kind: 'reps', reps: 8, sides: 2 }, { movement: 'Push-up', kind: 'reps', reps: 10 }];
  const list = { id: 'l', name: 'L', roundDisplay: 'list', format: { type: 'circuit', rounds: 2 }, rounds: [{ movements }] };
  const amrap = { id: 'm', name: 'M', roundDisplay: 'list', format: { type: 'amrap', capSec: 600, score: 'rounds_reps' }, rounds: [{ movements }] };
  for (const sec of [list, amrap]) {
    assert.deepEqual(validateFormat(sec).problems, []);
    const html = (await openPage(wodOf(sec))).html();
    assert.ok(count(html, 'Lunge × 8<span class="qual">/side</span>') >= 1, sec.name);
    assert.doesNotMatch(html, /× 16|16 \(8\/side\)/, sec.name);
  }
});

/* ── geometry ───────────────────────────────────────────────── */

/* app.css is parsed for the rules that decide each box's width. A box in a
 * u-fit row is a flex row: input padding-left + the number + input
 * padding-right, then the unit block (the wider of unit and qualifier) +
 * its padding-right. Glyph widths are Barlow's, rounded up: tabular digits
 * 0.6em and ":" 0.3em at the input's 16px; unit and qualifier text 0.55em
 * per character at their own sizes. The qualifier is semibold (600); measured
 * from public/fonts/barlow-600.woff2 its widest, "/arm", is 0.543em per
 * character ("/hand" 0.523), so 0.55em still bounds it. */
const css = read('src/app.css');
const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
const RULES = new Map();
for (const [, sel, body] of bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  for (const s of sel.split(',')) {
    const k = s.trim().replace(/\s+/g, ' ');
    RULES.set(k, (RULES.get(k) || '') + ';' + body);
  }
}
const decl = (sel, prop) => {
  const body = RULES.get(sel);
  assert.ok(body !== undefined, `app.css has a rule for ${sel}`);
  const ms = [...body.matchAll(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`, 'g'))];
  return ms.length ? ms[ms.length - 1][1].trim() : null;
};
const px = v => Number(String(v).replace('px', ''));
const box4 = v => { const p = v.split(/\s+/).map(px); return [p[0], p[1] ?? p[0], p[2] ?? p[0], p[3] ?? p[1] ?? p[0]]; };
const columns = tpl => tpl.split(/\s+(?![^(]*\))/).map(t => {
  const m = t.match(/^minmax\(0,\s*([\d.]+)fr\)$/) || t.match(/^([\d.]+)fr$/);
  return m ? { fr: Number(m[1]) } : { px: px(t) };
});
const colWidths = (tpl, width, gap) => {
  const cols = columns(tpl);
  const fixed = cols.reduce((a, c) => a + (c.px || 0), 0) + gap * (cols.length - 1);
  const fr = cols.reduce((a, c) => a + (c.fr || 0), 0);
  return cols.map(c => c.px ?? (width - fixed) * c.fr / fr);
};
const span = (ws, gap, a, b) => ws.slice(a, b + 1).reduce((x, y) => x + y, 0) + gap * (b - a);

const FIT = {
  input: box4(decl('.set.u-fit .field input', 'padding')),
  unitPadR: px(decl('.set.u-fit .field .unit', 'padding-right')),
  unitFont: px(decl('.field .unit', 'font-size')),
  cardioUnitFont: px(decl('.set.k-cardio .unit', 'font-size')),
  qFont: px(decl('.set.u-fit .field .uq', 'font-size')),
  lineH: px(decl('.set.u-fit .field .unit', 'line-height')),
  qLineH: px(decl('.set.u-fit .field .uq', 'line-height')),
  tap: 44
};
const numW = s => [...s].reduce((a, c) => a + (c === ':' ? 0.3 : 0.6) * 16, 0);
const need = (value, unit, q, unitFont = FIT.unitFont) =>
  FIT.input[3] + numW(value) + FIT.input[1] +
  Math.max(unit.length * 0.55 * unitFont, (q || '').length * 0.55 * FIT.qFont) + FIT.unitPadR;

const wrapPad = px(decl('.wrap', 'padding-inline'));
// u-fit rows set their own column gap (the row gap to a row2 box stays .set's).
const setGap = px(decl('.set.u-fit', 'column-gap'));
const mvGap = px(decl('.mv-fields.u-fit', 'column-gap'));
const rail = 4 + 15 + 2;    // round rail: margin-left + padding-left + the 2px rule
const badge = 40 + 8;       // the ×N badge and its gap, when sets > 1
// Every set-row grid variant: plain, + the added-set × column (after the athlete
// adds a set, every row of the exercise reserves it), + the tick, + both.
const VARIANTS = ['', '.sets.has-added ', '.sets.has-check ', '.sets.has-check.has-added '];

// Cells are [column index, value, unit, qualifier, unit font?]; row2 is
// [first column, last column, value, unit, qualifier, font?]. Each case is
// checked with two- AND three-digit values (88 and 888) in every number box.
const D = n => n === 2 ? '88' : '888';
const setCases = n => [
  ['.set.k-weight_reps.u-fit', [[1, D(n), 'lb', '/hand'], [3, D(n), 'reps', '/side']]],
  ['.set.k-carry.no-reps', [[1, D(n), 'lb', '/hand'], [3, D(n), 'ft', '/side']]],
  ['.set.k-carry.u-fit:not(.no-reps)', [[1, D(n), 'lb', '/hand'], [3, D(n), 'reps', '/side']], [1, 3, D(n), 'ft', '/side']],
  ['.set.k-cardio.u-fit', [[1, '1:45', '/500m', '', FIT.cardioUnitFont], [2, D(n), 'm', '/side', FIT.cardioUnitFont]],
    [1, 2, '10:00', 'mm:ss', '/side', FIT.cardioUnitFont]],
  ['.set.k-reps', [[1, D(n), 'reps', '/side']]],
  ['.set.k-time', [[1, '10:00', 'mm:ss', '/side']]]
];
const mvCases = n => [
  ['.mv-fields.k-weight_reps.u-fit', [[0, D(n), 'lb', '/hand'], [2, D(n), 'reps', '/side']]],
  ['.mv-fields.k-carry.no-reps', [[0, D(n), 'lb', '/hand'], [2, D(n), 'ft', '/side']]],
  ['.mv-fields.k-carry.u-fit:not(.no-reps)', [[0, D(n), 'lb', '/hand'], [2, D(n), 'reps', '/side']], [0, 2, D(n), 'ft', '/side']],
  ['.mv-fields.k-cardio.u-fit', [[0, '1:45', '/500m', '', FIT.cardioUnitFont], [1, D(n), 'm', '/side', FIT.cardioUnitFont]],
    [0, 1, '10:00', 'mm:ss', '/side', FIT.cardioUnitFont]],
  ['.mv-fields.k-reps', [[0, D(n), 'reps', '/side']]],
  ['.mv-fields.k-time', [[0, '10:00', 'mm:ss', '/side']]]
];

test('geometry: at 320, 360 and 390 px, 88 and 888 fit every box with unit and qualifier, added sets included', () => {
  const checks = [];
  for (const vw of [320, 360, 390]) {
    const inner = vw - 2 * wrapPad;
    for (const n of [2, 3]) {
      for (const [grid, cells, row2] of setCases(n)) {
        for (const v of VARIANTS) {
          const sel = v + grid;
          const ws = colWidths(decl(sel, 'grid-template-columns'), inner, setGap);
          assert.equal(ws[0], 40, `${sel}: the Set n column`);
          for (const [i, val, unit, q, font] of cells) checks.push([`${vw}px ${sel} col ${i} ${val} ${unit}${q}`, ws[i], need(val, unit, q, font)]);
          if (row2) {
            const [a, b, val, unit, q, font] = row2;
            checks.push([`${vw}px ${sel} row2 ${val} ${unit}${q}`, span(ws, setGap, a, b), need(val, unit, q, font)]);
          }
        }
      }
      // A round movement with sets > 1 also gives up the ×N badge's width.
      for (const [sel, cells, row2] of mvCases(n)) {
        const ws = colWidths(decl(sel, 'grid-template-columns'), inner - rail - badge, mvGap);
        for (const [i, val, unit, q, font] of cells) checks.push([`${vw}px ${sel} col ${i} ${val} ${unit}${q}`, ws[i], need(val, unit, q, font)]);
        if (row2) {
          const [a, b, val, unit, q, font] = row2;
          checks.push([`${vw}px ${sel} row2 ${val} ${unit}${q}`, span(ws, mvGap, a, b), need(val, unit, q, font)]);
        }
      }
    }
  }
  const short = checks.filter(([, w, n]) => w < n).map(([l, w, n]) => `${l}: ${w.toFixed(1)}px < ${n.toFixed(1)}px`);
  assert.deepEqual(short, []);
});

test('geometry: the reported case — 888 lb/hand × 888 reps/side at 320 px with tick and added set', () => {
  const ws = colWidths(decl('.sets.has-check.has-added .set.k-weight_reps.u-fit', 'grid-template-columns'), 320 - 2 * wrapPad, setGap);
  const load = need('888', 'lb', '/hand'), reps = need('888', 'reps', '/side');
  assert.ok(ws[1] >= load, `load box ${ws[1].toFixed(1)}px, needs ${load.toFixed(1)}px`);
  assert.ok(ws[3] >= reps, `reps box ${ws[3].toFixed(1)}px, needs ${reps.toFixed(1)}px`);
  // The old grid (1.1fr / 1fr, 8px gaps, 2px input padding) left the reps box
  // short of "888" + "reps", so the unit was overlapped ("eps").
  const old = colWidths('40px 1.1fr 10px 1fr 28px 30px', 288, 8)[3];
  assert.ok(old < FIT.input[3] + numW('888') + 2 + 4 * 0.55 * FIT.unitFont + FIT.unitPadR, `old reps box ${old.toFixed(1)}px`);
  // The number always keeps a visible gap before its unit.
  assert.ok(FIT.input[1] >= 4, `input padding-right ${FIT.input[1]}px`);
});

test('geometry: unit over qualifier is balanced on the middle and clear of both borders', () => {
  assert.equal(FIT.lineH, FIT.qLineH, 'equal lines, so the pair splits exactly at the middle');
  const top = (FIT.tap - FIT.lineH - FIT.qLineH) / 2;
  assert.ok(top >= 8, `${top}px from each border`);
  assert.ok(FIT.qFont < FIT.unitFont, 'the qualifier is smaller than the unit');
  assert.ok(FIT.qFont <= FIT.qLineH && FIT.unitFont <= FIT.lineH + 1, 'each glyph fits its own line');
});

test('css: a u-fit box lays its unit out in flow, at the right, centred; the box keeps its height', () => {
  for (const pre of ['.set.u-fit', '.mv-fields.u-fit']) {
    assert.equal(decl(`${pre} .field`, 'display'), 'flex');
    assert.equal(decl(`${pre} .field`, 'min-height'), 'var(--tap)');
    assert.equal(decl(`${pre} .field .unit`, 'position'), 'static');
    assert.equal(decl(`${pre} .field .unit`, 'translate'), 'none');
    assert.equal(decl(`${pre} .field .unit`, 'flex-direction'), 'column');
    assert.equal(decl(`${pre} .field .unit`, 'justify-content'), 'center');
    assert.equal(decl(`${pre} .field .unit`, 'align-items'), 'flex-end');
    assert.doesNotMatch(decl(`${pre} .field input`, 'padding'), /--uw|ch\b/, 'no padding sized by the unit');
    assert.equal(decl(`${pre} .field input`, 'text-align'), null, 'the number stays left-aligned');
    // The qualifier is the accent, the unit beside it stays ghosted.
    assert.equal(decl(`${pre} .field .uq`, 'color'), 'var(--accent)');
    assert.equal(decl(`${pre} .field .uq`, 'font-weight'), '600');
  }
  // The cardio padding rules share the specificity; the u-fit rule must come later.
  const fitAt = css.indexOf('.set.u-fit .field input');
  for (const sel of ['.set.k-cardio .field input', '.mv-fields.k-cardio .field input']) {
    assert.ok(css.indexOf(sel) < fitAt, `${sel} is declared before the u-fit rule`);
  }
  assert.doesNotMatch(css, /u-stack|u-tight|\.set-sides/, 'the old corner unit and total line are gone');
});
