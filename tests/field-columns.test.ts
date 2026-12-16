// Dataview inline field columns: which fields can be columns, their values, and sorting by them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskLine } from '../src/parser.ts';
import { fieldColumn, fieldKeys, fieldOptionKey } from '../src/columns.ts';
import { DEFAULT_QUERY, fieldNumber, normalizeQuery, sortRows, type QueryRow } from '../src/query.ts';
import { fieldDuration } from '../src/fields.ts';

let lineNo = 0;
function row(line: string): QueryRow & { id: string } {
	const parsed = parseTaskLine(line);
	assert.ok(parsed);
	const task = { ...parsed, path: 'A.md', line: lineNo++, depth: 0, children: [] };
	return { id: task.text, task, noteIndex: 0, noteName: 'A', baseGroup: '', baseGroupIndex: 0, props: new Map() };
}
const sorted = (rows: Array<QueryRow & { id: string }>, key: string, desc = false) => sortRows(rows, [{ key, desc }]).map((r) => r.id);

test('field keys: every inline field found, except the ones with their own columns', () => {
	const tasks = [
		row('- [ ] a [estimate:: 2] [due:: 2026-12-20] (Context:: 🏠)').task,
		row('- [ ] b [cost:: $5] [priority:: high] [repeat:: every week] [completion:: 2026-12-01]').task,
		row('- [ ] c [id:: x1] [dependsOn:: x0] [blockedBy:: x2] [created:: 2026-12-01] [start:: 2026-12-01] [scheduled:: 2026-12-02] [cancelled:: 2026-12-03]').task,
		row('- [ ] d [Estimate:: 3] [time spent:: 1h]').task,
		row('- [ ] e 📅 2026-12-20 no fields').task,
	];
	// Ids and dependencies are ordinary fields: nothing else shows ids the Tasks rules can't use, or blockedBy.
	assert.deepEqual(fieldKeys(tasks), ['blockedby', 'context', 'cost', 'dependson', 'estimate', 'id', 'time spent']);
	assert.deepEqual(fieldKeys([]), []);
});

test('a field column shows the value as written, empty when the task has none', () => {
	assert.equal(fieldColumn('dependson', 'dependsOn').label, 'dependsOn', 'headed with the spelling from the notes');
	const col = fieldColumn('cost');
	assert.equal(col.key, 'field:cost');
	assert.equal(col.label, 'cost');
	assert.equal(col.editor, 'field');
	const ctx = { today: '2026-12-15', taskAt: () => undefined, noteProgress: () => ({ done: 0, total: 0 }) };
	assert.equal(col.value(row('- [ ] a [cost:: $1,200.50]').task, ctx), '$1,200.50');
	assert.equal(col.value(row('- [ ] a (cost:: [[Budget]])').task, ctx), '[[Budget]]');
	assert.equal(col.value(row('- [ ] a').task, ctx), '');
	assert.equal(fieldOptionKey('time spent'), 'taskField_time spent');
});

test('fieldNumber reads plain numbers, signs, currency and thousands separators', () => {
	const cases: Array<[string, number | null]> = [
		['12', 12],
		[' 3.5 ', 3.5],
		['-2', -2],
		['+7', 7],
		['$5', 5],
		['-$5', -5],
		['$-5', -5],
		['€ 1,200', 1200],
		['£1,234,567.25', 1234567.25],
		['0', 0],
		['1,5', null],
		['12,34', null],
		['1,2345', null],
		['2h', null],
		['30m', null],
		['5 USD', null],
		['--5', null],
		['-$-5', null],
		['$', null],
		['.5', null],
		['1.', null],
		['', null],
		['[[3]]', null],
	];
	for (const [value, want] of cases) assert.equal(fieldNumber(value), want, value);
});

