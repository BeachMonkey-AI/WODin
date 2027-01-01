// Follow-ups to the schema-cues change, pinned against Odin's real plan
// (test/fixtures/lower-a-v3.json, copied verbatim, its submission sink removed
// on purpose before it reached this repo):
//   1  a long load unit ("lb/hand") clipped the prescribed load to nothing —
//      now drawn as "lb" with a "/hand" qualifier under it (u-fit rows;
//      the full qualifier rule is pinned in test/field-qualifiers.test.mjs)
//   2  a carry drew a reps box nobody asked for
//   3  the cues-once list wore the template's rail and indent
//   4  roundDisplay "line": one ticked row per round, logging the Rx
// The mock page cannot see CSS, so the clipping is also checked as geometry:
// the grid and padding rules in src/app.css are read and the load column's
// usable width is worked out at 320 and 390 px.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateFormat, isLineDisplay, cuesOnce, roundLineText, expandRounds, carryAsksReps,
  exerciseCarryAsksReps, carryHidesReps, loadQualifier, rowFits, buildSectionResult, seedSectionState,
  checkRound, prescriptionText
} from '../src/format.js';
import { openPage } from './helpers/page.mjs';
import { BASELINE_EXAMPLES } from './helpers/snapshot.mjs';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const fixture = JSON.parse(read('test/fixtures/lower-a-v3.json'));
const features = JSON.parse(read('examples/schema-features.json'));
const clone = x => JSON.parse(JSON.stringify(x));
const count = (s, needle) => s.split(needle).length - 1;
const wodOf = (...sections) => ({ workoutId: 'fu-test', units: { load: 'lb', distance: 'm' }, sections });
const clean = r => { const { submittedAt, ...rest } = r; return rest; };
const problems = s => validateFormat(s).problems;
const warnings = s => validateFormat(s).warnings;
const cli = fileURLToPath(new URL('cli/wodin.mjs', root));
const runCli = f => spawnSync(process.execPath, [cli, 'validate', f], { encoding: 'utf8' });
// One exercise's markup, from its data-ex to the next one (or the section end).
const exHtml = (html, id) => {
  const a = html.indexOf(`data-ex="${id}"`);
  assert.ok(a >= 0, `exercise ${id} drawn`);
  const b = html.indexOf('data-ex="', a + 1);
  return html.slice(a, b < 0 ? undefined : b);
};
// The <label class="field …"> wrapping one input id, whole.
const fieldOf = (html, id) => {
  const i = html.indexOf(`id="${id}"`);
  assert.ok(i >= 0, `input ${id} drawn`);
  const a = html.lastIndexOf('<label class="field', i);
  return html.slice(a, html.indexOf('</label>', i) + 8);
};
const sectionOf = (plan, id) => clone(plan.sections.find(s => s.id === id));

/* ── the fixture ────────────────────────────────────────────── */

test('fixture: Odin\'s plan validates and carries no sink or credential', () => {
  const r = runCli(fileURLToPath(new URL('test/fixtures/lower-a-v3.json', root)));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fixture.sink, undefined, 'the submission sink stays removed');
  assert.doesNotMatch(read('test/fixtures/lower-a-v3.json'), /sink|bearer|authorization|token/i);
  for (const s of fixture.sections) assert.deepEqual(problems(s), [], s.name);
});

test('fixture ex9 (carry, 70 lb/hand × 100 ft): the 70 is drawn, in a box that can show it, with no reps box', async () => {
  const page = await openPage(fixture);
  const html = exHtml(page.html(), 'ex9');
  for (const s of ['s1', 's2', 's3']) {
    const load = fieldOf(html, `ex9.${s}-load`);
    assert.match(load, /value="70"/);
    assert.match(load, /<span class="unit">lb<span class="uq">\/hand<\/span><\/span>/, 'lb, with /hand under it');
    assert.match(fieldOf(html, `ex9.${s}-distance`), /value="100"[\s\S]*<span class="unit">ft<\/span>/);
    assert.equal(count(html, `id="ex9.${s}-reps"`), 0, 'no reps box on a carry that asks none');
  }
  assert.equal(count(html, 'class="set k-carry no-reps u-fit"'), 3);
});

test('fixture ex9: the result logs load, unit and distance — and no reps key', async () => {
  const page = await openPage(fixture);
  const r = await page.result();
  for (const s of ['s1', 's2', 's3']) {
    assert.deepEqual(r.log[`ex9.${s}`], { load: 70, loadPer: 'hand', distance: 100, asPlanned: true, done: false });
  }
  assert.match(page.digest(), /Dumbbell farmer carry 70 lb\/hand 100ft, 70 lb\/hand 100ft, 70 lb\/hand 100ft/);
});

test('fixture: the other load-unit and sides rows show their prescription too', async () => {
  const html = (await openPage(fixture)).html();
  const split = exHtml(html, 'ex8');
  assert.match(fieldOf(split, 'ex8.s1-load'), /value="10"[\s\S]*>lb<span class="uq">\/hand</);
  assert.match(fieldOf(split, 'ex8.s1-reps'), /value="8"[\s\S]*>reps<span class="uq">\/side</);
  assert.equal(count(split, 'set-sides'), 0, 'no total line');
  // A plain lb set is untouched: same class string as before the fix.
  assert.match(fieldOf(exHtml(html, 'ex7'), 'ex7.s5-load'), /^<label class="field bw"|^<label class="field "/);
  assert.match(fieldOf(exHtml(html, 'ex7'), 'ex7.s5-load'), /value="170"/);
  assert.match(fieldOf(exHtml(html, 'ex10'), 'ex10.s1-load'), /^<label class="field " style="--uw:2ch">/);
});

