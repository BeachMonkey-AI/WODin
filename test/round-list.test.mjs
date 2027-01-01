// roundDisplay "list": per round a header ("Round 1  1 of 3") with ONE
// checkbox over a plain bullet list of that round's movements and doses —
// every round, ticked or not. Ticking logs the round with the prescribed
// values exactly as "line" (and the default display) does. On an amrap it
// draws the one template as read-only bullets, with no ticks.
// Also: the cues-once list has no "Cues" caption any more.
// Pinned against test/fixtures/rounds-21-15-9.json (changing reps) and
// examples/schema-features.json (identical rounds).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateFormat, isListDisplay, isAmrapList, isLineDisplay, cuesOnce, listItemText, expandRounds,
  seedSectionState, checkRound, buildSectionResult
} from '../src/format.js';
import { openPage } from './helpers/page.mjs';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const fixture = JSON.parse(read('test/fixtures/rounds-21-15-9.json'));
const features = JSON.parse(read('examples/schema-features.json'));
const clone = x => JSON.parse(JSON.stringify(x));
const count = (s, needle) => s.split(needle).length - 1;
const wodOf = (...sections) => ({ workoutId: 'rl-test', units: { load: 'lb', distance: 'm' }, sections });
const clean = r => { const { submittedAt, ...rest } = r; return rest; };
const problems = s => validateFormat(s).problems;
const warnings = s => validateFormat(s).warnings;
const cli = fileURLToPath(new URL('cli/wodin.mjs', root));
const runCli = f => spawnSync(process.execPath, [cli, 'validate', f], { encoding: 'utf8' });

// Every rendered round of a list block: header text, tick state, bullets.
const listRounds = html => [...html.matchAll(
  /<div class="round list (done)?">\s*<label class="round-list-head">\s*<span class="round-n">([^<]*)<\/span>\s*<span class="round-of">([^<]*)<\/span>\s*<span class="check">\s*<input type="checkbox" data-round-check="([^"]*)" (checked)?[\s\S]*?<\/label>\s*<ul class="round-items">([\s\S]*?)<\/ul>/g
)].map(m => ({
  done: !!m[1], n: m[2], of: m[3], ref: m[4], checked: !!m[5],
  items: [...m[6].matchAll(/<li>([\s\S]*?)<\/li>/g)].map(x => x[1])
}));

const moves = [
  { id: 'slam', movement: 'Slam ball', kind: 'weight_reps', load: 20, reps: 6, cue: 'Slam hard.' },
  { id: 'row', movement: 'Ring row', kind: 'reps', reps: 8, cue: 'Pull to the ribs.' }
];
const listSec = (over = {}) => ({ id: 'm', name: 'Metcon', roundDisplay: 'list',
  format: { type: 'intervals', rounds: 10, workSec: 40, restSec: 20, score: 'none' }, rounds: [{ movements: clone(moves) }], ...over });

/* ── the fixture: 21-15-9 ───────────────────────────────────── */

test('fixture: validates clean from the CLI and carries no sink or credential', () => {
  const r = runCli(fileURLToPath(new URL('test/fixtures/rounds-21-15-9.json', root)));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stderr.trim(), '');
  assert.equal(fixture.sink, undefined);
  assert.doesNotMatch(read('test/fixtures/rounds-21-15-9.json'), /sink|bearer|authorization|token/i);
  assert.deepEqual(validateFormat(fixture.sections[0]), { problems: [], warnings: [] });
  assert.ok(isListDisplay(fixture.sections[0]));
});

