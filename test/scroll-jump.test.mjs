// Any press on the workout page must leave the page where it was. A press that
// re-renders #app while the pressed control has focus made Chromium scroll to
// the top (the stub in helpers/page.mjs models that). renderWorkout keeps the
// place centrally: blur first, restore the scroll, re-focus the same control,
// or a nearby one when it went. Each case here is a real tap: the control
// takes focus, then the page's own click / change delegate runs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openPage } from './helpers/page.mjs';

// Several cases start a clock; a case that fails part-way would leave its
// interval running and keep the process alive. Clear them all at the end.
const intervals = new Set();
const { setInterval: realSetInterval } = globalThis;
globalThis.setInterval = (...a) => { const t = realSetInterval(...a); intervals.add(t); return t; };
after(() => { for (const t of intervals) clearInterval(t); globalThis.setInterval = realSetInterval; });

const load = f => JSON.parse(readFileSync(new URL('../examples/' + f, import.meta.url), 'utf8'));
const fmt = load('format-test.json');
const sets = load('set-rest-timer.json');
const warm = load('lower-b-warmup-inputs.json');

// A scored, rounds-free block with exactly one exercise: its footer draws the
// "+ note" and "+ set" pills. No shipped example has one.
const exA = { ...fmt.sections[0].exercises[0], id: 'lift' };
const oneEx = {
  ...fmt, workoutId: 'scroll-one-ex',
  sections: [{ id: 'blk', name: 'Block', format: { type: 'for_time', score: 'time' }, exercises: [exA] }]
};
// Exercise ids as drawn (the plan may leave them to the page to assign).
const exIds = page => new Set(page.findAll('[data-ex]').map(n => n.getAttribute('data-ex')));

const Y = 1500;
const sel = (attrs) => Object.entries(attrs).map(([k, v]) => `[${k}="${v}"]`).join('');
const selOf = (n, ...hooks) => n.id ? '#' + n.id : sel(Object.fromEntries(hooks.map(h => [h, n.getAttribute(h)])));
// The first control matching `pick` among those with `attr`, as a selector.
function first(page, attr, pick = () => true, ...extra) {
  const n = page.findAll(`[${attr}]`).find(pick);
  assert.ok(n, 'the page draws a ' + attr);
  return selOf(n, attr, ...extra);
}

async function at(plan, y = Y) {
  const page = await openPage(plan);
  page.window.scrollY = y;
  return page;
}

// After a press: the page did not move, focus is on `want` in the new markup,
// placed without the browser's scroll-into-view, and nothing scrolled by.
function assertKept(page, want, label) {
  assert.equal(page.window.scrollY, Y, `${label}: the page stays at ${Y}`);
  const a = page.active();
  assert.ok(page.contains(a), `${label}: focus is on a live control, not lost`);
  assert.ok(page.find(want) === a, `${label}: focus is on ${want}`);
  const last = page.focusCalls.at(-1);
  assert.equal(last.node, a);
  assert.deepEqual(last.opts, { preventScroll: true }, `${label}: focused with preventScroll`);
  assert.ok(!page.window.scrolls.some(s => s[0] === 'by'), `${label}: no reveal scroll while in view`);
}

test('the stub models the jump: rebuilding #app around a focused control drops to the top', async () => {
  const page = await at(fmt);
  const n = page.find(first(page, 'data-add'));
  globalThis.document.activeElement = n;
  globalThis.document.getElementById('app').innerHTML = page.html() + ' ';
  assert.equal(page.window.scrollY, 0);
});

test('+ set keeps the place and the focus, and adds one row', async () => {
  const page = await at(fmt);
  const add = first(page, 'data-add');
  const rows = page.findAll('[data-set]').length;
  page.press(add);
  assertKept(page, add, '+ set');
  assert.equal(page.findAll('[data-set]').length, rows + 1);
  page.press(add);
  assertKept(page, add, 'a second + set');
  assert.equal(page.findAll('[data-set]').length, rows + 2);
});

test('+ set in a one-exercise block footer keeps the place', async () => {
  const page = await at(oneEx);
  const add = sel({ 'data-add': exA.id });
  assert.ok(page.find(add));
  page.press(add);
  assertKept(page, add, 'footer + set');
});

