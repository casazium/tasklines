// Field totals in group headings: what adds up with what, and how a total reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskLine } from '../src/parser.ts';
import { propertyTotalOptionKey, totalOptionKey } from '../src/columns.ts';
import { setLanguage } from '../src/i18n.ts';
import { fieldValues } from '../src/fields.ts';
import { addTotals, canTotal, type TotalValue } from '../src/totals.ts';

const task = (fields: string) => {
	const parsed = parseTaskLine(`- [ ] x ${fields}`);
	assert.ok(parsed);
	return parsed;
};
type Task = ReturnType<typeof task>;
/** Totals of inline fields, as the list view asks for them. */
const fieldTotals = (tasks: Task[], fields: Array<{ key: string; label: string }>) =>
	addTotals(tasks, fields.map(({ key, label }) => ({ label, values: (t: Task) => fieldValues(t, key) })));
const F = [{ key: 'f', label: 'F' }];
/** The view's total for these values of one field, one task each. */
const total = (...values: string[]) => fieldTotals(values.map((v) => task(`[f:: ${v}]`)), F).overall;

test('numbers add up without rounding noise, keeping the decimals written', () => {
	assert.deepEqual(total('2', '10', '0.5'), ['F: 12.5']);
	assert.deepEqual(total('0.1', '0.2'), ['F: 0.3']);
	assert.deepEqual(total('1,000', '250'), ['F: 1,250']);
	assert.deepEqual(total('1.5', '1.5'), ['F: 3']);
	assert.deepEqual(total('0', '0'), ['F: 0']);
	assert.deepEqual(total('2', '-5'), ['F: -3']);
	assert.deepEqual(total('0.3', '-0.1', '-0.2'), ['F: 0'], 'never -0');
});

test('money keeps its symbol, with two decimals once any value has some', () => {
	assert.deepEqual(total('$120', '$1,200', '$35.5', '-$15'), ['F: $1,340.50']);
	assert.deepEqual(total('€5', '€7'), ['F: €12']);
	assert.deepEqual(total('$5', '-$20'), ['F: -$15']);
});

test('one currency takes plain numbers with it; two never mix', () => {
	assert.deepEqual(total('$5', '5'), ['F: $10']);
	assert.deepEqual(total('5', '5', '5', '$1'), ['F: $16']);
	assert.deepEqual(total('$5', '€5', '$1'), ['F: $6 (1 not added)']);
	assert.deepEqual(total('$5', '€5', '€1', '3'), ['F: €6 (2 not added)'], 'a plain number could be either');
});

test('durations add up in hours and minutes, never days', () => {
	assert.deepEqual(total('PT1H30M', '45m', '2h'), ['F: 4h 15m']);
	assert.deepEqual(total('P1DT6H'), ['F: 30h']);
	assert.deepEqual(total('P2W', '1h'), ['F: 337h']);
	assert.deepEqual(total('45m', '15m'), ['F: 1h']);
	assert.deepEqual(total('90s'), ['F: 1m 30s']);
	assert.deepEqual(total('0m'), ['F: 0m']);
	assert.deepEqual(total('50 days'), ['F: 1,200h']);
});

test('mixed kinds: the most common one is added, numbers on a tie, and the rest are counted', () => {
	assert.deepEqual(total('2', '1h', '30m'), ['F: 1h 30m (1 not added)']);
	assert.deepEqual(total('2', '1h'), ['F: 2 (1 not added)']);
	assert.deepEqual(total('$2', '1h'), ['F: $2 (1 not added)']);
	assert.deepEqual(total('2', 'soon', '1,5'), ['F: 2 (2 not added)']);
});

test('nothing to add: no total', () => {
	assert.deepEqual(total('soon', '[[Plan]]'), []);
	assert.deepEqual(fieldTotals([task('')], F).overall, []);
	assert.deepEqual(fieldTotals([], F).overall, []);
	assert.deepEqual(total('', '2'), ['F: 2'], 'an empty field is not a value left out');
});

test('a repeated field counts every time', () => {
	assert.deepEqual(fieldTotals([task('[f:: 1h] [f:: 2h]')], F).overall, ['F: 3h']);
});