test('fixture: changing rounds — each round lists its own reps, with the load unit named', async () => {
  const html = (await openPage(fixture)).html();
  const rs = listRounds(html);
  assert.deepEqual(rs.map(r => [r.n, r.of, r.ref]), [
    ['Round 1', '1 of 3', 'metcon:0'], ['Round 2', '2 of 3', 'metcon:1'], ['Round 3', '3 of 3', 'metcon:2']
  ]);
  assert.deepEqual(rs.map(r => r.items), [
    ['Kettlebell thruster 16 kg × 21', 'Ring row × 21'],
    ['Kettlebell thruster 16 kg × 15', 'Ring row × 15'],
    ['Kettlebell thruster 16 kg × 9', 'Ring row × 9']
  ]);
  assert.equal(count(html, 'data-round-check="metcon:'), 3, 'one checkbox per round');
  assert.equal(count(html, 'data-mv-check'), 0, 'no per-movement ticks');
  assert.equal(count(html, 'id="rm-metcon-'), 0, 'no per-movement inputs');
  assert.equal(count(html, 'data-round-toggle'), 0, 'nothing expands or collapses');
  assert.equal(count(html, 'round-sum'), 0, 'no collapsed summaries');
});

test('fixture: cues once above the rounds, no "Cues" caption, "Rounds" caption kept', async () => {
  const html = (await openPage(fixture)).html();
  assert.equal(count(html, '>Cues<'), 0);
  assert.equal(count(html, 'Bell at the chest'), 1);
  assert.equal(count(html, 'pull to the ribs'), 1);
  const cues = html.indexOf('<div class="rounds cues-once">');
  const list = html.indexOf('<div class="rounds rounds-list">');
  assert.ok(cues >= 0 && cues < list, 'cues list drawn first');
  assert.match(html.slice(list), /^<div class="rounds rounds-list">\s*<div class="rounds-cap">Rounds<\/div>/);
  assert.match(html.slice(cues, list), /class="mv-name"[^>]*>Kettlebell thruster/);
});

test('fixture: tick logs the round with its own prescribed values; untick undoes it; reload keeps it', async () => {
  const storage = new Map();
  const page = await openPage(fixture, { storage });
  page.tick({ roundCheck: 'metcon:1' }, true);
  const two = { done: true, movements: [
    { movement: 'Kettlebell thruster', done: true, load: 16, loadUnit: 'kg', reps: 15 },
    { movement: 'Ring row', done: true, reps: 15 }
  ] };
  let r = await page.result();
  assert.deepEqual(r.sections.metcon.rounds[1], two);
  assert.equal(r.sections.metcon.rounds[0].done, false);
  assert.equal(r.sections.metcon.rounds[2].done, false);
  assert.deepEqual(listRounds(page.html()).map(x => [x.done, x.checked]), [[false, false], [true, true], [false, false]]);
  // Every round is still drawn the same way, ticked or not.
  assert.deepEqual(listRounds(page.html())[1].items, ['Kettlebell thruster 16 kg × 15', 'Ring row × 15']);

  const again = await openPage(fixture, { storage });
  assert.deepEqual((await again.result()).sections.metcon.rounds[1], two);
  again.tick({ roundCheck: 'metcon:1' }, false);
  r = await again.result();
  assert.equal(r.sections.metcon.rounds[1].done, false);
  assert.ok(r.sections.metcon.rounds[1].movements.every(m => m.done === false));
  assert.equal(r.sections.metcon.rounds[1].movements[0].reps, 15, 'the Rx stays, as in the default display');
  assert.equal(r.log && Object.keys(r.log).length, 0, 'round movements never reach log');
});

test('fixture: the result and digest equal "line" and the default display for the same ticks', async () => {
  const out = [];
  for (const rd of ['list', 'line', undefined]) {
    const plan = clone(fixture);
    if (rd) plan.sections[0].roundDisplay = rd; else delete plan.sections[0].roundDisplay;
    const page = await openPage(plan);
    page.tick({ roundCheck: 'metcon:0' }, true);
    page.tick({ roundCheck: 'metcon:2' }, true);
    out.push([page.digest(), clean(await page.result())]);
  }
  assert.deepEqual(out[0], out[1]);
  assert.deepEqual(out[0], out[2]);
  assert.equal(out[0][1].sections.metcon.rounds[2].movements[0].reps, 9);
  // format.js alone agrees.
  const s = fixture.sections[0];
  const st = checkRound(seedSectionState(s), 0, true);
  assert.deepEqual(buildSectionResult(s, st).rounds[0].movements[1], { movement: 'Ring row', done: true, reps: 21 });
});

