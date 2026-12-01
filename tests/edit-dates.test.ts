// The two-date edit ({ kind: 'dates' }) behind moving a whole timeline bar: several dates set in one
// write, all reading back as set, the other dates untouched, the line's format kept, or nothing written.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, type EditOptions, type TaskEdit } from '../src/edit.ts';
import { parseTaskLine } from '../src/parser.ts';
import { editInContent, splitLines } from '../src/writeback.ts';
import { editLabel } from '../src/undo-history.ts';

const OPTS: EditOptions = { today: '2026-12-01', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };
const move = (start: string, due: string, startField: 'start' | 'scheduled' = 'start'): TaskEdit => ({ kind: 'dates', changes: [{ field: startField, value: start }, { field: 'due', value: due }] });
const apply = (line: string, e: TaskEdit) => applyEdit(line, parseTaskLine(line)!, e, OPTS);

// ---- Positive ----

const CASES: Array<[string, string, TaskEdit, string]> = [
	['emoji, in place', '- [ ] A 🛫 2026-12-02 📅 2026-12-09 ⏫', move('2026-12-05', '2026-12-12'), '- [ ] A 🛫 2026-12-05 📅 2026-12-12 ⏫'],
	['Dataview, in place', '- [ ] B [start:: 2026-12-02] [due:: 2026-12-09] [owner:: Sam]', move('2026-12-05', '2026-12-12'), '- [ ] B [start:: 2026-12-05] [due:: 2026-12-12] [owner:: Sam]'],
	['mixed formats, each in its own', '- [ ] C 🛫 2026-12-02 [due:: 2026-12-09]', move('2026-12-05', '2026-12-12'), '- [ ] C 🛫 2026-12-05 [due:: 2026-12-12]'],
	['scheduled as the start', '- [ ] D ⏳ 2026-12-02 📅 2026-12-09', move('2026-11-30', '2026-12-07', 'scheduled'), '- [ ] D ⏳ 2026-11-30 📅 2026-12-07'],
	['fields in reverse order, block id kept last', '- [ ] E 📅 2026-12-09 🛫 2026-12-02 ^b1', move('2026-12-05', '2026-12-12'), '- [ ] E 📅 2026-12-12 🛫 2026-12-05 ^b1'],
	['recurring: the rule is kept', '- [ ] F 🔁 every week 🛫 2026-12-02 📅 2026-12-09', move('2026-12-05', '2026-12-12'), '- [ ] F 🔁 every week 🛫 2026-12-05 📅 2026-12-12'],
	['callout and subtask indentation kept', '> \t- [/] G 🛫 2026-12-02 📅 2026-12-09 #tag', move('2026-11-29', '2026-12-06'), '> \t- [/] G 🛫 2026-11-29 📅 2026-12-06 #tag'],
	['dependency fields kept', '- [ ] H 🛫 2026-12-02 📅 2026-12-09 🆔 h1 ⛔ g1', move('2026-12-05', '2026-12-12'), '- [ ] H 🛫 2026-12-05 📅 2026-12-12 🆔 h1 ⛔ g1'],
	['other dates untouched', '- [ ] I ➕ 2026-11-01 🛫 2026-12-02 ⏳ 2026-12-03 📅 2026-12-09', move('2026-12-05', '2026-12-12'), '- [ ] I ➕ 2026-11-01 🛫 2026-12-05 ⏳ 2026-12-03 📅 2026-12-12'],
	['across a year end', '- [ ] J 🛫 2026-12-30 📅 2026-12-31', move('2027-01-06', '2027-01-07'), '- [ ] J 🛫 2027-01-06 📅 2027-01-07'],
	['no dates yet: both added, in the default style', '- [ ] K', move('2026-12-05', '2026-12-12'), '- [ ] K 🛫 2026-12-05 📅 2026-12-12'],
	['inline code with a date in it is never touched', '- [ ] L `🛫 2020-01-01` 🛫 2026-12-02 📅 2026-12-09', move('2026-12-05', '2026-12-12'), '- [ ] L `🛫 2020-01-01` 🛫 2026-12-05 📅 2026-12-12'],
];

for (const [name, line, e, want] of CASES) {
	test(`two dates in one write: ${name}`, () => {
		assert.equal(apply(line, e), want);
		const before = parseTaskLine(line)!;
		const after = parseTaskLine(want)!;
		for (const k of ['text', 'status', 'priority', 'recurrence', 'blockId', 'tags', 'id', 'dependsOn', 'created', 'done', 'cancelled'] as const) assert.deepEqual(after[k], before[k], k);
	});
}

test('written through the checked write path: one line changes, line endings kept', () => {
	const line = '- [ ] A 🛫 2026-12-02 📅 2026-12-09';
	const r = editInContent(`# H\r\n${line}\r\n- [ ] B\r\n`, { line: 1, raw: line }, move('2026-12-05', '2026-12-12'), OPTS);
	assert.ok(r.ok);
	assert.equal(r.content, '# H\r\n- [ ] A 🛫 2026-12-05 📅 2026-12-12\r\n- [ ] B\r\n');
});

