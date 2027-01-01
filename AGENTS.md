# AGENTS.md — WODin

Rules for any coding agent (Grok Build, Claude Code, Codex) or person changing WODin's code.
To *drive* WODin (write a workout, read a result), read [`AGENT.md`](AGENT.md) instead.

- **What this app does:** Turns a structured workout (JSON) into a phone-first PWA the
  athlete logs against, then emits what they actually did as structured data an agent can
  read. The protocol — `AGENT.md` plus the two schemas — is the actual product; the PWA is
  the reference implementation and the CLI is convenience. Replaces a Google Apps Script +
  Sheets original that only Apps Script could drive.
- **Live:** https://beachmonkey-ai.github.io/WODin/
- **Model:** vanilla (no bundler, no framework, no runtime deps; `sharp` is dev-only for icons)
- **Token deviations from app-template:** `--accent` is `#cdf24a` (lime), ground is `#0d1011`
  with a faint green bias. Dark-committed on purpose — no light theme, no
  `prefers-color-scheme` block. The original app was dark and this lives in a garage gym.
  Type is Barlow Condensed / Barlow / JetBrains Mono rather than the template default.

## Things that aren't obvious from the code

- **There is no published npm package.** `package.json` is `private: true` and was never
  published, so never write `npx wodin` in docs — that name on npm belongs to an unrelated
  package and would run someone else's code. Every documented command is `node cli/wodin.mjs`
  from a clone.

- **Odin's taxonomy is load-bearing.** A **set** is one prescription row (`Set 1`, `Set 2`);
  an **exercise** is the movement containing them. The athlete's note attaches to the
  *exercise*, one per movement. This was gotten wrong once — an earlier pass put notes on
  the row — so don't "fix" it back.
- **`kind` cannot be inferred.** Which fields to draw can't be derived from which plan values
  are non-null, because a field the athlete is meant to fill is null in the plan too. Agents
  must set it; `wodin validate` fails without it.
- **`load: 0` vs `loadType: "bodyweight"`.** Never put "Bodyweight" in a movement title;
  the modifier goes in `cue`. A `weight_reps` lift with a natural weight progression ahead
  (ring row, a pull-up that will later take weight) uses `"load": 0` so the load field
  stays open for absolute weight. Unweighted work that does not progress to absolute load
  (band pull-aparts, activation) stays `"loadType": "bodyweight"` and renders as `BW`.
  The original app showed `0 × 12` for those bands, which is the wart `loadType` still
  replaces — do not switch bands back to `load: 0`.
- **Prefill rule:** prescribed values (load, reps, distance, pace) prefill; subjective values
  (session RPE, notes, summary) start blank with the Rx shown only as a ghost hint. Never
  prefill RPE — an answered 7 and a defaulted 7 must stay distinguishable in the result.
- **`log` in a result is complete, not sparse.** Every non-skipped set appears, including
  `asPlanned: true` ones. Absence means skipped, never compliance.
- **Listeners bind once, outside `render()`.** `render()` replaces `#app`'s innerHTML but not
  the element, so binding inside it stacks a listener per render — one tap then fires all of
  them. That shipped once and added hundreds of rows per click.
- **A press never moves the page; `keepPlace()` in `renderWorkout` / `renderLibrary` sees
  to it.** Rebuilding `#app` while the tapped control has focus made Chromium's scroll
  anchoring drop the page to the top (every button, the RPE selects, stopwatch, Log with
  a timer running). So every in-page render blurs first, restores `scrollX/Y` if it moved,
  and re-focuses the same control (`controlKey`: id, else its `data-*` hook) with
  `preventScroll`, or a neighbour when it went (`nearbyKey`: × set → that `+ set`,
  Reset → Start). Don't blur per handler again; that's how most controls were missed.
  Navigation (`route`) passes `{ fresh: true }`. New fields are focused with
  `focusInPlace` (no scroll-into-view, then the minimal `reveal` below the sticky bar and
  above the keyboard). `test/scroll-jump.test.mjs` taps every control through a stub
  that models the jump; the stub has no sticky bar, so check bar changes in a browser.
- **Every path is relative.** Prod (`/`) and PR previews (`/preview/pr-<N>/`) share one build
  output. Don't introduce root-absolute paths; that's the bug app-template exists to avoid.
- **The URL fragment is the transport.** `#w=` is deflate-raw + base64url, `#wj=` is plain
  base64url JSON. A fragment never reaches a server, so workouts aren't uploaded anywhere.
  Measured link lengths run from about 0.5 KB (minimal) to about 2 KB (format-test).
- **Offline is a requirement, not a nice-to-have.** Gyms have no signal. Nothing in the
  logging path may need the network after first load.
