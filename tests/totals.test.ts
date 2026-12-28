// Field totals in group headings: what adds up with what, and how a total reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskLine } from '../src/parser.ts';
import { propertyTotalOptionKey, totalOptionKey } from '../src/columns.ts';
import { setLanguage } from '../src/i18n.ts';
import { fieldValues } from '../src/fields.ts';
import { addTotals, canTotal } from '../src/totals.ts';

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