test('fixture: the stopwatch and score box are still drawn', async () => {
  const html = (await openPage(fixture)).html();
  assert.match(html, /class="sw"/);
  assert.match(html, /data-sw="go" data-sec="metcon"/);
});

/* ── identical rounds: the example ─────────────────────────── */

test('example: schema-features conditioning is a list block, ten identical rounds, clean', async () => {
  const s = clone(features.sections.find(x => x.id === 'conditioning'));
  assert.equal(s.roundDisplay, 'list');
  assert.deepEqual(validateFormat(s), { problems: [], warnings: [] });
  const html = (await openPage(features)).html();
  const rs = listRounds(html);
  assert.equal(rs.length, 10);
  for (const [i, r] of rs.entries()) {
    assert.equal(r.n, `Round ${i + 1}`);
    assert.equal(r.of, `${i + 1} of 10`);
    assert.deepEqual(r.items, ['Kettlebell swing 24 kg × 12', 'Burpee × 8']);
  }
  assert.equal(count(html, 'Snap the hips'), 1, 'cue once');
  assert.equal(count(html, '>Cues<'), 0);
});

test('identical rounds from a plain listSec: ten rounds, the mockup text', async () => {
  const html = (await openPage(wodOf(listSec()))).html();
  const rs = listRounds(html);
  assert.equal(rs.length, 10);
  assert.deepEqual(rs[0].items, ['Slam ball 20 lb × 6', 'Ring row × 8']);
  assert.deepEqual(rs[9].items, ['Slam ball 20 lb × 6', 'Ring row × 8']);
  assert.equal(count(html, 'Slam hard.'), 1);
  // cues: "once" written as well changes nothing.
  assert.equal((await openPage(wodOf(listSec({ cues: 'once' })))).html(), html);
});

/* ── other changing shapes ─────────────────────────────────── */

// A derived alternating emom's round holds the A and the B movement, as in
// the default and "line" displays (the slot chip marks which is which); the
// list marks each bullet with its slot letter the same way.
test('alternating emom (derived, A / B slots): each round lists A and B, marked', async () => {
  const s = { id: 'e', name: 'E', roundDisplay: 'list', format: { type: 'emom', rounds: 4, intervalSec: 60 },
    exercises: [
      { movement: 'Kettlebell swing', kind: 'weight_reps', intervalSlot: 'A', sets: [{ load: 53, reps: 15 }] },
      { movement: 'Burpee', kind: 'reps', intervalSlot: 'B', sets: [{ reps: 8 }] }
    ] };
  assert.deepEqual(validateFormat(s), { problems: [], warnings: [] });
  const page = await openPage(wodOf(s));
  const rs = listRounds(page.html());
  assert.equal(rs.length, 4);
  for (const r of rs) assert.deepEqual(r.items, [
    '<span class="li-slot" aria-label="Interval A">A</span> Kettlebell swing 53 lb × 15',
    '<span class="li-slot" aria-label="Interval B">B</span> Burpee × 8'
  ]);
  // The same result as the default display for the same tick.
  const { roundDisplay, ...plain } = s;
  const out = [];
  for (const x of [s, plain]) {
    const p = await openPage(wodOf(x));
    p.tick({ roundCheck: 'e:1' }, true);
    out.push(clean(await p.result()));
  }
  assert.deepEqual(out[0], out[1]);
  // No slot letter outside an emom.
  assert.equal(count((await openPage(fixture)).html(), 'li-slot'), 0);
});