- **`sink` is public**, so the documented auth pattern is a **per-workout Bearer token** —
  bound to one `workoutId`, ~72h (athletes log late; expiry at the rack is the worst
  failure), single use. Bearer is what GrokBot and similar hosts actually speak, so
  steering people away from it was the wrong advice; scoping the token is the right one.
  A leaked link then costs one forged log rather than a standing credential.
  `wodin validate` warns on credential-shaped headers but deliberately does not fail —
  we can't prevent it, and a hard error would just get worked around.
- **`sink.mode: "blind"`** exists so an endpoint that knows nothing about CORS still works
  with zero server changes — no-cors POST, no preflight, opaque response. The UI must keep
  saying "delivery not confirmed"; never report success from a response we can't read.
- **The manifest carries no `orientation` lock.** It briefly had `"orientation":
  "portrait"`. Installed (standalone) apps honor that lock; a browser tab never
  does. On a wide/unfolded dual-screen phone that meant the installed PWA was
  held to a narrow portrait viewport while the same page in a browser tab spanned
  the full width — so the wide-viewport `--ui-scale` steps in `src/app.css` never
  matched in the installed app even though they matched in the tab. Don't
  reintroduce an orientation lock without checking it against that scaling.

- **Never report a send failure we cannot observe.** A cors-mode `fetch` rejects identically
  whether the request never left or it landed and the response merely omitted
  `Access-Control-Allow-Origin` — a very common server-side miss, since people set it on the
  preflight and forget the POST. WODin shipped claiming "Send failed" there, while payloads
  were arriving fine; a real smoke test caught it. Only `navigator.onLine === false` lets us
  say "nothing sent". Everything else that throws is "Sent — delivery not confirmed".

- **The round check rule lives in `src/format.js`, nowhere else.** Round done == all its
  movements done, and the reverse. `setRoundDone` / `setMovementDone` / `checkRound` /
  `checkMovement` each return a round with both sides already in sync — main.js only decides
  when to call them. Don't set `round.done` or a movement's `done` by hand in main.js; that
  is how the two drift apart.
- **AMRAP rounds are never expanded or checked.** They are unbounded, so `rounds[]` renders
  once as a read-only template, `seedRoundState` returns `[]`, and the result has no
  `rounds` — the score carries the count. `format.rounds` padding skips amrap too.
- **Footer sections key RPE and notes by section id.** A section with `rounds[]` or a score
  other than `none` gets one block footer, and its RPE/note go into the existing
  `exerciseRpe` / `notes` maps under the *section* id (RPE only when the section asks) (`sec1` … when the plan gave none).
  Per-exercise pills aren't drawn there. Don't add a separate map for them.
- **`result.sections` is canonical; the top-level `score` / `optional` / `modifiers` /
  `rounds` are a mirror** that exists only when exactly one section has an entry. Consumers
  reading the top level break on a two-scored-section plan — point them at `sections`.
  `optional` holds only pills that were on; `modifiers` holds every modifier as a bool.
- **Go through `roundsOf(section)`, never `section.rounds`.** A tabata/emom with
  `format.rounds` + `exercises` and no `rounds[]` derives one template round from the
  exercises' *first* sets (`isDerivedRounds`), padded to N by `expandRounds`. Its exercises
  are drawn as rounds, not set rows, and write **no** `log` entries — the one exception to
  complete-not-sparse; `sections[id].rounds` is the record. Chippers and `intervals` are
  never derived. Round ticks are optional; never validate them for completeness.
- **RPE policy lives in `sectionRpePolicy` / `sessionRpePolicy`.** `benchmark: girl|hero`
  assumes 11; `rpe: ask|hide|1–11` overrides it; a session assumes 11 only when every
  section is a benchmark. Assumed means *no pill* (prefill rule) and `rpe` + `rpeAssumed:
  true` in the result — never in `exerciseRpe`, never in the top-level mirror. 11 is off the
  1–10 scale on purpose; result.schema allows it only with `rpeAssumed`. No `rpe` and no
  `benchmark` anywhere = ask everywhere, exactly the old behaviour. A hidden or assumed
  RPE control is **not drawn at all** — never rendered-and-prefilled — and that covers the
  session select, block pills and per-exercise pills (`showExerciseRpe` is `ask` only).
- **Time inputs: auto-format ⇒ `inputmode="numeric"`, otherwise `"text"`.** 60483d8 moved
  time fields to text so Android shows a colon key. Fields in `AUTO_FORMAT_FIELDS`
  (`duration`, `pace`, `score-time`) insert their own colons via `fmtTimeDigits` /
  `fmtPaceDigits` and want the digit pad - that includes the session `f-duration`
  (key `duration`; the page timer still fills it with a plain clock string, which the
  formatter leaves alone). Nothing time-like is left as an exception. main.js derives
  both the mode (`timeMode`) and the formatter (`timeFormatterFor`) from that one list,
  so don't hard-code `mode` on a time field.