test('fixture: ticking ex9 and reloading keeps every prescribed value (persistence)', async () => {
  const storage = new Map();
  const page = await openPage(fixture, { storage });
  page.tick({ setDone: 'ex9.s1' }, true);
  const again = await openPage(fixture, { storage });
  const html = exHtml(again.html(), 'ex9');
  assert.match(fieldOf(html, 'ex9.s1-load'), /value="70"/);
  assert.match(fieldOf(html, 'ex9.s3-load'), /value="70"/);
  const r = await again.result();
  assert.deepEqual(r.log['ex9.s1'], { load: 70, loadPer: 'hand', distance: 100, asPlanned: true, done: true });
});

test('fixture metcon as roundDisplay "line": ten rows, one tick each, Rx logged', async () => {
  const plan = clone(fixture);
  plan.sections.find(s => s.id === 'metcon').roundDisplay = 'line';
  assert.deepEqual(validateFormat(plan.sections.find(s => s.id === 'metcon')), { problems: [], warnings: [] });
  const page = await openPage(plan);
  const html = page.html();
  assert.equal(count(html, 'class="round line '), 10);
  assert.match(html, /<span class="round-n">Round 3<\/span> · Slam ball slam 20 lb × 6 · Ring row 8<\/span>/);
  assert.equal(count(html, 'id="rm-metcon-'), 0, 'no per-movement boxes');
  assert.equal(count(html, 'data-mv-check="metcon:'), 0, 'no per-movement ticks');
  assert.equal(count(html, 'Reach tall, slam hard'), 1, 'cues drawn once, above');
  page.tick({ roundCheck: 'metcon:2' }, true);
  const r = await page.result();
  assert.deepEqual(r.sections.metcon.rounds[2], { done: true, movements: [
    { movement: 'Slam ball slam', done: true, load: 20, reps: 6 },
    { movement: 'Ring row', done: true, reps: 8 }
  ] });
  assert.equal(r.sections.metcon.rounds[1].done, false);
  assert.equal(r.sections.metcon.rpe, 7, 'the section rpe policy is untouched');
});

/* ── 1. long load units are never clipped ───────────────────── */

const LOAD_CASES = [
  // [set fields, unit drawn, qualifier under it ('' for none)]
  [{}, 'lb', ''],
  [{ loadUnit: 'kg' }, 'kg', ''],
  [{ loadUnit: 'lb' }, 'lb', ''],
  [{ loadPer: 'hand' }, 'lb', '/hand'],
  [{ loadUnit: 'kg', loadPer: 'bell' }, 'kg', '/bell'],
  [{ loadUnit: 'kg', loadPer: 'hand' }, 'kg', '/hand'],
  [{ loadPer: 'side' }, 'lb', '/side'],
  [{ loadPer: 'arm' }, 'lb', '/arm'],
  [{ loadUnit: 'kg', loadPer: 'leg' }, 'kg', '/leg']
];
const unitHtml = (unit, q) => `<span class="unit">${unit}${q ? `<span class="uq">${q}</span>` : ''}</span>`;

test('1 loadQualifier: "/" + loadPer for every allowed value, else nothing', () => {
  for (const x of [{}, { loadUnit: 'kg' }, { loadPer: 'foot' }, null, undefined]) assert.equal(loadQualifier(x), '', JSON.stringify(x));
  for (const p of ['hand', 'arm', 'leg', 'side', 'bell']) assert.equal(loadQualifier({ loadPer: p }), '/' + p);
  assert.equal(rowFits('weight_reps', [{}, { loadPer: 'hand' }], null), true, 'any set is enough');
  assert.equal(rowFits('weight_reps', [{ loadUnit: 'kg' }], null), false, 'loadUnit alone is no qualifier');
  assert.equal(rowFits('reps', [{ loadPer: 'hand' }], null), false, 'no load box, no load qualifier');
  assert.equal(rowFits('reps', [{}], 2), true);
});

