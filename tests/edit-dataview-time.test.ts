// Dataview dates with a time or unusual spacing (`[due:: 2026-12-09T10:30]`, `(due:: 2026-12-09 10:30)`,
// `[start::2026-12-02]`): changing the date keeps the time and the field's spacing. Before, the whole
// value was rewritten, so the time was lost on every date change in every view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, type EditOptions, type TaskEdit } from '../src/edit.ts';
import { parseTaskLine } from '../src/parser.ts';
import { editInContent } from '../src/writeback.ts';

const OPTS: EditOptions = { today: '2026-12-01', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };
const due = (value: string | null): TaskEdit => ({ kind: 'date', field: 'due', value });
const apply = (line: string, e: TaskEdit) => applyEdit(line, parseTaskLine(line)!, e, OPTS);

// ---- Positive: only the date changes ----

const KEEPS: Array<[string, string, string]> = [
	['a time after T', '- [ ] A [due:: 2026-12-09T10:30]', '- [ ] A [due:: 2026-12-12T10:30]'],
	['seconds and a time zone', '- [ ] A [due:: 2026-12-09T10:30:00Z]', '- [ ] A [due:: 2026-12-12T10:30:00Z]'],
	['an offset', '- [ ] A [due:: 2026-12-09T10:30+02:00]', '- [ ] A [due:: 2026-12-12T10:30+02:00]'],
	['a time after a space, round brackets', '- [ ] A (due:: 2026-12-09 10:30)', '- [ ] A (due:: 2026-12-12 10:30)'],
	['no space after ::', '- [ ] A [due::2026-12-09]', '- [ ] A [due::2026-12-12]'],
	['a space before the bracket', '- [ ] A [due:: 2026-12-09 ]', '- [ ] A [due:: 2026-12-12 ]'],
	['several spaces and a tab', '- [ ] A [due::  \t2026-12-09]', '- [ ] A [due::  \t2026-12-12]'],
	['a capitalised key', '- [ ] A [Due:: 2026-12-09T08:00]', '- [ ] A [Due:: 2026-12-12T08:00]'],
	['other fields and a block id around it', '- [ ] A [start:: 2026-12-01] [due:: 2026-12-09T10:30] [owner:: Sam] ^b1', '- [ ] A [start:: 2026-12-01] [due:: 2026-12-12T10:30] [owner:: Sam] ^b1'],
	['in a callout subtask', '> \t- [/] A [due:: 2026-12-09T23:59] #tag', '> \t- [/] A [due:: 2026-12-12T23:59] #tag'],
];

for (const [name, line, want] of KEEPS) {
	test(`Dataview date change keeps the rest of the field: ${name}`, () => {
		assert.equal(apply(line, due('2026-12-12')), want);
		assert.equal(parseTaskLine(want)?.due, '2026-12-12');
		// And back again, byte for byte.
		assert.equal(apply(want, due('2026-12-09')), line);
	});
}

test('scheduled and start keep their times too', () => {
	const line = '- [ ] A [scheduled:: 2026-12-03T09:00] [start:: 2026-12-02 08:15]';
	assert.equal(apply(line, { kind: 'date', field: 'scheduled', value: '2026-12-04' }), '- [ ] A [scheduled:: 2026-12-04T09:00] [start:: 2026-12-02 08:15]');
	assert.equal(apply(line, { kind: 'date', field: 'start', value: '2026-11-30' }), '- [ ] A [scheduled:: 2026-12-03T09:00] [start:: 2026-11-30 08:15]');
});

test('moving a whole bar keeps both times and the spacing of each field', () => {
	const line = '- [ ] A [start::2026-12-02T09:00] [due:: 2026-12-09T17:00 ]';
	const e: TaskEdit = { kind: 'dates', changes: [{ field: 'start', value: '2026-12-05' }, { field: 'due', value: '2026-12-12' }] };
	assert.equal(apply(line, e), '- [ ] A [start::2026-12-05T09:00] [due:: 2026-12-12T17:00 ]');
});

test('through the checked write: one line, CRLF kept', () => {
	const line = '- [ ] A [due:: 2026-12-09T10:30]';
	const r = editInContent(`# H\r\n${line}\r\n- [ ] B [due:: 2026-12-09T10:30]\r\n`, { line: 1, raw: line }, due('2026-12-12'), OPTS);
	assert.ok(r.ok);
	assert.equal(r.content, '# H\r\n- [ ] A [due:: 2026-12-12T10:30]\r\n- [ ] B [due:: 2026-12-09T10:30]\r\n');
});

test('emoji dates with a time were already kept, and still are', () => {
	assert.equal(apply('- [ ] A 📅 2026-12-09 10:30', due('2026-12-12')), '- [ ] A 📅 2026-12-12 10:30');
});

// ---- Negative and fallback: unchanged behaviour ----

test('clearing a date removes the whole field, time and all', () => {
	assert.equal(apply('- [ ] A [due:: 2026-12-09T10:30] #x', due(null)), '- [ ] A #x');
	assert.equal(apply('- [ ] A (due:: 2026-12-09 10:30)', due(null)), '- [ ] A');
});

test('a value that is not a plain date is replaced whole, as before', () => {
	assert.equal(apply('- [ ] A [due:: soon]', due('2026-12-12')), '- [ ] A [due:: 2026-12-12]');
	assert.equal(apply('- [ ] A [due:: 2026-12-099]', due('2026-12-12')), '- [ ] A [due:: 2026-12-12]', 'a date run into other digits');
	assert.equal(apply('- [ ] A [due:: 2026-12-09x]', due('2026-12-12')), '- [ ] A [due:: 2026-12-12]');
	assert.equal(apply('- [ ] A [due:: ]', due('2026-12-12')), '- [ ] A [due:: 2026-12-12]', 'an empty field');
});

test('a date held in a link is still refused, not rewritten', () => {
	assert.throws(() => apply('- [ ] A [due:: [[2026-12-09]]]', due('2026-12-12')), /would (not read back|change how the rest of the line reads)/);
});

test('a copy in the other style is still removed, so the line reads as set', () => {
	assert.equal(apply('- [ ] A [due:: 2026-12-09T10:30] 📅 2026-12-09', due('2026-12-12')), '- [ ] A [due:: 2026-12-12T10:30]');
});

test('only the date field is touched: a time in another field or in the text is left alone', () => {
	const line = '- [ ] Call at 2026-12-09T10:30 [due:: 2026-12-09T10:30] [created:: 2026-11-01T08:00] `[due:: 2020-01-01T00:00]`';
	assert.equal(apply(line, due('2026-12-12')), '- [ ] Call at 2026-12-09T10:30 [due:: 2026-12-12T10:30] [created:: 2026-11-01T08:00] `[due:: 2020-01-01T00:00]`');
});