test('explicit rounds that alternate movements: each round its own bullets', async () => {
  const s = listSec({ format: { type: 'emom', rounds: 4, intervalSec: 60 }, rounds: [
    { movements: [{ movement: 'Kettlebell swing', kind: 'weight_reps', load: 53, reps: 15 }] },
    { movements: [{ movement: 'Burpee', kind: 'reps', reps: 8 }] },
    { repeat: 1 }
  ] });
  assert.deepEqual(problems(s), []);
  const rs = listRounds((await openPage(wodOf(s))).html());
  assert.deepEqual(rs.map(r => r.items), expandRounds(s).map(r => r.movements.map(m => listItemText(m, { load: 'lb' }))));
  assert.deepEqual(rs[0].items, ['Kettlebell swing 53 lb × 15']);
  assert.deepEqual(rs[1].items, ['Burpee × 8']);
});

test('derived tabata: eight identical rounds from the one exercise', async () => {
  const s = { id: 't', name: 'T', roundDisplay: 'list', format: { type: 'tabata', rounds: 8, workSec: 20, restSec: 10 },
    exercises: [{ movement: 'Air squat', kind: 'reps', sets: [{ reps: 12 }] }] };
  assert.deepEqual(validateFormat(s), { problems: [], warnings: [] });
  const rs = listRounds((await openPage(wodOf(s))).html());
  assert.equal(rs.length, 8);
  assert.ok(rs.every(r => r.items.length === 1 && r.items[0] === 'Air squat × 12'));
});

test('rounds whose movements change, and repeat: each round from its own expanded values', async () => {
  const s = { id: 'c', name: 'C', roundDisplay: 'list', format: { type: 'for_time', score: 'time', restSec: 60 },
    rounds: [
      { movements: [{ movement: 'Run', kind: 'cardio', distance: 400 }, { movement: 'Pull-up', kind: 'reps', reps: 10 }] },
      { repeat: 1 },
      { movements: [{ movement: 'Rowing machine row', kind: 'cardio', distance: 500 }, { movement: 'Farmer carry', kind: 'carry', load: 70, loadPer: 'hand', distance: 100, distanceUnit: 'ft' }] }
    ] };
  assert.deepEqual(problems(s), []);
  const page = await openPage(wodOf(s));
  const html = page.html();
  const rs = listRounds(html);
  assert.deepEqual(rs.map(r => r.items), [
    ['Run 400 m', 'Pull-up × 10'],
    ['Run 400 m', 'Pull-up × 10'],
    ['Rowing machine row 500 m', 'Farmer carry 70 lb<span class="qual">/hand</span> × 100 ft']
  ]);
  assert.equal(count(html, '<div class="round-rest"><span>Rest 1:00</span></div>'), 2, 'rest between rounds kept');
  page.tick({ roundCheck: 'c:2' }, true);
  const r2 = (await page.result()).sections.c.rounds[2];
  assert.equal(r2.done, true);
  assert.deepEqual(r2.movements.map(m => [m.movement, m.done, m.distance]),
    [['Rowing machine row', true, 500], ['Farmer carry', true, 100]]);
  assert.equal(r2.movements[1].load, 70);
  assert.equal(r2.movements[1].loadPer, 'hand');
  assert.equal(r2.movements.length, 2);
});