for (const kind of ['weight_reps', 'carry']) {
  for (const [extra, unit, q] of LOAD_CASES) {
    const label = `${kind} ${JSON.stringify(extra)}`;
    const set = { reps: kind === 'carry' ? undefined : 8, load: 70, ...(kind === 'carry' ? { distance: 40 } : {}), ...extra };
    if (set.reps === undefined) delete set.reps;

    test(`1 exercise set, ${label}: value 70 drawn with unit ${unit}${q ? ' over ' + q : ''}`, async () => {
      const sec = { id: 'a', name: 'A', exercises: [{ id: 'x', movement: 'Dumbbell lift', kind, sides: 2, sets: [set, clone(set)] }] };
      const storage = new Map();
      const page = await openPage(wodOf(sec), { storage });
      for (const s of ['s1', 's2']) {
        const f = fieldOf(page.html(), `x.${s}-load`);
        assert.match(f, /value="70"/);
        assert.ok(f.includes(unitHtml(unit, q)), f);
      }
      // sides: every row is u-fit and its amount box says "/side"; no total line.
      assert.equal(count(page.html(), ' u-fit'), 2);
      assert.equal(count(page.html(), '<span class="uq">/side</span>'), q === '/side' ? 4 : 2);
      assert.equal(count(page.html(), 'set-sides'), 0);
      // Reload: the stored value comes back in the same box.
      const again = await openPage(wodOf(sec), { storage });
      assert.match(fieldOf(again.html(), 'x.s1-load'), /value="70"/);
      const r = await again.result();
      assert.equal(r.log['x.s1'].load, 70);
      if (extra.loadUnit) assert.equal(r.log['x.s1'].loadUnit, extra.loadUnit);
      if (extra.loadPer) assert.equal(r.log['x.s1'].loadPer, extra.loadPer);
    });

    test(`1 round movement, ${label}: value 70 drawn with its qualifier as above, open and collapsed`, async () => {
      const m = { id: 'mv', movement: 'Dumbbell lift', kind, load: 70, ...extra, ...(kind === 'carry' ? { distance: 40 } : { reps: 8 }) };
      const sec = { id: 'c', name: 'C', format: { type: 'circuit', rounds: 3 }, rounds: [{ movements: [m] }] };
      const page = await openPage(wodOf(sec));
      const f = fieldOf(page.html(), 'rm-c-0-0-load');
      assert.match(f, /value="70"/);
      assert.ok(f.includes(unitHtml(unit, q)), f);
      assert.equal(/class="mv-fields[^"]* u-fit"/.test(page.html()), !!q, 'u-fit only with a qualifier');
      // Rounds 2 and 3 are collapsed: their one-line summary still names the
      // load in text form, qualifier included ("70 lb/hand") and highlighted.
      const sum = [...page.html().matchAll(/<p class="round-sum">([\s\S]*?)<\/p>/g)].map(x => x[1]);
      assert.equal(sum.length, 2);
      const qHtml = q ? `<span class="qual">${q}</span>` : '';
      for (const s of sum) assert.ok(s.startsWith(`Dumbbell lift 70${extra.loadUnit || extra.loadPer ? ` ${unit}${qHtml}` : ''}`), s);
      // Opening round 2 draws its box with the prescription in it.
      page.click({ hooks: { '[data-round-toggle]': { roundToggle: 'c:2' } } });
      assert.match(fieldOf(page.html(), 'rm-c-1-0-load'), /value="70"/);
    });
  }
}

test('1 a bodyweight load keeps its BW look, with no unit or qualifier', async () => {
  const sec = { id: 'a', name: 'A', exercises: [{ id: 'x', movement: 'Band pull-apart', kind: 'weight_reps',
    sets: [{ reps: 15, loadType: 'bodyweight', loadPer: 'hand' }] }] };
  const f = fieldOf((await openPage(wodOf(sec))).html(), 'x.s1-load');
  assert.match(f, /^<label class="field bw"/);
  assert.match(f, /value="BW"/);
  assert.match(f, /<span class="unit"><\/span>/);
});

test('1 no baseline example draws a load qualifier (their markup is pinned by compat)', async () => {
  for (const f of BASELINE_EXAMPLES) {
    const html = (await openPage(JSON.parse(read('examples/' + f)))).html();
    assert.doesNotMatch(html, /class="uq">\/(hand|arm|leg|bell)</, f);
  }
});

/* The geometry of every qualified box (load, reps, distance, duration; set
 * rows and round movements; 320-390 px) is checked in
 * test/field-qualifiers.test.mjs. The helpers below read app.css for the
 * grid and template rules the later tests check. */

const css = read('src/app.css').replace(/\/\*[\s\S]*?\*\//g, '');
const RULES = new Map();
for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  for (const s of sel.split(',')) RULES.set(s.trim().replace(/\s+/g, ' '), (RULES.get(s.trim().replace(/\s+/g, ' ')) || '') + body);
}
const decl = (sel, prop) => {
  const body = RULES.get(sel);
  assert.ok(body !== undefined, `app.css has a rule for ${sel}`);
  const m = body.match(new RegExp(`(?:^|;|\\s)${prop}\\s*:\\s*([^;]+)`));
  return m ? m[1].trim() : null;
};
const px = v => Number(String(v).replace('px', ''));
const columns = tpl => tpl.split(/\s+(?![^(]*\))/).map(t => {
  const m = t.match(/^minmax\(0,\s*([\d.]+)fr\)$/) || t.match(/^([\d.]+)fr$/);
  return m ? { fr: Number(m[1]) } : { px: px(t) };
});

/* ── 2. carry reps only when asked ──────────────────────────── */

test('2 the rule: a reps key (null included) or athleteFills "reps" asks; nothing else does', () => {
  assert.equal(carryAsksReps({ load: 70, distance: 100 }), false);
  assert.equal(carryAsksReps({ reps: 1 }), true);
  assert.equal(carryAsksReps({ reps: null }), true);
  assert.equal(carryAsksReps(JSON.parse('{"reps": null}')), true);
  assert.equal(carryAsksReps({ athleteFills: 'reps' }), true);
  assert.equal(carryAsksReps({ athleteFills: 'distance' }), false);
  assert.equal(exerciseCarryAsksReps({ sets: [{ load: 1 }, { load: 1, reps: 2 }] }), true, 'any set asks');
  assert.equal(exerciseCarryAsksReps({ sets: [{ load: 1 }, { load: 1 }] }), false);
  assert.equal(carryHidesReps('carry', false), true);
  assert.equal(carryHidesReps('weight_reps', false), false, 'only a carry hides it');
  assert.equal(prescriptionText({ kind: 'carry', load: 70, loadPer: 'hand', distance: 100, distanceUnit: 'ft' }), '70 lb/hand 100 ft');
});