test('sort by a field: numbers as numbers, empty values last in both directions', () => {
	const rows = [row('- [ ] ten [estimate:: 10]'), row('- [ ] none'), row('- [ ] two [estimate:: 2]'), row('- [ ] half [estimate:: 0.5]'), row('- [ ] big [estimate:: 1,000]')];
	assert.deepEqual(sorted(rows, 'field:estimate'), ['half', 'two', 'ten', 'big', 'none']);
	assert.deepEqual(sorted(rows, 'field:estimate', true), ['big', 'ten', 'two', 'half', 'none']);
});

test('sort by a field: money and negative values', () => {
	const rows = [row('- [ ] a [cost:: $20]'), row('- [ ] b [cost:: $3.50]'), row('- [ ] c [cost:: -$4]'), row('- [ ] d [cost:: $1,200]')];
	assert.deepEqual(sorted(rows, 'field:cost'), ['c', 'b', 'a', 'd']);
});

test('sort by a field: text values, and text beside numbers, sort as text', () => {
	const rows = [row('- [ ] a [context:: 🏠 home]'), row('- [ ] b [context:: Errands]'), row('- [ ] c [context:: calls]')];
	// Without case, and emoji before letters, as the collator orders them.
	assert.deepEqual(sorted(rows, 'field:context'), ['a', 'c', 'b']);
	// Numbers, then durations, then text; descending turns the whole order round.
	const mixed = [row('- [ ] x [estimate:: 30m]'), row('- [ ] y [estimate:: 10]'), row('- [ ] z [estimate:: 2h]'), row('- [ ] w [estimate:: soon]')];
	assert.deepEqual(sorted(mixed, 'field:estimate'), ['y', 'x', 'z', 'w']);
	assert.deepEqual(sorted(mixed, 'field:estimate', true), ['w', 'z', 'x', 'y']);
});

test('fieldDuration reads ISO 8601 / RFC 5545 and Dataview durations, in seconds', () => {
	const H = 3600;
	const D = 24 * H;
	const cases: Array<[string, number | null]> = [
		// ISO 8601 / RFC 5545
		['PT1H30M', 1.5 * H],
		['P1DT6H', 30 * H],
		['P2W', 14 * D],
		['PT45S', 45],
		['PT0.5H', 0.5 * H],
		['PT0,5H', 0.5 * H],
		['pt90m', 90 * 60],
		['P1M', 30 * D],
		['PT1M', 60],
		['P1Y', 365 * D],
		[' PT2H ', 2 * H],
		['P', null],
		['PT', null],
		['P1DT', null],
		['P1H', null],
		['PT1D', null],
		['P1.5', null],
		['-PT1H', null],
		// Dataview
		['2h', 2 * H],
		['30m', 30 * 60],
		['1h 30m', 1.5 * H],
		['1h30m', 1.5 * H],
		['1.5h', 1.5 * H],
		['2 days', 2 * D],
		['1 hour, 30 minutes', 1.5 * H],
		['3 wks', 21 * D],
		['2 mo', 60 * D],
		['10 secs', 10],
		['1 yr', 365 * D],
		['2H', 2 * H],
		['2h,', null],
		['2 hours ago', null],
		['30m run', null],
		['2hx', null],
		['h', null],
		['2', null],
		['', null],
		['1:30', null],
	];
	for (const [value, want] of cases) assert.equal(fieldDuration(value), want, value);
});

test('sort by a field: durations by length, whichever way they are written', () => {
	const rows = [
		row('- [ ] day [estimate:: P1D]'),
		row('- [ ] ninety [estimate:: PT1H30M]'),
		row('- [ ] none'),
		row('- [ ] half [estimate:: PT30M]'),
		row('- [ ] two [estimate:: 2h]'),
		row('- [ ] week [estimate:: P2W]'),
		row('- [ ] five [estimate:: 5 minutes]'),
	];
	assert.deepEqual(sorted(rows, 'field:estimate'), ['five', 'half', 'ninety', 'two', 'day', 'week', 'none']);
	assert.deepEqual(sorted(rows, 'field:estimate', true), ['week', 'day', 'two', 'ninety', 'half', 'five', 'none']);
	// The same length written two ways: in text order, so the result doesn't depend on note order.
	const same = [row('- [ ] iso [e:: PT90M]'), row('- [ ] short [e:: 1h 30m]')];
	assert.deepEqual(sorted(same, 'field:e'), sorted([...same].reverse(), 'field:e'));
});