test('bullet text: every kind and dose reads sensibly', () => {
  const u = { load: 'lb', distance: 'm' };
  const cases = [
    [{ movement: 'Slam ball', kind: 'weight_reps', load: 20, reps: 6 }, 'Slam ball 20 lb × 6'],
    [{ movement: 'Ring row', kind: 'reps', reps: 8 }, 'Ring row × 8'],
    [{ movement: 'Air squat', kind: 'weight_reps', reps: 10 }, 'Air squat × 10'],
    [{ movement: 'Push-up', kind: 'weight_reps', loadType: 'bodyweight', reps: 12 }, 'Push-up BW × 12'],
    [{ movement: 'Thruster', kind: 'weight_reps', loadBwMult: 0.5, reps: 10 }, 'Thruster 0.5× BW × 10'],
    [{ movement: 'Kettlebell swing', kind: 'weight_reps', load: 24, loadUnit: 'kg', reps: 10, sets: 2 }, 'Kettlebell swing 2 × 24 kg × 10'],
    [{ movement: 'Lunge', kind: 'reps', reps: 5, sides: 2 }, 'Lunge × 5/side'],
    [{ movement: 'Push-up', kind: 'reps', reps: 10, sets: 3 }, 'Push-up 3 × 10'],
    [{ movement: 'Pull-up', kind: 'reps', reps: null, athleteFills: 'reps' }, 'Pull-up max reps'],
    [{ movement: 'Run', kind: 'cardio', distance: 400 }, 'Run 400 m'],
    [{ movement: 'Rowing machine row', kind: 'cardio', duration: '3:00', sets: 1 }, 'Rowing machine row 1 × 3:00'],
    [{ movement: 'Plank', kind: 'time', duration: '0:45' }, 'Plank 0:45'],
    [{ movement: 'Side plank', kind: 'time', duration: '0:30', sides: 2, sets: 2 }, 'Side plank 2 × 0:30/side'],
    [{ movement: 'Farmer carry', kind: 'carry', load: 70, loadPer: 'hand', distance: 100, distanceUnit: 'ft' }, 'Farmer carry 70 lb/hand × 100 ft'],
    [{ movement: 'Sandbag carry', kind: 'carry', load: 100, reps: 2, distance: 50 }, 'Sandbag carry 100 lb × 2 × 50 m'],
    [{ movement: 'Suitcase carry', kind: 'carry', load: 53, distance: 40, sides: 2, sets: 2 }, 'Suitcase carry 2 × 53 lb × 40 m/side'],
    [{ movement: 'Burpee', kind: 'reps' }, 'Burpee']
  ];
  for (const [m, want] of cases) assert.equal(listItemText(m, u), want, JSON.stringify(m));
  assert.equal(listItemText(cases[0][0], { load: 'kg' }), 'Slam ball 20 kg × 6');
});

test('render escapes every bullet and header', async () => {
  const s = listSec({ rounds: [{ movements: [{ ...moves[0], movement: 'Slam <ball> & "co"' }, moves[1]] }] });
  const html = (await openPage(wodOf(s))).html();
  assert.match(html, /<li>Slam &lt;ball&gt; &amp; &quot;co&quot; 20 lb × 6<\/li>/);
  assert.doesNotMatch(html, /<ball>/);
});

/* ── AMRAP: one read-only template list ────────────────────── */

const amrap = (over = {}) => ({ id: 'h', name: 'Cindy', roundDisplay: 'list',
  format: { type: 'amrap', capSec: 1200, score: 'rounds_reps' },
  rounds: [{ movements: [
    { movement: 'Pull-up', kind: 'reps', reps: 5, cue: 'Kip if you have it.' },
    { movement: 'Push-up', kind: 'reps', reps: 10 },
    { movement: 'Air squat', kind: 'reps', reps: 15 }
  ] }], ...over });

test('amrap: "list" is accepted and draws one read-only bullet template, no ticks', async () => {
  const s = amrap();
  assert.deepEqual(validateFormat(s), { problems: [], warnings: [] });
  assert.ok(isAmrapList(s));
  assert.equal(isListDisplay(s), false, 'not the ticked rounds');
  const page = await openPage(wodOf(s));
  const html = page.html();
  assert.match(html, /<div class="rounds rounds-list">\s*<div class="rounds-cap">Each round<\/div>\s*<ul class="round-items template"><li>Pull-up × 5<\/li><li>Push-up × 10<\/li><li>Air squat × 15<\/li><\/ul>/);
  assert.equal(count(html, '<ul class="round-items'), 1, 'a single list');
  assert.equal(count(html, 'data-round-check'), 0);
  assert.equal(count(html, 'data-mv-check'), 0);
  assert.equal(count(html, 'round list'), 0);
  assert.equal(count(html, 'Kip if you have it.'), 1, 'cue once, above');
  assert.equal(count(html, '>Cues<'), 0);
  assert.match(html, /<p class="round-cap">/, 'the amrap caption stays');
  assert.match(html, /score/, 'the score box stays');
});

