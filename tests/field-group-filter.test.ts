// Grouping and filtering by Dataview inline fields.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskLine } from '../src/parser.ts';
import { fieldChoices, fieldItems, linkTarget, matchesFieldFilter, normalizeFieldFilters, valueItems, type FieldFilter } from '../src/fields.ts';
import { activeQueryCount, applyQuery, DEFAULT_QUERY, normalizeQuery, type QueryRow, type TaskQuery } from '../src/query.ts';

const TODAY = '2026-12-15';
let lineNo = 0;
function row(line: string): QueryRow & { id: string } {
	const parsed = parseTaskLine(line);
	assert.ok(parsed, line);
	const task = { ...parsed, path: 'A.md', line: lineNo++, depth: 0, children: [] };
	return { id: task.text, task, noteIndex: 0, noteName: 'A', baseGroup: '', baseGroupIndex: 0, props: new Map() };
}
const q = (over: Partial<TaskQuery>): TaskQuery => ({ ...DEFAULT_QUERY, ...over });
const groups = (rows: QueryRow[], over: Partial<TaskQuery>) => applyQuery(rows, q(over), TODAY).map((g) => [g.label, g.rows.map((r) => r.task.text)]);
const shown = (rows: QueryRow[], fields: FieldFilter[]) => applyQuery(rows, q({ fields, group: 'none' }), TODAY).flatMap((g) => g.rows.map((r) => r.task.text));
const task = (line: string) => row(line).task;

test('link targets: a wikilink note without alias or heading, a Markdown link address', () => {
	assert.equal(linkTarget('[[Plan]]'), 'Plan');
	assert.equal(linkTarget('[[Plan|the plan]]'), 'Plan');
	assert.equal(linkTarget('[[Projects/Plan#Goals|g]]'), 'Projects/Plan');
	assert.equal(linkTarget('[doc](https://e.com/x)'), 'https://e.com/x');
});

test('value items: a list of links splits into targets; nothing else splits', () => {
	assert.deepEqual(valueItems('[[A]], [[B|b]]'), ['A', 'B']);
	assert.deepEqual(valueItems('[[A]] [doc](https://e.com)'), ['A', 'https://e.com']);
	assert.deepEqual(valueItems('[[A]],'), ['A']);
	assert.deepEqual(valueItems('see [[A]]'), ['see [[A]]']);
	assert.deepEqual(valueItems('1,000'), ['1,000']);
	assert.deepEqual(valueItems('red, green'), ['red, green']);
	assert.deepEqual(valueItems('  '), []);
});

test('value items stay fast on a long list of links that ends in text', () => {
	for (const sep of [' ', '  ', ', ', ' , ']) {
		const value = `${'[[a]]'.concat(sep).repeat(60)}see notes`;
		const start = performance.now();
		assert.deepEqual(valueItems(value), [value.trim()]);
		assert.ok(performance.now() - start < 50, `separator ${JSON.stringify(sep)} took ${performance.now() - start} ms`);
	}
	assert.equal(valueItems(`${'[[a]] '.repeat(60)}`).length, 60);
});

test('field items: repeated keys and link lists, without repeats; empty values count as none', () => {
	assert.deepEqual(fieldItems(task('- [ ] a [link:: [[A]]] [link:: [[B]], [[A|again]]]'), 'link'), ['A', 'B']);
	assert.deepEqual(fieldItems(task('- [ ] a [hype:: ]'), 'hype'), []);
	assert.deepEqual(fieldItems(task('- [ ] a'), 'hype'), []);
	assert.deepEqual(fieldItems(task('- [ ] a [constructor:: 1]'), 'tostring'), []);
});

const ROWS = [
	row('- [ ] brief [estimate:: 2] [context:: 💻] [joy:: 2] [link:: [[Plan]]]'),
	row('- [ ] venue [estimate:: 10] (context:: 📞) [joy:: 1] [link:: [[Plan|p]], [[Budget]]]'),
	row('- [ ] snacks [estimate:: 0.5] [context:: 🛒 shop]'),
	row('- [ ] agenda [estimate:: 1,000] [context:: 💻️ desk] [hype:: ]'),
	row('- [ ] parking [estimate:: 2h] [Joy:: 3] [link:: [spec](https://e.com)]'),
	row('- [ ] bare'),
];

test('group by a number field: by value, text after numbers, no value last', () => {
	assert.deepEqual(groups(ROWS, { group: 'field:estimate' }), [
		['0.5', ['snacks']],
		['2', ['brief']],
		['10', ['venue']],
		['1,000', ['agenda']],
		['2h', ['parking']],
		['', ['bare']],
	]);
});