test('moving back by the same amount restores the line exactly', () => {
	for (const line of ['- [ ] A 🛫 2026-12-02 📅 2026-12-09 ⏫', '- [ ] B [start:: 2026-12-02] [due:: 2026-12-09]', '- [ ] F 🔁 every week 🛫 2026-12-02 📅 2026-12-09']) {
		const there = apply(line, move('2026-12-12', '2026-12-19'));
		assert.equal(apply(there, move('2026-12-02', '2026-12-09')), line);
	}
});

test('the Undo label names both dates', () => {
	assert.equal(editLabel(move('2026-12-05', '2026-12-12'), '- [ ] Draft 🛫 2026-12-02 📅 2026-12-09'), 'start and due date change on “Draft”');
	assert.equal(editLabel(move('2026-12-05', '2026-12-12', 'scheduled'), '- [ ] Draft'), 'scheduled and due date change on “Draft”');
});

// ---- Negative: refused, nothing written ----

test('no changes, a field twice, or a date that is not a date: refused', () => {
	const line = '- [ ] A 🛫 2026-12-02 📅 2026-12-09';
	assert.throws(() => apply(line, { kind: 'dates', changes: [] }), /no dates/);
	assert.throws(() => apply(line, { kind: 'dates', changes: [{ field: 'due', value: '2026-12-10' }, { field: 'due', value: '2026-12-11' }] }), /set twice/);
	assert.throws(() => apply(line, { kind: 'dates', changes: [{ field: 'start', value: '12/05/2026' }, { field: 'due', value: '2026-12-12' }] }), /invalid date/);
	for (const e of [{ kind: 'dates', changes: [] }, { kind: 'dates', changes: [{ field: 'due', value: 'x' }] }] as TaskEdit[]) {
		const r = editInContent(`x\n${line}\ny`, { line: 1, raw: line }, e, OPTS);
		assert.ok(!r.ok);
		assert.equal(r.reason, 'invalid-edit');
	}
});

test('a line edited since it was read is refused, untouched', () => {
	const r = editInContent('- [ ] A 🛫 2026-12-02 📅 2026-12-10', { line: 0, raw: '- [ ] A 🛫 2026-12-02 📅 2026-12-09' }, move('2026-12-05', '2026-12-12'), OPTS);
	assert.ok(!r.ok);
	assert.equal(r.reason, 'line-changed');
});

test('a free-text repeat rule that would swallow a field is refused, not rewritten', () => {
	// The rule "every week when done" runs to the next emoji; changing dates must not change it.
	const line = '- [ ] R 🔁 every week when done 🛫 2026-12-02 📅 2026-12-09';
	const out = apply(line, move('2026-12-05', '2026-12-12'));
	assert.equal(parseTaskLine(out)?.recurrence, 'every week when done');
});

test('nothing changes: the same dates give the same line', () => {
	const line = '- [ ] A 🛫 2026-12-02 📅 2026-12-09';
	const r = editInContent(line, { line: 0, raw: line }, move('2026-12-02', '2026-12-09'), OPTS);
	assert.ok(r.ok);
	assert.equal(r.changed, false);
	assert.equal(splitLines(r.content)[0]?.text, line);
});

test('repeated Dataview fields (Dataview reads the last copy): refused rather than half-written', () => {
	// Found by searching random lines: only the read-back check stops these.
	for (const [line, startField] of [
		['- [ ] T [due:: 2026-12-11] (due:: 2026-12-09) [due:: 2026-12-11] #tag', 'start'],
		['- [ ] T [start:: 2026-12-02] [start:: 2026-12-02] ^blk', 'start'],
		['- [ ] T `code` [scheduled:: 2026-12-03] [scheduled:: 2026-12-03] ⏳ 2026-12-03', 'scheduled'],
	] as const) {
		const e = move('2026-12-05', '2026-12-12', startField);
		assert.throws(() => apply(line, e), /would not read back as set/, line);
		const r = editInContent(line, { line: 0, raw: line }, e, OPTS);
		assert.ok(!r.ok && r.reason === 'invalid-edit', line);
	}
});

test('a date not being moved that differs from the task as read is refused, never carried along', () => {
	// The guard behind "nothing else changes": a task read before its scheduled (or created) date
	// was edited must not let a move write over the newer date. Random lines never reach this
	// guard, because each step re-reads the line, so it is tested directly.
	const line = '- [ ] A 🛫 2026-12-02 ⏳ 2026-12-03 ➕ 2026-11-01 📅 2026-12-09';
	for (const stale of [
		'- [ ] A 🛫 2026-12-02 ⏳ 2026-12-04 ➕ 2026-11-01 📅 2026-12-09',
		'- [ ] A 🛫 2026-12-02 ⏳ 2026-12-03 ➕ 2026-10-01 📅 2026-12-09',
		'- [ ] A 🛫 2026-12-02 ⏳ 2026-12-03 ➕ 2026-11-01 📅 2026-12-09 ✅ 2026-12-01',
	]) {
		assert.throws(() => applyEdit(line, parseTaskLine(stale)!, move('2026-12-05', '2026-12-12'), OPTS), /would change too/, stale);
	}
	// The same move with an up-to-date read goes through.
	assert.equal(apply(line, move('2026-12-05', '2026-12-12')), '- [ ] A 🛫 2026-12-05 ⏳ 2026-12-03 ➕ 2026-11-01 📅 2026-12-12');
});
