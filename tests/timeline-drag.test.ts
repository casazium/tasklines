// Task timeline step 3: changing a task's dates by dragging a bar's ends (or from its ⋯ menu).
// Each change must be one ordinary single-date edit, so the last tests apply them to real lines
// through the same write path every edit uses and check nothing else on the line moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barFor, dragDays, dragEdit, editableField, moveBarEdit, pickEdit, timelineChoices, type Bar } from '../src/timeline.ts';
import { parseTaskLine } from '../src/parser.ts';
import { editInContent, splitLines } from '../src/writeback.ts';
import { addDays } from '../src/query.ts';
import type { EditOptions } from '../src/edit.ts';

const OPTS: EditOptions = { today: '2026-12-01', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };
const bar = (o: Partial<Bar>): Bar => ({ shape: 'bar', from: '2026-12-02', to: '2026-12-09', fromField: 'start', toField: 'due', finished: false, problems: [], ...o });
const ms = (field: Bar['toField'], date: string, o: Partial<Bar> = {}): Bar => bar({ shape: 'milestone', from: date, to: date, fromField: field, toField: field, ...o });

// ---- Which end edits which field ----

test('a bar: the start end edits start (or scheduled), the finish end edits due', () => {
	assert.equal(editableField(bar({}), 'start'), 'start');
	assert.equal(editableField(bar({ fromField: 'scheduled' }), 'start'), 'scheduled');
	assert.equal(editableField(bar({}), 'end'), 'due');
	for (const f of ['start', 'scheduled', 'due'] as const) {
		assert.equal(editableField(ms(f, '2026-12-05'), 'start'), f, `milestone ${f}`);
		assert.equal(editableField(ms(f, '2026-12-05'), 'end'), f);
	}
});

test('finished tasks and flagged dates cannot be dragged', () => {
	assert.equal(editableField(bar({ finished: true }), 'start'), null);
	assert.equal(editableField(bar({ toField: 'done', finished: true }), 'end'), null);
	assert.equal(editableField(ms('done', '2026-11-20', { finished: true }), 'end'), null);
	assert.equal(editableField(ms('due', '2026-12-05', { problems: ['start-after-end'] }), 'end'), null);
	assert.equal(editableField(ms('due', '2026-12-05', { problems: ['not-a-real-date'] }), 'end'), null);
	assert.deepEqual(timelineChoices(bar({ finished: true })), []);
	assert.deepEqual(timelineChoices(ms('due', '2026-12-05', { problems: ['start-after-end'] })), []);
});

// ---- Pixels to days ----

test('drag distance in whole days, rounding to the nearest day', () => {
	assert.equal(dragDays(0, 28), 0);
	assert.equal(dragDays(13, 28), 0, 'less than half a day');
	assert.equal(dragDays(15, 28), 1);
	assert.equal(dragDays(-15, 28), -1);
	assert.equal(dragDays(280, 28), 10);
	assert.equal(dragDays(70, 10), 7);
	assert.equal(dragDays(-3, 3), -1);
	assert.ok(Object.is(dragDays(-1, 28), 0), 'never -0');
});

test('right to left: dragging left moves later', () => {
	assert.equal(dragDays(-56, 28, true), 2);
	assert.equal(dragDays(56, 28, true), -2);
});

test('nonsense input moves nothing', () => {
	for (const [dx, w] of [[NaN, 28], [Infinity, 28], [50, 0], [50, -5], [50, NaN]]) assert.equal(dragDays(dx as number, w as number), 0, `${dx} / ${w}`);
});

// ---- Drag edits ----