test('amrap: the result and digest are exactly as without roundDisplay', async () => {
  const { roundDisplay, ...plain } = amrap();
  const out = [];
  for (const s of [amrap(), plain]) {
    const page = await openPage(wodOf(s));
    out.push([page.digest(), clean(await page.result())]);
  }
  assert.deepEqual(out[0], out[1]);
  assert.equal(out[0][1].sections?.h?.rounds, undefined, 'an amrap records no rounds');
});

test('amrap: "line" is still rejected and draws the usual template', async () => {
  const s = amrap({ roundDisplay: 'line' });
  assert.match(problems(s).join(), /"line" cannot be used on an amrap/);
  const html = (await openPage(wodOf(s))).html();
  assert.match(html, /<div class="round open template">/);
  assert.equal(count(html, 'rounds-list'), 0);
  assert.equal(count(html, 'rounds-line'), 0);
});

/* ── validation ────────────────────────────────────────────── */

test('validate: "list" fits where "line" does, and fails the same conflicts', () => {
  const ok = [
    listSec(),
    listSec({ format: { type: 'circuit', rounds: 3 } }),
    listSec({ format: { type: 'for_time', rounds: 3, score: 'time' } }),
    listSec({ format: { type: 'tabata', rounds: 8, workSec: 20, restSec: 10 } }),
    listSec({ format: { type: 'emom', rounds: 6, intervalSec: 60 } }),
    listSec({ cues: 'once' }),
    listSec({ display: 'inputs' })
  ];
  for (const s of ok) {
    assert.deepEqual(validateFormat(s), { problems: [], warnings: [] }, JSON.stringify(s.format));
    assert.ok(isListDisplay(s));
    assert.ok(cuesOnce(s), 'a list block lists its cues once');
    assert.equal(isLineDisplay(s), false);
  }
  const bad = [
    [listSec({ display: 'rounds', format: { type: 'for_time', score: 'none' } }), /roundDisplay: "list" conflicts with display "rounds"/],
    [listSec({ display: 'checklist' }), /roundDisplay: "list" conflicts with display "checklist"/],
    [listSec({ layout: 'flat', format: { type: 'circuit', rounds: 1 } }), /roundDisplay: "list" conflicts with layout "flat"/],
    [{ id: 'x', name: 'X', roundDisplay: 'list', exercises: [{ movement: 'Burpee', kind: 'reps', sets: [{ reps: 5 }] }] }, /"list" needs rounds/]
  ];
  for (const [s, msg] of bad) {
    assert.match(problems(s).join('\n'), msg);
    assert.equal(isListDisplay(s), false, 'a rejected value draws the usual rounds');
    assert.equal(isAmrapList(s), false);
  }
  for (const v of ['lists', 'List', 'bullets', true, 1, null, '']) {
    assert.match(problems(listSec({ roundDisplay: v })).join(), /roundDisplay: .* is not one of line, list/, JSON.stringify(v));
  }
});

test('validate: athleteFills / loadBwMult warn in a list block, once per movement', () => {
  const s = listSec({ rounds: [{ movements: [{ movement: 'Burpee', kind: 'reps', reps: null, athleteFills: 'reps' },
    { movement: 'Barbell thruster', kind: 'weight_reps', reps: 10, loadBwMult: 0.5 }] }] });
  assert.deepEqual(problems(s), []);
  const w = warnings(s);
  assert.equal(w.length, 2);
  assert.match(w.join('\n'), /\(Burpee\): athleteFills "reps" in a roundDisplay "list" block — the list has no box for it/);
});