test('× remove added set keeps the place; focus moves to that exercise\'s + set', async () => {
  const page = await at(fmt);
  const add = first(page, 'data-add');
  page.press(add);
  const del = first(page, 'data-del');
  const exId = page.find(del).getAttribute('data-del').split('.')[0];
  page.press(del);
  assert.equal(page.findAll('[data-del]').length, 0, 'the added set is gone');
  assertKept(page, sel({ 'data-add': exId }), 'remove set');
});

test('scaling and modifier pills keep the place and the focus', async () => {
  for (const group of ['optional', 'modifiers']) {
    const page = await at(fmt);
    const pill = first(page, 'data-pill', n => n.getAttribute('data-pill').startsWith(group + ':'), 'data-sec');
    page.press(pill);
    assertKept(page, pill, group + ' pill');
    page.press(pill);
    assertKept(page, pill, group + ' pill, off again');
  }
});

test('a round header expand / collapse keeps the place and the focus', async () => {
  const page = await at(fmt);
  const rt = first(page, 'data-round-toggle');
  const before = page.find(rt).getAttribute('aria-expanded');
  page.press(rt);
  assert.notEqual(page.find(rt).getAttribute('aria-expanded'), before, 'it toggled');
  assertKept(page, rt, 'round toggle');
});

test('stopwatch Start, Pause and Reset keep the place; Reset hands focus to Start', async () => {
  const page = await at(fmt);
  const go = first(page, 'data-sw', n => n.getAttribute('data-sw') === 'go');
  const reset = '#sw-reset-' + page.find(go).getAttribute('data-sec');
  page.press(go);
  assert.match(page.html(), /sw-go running/);
  assertKept(page, go, 'stopwatch Start');
  page.press(go);
  assertKept(page, go, 'stopwatch Pause');
  assert.equal(page.find(reset).hidden, false, 'Reset shows once it has run');
  page.press(reset);
  assert.equal(page.find(reset).hidden, true, 'Reset hides itself');
  assertKept(page, go, 'stopwatch Reset');
});

test('exercise and block RPE selects keep the place and the focus', async () => {
  const page = await at(fmt);
  const ids = exIds(page);
  const ex = first(page, 'data-rpe', n => n.tag === 'select' && ids.has(n.getAttribute('data-rpe')));
  page.press(ex, { value: '7' });
  assertKept(page, ex, 'exercise RPE');
  assert.match(page.html(), /value="7" selected/);
  const blk = first(page, 'data-rpe', n => n.tag === 'select' && !ids.has(n.getAttribute('data-rpe')));
  page.press(blk, { value: '8' });
  assertKept(page, blk, 'block RPE');
});

for (const [label, plan, pick] of [
  ['exercise', fmt, (n, ids) => ids.has(n.getAttribute('data-opennote'))],
  ['block footer', fmt, (n, ids) => !ids.has(n.getAttribute('data-opennote'))],
  ['one-exercise block footer', oneEx, n => n.getAttribute('data-opennote') === 'blk']
]) {
  test(`+ note (${label}) keeps the place and focuses its textarea without scrolling`, async () => {
    const page = await at(plan);
    const ids = exIds(page);
    const open = first(page, 'data-opennote', n => pick(n, ids));
    const id = page.find(open).getAttribute('data-opennote');
    page.press(open);
    assertKept(page, '#note-' + id, '+ note');
  });
}

test('+ note scrolls only when its textarea is off-screen, and by the minimum', async () => {
  const bottom = await at(fmt);
  // innerHeight 780, 8px breathing room: a box at 900..960 needs 188px.
  bottom.setLayout(n => n.tag === 'textarea' ? { top: 900, bottom: 960 } : { top: 300, bottom: 340 });
  bottom.press(first(bottom, 'data-opennote'));
  assert.equal(bottom.window.scrollY, Y + 188);
  assert.deepEqual(bottom.window.scrolls.filter(s => s[0] === 'by'), [['by', 0, 188]]);

  // Too tall for the room: its top comes into view, not its bottom.
  const tall = await at(fmt);
  tall.setLayout(n => n.tag === 'textarea' ? { top: 700, bottom: 1700 } : { top: 300, bottom: 340 });
  tall.press(first(tall, 'data-opennote'));
  assert.equal(tall.window.scrollY, Y + 700 - 8);
});