test('the kind is settled for the view, so every group adds up the same thing', () => {
	const hours = [task('[f:: 1h]'), task('[f:: 2h]')];
	const plain = [task('[f:: 7]')];
	const totals = fieldTotals([...hours, ...plain], F);
	assert.deepEqual(totals.of(hours), ['F: 3h']);
	assert.deepEqual(totals.of(plain), [], 'not 7 beside a total in hours');
	assert.deepEqual(totals.of([...hours, ...plain]), ['F: 3h'], 'headings leave the left-out count to the line above the table');
});

test('several fields, in the order given; a field a group lacks is skipped', () => {
	const a = task('[estimate:: 2] [cost:: $3]');
	const b = task('[estimate:: 1]');
	const totals = fieldTotals([a, b], [{ key: 'cost', label: 'Cost' }, { key: 'estimate', label: 'estimate' }]);
	assert.deepEqual(totals.overall, ['Cost: $3', 'estimate: 3']);
	assert.deepEqual(totals.of([b]), ['estimate: 1']);
	assert.deepEqual(fieldTotals([a], []).overall, []);
});

test('a field named like an Object member is only the task\'s own', () => {
	assert.deepEqual(fieldTotals([task('[f:: 1]')], [{ key: 'constructor', label: 'constructor' }]).overall, []);
});

test('a note property counts once for every task shown, beside field totals', () => {
	const show = { runtime: ['10'] };
	const film = { runtime: ['95'] };
	const none = { runtime: [''] };
	const row = (note: { runtime: string[] }, fields = '') => ({ note, task: task(fields) });
	type Row = ReturnType<typeof row>;
	const episodes = [row(show), row(show, '[estimate:: 2]'), row(show), row(show), row(show)];
	const rows = [...episodes, row(film), row(none)];
	const totals = addTotals<Row>(rows, [
		{ label: 'estimate', values: (r) => fieldValues(r.task, 'estimate') },
		{ label: 'runtime', values: (r) => r.note.runtime },
	]);
	assert.deepEqual(totals.of(episodes), ['estimate: 2', 'runtime: 50']);
	assert.deepEqual(totals.overall, ['estimate: 2', 'runtime: 145'], 'a note without the property is not a value left out');
	assert.equal(propertyTotalOptionKey('note.runtime'), 'taskPropertyTotal_note.runtime');
});

test('fields worth offering: any number, money or duration among the values', () => {
	assert.equal(canTotal(['soon', '2h']), true);
	assert.equal(canTotal(['$5']), true);
	assert.equal(canTotal(['[[Plan]]', '💻']), false);
	assert.equal(canTotal([]), false);
	assert.equal(totalOptionKey('time spent'), 'taskTotal_time spent');
});

test('totals read in the chosen language', () => {
	setLanguage('zh');
	assert.deepEqual(total('PT1H30M', '3'), ['F：3（1 个值未计入）']);
	assert.deepEqual(total('PT1H30M'), ['F：1 小时 30 分钟']);
	setLanguage('en');
});

/** The view's total for these property values, one row each. */
const propertyTotal = (...values: TotalValue[]) => addTotals(values, [{ label: 'P', values: (v) => [v] }]).overall;

test('exact numbers from properties and formulas', () => {
	assert.deepEqual(propertyTotal(10, 47.5), ['P: 57.5']);
	assert.deepEqual(propertyTotal(10, -15), ['P: -5']);
	assert.deepEqual(propertyTotal(0), ['P: 0']);
	assert.deepEqual(propertyTotal(-0), ['P: 0'], 'never -0');
	assert.deepEqual(propertyTotal(100, 200), ['P: 300'], 'zeros of a whole number are not decimals');
	assert.deepEqual(propertyTotal(0.1 + 0.2), ['P: 0.3'], 'no rounding noise');
	assert.deepEqual(propertyTotal(1 / 3, 1 / 3, 1 / 3), ['P: 1']);
	assert.deepEqual(propertyTotal(0.1 + 0.2 - 0.3, 2), ['P: 2'], 'noise near zero (5.5e-17) is still a number');
	assert.deepEqual(propertyTotal(1e21), ['P: 1,000,000,000,000,000,000,000']);
	assert.deepEqual(propertyTotal(10, '5'), ['P: 15'], 'a number typed as text adds up with numbers');
	assert.deepEqual(propertyTotal(10, '$1,200.50'), ['P: $1,210.50'], 'one currency takes plain numbers with it');
});