test('sort by a field: mixed numbers and text give one order, whatever order the rows come in', () => {
	const sets = [
		['999', '1,000', '5x'],
		['2.10', '2.5', '2.7x'],
		['-10', '-5', '-7x'],
		['1,200', '300', '1,250 approx', ''],
		['PT90M', '1h 30m', '90', '2h', 'PT2H', 'later'],
		['P1M', 'P4W', '30 days', 'PT1M'],
	];
	const permutations = <T>(xs: T[]): T[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
	for (const values of sets) {
		for (const desc of [false, true]) {
			const orders = new Set(
				permutations(values).map((p) =>
					sortRows(p.map((v, i) => ({ ...row(v ? `- [ ] t [e:: ${v}]` : '- [ ] t'), noteIndex: 0, task: { ...row(v ? `- [ ] t [e:: ${v}]` : '- [ ] t').task, line: i } })), [{ key: 'field:e', desc }])
						.map((r) => r.task.fields.e ?? '')
						.join(' | '),
				),
			);
			assert.equal(orders.size, 1, `${values.join(', ')} (${desc ? 'desc' : 'asc'}): ${[...orders].join(' / ')}`);
		}
	}
});

test('a field named like an Object property (constructor) is only the task\'s own', () => {
	const has = row('- [ ] has [constructor:: 5]');
	const lacks = row('- [ ] lacks');
	const ctx = { today: '2026-12-15', taskAt: () => undefined, noteProgress: () => ({ done: 0, total: 0 }) };
	assert.deepEqual(fieldKeys([has.task, lacks.task]), ['constructor']);
	assert.equal(fieldColumn('constructor').value(lacks.task, ctx), '');
	assert.equal(fieldColumn('constructor').value(has.task, ctx), '5');
	assert.deepEqual(sorted([lacks, has], 'field:constructor'), ['has', 'lacks']);
	assert.deepEqual(sorted([lacks, has], 'field:tostring'), ['has', 'lacks'], 'no task has it: note order');
});

test('sort by a field: ties keep note order, and the key is case-blind like the parser', () => {
	const rows = [row('- [ ] first [Joy:: 2]'), row('- [ ] second [joy:: 1]'), row('- [ ] third (JOY:: 2)')];
	assert.deepEqual(sorted(rows, 'field:joy'), ['second', 'first', 'third']);
});

test('normalizeQuery keeps field sort keys and drops malformed ones', () => {
	const sort = (keys: string[]) => normalizeQuery({ sort: keys.map((key) => ({ key })) }).sort.map((s) => s.key);
	assert.deepEqual(sort(['field:estimate', 'field:time spent', 'field:情绪']), ['field:estimate', 'field:time spent', 'field:情绪']);
	const dotted = parseTaskLine('- [ ] a [İd:: 3]')?.fields;
	assert.ok(dotted);
	const key = Object.keys(dotted)[0] ?? '';
	assert.deepEqual(sort([`field:${key}`]), [`field:${key}`], 'a key lower-casing gave a combining mark');
	assert.deepEqual(sort(['field:', 'field:Estimate', 'field: cost', 'field:cost ', 'field:a]b', 'fields:cost']), []);
	assert.equal(normalizeQuery({ group: 'field:estimate' }).group, 'field:estimate');
	assert.equal(normalizeQuery({ subgroup: 'field:joy' }).subgroup, 'field:joy');
	assert.equal(normalizeQuery({ group: 'field:Estimate' }).group, DEFAULT_QUERY.group);
});