test('a rejected "list" draws the usual rounds', async () => {
  const flat = listSec({ layout: 'flat', format: { type: 'circuit', rounds: 1 } });
  const html = (await openPage(wodOf(flat))).html();
  assert.match(html, /rounds rounds-flat/);
  assert.equal(count(html, 'rounds-list'), 0);
});

test('wodin validate: accepts "list" and the amrap list; fails conflicts with their message', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wodin-rl-'));
  try {
    const good = join(dir, 'amrap.json');
    writeFileSync(good, JSON.stringify(wodOf(amrap())));
    const g = runCli(good);
    assert.equal(g.status, 0, g.stderr);
    const cases = [
      [p => { p.sections[2].roundDisplay = 'lists'; }, /roundDisplay: "lists" is not one of line, list/],
      [p => { p.sections[0].roundDisplay = 'list'; }, /"list" conflicts with display "checklist"/],
      [p => { p.sections[1].roundDisplay = 'list'; }, /"list" needs rounds/],
      [p => { p.sections[2].layout = 'flat'; }, /"list" conflicts with layout "flat"/]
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

test('schema: roundDisplay enum has line and list; only "line" is barred from amrap', () => {
  const sec = JSON.parse(read('schema/wod.schema.json')).$defs.section;
  assert.deepEqual(sec.properties.roundDisplay.enum, ['line', 'list']);
  const rules = sec.allOf.filter(r => r.if?.required?.includes('roundDisplay'));
  const any = rules.find(r => !r.if.properties);
  assert.deepEqual(any.then.not, { required: ['layout'] });
  assert.deepEqual(any.then.properties.display, { const: 'inputs' });
  assert.equal(any.then.properties.format, undefined, 'list may sit on an amrap');
  const line = rules.find(r => r.if.properties?.roundDisplay?.const === 'line');
  assert.deepEqual(line.then.properties.format.properties.type, { not: { const: 'amrap' } });
});

/* ── the "Cues" caption is gone everywhere ─────────────────── */

test('no "Cues" caption for cues "once", "line" or "list"; names and cues stay', async () => {
  const plans = [
    wodOf(listSec({ roundDisplay: undefined, cues: 'once' })),
    wodOf(listSec({ roundDisplay: 'line' })),
    wodOf(listSec()),
    features,
    fixture
  ];
  for (const p of plans) {
    const html = (await openPage(p)).html();
    assert.equal(count(html, '<div class="rounds-cap">Cues</div>'), 0);
    assert.match(html, /<div class="rounds cues-once">\s*<div class="round open template">/);
  }
  const html = (await openPage(wodOf(listSec({ roundDisplay: undefined, cues: 'once' })))).html();
  assert.match(html, /class="mv-name"[^>]*>Slam ball/);
  assert.equal(count(html, 'Slam hard.'), 1);
  assert.match(html, /<div class="rounds-cap">Rounds<\/div>/, 'the Rounds caption stays');
});

test('css: list bullets are visible discs with no rail; the header puts the tick at the right', () => {
  const css = read('src/app.css');
  const rule = sel => (css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`)) || [])[1] || '';
  assert.match(rule('.round-items'), /list-style:\s*disc/);
  assert.doesNotMatch(rule('.round-items'), /border-left/);
  assert.match(rule('.round-items'), /font-size:\s*13\.5px/);
  assert.match(rule('.round-list-head'), /display:\s*flex/);
  assert.match(rule('.round-list-head .round-of'), /flex:\s*1/);
  assert.match(rule('.round.list'), /border-bottom/);
});

test('expanded values drive the bullets: expandRounds and the page agree for 21-15-9', async () => {
  const s = fixture.sections[0];
  const want = expandRounds(s).map(r => r.movements.map(m => listItemText(m, fixture.units)));
  assert.deepEqual(listRounds((await openPage(fixture)).html()).map(r => r.items), want);
});