const carryEx = sets => ({ id: 'a', name: 'A', exercises: [{ id: 'fc', movement: 'Farmer carry', kind: 'carry', sets }] });

test('2 exercise carry: reps box only when a set asks, and every row follows', async () => {
  const cases = [
    [[{ load: 50, distance: 40 }], false],
    [[{ load: 50, distance: 40, reps: 1 }], true],
    [[{ load: 50, distance: 40, reps: null }], true],
    [[{ load: 50, distance: 40, athleteFills: 'reps' }], true],
    [[{ load: 50, distance: 40 }, { load: 50, distance: 40, reps: 2 }], true]
  ];
  for (const [sets, shown] of cases) {
    const html = exHtml((await openPage(wodOf(carryEx(sets)))).html(), 'fc');
    assert.equal(count(html, '-reps" value='), shown ? sets.length : 0, JSON.stringify(sets));
    assert.equal(count(html, 'k-carry no-reps'), shown ? 0 : sets.length);
  }
});

test('2 exercise carry: logging invents no reps and drops nothing asked', async () => {
  const hidden = await (await openPage(wodOf(carryEx([{ load: 50, distance: 40 }])))).result();
  assert.deepEqual(hidden.log['fc.s1'], { load: 50, distance: 40, asPlanned: true, done: false });
  const asked = await (await openPage(wodOf(carryEx([{ load: 50, distance: 40, reps: null, athleteFills: 'reps' }])))).result();
  assert.deepEqual(asked.log['fc.s1'], { load: 50, reps: null, distance: 40, asPlanned: true, done: false });
  const given = await (await openPage(wodOf(carryEx([{ load: 50, distance: 40, reps: 2 }])))).result();
  assert.equal(given.log['fc.s1'].reps, 2);
  // An added set copies the template and its decision.
  const page = await openPage(wodOf(carryEx([{ load: 50, distance: 40 }])));
  page.click({ hooks: { '[data-add]': { add: 'fc' } } });
  assert.equal(count(page.html(), 'id="fc.a1-reps"'), 0);
  assert.deepEqual((await page.result()).log['fc.a1'], { load: 50, distance: 40, added: true, asPlanned: false, done: false });
});

test('2 round-movement carry: hidden unless asked; a round\'s reps count as asking', async () => {
  const mk = (m, round = {}) => ({ id: 'c', name: 'C', format: { type: 'for_time', score: 'time' },
    rounds: [{ ...round, movements: [{ movement: 'Sandbag carry', kind: 'carry', load: 100, distance: 50, ...m }] }] });
  const hidden = await openPage(wodOf(mk({})));
  assert.match(hidden.html(), /<div class="mv-fields k-carry no-reps">/);
  assert.equal(count(hidden.html(), 'rm-c-0-0-reps'), 0);
  hidden.tick({ roundCheck: 'c:0' }, true);
  const r = await hidden.result();
  assert.deepEqual(r.sections.c.rounds[0].movements[0], { movement: 'Sandbag carry', done: true, load: 100, distance: 50 });
  assert.match(hidden.digest(), /Sandbag carry 100 50m/);

  const byRound = await openPage(wodOf(mk({}, { reps: 3 })));
  assert.match(fieldOf(byRound.html(), 'rm-c-0-0-reps'), /value="3"/);
  assert.equal(count(byRound.html(), 'no-reps'), 0);
  assert.equal((await byRound.result()).sections.c.rounds[0].movements[0].reps, 3);

  for (const asked of [{ reps: null }, { athleteFills: 'reps' }, { reps: 2 }]) {
    const p = await openPage(wodOf(mk(asked)));
    assert.equal(count(p.html(), 'rm-c-0-0-reps'), 1, JSON.stringify(asked));
    assert.ok('reps' in (await p.result()).sections.c.rounds[0].movements[0]);
  }
});

test('2 derived emom carry follows its first set', async () => {
  const emom = { id: 'e', name: 'E', format: { type: 'emom', rounds: 2, intervalSec: 60 },
    exercises: [{ id: 'yc', movement: 'Yoke carry', kind: 'carry', sets: [{ load: 300, distance: 20 }] }] };
  const page = await openPage(wodOf(emom));
  assert.equal(count(page.html(), 'rm-e-0-0-reps'), 0);
  assert.equal(count(page.html(), 'k-carry no-reps'), 1, 'round 1 open; round 2 collapsed');
});

test('2 every carry in the baseline examples still draws its reps box', async () => {
  for (const f of BASELINE_EXAMPLES) {
    const plan = JSON.parse(read('examples/' + f));
    const html = (await openPage(plan)).html();
    assert.equal(count(html, 'no-reps'), 0, f);
    for (const s of plan.sections) for (const ex of s.exercises || []) {
      if (ex.kind !== 'carry') continue;
      assert.ok(exerciseCarryAsksReps(ex), `${f} ${ex.movement} writes reps`);
      assert.match(html, new RegExp(`id="${ex.id || ''}[^"]*-reps"`), `${f} ${ex.movement}`);
    }
  }
});