test('moving each end of a bar', () => {
	assert.deepEqual(dragEdit(bar({}), 'start', -2), { kind: 'date', field: 'start', value: '2026-11-30' });
	assert.deepEqual(dragEdit(bar({}), 'start', 3), { kind: 'date', field: 'start', value: '2026-12-05' });
	assert.deepEqual(dragEdit(bar({}), 'end', 5), { kind: 'date', field: 'due', value: '2026-12-14' });
	assert.deepEqual(dragEdit(bar({}), 'end', -4), { kind: 'date', field: 'due', value: '2026-12-05' });
	assert.deepEqual(dragEdit(bar({ fromField: 'scheduled' }), 'start', 1), { kind: 'date', field: 'scheduled', value: '2026-12-03' });
});

test('an end never passes the other: it stops on the same day', () => {
	assert.deepEqual(dragEdit(bar({}), 'start', 30), { kind: 'date', field: 'start', value: '2026-12-09' }, 'start stops at due');
	assert.deepEqual(dragEdit(bar({}), 'end', -30), { kind: 'date', field: 'due', value: '2026-12-02' }, 'due stops at start');
	assert.deepEqual(dragEdit(bar({}), 'start', 7), { kind: 'date', field: 'start', value: '2026-12-09' }, 'exactly onto the end');
});

test('a milestone moves its one date, either way, any distance', () => {
	assert.deepEqual(dragEdit(ms('due', '2026-12-21'), 'end', -10), { kind: 'date', field: 'due', value: '2026-12-11' });
	assert.deepEqual(dragEdit(ms('due', '2026-12-21'), 'start', 3), { kind: 'date', field: 'due', value: '2026-12-24' }, 'either end moves it');
	assert.deepEqual(dragEdit(ms('start', '2026-12-14'), 'end', 1), { kind: 'date', field: 'start', value: '2026-12-15' });
});

test('month, year and leap-day boundaries', () => {
	assert.deepEqual(dragEdit(ms('due', '2026-12-31'), 'end', 1), { kind: 'date', field: 'due', value: '2027-01-01' });
	assert.deepEqual(dragEdit(ms('due', '2028-02-28'), 'end', 1), { kind: 'date', field: 'due', value: '2028-02-29' });
	assert.deepEqual(dragEdit(ms('due', '2026-02-28'), 'end', 1), { kind: 'date', field: 'due', value: '2026-03-01' });
	assert.deepEqual(dragEdit(ms('due', '2026-03-01'), 'end', -1), { kind: 'date', field: 'due', value: '2026-02-28' });
});

test('no edit for no movement, a fractional day, or a clamp that changes nothing', () => {
	assert.equal(dragEdit(bar({}), 'end', 0), null);
	assert.equal(dragEdit(bar({}), 'end', 0.5), null);
	assert.equal(dragEdit(bar({ from: '2026-12-09', to: '2026-12-09', shape: 'milestone', fromField: 'due' }), 'end', 0), null);
	assert.equal(dragEdit(bar({ from: '2026-12-08', to: '2026-12-09' }), 'start', 1)?.value, '2026-12-09');
	assert.equal(dragEdit(bar({ from: '2026-12-09', to: '2026-12-09' }), 'start', 5), null, 'already at the end: nothing to do');
});

// ---- Picking a date ----

test('picking a date for an end', () => {
	assert.deepEqual(pickEdit(bar({}), 'end', '2026-12-20'), { edit: { kind: 'date', field: 'due', value: '2026-12-20' } });
	assert.deepEqual(pickEdit(bar({}), 'start', '2026-12-09'), { edit: { kind: 'date', field: 'start', value: '2026-12-09' } }, 'onto the end is fine');
	assert.deepEqual(pickEdit(ms('due', '2026-12-21'), 'end', '2027-01-02'), { edit: { kind: 'date', field: 'due', value: '2027-01-02' } });
	assert.equal(pickEdit(bar({}), 'end', '2026-12-09'), null, 'the same date: nothing to do');
});