- **The section stopwatch is computed from timestamps, never ticks.** `sections[id].timer`
  is `{ running, startedAt, accMs }`, persisted with the log; elapsed is `timerElapsedMs`
  against `Date.now()` on every repaint, so reload / background / phone sleep lose nothing.
  One `runTick` interval paints the session clock and every running stopwatch and stops
  itself when nothing runs — call it after any render that might start one. Typing in the
  time field pauses it and adopts the typed value (`timerSetMs`), updating the buttons in
  place: no re-render, or focus and caret are lost. `openSheet` pauses all of them so the
  score is written. The timer never reaches the result.
- **Movement names carry no modifiers; the modifier goes in `cue`.** `Run` + cue "Outdoors",
  `Pull-up` + cue "Bodyweight" — never `Outdoor run` / `Bodyweight pull-up`. This replaced an
  earlier "state the equipment" rename that put modifiers in titles. Equipment that changes
  the lift (`Barbell deadlift`, `Kettlebell swing`, `Rowing machine row`) is still the name.
  `movementNameWarning` (shared by exercises and round movements) enforces it with
  `NAME_MODIFIER` (outdoor/indoor/bodyweight); `test/examples.test.mjs` fails if any shipped
  example breaks it, and `wodin validate` on the examples must stay warning-free.
- **`examples/format-test.json` is the teaching set, not a gallery.** Each section teaches one
  distinct shape and `test/examples.test.mjs` checks every schema addition is still shown by
  some section, that no two sections share a shape, and that the annotated blocks in
  `AGENT.md` are verbatim copies of sections. Adding an example means it must teach something
  no other does; changing one means updating its `AGENT.md` block. Tests find sections by the
  letter in their name (`byLetter('E')`), so renumbering sections means updating them.
- **The dose and checklist draw only when the plan asks.** `doseText` is null unless a
  round movement has `sets` or `sides`, and `isCheckOnly` is false unless `display:
  "checklist"` or `checkOnly` says otherwise. Every new markup fragment in `renderMovement`
  is `''` in that case, so a plan without the fields renders the old DOM byte for byte.
  Keep it that way. A `sets: N` line is one row of boxes + a `×N` badge, never N rows. A
  check-only line's result has no value fields, by design.