test('exact durations from formulas, negative ones included', () => {
	assert.deepEqual(propertyTotal({ seconds: 5400 }, { seconds: 5400 }), ['P: 3h'], '90 minutes twice, not "2 hours" twice');
	assert.deepEqual(propertyTotal({ seconds: 5400 }, '10 min'), ['P: 1h 40m']);
	assert.deepEqual(propertyTotal({ seconds: -5400 }), ['P: -1h 30m']);
	assert.deepEqual(propertyTotal({ seconds: 3600 }, { seconds: -5400 }), ['P: -30m'], 'overdue time is taken off');
	assert.deepEqual(propertyTotal({ seconds: 60 }, { seconds: -60 }), ['P: 0m']);
	assert.deepEqual(propertyTotal({ seconds: -0.2 }), ['P: 0m'], 'never -0m');
});

test('property values that cannot be added are left out and counted, never guessed', () => {
	assert.deepEqual(propertyTotal(2, NaN, Infinity, -Infinity), ['P: 2 (3 not added)']);
	assert.deepEqual(propertyTotal(2, { seconds: NaN }, { seconds: Infinity }), ['P: 2 (2 not added)']);
	assert.deepEqual(propertyTotal(2, 'soon', 'true', '2026-12-01', '[[A]]', '1,5', 'Error: x'), ['P: 2 (6 not added)']);
	assert.deepEqual(propertyTotal(2, 3, { seconds: 60 }), ['P: 5 (1 not added)'], 'a number and a duration never mix');
	assert.deepEqual(propertyTotal(2, '', '  '), ['P: 2'], 'an empty property is not a value left out');
	for (const v of [NaN, Infinity, { seconds: NaN }, 'soon', '']) {
		assert.deepEqual(propertyTotal(v), []);
		assert.equal(canTotal([v]), false);
	}
	for (const v of [0, -5, 1e-7, 1e21, { seconds: 0 }, { seconds: -60 }]) assert.equal(canTotal([v]), true);
});

test('a list property adds each item; an empty list adds nothing', () => {
	const lists = (...rows: TotalValue[][]) => addTotals(rows, [{ label: 'P', values: (r) => r }]).overall;
	assert.deepEqual(lists([1, 200], [3]), ['P: 204'], 'never read as 1,200');
	assert.deepEqual(lists([1, 'x', 2]), ['P: 3 (1 not added)']);
	assert.deepEqual(lists([], [5]), ['P: 5']);
	assert.deepEqual(lists([], []), []);
});

test('a field and a property with the same name stay apart', () => {
	const rows = [{ f: '2', p: 10 }, { f: '3', p: 10 }];
	assert.deepEqual(addTotals(rows, [{ label: 'x', values: (r) => [r.f] }, { label: 'x', values: (r) => [r.p] }]).overall, ['x: 5', 'x: 20']);
	assert.notEqual(propertyTotalOptionKey('note.x'), totalOptionKey('note.x'));
	assert.notEqual(propertyTotalOptionKey('note.x'), propertyTotalOptionKey('formula.x'));
});

test('group totals add up to the total above the table, for random whole numbers', () => {
	let seed = 7;
	const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
	const read = (s: string | undefined) => Number(s?.replace(/^P: |,/gu, '') ?? 0);
	for (let i = 0; i < 300; i++) {
		const rows = Array.from({ length: 1 + next(40) }, () => ({ g: next(4), v: next(20001) - 10000 }));
		const totals = addTotals(rows, [{ label: 'P', values: (r) => [r.v] }]);
		const sum = rows.reduce((s, r) => s + r.v, 0);
		assert.equal(read(totals.overall[0]), sum);
		assert.equal([0, 1, 2, 3].reduce((s, g) => s + read(totals.of(rows.filter((r) => r.g === g))[0]), 0), sum);
	}
});