test('2 css: a two-field carry grid for set rows (all four variants) and round movements', () => {
  for (const g of ['.set.k-carry.no-reps', '.sets.has-added .set.k-carry.no-reps', '.sets.has-check .set.k-carry.no-reps', '.sets.has-check.has-added .set.k-carry.no-reps']) {
    const cols = columns(decl(g, 'grid-template-columns'));
    assert.equal(cols.filter(c => c.fr).length, 2, `${g}: load and distance`);
    assert.equal(cols[0].px, 40, `${g}: the Set n column`);
  }
  assert.equal(columns(decl('.mv-fields.k-carry.no-reps', 'grid-template-columns')).filter(c => c.fr).length, 2);
  // The three-field carry grids are left exactly as they were.
  assert.equal(decl('.set.k-carry', 'grid-template-columns'), '40px 1.05fr 9px .82fr 1fr');
  assert.equal(decl('.mv-fields.k-carry', 'grid-template-columns'), '1.05fr 9px .82fr 1fr');
});

/* ── 3. the cues-once list is plain lines ───────────────────── */

test('3 css: cues once drops the rail and indent, scoped — templates keep theirs', () => {
  const sel = '.cues-once .round.template .round-body';
  assert.equal(decl(sel, 'border-left'), '0');
  assert.equal(decl(sel, 'padding-left'), '0');
  assert.equal(decl(sel, 'margin-left'), '0');
  assert.match(decl('.round-body', 'border-left'), /2px solid/);
  assert.equal(decl('.round.template .round-body', 'border-left-color'), 'var(--accent-mute)');
  assert.ok(![...RULES.keys()].some(s => /^\.round(\.template|\.open)?\s+\.round-body$/.test(s) && /border-left:\s*0/.test(RULES.get(s))),
    'no unscoped rule removes the rail');
});

test('3 markup: the AMRAP and display "rounds" templates do not carry cues-once', async () => {
  const amrap = { id: 'h', name: 'H', cues: 'once', format: { type: 'amrap', capSec: 600, score: 'rounds_reps' },
    rounds: [{ movements: [{ movement: 'Burpee', kind: 'reps', reps: 10, cue: 'Chest down.' }] }] };
  const shown = JSON.parse(read('examples/metcon-rounds.json'));
  for (const plan of [wodOf(amrap), shown]) assert.equal(count((await openPage(plan)).html(), 'cues-once'), 0);
  const html = (await openPage(features)).html();
  // No "Cues" caption: the list opens straight on the movement names.
  assert.match(html, /<div class="rounds cues-once">\s*<div class="round open template">/);
  assert.equal(count(html, '<div class="rounds-cap">Cues</div>'), 0);
});

/* ── 4. roundDisplay "line" ─────────────────────────────────── */

const moves = [
  { id: 'slam', movement: 'Slam ball slam', kind: 'weight_reps', load: 20, reps: 6, cue: 'Slam hard.' },
  { id: 'row', movement: 'Ring row', kind: 'reps', reps: 8 }
];
const lineSec = (over = {}) => ({ id: 'm', name: 'Metcon', roundDisplay: 'line',
  format: { type: 'intervals', rounds: 4, workSec: 40, restSec: 20, score: 'none' }, rounds: [{ movements: clone(moves) }], ...over });

test('4 which sections take it: fixed rounds yes; amrap and the other display modes no', () => {
  const ok = [
    lineSec(),
    lineSec({ format: { type: 'circuit', rounds: 3 } }),
    lineSec({ format: { type: 'for_time', rounds: 3, score: 'time' } }),
    lineSec({ format: { type: 'tabata', rounds: 8, workSec: 20, restSec: 10 } }),
    lineSec({ format: { type: 'emom', rounds: 6, intervalSec: 60 } }),
    lineSec({ cues: 'once' }),
    lineSec({ display: 'inputs' }),
    { id: 'd', name: 'D', roundDisplay: 'line', format: { type: 'emom', rounds: 4, intervalSec: 60 },
      exercises: [{ movement: 'Burpee', kind: 'reps', sets: [{ reps: 8 }] }] },
    { id: 't', name: 'T', roundDisplay: 'line', format: { type: 'tabata', rounds: 8, workSec: 20, restSec: 10 },
      exercises: [{ movement: 'Air squat', kind: 'reps', sets: [{ reps: 12 }] }] }
  ];
  for (const s of ok) {
    assert.deepEqual(validateFormat(s), { problems: [], warnings: [] }, JSON.stringify(s.format));
    assert.ok(isLineDisplay(s), JSON.stringify(s.format));
    assert.ok(cuesOnce(s), 'a line block always lists its cues once');
  }
  const bad = [
    [lineSec({ format: { type: 'amrap', capSec: 600, score: 'rounds_reps' } }), /cannot be used on an amrap — its rounds are open-ended/],
    [lineSec({ display: 'rounds', format: { type: 'for_time', score: 'none' } }), /conflicts with display "rounds"/],
    [lineSec({ display: 'checklist' }), /conflicts with display "checklist"/],
    [lineSec({ layout: 'flat', format: { type: 'circuit', rounds: 1 } }), /conflicts with layout "flat"/],
    [{ id: 'x', name: 'X', roundDisplay: 'line', exercises: [{ movement: 'Burpee', kind: 'reps', sets: [{ reps: 5 }] }] }, /"line" needs rounds/]
  ];
  for (const [s, msg] of bad) {
    assert.match(problems(s).join('\n'), msg);
    assert.equal(isLineDisplay(s), false, 'a rejected value draws the usual rounds');
  }
  for (const v of ['lines', 'Line', 'rounds', true, 1, null, '']) {
    assert.match(problems(lineSec({ roundDisplay: v })).join(), /roundDisplay: .* is not one of line/, JSON.stringify(v));
  }
});