test('picking a date that would cross the other end, or is not a date, is refused with a reason', () => {
	assert.deepEqual(pickEdit(bar({}), 'start', '2026-12-10'), { refused: 'The start would be after the due date.' });
	assert.deepEqual(pickEdit(bar({}), 'end', '2026-12-01'), { refused: 'The due date would be before the start.' });
	assert.deepEqual(pickEdit(bar({}), 'end', '2026-11-31'), { refused: 'That isn’t a real date.' });
	assert.deepEqual(pickEdit(bar({}), 'end', ''), { refused: 'That isn’t a real date.' });
	assert.deepEqual(pickEdit(bar({ finished: true }), 'end', '2026-12-20'), { refused: 'This task’s dates can only be changed in the note.' });
});

// ---- The ⋯ menu ----

test('menu for a bar: nudge each end, push the due date a week, or pick', () => {
	assert.deepEqual(timelineChoices(bar({})).map((c) => c.label), ['Start one day earlier', 'Start one day later', 'Due one day earlier', 'Due one day later', 'Due one week later', 'Move one day earlier', 'Move one day later', 'Move one week later', 'Pick start date…', 'Pick due date…']);
	assert.deepEqual(timelineChoices(bar({ fromField: 'scheduled' })).map((c) => c.label)[0], 'Scheduled one day earlier');
});

test('menu for a one-day-apart bar still offers both nudges, which meet in the middle', () => {
	const tight = bar({ from: '2026-12-08', to: '2026-12-09' });
	const labels = timelineChoices(tight).map((c) => c.label);
	assert.ok(labels.includes('Start one day later') && labels.includes('Due one day earlier'));
});

test('menu for a milestone', () => {
	assert.deepEqual(timelineChoices(ms('due', '2026-12-21')).map((c) => c.label), ['One day earlier', 'One day later', 'One week later', 'Pick a date…']);
});

test('every menu move is a real edit', () => {
	for (const b of [bar({}), bar({ fromField: 'scheduled' }), ms('due', '2026-12-21'), ms('start', '2026-12-14'), bar({ from: '2026-12-08', to: '2026-12-09' })]) {
		for (const c of timelineChoices(b)) if (!c.pick) assert.ok(c.end === 'both' ? moveBarEdit(b, c.days ?? 0) : dragEdit(b, c.end, c.days ?? 0), `${c.label} on ${JSON.stringify(b)}`);
	}
});

// ---- Applied to real lines through the write path ----

const LINES = [
	'- [ ] Draft the spec 🛫 2026-12-02 📅 2026-12-09',
	'- [ ] Review ⏳ 2026-12-02 📅 2026-12-09 ⏫',
	'- [ ] Build [start:: 2026-12-02] [due:: 2026-12-09] [owner:: Sam]',
	'- [ ] Mixed 🛫 2026-12-02 [due:: 2026-12-09]',
	'- [ ] Water 🔁 every week 🛫 2026-12-02 📅 2026-12-09',
	'> - [ ] In a callout 🛫 2026-12-02 📅 2026-12-09 ^blk',
	'\t- [/] Subtask [start:: 2026-12-02] [due:: 2026-12-09] #tag',
	'- [ ] Launch day 📅 2026-12-21 ⛔ spec',
	'- [ ] Just a start 🛫 2026-12-14',
	'- [ ] Same day start and due 🛫 2026-12-09 📅 2026-12-09',
	'- [ ] Same day [scheduled:: 2026-12-09] [due:: 2026-12-09]',
];