- **`display: "rounds"` ticks rounds, never movements.** Only on `for_time` + its own
  `rounds[]` (`isRoundsDisplay`; anywhere else validation fails and the page draws default
  rounds). Rx drawn once via `roundsPrescription`, one tick per round. Its round state is
  `{ done, movements: [] }` (the check rule's movement-less fallback), and the result round
  is `{ done, checkOnly: true }` with no movements. Never fill movements from the Rx; that
  would export values nobody logged. RPE hides by default, as for a checklist.
- **`roundDisplay: "line"` is one row and one tick per round, and logs the Rx.** `isLineDisplay`
  / `roundLineText` in format.js; the tick is a plain `data-round-check`, so `checkRound`
  marks every movement done and the *seeded* (prescribed) values are the record, in the
  same result shape as the default display. It is not `display: "rounds"`, whose rounds
  have no movements. It's rejected on amrap and with `display` rounds/checklist or `layout`
  (validate fails, page draws default rounds), and it always draws the cues-once list.
- **`roundDisplay: "list"` is "line" with a header + bullets per round.** `isListDisplay` /
  `listItemText` in format.js, `renderRoundList` in main.js. Same tick (`data-round-check`),
  same state and result as "line", same conflicts, same cues-once list. Every round draws
  its header (`Round n` / `n of N`, one tick at the right) and a `<ul class="round-items">`
  of *that round's* expanded movements, all the time — nothing collapses, so changing
  rounds (21-15-9, alternating emom, changed movements) each show their own doses. Unlike
  "line" it is **allowed on amrap** (`isAmrapList`): `renderAmrap` draws the one template as
  a read-only bullet list under "Each round", no ticks, and the amrap result is untouched.
  Keep it that way; don't add per-round ticks to an amrap.
- **A carry draws reps only when asked.** `carryAsksReps` means a `reps` key (null
  included) or `athleteFills: "reps"`, checked per exercise (any set) or per *expanded*
  round movement (so a round's `reps` counts). Without it the row is `k-carry no-reps`
  (load × distance) and the result has **no** `reps` key. Every carry in the baseline
  examples writes reps, so they're unchanged.
- **Field qualifiers: one rule for every box, in `u-fit` rows.** `loadPer` draws `/hand`
  (…) small under the load unit; an exercise's `sides` above 1 draws `/side` under the
  reps, distance and duration units (never pace). The box holds the per-side / per-hand
  value, the same value the result logs, and **no total line** is drawn (the old
  `16 (8/side)` is gone). Any `sides` above 1 reads `/side`. `fieldQualifiers` /
  `rowFits` in format.js decide; `field({ q })` draws `<span class="unit">lb<span
  class="uq">/hand</span></span>`. A row with any qualifier (decided per exercise, over
  all sets, so the columns line up) gets `u-fit`: each box draws on the label as a flex
  row, the input first and the unit block after it in flow, so the number gets exactly
  the width left and never sits under the unit. Don't go back to padding sized by
  `--uw`: that is in the input's 16px `ch`, and "lb/hand" reserved ~83px and clipped a
  prescribed 70 to nothing (the earlier `u-stack` corner-unit fix is gone too). A
  `u-fit` carry with reps, and `u-fit` cardio, put their last box on a second line
  (`row2`): three values and their units don't fit one line at 320px with the tick and
  the added-set column. u-fit rows also use a 6px column gap, even load/reps columns and
  4px between the number and its unit, so 888 lb/hand × 888 reps/side fits at 320px
  even after an added set reserves its × column. The old 1.1fr/8px grid clipped the
  "r" of "reps" in Chrome. Round movements follow the same rule with their own
  `loadPer` / `sides`. `test/field-qualifiers.test.mjs` checks 88 and 888 in every
  grid at 320/360/390px. No qualifier means no `u-fit`, `uq` or `row2`, and the markup
  is byte-identical. The one old plan this touched is `lower-b-warmup-inputs`: its
  sided reps box gains `/side`. `test/compat.test.mjs` allows exactly that row
  (`SIDES_BOX`) and leaves `baseline.json` untouched.
- **Qualifiers are highlighted, and only qualifiers.** `.uq` and the text `.qual` span
  are `var(--accent)` at weight 600 (500 in the mono `.mv-rx`, which has no 600 face) —
  color and weight only, never size or spacing; the unit beside it stays ghosted.
  Barlow 600's widest qualifier is 0.543em/char, inside the geometry test's 0.55em.
  In text, main.js's `qualHtml` escapes a dose and wraps `/side|hand|arm|leg|bell`
  after a non-space; `partHtml` / `partsHtml` draw format.js's `[name, dose]` pairs
  (`roundSummaryParts`, `roundLineParts`, `listItemParts`) so a **name is never
  wrapped** ("Side/side shuffle"), and cues and notes never go through it. The plain
  `roundSummary` / `roundLineText` / `listItemText` are those pairs joined, so digest,
  copy, share and result are unchanged. The sided warm-ups' `1 × 3/side` dose is the
  second compat allowance (`QUAL_TEXT`): unwrapping the spans gives the baseline back.
  `test/fixtures/qualifier-text.json` shows every text spot.
- **The cues-once list is plain lines.** `.cues-once .round.template .round-body` drops
  the rail and indent; the AMRAP / display "rounds" templates keep theirs. It has **no
  "Cues" caption** (removed on purpose; the names and cues speak for themselves) — the
  "Rounds" caption below it stays.
- **Round movements are never written to `log`.** `log` stays sets-only (`"exId.setId"`) so
  the complete-not-sparse rule and `asPlanned` keep meaning what they mean. Exercises in a
  formatted section (Murph) still log their sets there as usual.
- **`src/format.js` is DOM-free and imported by three things:** main.js, the CLI validator
  (`validateFormat`, `movementNameWarning`) and the tests. Keep it that way — no DOM, no
  imports of its own. `wodin render` inlines main.js's `./x.js` imports by regex and dies on
  anything it can't inline; a new module must work with that inliner **and** be added to the
  `SHELL` precache list in `public/sw.js`, or the installed app breaks offline.
- **`wodin serve` serves the source tree, not `dist/`** — no build step, so it shows edits
  immediately but never proves the build. Opened from another device over LAN it's plain
  http, which is not a secure context: no service worker, no clipboard write, no Web Share.
  Those failures there are expected, not bugs; test them on localhost or the Pages preview.
- **`test/snapshots/baseline.json` is main's output, not this branch's.** `test/compat.test.mjs`
  renders every pre-existing example (markup, digest, result, ticked, and with the session
  timer, stopwatches and set rest clock running) and compares it byte for byte with a capture
  taken from main *before* the layout / cues / rest / sides / loadUnit / style fields landed.
  Those fields are strictly additive: each new markup fragment is `''` when its field is
  absent. Never regenerate the baseline to make a diff go away — a diff there means an old
  plan now draws or logs differently. Regenerate only from a main checkout, and only when a
  deliberate change to old plans has been agreed.
- **`npm test` is `node --test "test/*.test.mjs"`** — node:test, no deps. The glob is quoted
  so node expands it rather than the shell, which keeps it working in PowerShell and cmd —
  but node only expands it on Node 21+ (CI uses 22; `engines` says `>=21`). On Node 20 it
  fails with "Could not find ... test/*.test.mjs".