test('4 validate warns where a ticked line can only record null', () => {
  const s = lineSec({ rounds: [{ movements: [{ movement: 'Burpee', kind: 'reps', reps: null, athleteFills: 'reps' },
    { movement: 'Barbell thruster', kind: 'weight_reps', reps: 10, loadBwMult: 0.5 }] }] });
  assert.deepEqual(problems(s), []);
  const w = warnings(s).join('\n');
  assert.match(w, /\(Burpee\): athleteFills "reps" in a roundDisplay "line" block/);
  assert.match(w, /\(Barbell thruster\): a bodyweight-multiple load/);
  assert.equal(warnings(s).length, 2, 'once per movement, not per round');
});

test('4 the line text names every movement, its load unit and its dose', () => {
  const r = expandRounds(lineSec())[2];
  assert.equal(roundLineText(r, { load: 'lb' }), 'Slam ball slam 20 lb × 6 · Ring row 8');
  assert.equal(roundLineText(r, { load: 'kg' }), 'Slam ball slam 20 kg × 6 · Ring row 8');
  const more = { movements: [
    { movement: 'Farmer carry', kind: 'carry', load: 70, loadPer: 'hand', distance: 100, distanceUnit: 'ft' },
    { movement: 'Lunge', kind: 'reps', reps: 5, sides: 2 },
    { movement: 'Kettlebell swing', kind: 'weight_reps', load: 24, loadUnit: 'kg', reps: 10, sets: 2 },
    { movement: 'Run', kind: 'cardio', distance: 400 },
    { movement: 'Plank', kind: 'time', duration: '0:45' },
    { movement: 'Push-up', kind: 'weight_reps', loadType: 'bodyweight', reps: 12 }
  ] };
  assert.equal(roundLineText(more, { load: 'lb', distance: 'm' }),
    'Farmer carry 70 lb/hand 100 ft · Lunge 5/side · Kettlebell swing 2 × 24 kg × 10 · Run 400 m · Plank 0:45 · Push-up BW × 12');
});

test('4 render: one row per round, one checkbox, no boxes, text escaped, cues once above', async () => {
  const s = lineSec({ rounds: [{ movements: [{ ...moves[0], movement: 'Slam <ball> & "co"' }, moves[1]] }] });
  const html = (await openPage(wodOf(s))).html();
  assert.equal(count(html, '<div class="round line '), 4);
  assert.equal(count(html, 'data-round-check="m:'), 4);
  assert.equal(count(html, 'data-mv-check'), 0);
  assert.equal(count(html, 'id="rm-m-'), 0);
  assert.equal(count(html, 'data-round-toggle'), 0, 'nothing to expand');
  assert.match(html, /<span class="round-n">Round 1<\/span> · Slam &lt;ball&gt; &amp; &quot;co&quot; 20 lb × 6 · Ring row 8/);
  assert.doesNotMatch(html, /<ball>/);
  assert.equal(count(html, '<div class="rounds-cap">Cues</div>'), 0, 'no Cues caption');
  assert.ok(html.indexOf('<div class="rounds cues-once">') >= 0);
  assert.ok(html.indexOf('<div class="rounds cues-once">') < html.indexOf('<div class="rounds rounds-line">'));
  assert.equal(count(html, 'Slam hard.'), 1);
  // cues: "once" written as well draws exactly the same page.
  assert.equal((await openPage(wodOf(lineSec({ cues: 'once' })))).html(), (await openPage(wodOf(lineSec()))).html());
});

test('4 css: a long line wraps inside the row instead of overflowing or hiding', () => {
  assert.equal(decl('.round-line-text', 'min-width'), '0');
  assert.equal(decl('.round-line-text', 'flex'), '1');
  assert.equal(decl('.round-line-text', 'overflow-wrap'), 'anywhere');
  assert.equal(decl('.round-line-text', 'white-space'), null, 'no nowrap');
  assert.equal(decl('.round-line-text', 'overflow'), null, 'nothing hidden');
  assert.equal(decl('.round-line', 'display'), 'flex');
});

test('4 tick logs the round as done with the prescribed values; untick undoes it', async () => {
  const s = lineSec({ rounds: [{ movements: [
    { id: 'kb', movement: 'Kettlebell swing', kind: 'weight_reps', load: 24, loadUnit: 'kg', reps: 10, sets: 2 },
    { id: 'fc', movement: 'Farmer carry', kind: 'carry', load: 70, loadPer: 'hand', distance: 100, distanceUnit: 'ft' },
    { id: 'lg', movement: 'Lunge', kind: 'reps', reps: 5, sides: 2 }
  ] }] });
  const storage = new Map();
  const page = await openPage(wodOf(s), { storage });
  page.tick({ roundCheck: 'm:1' }, true);
  const done = { done: true, movements: [
    { movement: 'Kettlebell swing', done: true, sets: 2, load: 24, loadUnit: 'kg', reps: 10 },
    { movement: 'Farmer carry', done: true, load: 70, loadPer: 'hand', distance: 100 },
    { movement: 'Lunge', done: true, sides: 2, reps: 5 }
  ] };
  let r = await page.result();
  assert.deepEqual(r.sections.m.rounds[1], done);
  assert.equal(r.sections.m.rounds[0].done, false);
  assert.match(page.html(), /<div class="round line done">[\s\S]*?data-round-check="m:1" checked/);
  // Reload keeps the tick.
  const again = await openPage(wodOf(s), { storage });
  assert.match(again.html(), /data-round-check="m:1" checked/);
  assert.deepEqual((await again.result()).sections.m.rounds[1], done);
  // Untick: every movement undone, the Rx still there, as in the default display.
  again.tick({ roundCheck: 'm:1' }, false);
  r = await again.result();
  assert.equal(r.sections.m.rounds[1].done, false);
  assert.ok(r.sections.m.rounds[1].movements.every(m => m.done === false));
  assert.equal(r.sections.m.rounds[1].movements[0].load, 24);
});