test('drags written through the real edit path: only the dragged date changes, in the line’s own format', () => {
	for (const line of LINES) {
		const before = parseTaskLine(line);
		assert.ok(before);
		const b = barFor(before);
		assert.ok(b, line);
		for (const end of ['start', 'end'] as const) {
			for (const days of [-3, -1, 1, 2, 10]) {
				const edit = dragEdit(b, end, days);
				if (!edit) continue;
				const r = editInContent(`# Note\r\n${line}\r\ntail`, { line: 1, raw: line }, edit, OPTS);
				assert.ok(r.ok, `${line} ${end} ${days}: ${r.ok ? '' : r.detail}`);
				const lines = splitLines(r.content);
				assert.deepEqual([lines[0], lines[2]], [{ text: '# Note', eol: '\r\n' }, { text: 'tail', eol: '' }], 'other lines untouched');
				const after = parseTaskLine(lines[1]?.text ?? '');
				assert.ok(after);
				const nb = barFor(after);
				assert.ok(nb);
				assert.equal(after[edit.field], edit.value, 'the dragged date landed');
				for (const k of ['text', 'status', 'priority', 'recurrence', 'blockId', 'tags', 'dependsOn', 'format', 'indent', 'marker'] as const) assert.deepEqual(after[k], before[k], `${k} unchanged`);
				for (const f of ['start', 'scheduled', 'due'] as const) if (f !== edit.field) assert.equal(after[f], before[f], `${f} unchanged`);
				assert.deepEqual(nb.problems, [], 'a drag never creates a flagged date');
				assert.ok(nb.from <= nb.to);
			}
		}
	}
});

test('random bars and drags: always well-formed, never past the other end', () => {
	let seed = 21;
	const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	for (let n = 0; n < 5000; n++) {
		const from = addDays('2026-12-01', Math.floor((r() - 0.5) * 800));
		const len = Math.floor(r() * 30);
		const b: Bar = len === 0 ? ms((['start', 'scheduled', 'due'] as const)[Math.floor(r() * 3)] ?? 'due', from) : bar({ from, to: addDays(from, len), fromField: r() < 0.5 ? 'start' : 'scheduled' });
		const end = r() < 0.5 ? 'start' : 'end';
		const days = Math.floor((r() - 0.5) * 100);
		const e = dragEdit(b, end, days);
		if (!e) continue;
		if (b.shape === 'milestone') {
			assert.equal(e.value, addDays(b.from, days));
			continue;
		}
		const nf = end === 'start' ? e.value : b.from;
		const nt = end === 'end' ? e.value : b.to;
		assert.ok(nf <= nt, `${JSON.stringify(b)} ${end} ${days} → ${e.value}`);
		const target = end === 'start' ? addDays(b.from, days) : addDays(b.to, days);
		assert.ok(e.value === target || e.value === (end === 'start' ? b.to : b.from), 'moved as far as asked, or stopped at the other end');
	}
});

// ---- A start and due on the same day: a diamond with two dates (found by a planted bug) ----

test('a same-day start and due drags like a one-day bar: earlier moves the start, later the due', () => {
	const b = barFor(parseTaskLine('- [ ] Same day 🛫 2026-12-09 📅 2026-12-09')!)!;
	assert.equal(b.shape, 'milestone');
	assert.deepEqual([b.fromField, b.toField], ['start', 'due']);
	assert.deepEqual(dragEdit(b, 'start', -2), { kind: 'date', field: 'start', value: '2026-12-07' });
	assert.deepEqual(dragEdit(b, 'end', 3), { kind: 'date', field: 'due', value: '2026-12-12' });
	assert.equal(dragEdit(b, 'end', -2), null, 'the due date never moves before the start');
	assert.equal(dragEdit(b, 'start', 2), null, 'the start never moves after the due date');
});

test('its menu offers both dates, never one that would cross the other', () => {
	const b = barFor(parseTaskLine('- [ ] Same day 🛫 2026-12-09 📅 2026-12-09')!)!;
	assert.deepEqual(timelineChoices(b).map((c) => c.label), ['Start one day earlier', 'Due one day later', 'Due one week later', 'Move one day earlier', 'Move one day later', 'Move one week later', 'Pick start date…', 'Pick due date…']);
	assert.deepEqual(pickEdit(b, 'end', '2026-12-05'), { refused: 'The due date would be before the start.' });
	assert.deepEqual(pickEdit(b, 'start', '2026-12-05'), { edit: { kind: 'date', field: 'start', value: '2026-12-05' } });
});

// ---- Moving a whole bar (step 4) ----