test('group by a duration field: groups in order of length, after numbers and before text', () => {
	const rows = [row('- [ ] a [estimate:: P1D]'), row('- [ ] b [estimate:: PT30M]'), row('- [ ] c [estimate:: maybe]'), row('- [ ] d [estimate:: 2h]'), row('- [ ] e [estimate:: 3]')];
	assert.deepEqual(groups(rows, { group: 'field:estimate' }), [
		['3', ['e']],
		['PT30M', ['b']],
		['2h', ['d']],
		['P1D', ['a']],
		['maybe', ['c']],
	]);
});

test('group by a links field: a task under each link target, aliases folded', () => {
	assert.deepEqual(groups(ROWS, { group: 'field:link' }), [
		['Budget', ['venue']],
		['https://e.com', ['parking']],
		['Plan', ['brief', 'venue']],
		['', ['snacks', 'agenda', 'bare']],
	]);
});

test('group by field at the second level', () => {
	const out = applyQuery(ROWS, q({ group: 'field:joy', subgroup: 'field:context' }), TODAY);
	assert.deepEqual(
		out.map((g) => [g.label, g.subgroups?.map((s) => s.label)]),
		[
			['1', ['📞']],
			['2', ['💻']],
			['3', ['']],
			['', ['💻️ desk', '🛒 shop', '']],
		],
	);
});

test('an empty value groups with no value', () => {
	assert.deepEqual(groups(ROWS, { group: 'field:hype' }), [['', ['brief', 'venue', 'snacks', 'agenda', 'parking', 'bare']]]);
});

test('filter: has a value and no value (empty counts as none)', () => {
	assert.deepEqual(shown(ROWS, [{ key: 'joy', op: 'has' }]), ['brief', 'venue', 'parking']);
	assert.deepEqual(shown(ROWS, [{ key: 'joy', op: 'missing' }]), ['snacks', 'agenda', 'bare']);
	assert.deepEqual(shown(ROWS, [{ key: 'hype', op: 'has' }]), []);
});

test('filter: contains ignores case and emoji variation selectors', () => {
	assert.deepEqual(shown(ROWS, [{ key: 'context', op: 'contains', text: '💻' }]), ['brief', 'agenda']);
	assert.deepEqual(shown(ROWS, [{ key: 'context', op: 'contains', text: '💻️' }]), ['brief', 'agenda']);
	assert.deepEqual(shown(ROWS, [{ key: 'context', op: 'contains', text: 'SHOP' }]), ['snacks']);
	assert.deepEqual(shown(ROWS, [{ key: 'context', op: 'contains', text: '  ' }]), ROWS.map((r) => r.task.text), 'blank text filters nothing');
});

test('filter: any of some values, each link on its own', () => {
	assert.deepEqual(shown(ROWS, [{ key: 'joy', op: 'any', values: ['1', '3'] }]), ['venue', 'parking']);
	assert.deepEqual(shown(ROWS, [{ key: 'link', op: 'any', values: ['Budget'] }]), ['venue']);
	assert.deepEqual(shown(ROWS, [{ key: 'link', op: 'any', values: ['plan'] }]), ['brief', 'venue'], 'without case');
});

test('filter: a number range, open at either end; text values never match', () => {
	assert.deepEqual(shown(ROWS, [{ key: 'estimate', op: 'range', min: 1, max: 10 }]), ['brief', 'venue']);
	assert.deepEqual(shown(ROWS, [{ key: 'estimate', op: 'range', min: 100, max: null }]), ['agenda']);
	assert.deepEqual(shown(ROWS, [{ key: 'estimate', op: 'range', min: null, max: 1 }]), ['snacks']);
});

test('filters on different fields all apply, and with the other filters', () => {
	assert.deepEqual(shown(ROWS, [{ key: 'joy', op: 'has' }, { key: 'estimate', op: 'range', min: 5, max: null }]), ['venue']);
	assert.deepEqual(
		applyQuery(ROWS, q({ fields: [{ key: 'joy', op: 'has' }], text: 'park', group: 'none' }), TODAY).flatMap((g) => g.rows.map((r) => r.task.text)),
		['parking'],
	);
});

test('matchesFieldFilter on a repeated key looks at every value', () => {
	const t = task('- [ ] a [joy:: 1] [joy:: 3]');
	assert.ok(matchesFieldFilter(t, { key: 'joy', op: 'any', values: ['1'] }));
	assert.ok(matchesFieldFilter(t, { key: 'joy', op: 'range', min: 2, max: 4 }));
});