test('4 the result and digest are exactly the default display\'s for the same ticks', async () => {
  const { roundDisplay, ...plain } = lineSec();
  const out = [];
  for (const s of [lineSec(), plain]) {
    const page = await openPage(wodOf(s));
    page.tick({ roundCheck: 'm:0' }, true);
    page.tick({ roundCheck: 'm:2' }, true);
    out.push([page.digest(), clean(await page.result())]);
  }
  assert.deepEqual(out[0], out[1]);
  // And not display "rounds": the movements are there.
  assert.ok(out[0][1].sections.m.rounds[0].movements.length === 2);
  assert.equal(out[0][1].sections.m.rounds[0].checkOnly, undefined);
  // format.js alone agrees.
  const st = checkRound(seedSectionState(lineSec()), 0, true);
  assert.equal(buildSectionResult(lineSec(), st).rounds[0].movements[0].load, 20);
});

test('4 a rejected value draws the usual rounds', async () => {
  const amrap = lineSec({ format: { type: 'amrap', capSec: 600, score: 'rounds_reps' } });
  const html = (await openPage(wodOf(amrap))).html();
  assert.match(html, /<div class="rounds-cap">Each round<\/div>/);
  assert.equal(count(html, 'rounds-line'), 0);
  const flat = lineSec({ layout: 'flat', format: { type: 'circuit', rounds: 1 } });
  assert.match((await openPage(wodOf(flat))).html(), /rounds rounds-flat/);
});

test('4 rest between rounds is kept for a for_time / circuit line block', async () => {
  const s = lineSec({ format: { type: 'circuit', rounds: 3, restSec: 60 } });
  const html = (await openPage(wodOf(s))).html();
  assert.equal(count(html, '<div class="round-rest"><span>Rest 1:00</span></div>'), 2);
});

// The example now teaches "list" (test/round-list.test.mjs); "line" on the
// same block still draws one row per round.
test('4 schema-features conditioning as "line": clean, one row per round', async () => {
  const plan = clone(features);
  const s = plan.sections.find(x => x.id === 'conditioning');
  assert.equal(s.roundDisplay, 'list');
  s.roundDisplay = 'line';
  assert.equal(s.cues, 'once');
  assert.equal(s.format.style, 'tabata');
  assert.deepEqual(validateFormat(s), { problems: [], warnings: [] });
  const html = (await openPage(plan)).html();
  assert.match(html, /<span class="round-n">Round 10<\/span> · Kettlebell swing 24 kg × 12 · Burpee 8/);
});