test('set, skip, movement and round ticks keep the place and the focus', async () => {
  for (const [attr, plan] of [['data-set-done', sets], ['data-skip', sets],
                              ['data-mv-check', warm], ['data-round-check', warm]]) {
    const page = await at(plan);
    const box = first(page, attr);
    page.press(box, { checked: true });
    assert.equal(page.find(box).checked, true, attr + ': ticked');
    assertKept(page, box, attr + ' tick');
    page.press(box, { checked: false });
    assertKept(page, box, attr + ' un-tick');
  }
});

test('session Start / Pause and Reset keep the place; Reset hands focus to Start', async () => {
  const page = await at(fmt);
  page.press('#toggle');
  assertKept(page, '#toggle', 'session Start');
  page.press('#toggle');
  assertKept(page, '#toggle', 'session Pause');
  page.press('#reset');
  assert.equal(page.find('#reset').hidden, true);
  assertKept(page, '#toggle', 'session Reset');
});

test('Log workout while the session timer or a stopwatch runs keeps the place behind the sheet', async () => {
  for (const start of ['#toggle', 'sw']) {
    const page = await at(fmt);
    page.press(start === 'sw' ? first(page, 'data-sw', n => n.getAttribute('data-sw') === 'go') : start);
    page.press('#log');
    assert.doesNotMatch(page.html(), /btn-timer running|sw-go running/, 'Log paused it');
    assertKept(page, '#log', 'Log workout with ' + start + ' running');
    assert.notEqual(globalThis.document.getElementById('digest').textContent, '', 'the sheet opened');
  }
});

test('keeping the place adds no saves and no renders', async () => {
  // The same + set, once as a tap (focused) and once as a programmatic click
  // (nothing focused): the focus handling must not cost anything extra.
  const tap = await at(fmt);
  const add = first(tap, 'data-add');
  const s0 = tap.saves(), r0 = tap.renders();
  tap.press(add);
  const tapSaves = tap.saves() - s0;
  assert.equal(tap.renders() - r0, 1, 'one press, one render');

  const click = await at(fmt);
  const s1 = click.saves(), r1 = click.renders();
  click.click({ hooks: { '[data-add]': { add: click.find(add).getAttribute('data-add') } } });
  assert.equal(tapSaves, click.saves() - s1);
  assert.equal(click.renders() - r1, 1);
  assert.equal(click.active(), globalThis.document.body, 'nothing focused stays unfocused');
  assert.equal(click.window.scrollY, Y);

  // A + note tap: one render, and focusing the textarea saves nothing.
  const note = await at(fmt);
  const s2 = note.saves(), r2 = note.renders();
  note.press(first(note, 'data-opennote'));
  assert.equal(note.renders() - r2, 1, '+ note: one render');
  assert.equal(note.saves() - s2, 0, '+ note: nothing to save');
});

test('a re-focused control pushed off-screen is revealed by the minimum', async () => {
  const page = await at(fmt);
  const add = first(page, 'data-add');
  page.setLayout(n => n.getAttribute('data-add') ? { top: 760, bottom: 800 } : { top: 300, bottom: 340 });
  page.press(add);
  assert.equal(page.window.scrollY, Y + 28);
});

test('going home is navigation: no scroll restore; library re-renders keep focus', async () => {
  const page = await at(fmt);
  page.press('#home');
  await new Promise(r => setTimeout(r, 0));
  assert.match(page.html(), /Your workouts/);
  assert.ok(!page.window.scrolls.some(s => s[0] === 'to' && s[2] === Y), 'home does not restore the scroll');

  page.window.scrollY = Y;
  const ask = first(page, 'data-ask-remove');
  const id = page.find(ask).getAttribute('data-ask-remove');
  page.press(ask);
  assertKept(page, sel({ 'data-remove': id }), 'ask remove');
  page.press(sel({ 'data-cancel-remove': id }));
  assertKept(page, sel({ 'data-ask-remove': id }), 'keep');
});