test('normalizeFieldFilters keeps well-formed filters and drops the rest', () => {
	assert.deepEqual(
		normalizeFieldFilters([
			{ key: 'joy', op: 'has' },
			{ key: 'joy', op: 'missing' },
			{ key: 'context', op: 'contains', text: '💻' },
			{ key: 'link', op: 'any', values: ['A', 'A', '', 3, 'B'] },
			{ key: 'estimate', op: 'range', min: 1, max: null },
			{ key: 'estimate', op: 'range', max: 5 },
		]),
		[
			{ key: 'joy', op: 'has' },
			{ key: 'joy', op: 'missing' },
			{ key: 'context', op: 'contains', text: '💻' },
			{ key: 'link', op: 'any', values: ['A', 'B'] },
			{ key: 'estimate', op: 'range', min: 1, max: null },
			{ key: 'estimate', op: 'range', min: null, max: 5 },
		],
	);
	assert.deepEqual(normalizeFieldFilters([null, 'x', { key: 'Joy', op: 'has' }, { key: ' joy', op: 'has' }, { key: 'joy', op: 'nope' }, { op: 'has' }]), []);
	// Not filled in yet: kept (the toolbar is still editing them), with bad parts cleared.
	assert.deepEqual(
		normalizeFieldFilters([
			{ key: 'joy', op: 'contains', text: ' ' },
			{ key: 'joy', op: 'contains' },
			{ key: 'joy', op: 'any', values: [] },
			{ key: 'joy', op: 'any', values: 'A' },
			{ key: 'joy', op: 'range' },
			{ key: 'joy', op: 'range', min: Infinity, max: '5' },
		]),
		[
			{ key: 'joy', op: 'contains', text: ' ' },
			{ key: 'joy', op: 'contains', text: '' },
			{ key: 'joy', op: 'any', values: [] },
			{ key: 'joy', op: 'any', values: [] },
			{ key: 'joy', op: 'range', min: null, max: null },
			{ key: 'joy', op: 'range', min: null, max: null },
		],
	);
	assert.deepEqual(normalizeFieldFilters('x'), []);
	assert.equal(normalizeFieldFilters(Array.from({ length: 20 }, () => ({ key: 'joy', op: 'has' }))).length, 10);
	assert.equal(normalizeFieldFilters([{ key: 'a', op: 'any', values: Array.from({ length: 80 }, (_, i) => String(i)) }])[0]?.op === 'any' ? 50 : 0, 50);
	assert.deepEqual(normalizeQuery({ fields: [{ key: 'joy', op: 'has' }] }).fields, [{ key: 'joy', op: 'has' }]);
	assert.deepEqual(normalizeQuery({}).fields, []);
});

test('a filter not filled in yet lets every task through', () => {
	const all = ROWS.map((r) => r.task.text);
	assert.deepEqual(shown(ROWS, [{ key: 'joy', op: 'any', values: [] }]), all);
	assert.deepEqual(shown(ROWS, [{ key: 'joy', op: 'contains', text: '' }]), all);
	assert.deepEqual(shown(ROWS, [{ key: 'joy', op: 'range', min: null, max: null }]), all);
});

test('field choices: each field\'s most common items, in value order', () => {
	const tasks = ROWS.map((r) => r.task);
	assert.deepEqual(fieldChoices(tasks, ['joy', 'link', 'estimate', 'hype']), [
		{ key: 'joy', label: 'joy', values: ['1', '2', '3'] },
		{ key: 'link', label: 'link', values: ['Budget', 'https://e.com', 'Plan'] },
		{ key: 'estimate', label: 'estimate', values: ['0.5', '2', '10', '1,000', '2h'] },
		{ key: 'hype', label: 'hype', values: [] },
	]);
	const many = Array.from({ length: 40 }, (_, i) => task(`- [ ] t [n:: ${i % 35}]`));
	const top = fieldChoices(many, ['n'], 3)[0]?.values;
	assert.deepEqual(top, ['0', '1', '2'], 'the most common (0–4 appear twice), then by value');
});

test('field labels: the key as most tasks spell it', () => {
	const tasks = ['- [ ] a [dependsOn:: x]', '- [ ] b [dependsOn:: y]', '- [ ] c [dependson:: z]', '- [ ] d (Time Spent:: 1h)', '- [ ] e [time spent:: 2h]', '- [ ] f [joy:: 1]', '- [ ] g [Owner:: A] [OWNER:: B]'].map(task);
	const labels = Object.fromEntries(fieldChoices(tasks, ['dependson', 'time spent', 'joy', 'owner', 'cost']).map((c) => [c.key, c.label]));
	// A tie goes to the first in code-point order; a repeated key on one line counts its first spelling.
	assert.deepEqual(labels, { dependson: 'dependsOn', 'time spent': 'Time Spent', joy: 'joy', owner: 'Owner', cost: 'cost' });
});

test('each field filter counts once on the collapsed toolbar', () => {
	assert.equal(activeQueryCount(q({ fields: [{ key: 'joy', op: 'has' }, { key: 'cost', op: 'missing' }] })), 2);
});