test('a whole bar moves both dates by the same days, in one edit', () => {
	assert.deepEqual(moveBarEdit(bar({}), 3), { kind: 'dates', changes: [{ field: 'start', value: '2026-12-05' }, { field: 'due', value: '2026-12-12' }] });
	assert.deepEqual(moveBarEdit(bar({ fromField: 'scheduled' }), -2), { kind: 'dates', changes: [{ field: 'scheduled', value: '2026-11-30' }, { field: 'due', value: '2026-12-07' }] });
	assert.deepEqual(moveBarEdit(bar({ from: '2026-12-30', to: '2027-01-02' }), 7), { kind: 'dates', changes: [{ field: 'start', value: '2027-01-06' }, { field: 'due', value: '2027-01-09' }] }, 'across a year end, length kept');
});

test('a same-day start and due moves as a pair', () => {
	const b = barFor(parseTaskLine('- [ ] Same day 🛫 2026-12-09 📅 2026-12-09')!)!;
	assert.deepEqual(moveBarEdit(b, 1), { kind: 'dates', changes: [{ field: 'start', value: '2026-12-10' }, { field: 'due', value: '2026-12-10' }] });
});

test('no whole-bar move for single-date diamonds, finished or flagged tasks, or zero days', () => {
	assert.equal(moveBarEdit(ms('due', '2026-12-21'), 3), null, 'a single date already drags whole');
	assert.equal(moveBarEdit(bar({ finished: true }), 3), null);
	assert.equal(moveBarEdit(ms('due', '2026-12-05', { problems: ['start-after-end'] }), 3), null);
	assert.equal(moveBarEdit(bar({ problems: ['not-a-real-date'] }), 3), null);
	assert.equal(moveBarEdit(bar({}), 0), null);
	assert.equal(moveBarEdit(bar({}), 1.5), null);
	assert.ok(!timelineChoices(ms('due', '2026-12-21')).some((c) => c.end === 'both'), 'no Move items on a single-date diamond');
});

test('whole-bar moves written to real lines: both dates shift, the length stays, nothing else moves', () => {
	for (const line of LINES) {
		const before = parseTaskLine(line)!;
		const b = barFor(before)!;
		for (const days of [-30, -1, 1, 7, 365]) {
			const m = moveBarEdit(b, days);
			if (!m) continue;
			const r = editInContent(`# Note\r\n${line}\r\ntail`, { line: 1, raw: line }, m, OPTS);
			assert.ok(r.ok, `${line} ${days}: ${r.ok ? '' : r.detail}`);
			const out = splitLines(r.content);
			assert.deepEqual([out[0], out[2]], [{ text: '# Note', eol: '\r\n' }, { text: 'tail', eol: '' }]);
			const after = parseTaskLine(out[1]?.text ?? '')!;
			const nb = barFor(after)!;
			assert.equal(nb.from, addDays(b.from, days));
			assert.equal(nb.to, addDays(b.to, days));
			for (const k of ['text', 'status', 'priority', 'recurrence', 'blockId', 'tags', 'dependsOn', 'format', 'indent', 'marker'] as const) assert.deepEqual(after[k], before[k], `${k} unchanged`);
			assert.deepEqual(nb.problems, []);
		}
	}
});

test('random whole-bar moves keep the bar’s length exactly', () => {
	let seed = 33;
	const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	for (let n = 0; n < 5000; n++) {
		const from = addDays('2026-12-01', Math.floor((r() - 0.5) * 800));
		const b = bar({ from, to: addDays(from, 1 + Math.floor(r() * 40)), fromField: r() < 0.5 ? 'start' : 'scheduled' });
		const days = Math.floor((r() - 0.5) * 400);
		const m = moveBarEdit(b, days);
		if (days === 0) {
			assert.equal(m, null);
			continue;
		}
		assert.ok(m);
		const [a, z] = m.changes;
		assert.equal(a?.field, b.fromField);
		assert.equal(z?.field, 'due');
		assert.equal(a?.value, addDays(b.from, days));
		assert.equal(z?.value, addDays(b.to, days));
	}
});