test('4 wodin validate: accepts "line", fails bad values and conflicts with their message', () => {
  const ok = runCli(fileURLToPath(new URL('examples/schema-features.json', root)));
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stderr.trim(), '');
  const dir = mkdtempSync(join(tmpdir(), 'wodin-fu-'));
  try {
    const cases = [
      [p => { p.sections[2].roundDisplay = 'lines'; }, /roundDisplay: "lines" is not one of line/],
      [p => { p.sections[2].roundDisplay = true; }, /roundDisplay: true is not one of line/],
      [p => { p.sections[2].roundDisplay = 'line'; p.sections[2].format = { type: 'amrap', capSec: 600, score: 'rounds_reps' }; }, /cannot be used on an amrap/],
      [p => { p.sections[0].roundDisplay = 'line'; }, /conflicts with display "checklist"/],
      [p => { p.sections[1].roundDisplay = 'line'; }, /"line" needs rounds/]
    ];
    cases.forEach(([mutate, msg], i) => {
      const bad = clone(features); mutate(bad);
      const f = join(dir, `bad-${i}.json`);
      writeFileSync(f, JSON.stringify(bad));
      const r = runCli(f);
      assert.equal(r.status, 1, `case ${i} should fail`);
      assert.match(r.stderr, msg, `case ${i}`);
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('4 the schemas declare roundDisplay, optional, and the rule against amrap / flat / other displays', () => {
  const wod = JSON.parse(read('schema/wod.schema.json'));
  const sec = wod.$defs.section;
  assert.deepEqual(sec.properties.roundDisplay.enum, ['line', 'list']);
  assert.ok(!(sec.required || []).includes('roundDisplay'));
  const rule = sec.allOf.find(r => r.if?.required?.includes('roundDisplay') && !r.if.properties);
  assert.ok(rule, 'a conditional rule for roundDisplay');
  assert.deepEqual(rule.then.not, { required: ['layout'] });
  assert.deepEqual(rule.then.properties.display, { const: 'inputs' });
  const line = sec.allOf.find(r => r.if?.properties?.roundDisplay?.const === 'line');
  assert.ok(line, 'a rule for "line" alone');
  assert.deepEqual(line.then.properties.format.properties.type, { not: { const: 'amrap' } });
  JSON.parse(read('schema/result.schema.json'));
});

/* ── 5. a three-field carry with a long load unit ───────────── */
// Review follow-up: {"load":60,"loadPer":"hand","reps":2,"distance":50,
// "distanceUnit":"ft"} on a carry that asks reps. The load stacked, but the
// reps box (68px at 390, with the default set tick) kept its inline "reps"
// suffix, whose padding left ~1px for the 2. Such a row is now u-fit (every
// unit in flow, see test/field-qualifiers.test.mjs), load × reps on the first
// line and the distance box on a second (row2).

const tightSet = { load: 60, loadPer: 'hand', reps: 2, distance: 50, distanceUnit: 'ft' };

test('5 exercise carry, 60 lb/hand × 2 × 50 ft: a u-fit row, every value drawn with its unit', async () => {
  for (const sides of [undefined, 2]) {
    const sec = carryEx([clone(tightSet), clone(tightSet)]);
    if (sides) sec.exercises[0].sides = sides;
    const storage = new Map();
    const page = await openPage(wodOf(sec), { storage });
    page.click({ hooks: { '[data-add]': { add: 'fc' } } });
    const html = exHtml(page.html(), 'fc');
    assert.equal(count(html, 'class="set k-carry u-fit'), 3, 'both prescribed rows and the added one');
    const side = sides ? '<span class="uq">/side</span>' : '';
    for (const s of ['s1', 's2', 'a1']) {
      assert.match(fieldOf(html, `fc.${s}-load`), /^<label class="field "[\s\S]*value="60"[\s\S]*>lb<span class="uq">\/hand<\/span><\/span>/);
      assert.ok(fieldOf(html, `fc.${s}-reps`).includes(`<span class="unit">reps${side}</span>`));
      assert.match(fieldOf(html, `fc.${s}-reps`), /value="2"/);
      assert.match(fieldOf(html, `fc.${s}-distance`), /^<label class="field row2"[\s\S]*value="50"/);
      assert.ok(fieldOf(html, `fc.${s}-distance`).includes(`<span class="unit">ft${side}</span>`));
    }
    assert.equal(count(html, 'set-sides'), 0, 'no total line');
    const r = await (await openPage(wodOf(sec), { storage })).result();
    for (const s of ['s1', 's2']) {
      const e = r.log[`fc.${s}`];
      assert.equal(e.load, 60); assert.equal(e.loadPer, 'hand'); assert.equal(e.reps, 2); assert.equal(e.distance, 50);
      assert.equal(e.asPlanned, true);
    }
  }
});

test('5 one qualified set makes every row of the exercise u-fit, so the columns stay aligned', async () => {
  const html = exHtml((await openPage(wodOf(carryEx([{ load: 50, reps: 2, distance: 40 }, clone(tightSet)])))).html(), 'fc');
  assert.equal(count(html, 'class="set k-carry u-fit'), 2);
  assert.match(fieldOf(html, 'fc.s1-load'), /value="50"[\s\S]*<span class="unit">lb<\/span>/, 'a set without loadPer: no qualifier');
  assert.match(fieldOf(html, 'fc.s2-load'), /<span class="unit">lb<span class="uq">\/hand<\/span><\/span>/);
});

test('5 loadUnit alone, or a carry with neither loadPer nor sides, is not u-fit', async () => {
  for (const sets of [
    [{ load: 24, loadUnit: 'kg', reps: 2, distance: 40 }],
    [{ load: 50, reps: 2, distance: 40 }]
  ]) {
    const html = exHtml((await openPage(wodOf(carryEx(sets)))).html(), 'fc');
    assert.equal(count(html, 'u-fit'), 0, JSON.stringify(sets));
    assert.equal(count(html, 'row2'), 0, JSON.stringify(sets));
  }
  // A carry without reps and a loadPer is u-fit on one line: nothing to wrap.
  const html = exHtml((await openPage(wodOf(carryEx([{ load: 60, loadPer: 'hand', distance: 50 }])))).html(), 'fc');
  assert.equal(count(html, 'class="set k-carry no-reps u-fit'), 1);
  assert.equal(count(html, 'row2'), 0);
});

test('5 round-movement carry with a loadPer and reps: a u-fit row, open and collapsed', async () => {
  for (const [extra, unit, q] of [[{ loadPer: 'hand' }, 'lb', '/hand'], [{ loadUnit: 'kg', loadPer: 'bell' }, 'kg', '/bell']]) {
    const m = { movement: 'Farmer carry', kind: 'carry', ...tightSet, ...extra };
    const sec = { id: 'c', name: 'C', format: { type: 'circuit', rounds: 3 }, rounds: [{ movements: [m] }] };
    const page = await openPage(wodOf(sec));
    assert.match(page.html(), /<div class="mv-fields k-carry u-fit">/);
    for (const [p, val] of [['load', 60], ['reps', 2], ['distance', 50]]) {
      assert.match(fieldOf(page.html(), `rm-c-0-0-${p}`), new RegExp(`value="${val}"`));
    }
    assert.ok(fieldOf(page.html(), 'rm-c-0-0-load').includes(`<span class="unit">${unit}<span class="uq">${q}</span></span>`));
    assert.match(fieldOf(page.html(), 'rm-c-0-0-distance'), /^<label class="field row2"/);
    page.click({ hooks: { '[data-round-toggle]': { roundToggle: 'c:2' } } });
    assert.match(fieldOf(page.html(), 'rm-c-1-0-reps'), /value="2"/);
  }
  const plain = { id: 'c', name: 'C', format: { type: 'circuit', rounds: 1 },
    rounds: [{ movements: [{ movement: 'Farmer carry', kind: 'carry', load: 50, reps: 2, distance: 40 }] }] };
  assert.equal(count((await openPage(wodOf(plain))).html(), 'u-fit'), 0);
});
