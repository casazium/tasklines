import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskLine } from '../src/parser.ts';
import { applyQuery, DEFAULT_QUERY, normalizeQuery, normalizeTagFilter, sortRows, addDays, type QueryRow, type TaskQuery } from '../src/query.ts';

const TODAY = '2026-11-20';
let lineNo = 0;
function row(line: string, note = 'A', noteIndex = 0, props: Record<string, string> = {}, baseGroup = ''): QueryRow & { id: string } {
	const parsed = parseTaskLine(line);
	assert.ok(parsed);
	const task = { ...parsed, path: `${note}.md`, line: lineNo++, depth: 0, children: [] };
	return { id: task.text.replace(/\s#\S+/g, ''), task, noteIndex, noteName: note, baseGroup, baseGroupIndex: 0, props: new Map(Object.entries(props)) };
}
const q = (over: Partial<TaskQuery>): TaskQuery => ({ ...DEFAULT_QUERY, ...over });
const ids = (groups: Array<{ rows: Array<{ id: string }> }>) => groups.flatMap((g) => g.rows.map((r) => r.id));

const ROWS = [
	row('- [ ] overdue ⏫ 📅 2026-11-01 #work', 'Alpha', 0, { 'note.owner': 'Bob', 'note.size': '10' }, 'work'),
	row('- [x] done thing 📅 2026-11-20 #work/admin', 'Alpha', 0, { 'note.owner': 'Bob', 'note.size': '10' }, 'work'),
	row('- [ ] today 🔼 📅 2026-11-20 #home', 'Beta', 1, { 'note.owner': 'Ana', 'note.size': '9' }, 'home'),
	row('- [/] soon 📅 2026-11-25', 'Beta', 1, { 'note.owner': 'Ana', 'note.size': '9' }, 'home'),
	row('- [-] cancelled', 'Gamma', 2, { 'note.size': '100' }, ''),
	row('- [ ] far 🔽 📅 2027-03-01 #home', 'Gamma', 2, { 'note.size': '100' }, ''),
];

test('default query keeps base order and one unlabeled group when base is ungrouped', () => {
	const flat = ROWS.map((r) => ({ ...r, baseGroup: '' }));
	const out = applyQuery(flat, DEFAULT_QUERY, TODAY);
	assert.equal(out.length, 1);
	assert.equal(out[0]?.label, null);
	assert.deepEqual(ids(out), ['overdue', 'done thing', 'today', 'soon', 'cancelled', 'far']);
});

test('status filter', () => {
	assert.deepEqual(ids(applyQuery(ROWS, q({ statuses: ['todo', 'in-progress'], group: 'none' }), TODAY)), ['overdue', 'today', 'soon', 'far']);
});

test('due presets', () => {
	const due = (d: TaskQuery['due'], extra: Partial<TaskQuery> = {}) => ids(applyQuery(ROWS, q({ due: d, group: 'none', ...extra }), TODAY));
	assert.deepEqual(due('overdue'), ['overdue']);
	assert.deepEqual(due('today'), ['done thing', 'today']);
	assert.deepEqual(due('next7'), ['done thing', 'today', 'soon']);
	assert.deepEqual(due('none'), ['cancelled']);
	assert.deepEqual(due('range', { dueFrom: '2026-11-21', dueTo: '2027-12-31' }), ['soon', 'far']);
});

test('priority, tag (with nesting) and text filters', () => {
	assert.deepEqual(ids(applyQuery(ROWS, q({ priorities: ['high', 'medium'], group: 'none' }), TODAY)), ['overdue', 'today']);
	assert.deepEqual(ids(applyQuery(ROWS, q({ tags: ['#work'], group: 'none' }), TODAY)), ['overdue', 'done thing']);
	assert.deepEqual(ids(applyQuery(ROWS, q({ tags: ['#WORK/admin'].map((t) => t.toLowerCase()), group: 'none' }), TODAY)), ['done thing']);
	assert.deepEqual(ids(applyQuery(ROWS, q({ text: 'SOON', group: 'none' }), TODAY)), ['soon']);
});

test('tags filter: a - or ! before a tag hides its tasks', () => {
	const tagged = (...tags: string[]) => ids(applyQuery(ROWS, q({ ...normalizeQuery({ tags }), group: 'none' }), TODAY));
	assert.deepEqual(tagged('-#home'), ['overdue', 'done thing', 'soon', 'cancelled'], 'tasks without tags stay');
	assert.deepEqual(tagged('-#work'), ['today', 'soon', 'cancelled', 'far'], 'nested tags are hidden too');
	assert.deepEqual(tagged('-#work/admin'), ['overdue', 'today', 'soon', 'cancelled', 'far'], 'the parent tag stays');
	assert.deepEqual(tagged('-#wor'), ids(applyQuery(ROWS, q({ group: 'none' }), TODAY)), 'whole tags only');
	assert.deepEqual(tagged('-#home', '-#work'), ['soon', 'cancelled']);
	assert.deepEqual(tagged('#work', '-#work/admin'), ['overdue']);
	assert.deepEqual(tagged('-#work/admin', '#work', '#home'), ['overdue', 'today', 'far'], 'in any order');
	assert.deepEqual(tagged('#work', '-#work'), [], 'hiding wins');
	assert.deepEqual(tagged('!WORK'), tagged('-#work'));
});

test('normalizeTagFilter reads each way of writing a tag, and ignores a half-typed one', () => {
	for (const w of ['-#Work', '-work', '!#work', '!work', ' -#work ']) assert.equal(normalizeTagFilter(w), '-#work', w);
	for (const w of ['-', '!', '-#', '!#', '']) assert.equal(normalizeTagFilter(w), '', w);
	assert.equal(normalizeTagFilter('Work'), '#work');
	assert.equal(normalizeTagFilter('#-work'), '#-work', 'a tag that starts with a dash');
	assert.equal(normalizeTagFilter('-#-work'), '-#-work');
	const saved = normalizeQuery({ tags: ['#a', '-#b', '!c'] });
	assert.deepEqual(saved.tags, ['#a', '-#b', '-#c']);
	assert.deepEqual(normalizeQuery(saved), saved, 'saved and read back unchanged');
});

test('multi-key sort: priority, then due descending; empty values last', () => {
	const out = sortRows(ROWS, [{ key: 'priority', desc: false }, { key: 'due', desc: true }]);
	assert.deepEqual(out.map((r) => r.id), ['overdue', 'today', 'soon', 'done thing', 'cancelled', 'far']);
	const byDueDesc = sortRows(ROWS, [{ key: 'due', desc: true }]).map((r) => r.id);
	assert.equal(byDueDesc.at(-1), 'cancelled', 'no due date sorts last even when descending');
});

test('sort by note property is numeric-aware', () => {
	const out = sortRows(ROWS, [{ key: 'prop:note.size', desc: false }]).map((r) => r.task.path);
	assert.deepEqual([...new Set(out)], ['Beta.md', 'Alpha.md', 'Gamma.md']);
});

test('group by due bucket in fixed order', () => {
	const out = applyQuery(ROWS, q({ group: 'due' }), TODAY);
	assert.deepEqual(out.map((g) => g.label), ['Overdue', 'Today', 'Next 7 days', 'Later', 'No due date']);
});

test('group by status uses readable labels in status order', () => {
	const out = applyQuery(ROWS, q({ statuses: [], group: 'status' }), TODAY);
	const labels = out.map((g) => g.label);
	assert.ok(labels.length > 1);
	assert.ok(labels.every((l) => ['To do', 'In progress', 'Done', 'Cancelled', 'Other'].includes(l ?? '')), labels.join());
	const order = ['To do', 'In progress', 'Done', 'Cancelled', 'Other'];
	assert.deepEqual(labels, [...labels].sort((a, b) => order.indexOf(a ?? '') - order.indexOf(b ?? '')));
});

test('group by note property, empty last', () => {
	const out = applyQuery(ROWS, q({ group: 'prop:note.owner' }), TODAY);
	assert.deepEqual(out.map((g) => g.label), ['Ana', 'Bob', '']);
});

test('group by tag puts a task under each of its tags', () => {
	const out = applyQuery(ROWS, q({ group: 'tag' }), TODAY);
	assert.deepEqual(out.map((g) => [g.label, g.rows.length]), [['#home', 2], ['#work', 1], ['#work/admin', 1], ['', 2]]);
});

test('group by bases keeps the base group order', () => {
	const out = applyQuery(ROWS, q({ group: 'bases' }), TODAY);
	assert.deepEqual(out.map((g) => g.label), ['work', 'home', '']);
});

test('normalizeQuery rejects junk from a hand-edited .base file', () => {
	const n = normalizeQuery({
		statuses: ['todo', 'bogus', 3],
		due: 'yesterday',
		dueFrom: 'not-a-date',
		priorities: ['high', 'urgent'],
		tags: ['work', ' #Home ', ''],
		sort: [{ key: 'due', desc: true }, { key: 'nope' }, { key: 'prop:note.owner' }, 'x', { key: 'text' }, { key: 'status' }],
		group: 'prop:note.area',
	});
	assert.deepEqual(n.statuses, ['todo']);
	assert.equal(n.due, 'any');
	assert.equal(n.dueFrom, '');
	assert.deepEqual(n.priorities, ['high']);
	assert.deepEqual(n.tags, ['#work', '#home']);
	assert.deepEqual(n.sort, [{ key: 'due', desc: true }, { key: 'prop:note.owner', desc: false }, { key: 'text', desc: false }]);
	assert.equal(n.group, 'prop:note.area');
	assert.deepEqual(normalizeQuery(null), DEFAULT_QUERY);
	assert.deepEqual(normalizeQuery({ group: 'prop:evil' }).group, 'bases');
});

test('addDays crosses month and year boundaries', () => {
	assert.equal(addDays('2026-12-28', 7), '2027-01-04');
	assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('activeQueryCount counts each setting that differs from the default', async () => {
	const { activeQueryCount } = await import('../src/query.ts');
	assert.equal(activeQueryCount(DEFAULT_QUERY), 0);
	assert.equal(activeQueryCount(q({ statuses: ['todo'], due: 'overdue', text: '  ' })), 2, 'blank text does not count');
	assert.equal(activeQueryCount(q({ priorities: ['high'], doneWithinDays: 7, tags: ['#a'], text: 'x', sort: [{ key: 'due', desc: false }], group: 'note', statuses: ['done'], due: 'today' })), 8);
	assert.equal(activeQueryCount(normalizeQuery({ group: 'bases' })), 0);
});

// The view's Hide tags option: search and sort the text as shown.
const TAGGED = [
	row('- [ ] #work Call Sam #urgent', 'A', 0),
	row('- [ ] Buy milk #shop', 'A', 0),
	row('- [ ] Plan #home trip', 'A', 0),
	row('- [ ] Answer email', 'A', 0),
];
const texts = (groups: Array<{ rows: QueryRow[] }>) => groups.flatMap((g) => g.rows.map((r) => r.task.text));

test('Hide tags: sorting by text uses the text as shown', () => {
	const byText = q({ sort: [{ key: 'text', desc: false }], group: 'none' });
	assert.deepEqual(texts(applyQuery(TAGGED, byText, TODAY, { hideTags: true })), ['Answer email', 'Buy milk #shop', '#work Call Sam #urgent', 'Plan #home trip']);
	assert.deepEqual(texts(applyQuery(TAGGED, { ...byText, sort: [{ key: 'text', desc: true }] }, TODAY, { hideTags: true })), ['Plan #home trip', '#work Call Sam #urgent', 'Buy milk #shop', 'Answer email']);
	// Off, or not given: the line as written, as before.
	assert.deepEqual(texts(applyQuery(TAGGED, byText, TODAY, { hideTags: false }))[0], '#work Call Sam #urgent');
	assert.deepEqual(texts(applyQuery(TAGGED, byText, TODAY))[0], '#work Call Sam #urgent');
	assert.deepEqual(sortRows(TAGGED, byText.sort, { hideTags: true }).map((r) => r.task.text)[0], 'Answer email');
});

test('Hide tags: search finds the words as shown and the line as written', () => {
	const find = (text: string, hideTags?: boolean) => texts(applyQuery(TAGGED, q({ text, group: 'none' }), TODAY, { hideTags }));
	assert.deepEqual(find('plan home', true), ['Plan #home trip']);
	assert.deepEqual(find('plan home', false), []);
	assert.deepEqual(find('#shop', true), ['Buy milk #shop']);
	assert.deepEqual(find('call sam', true), ['#work Call Sam #urgent']);
	assert.deepEqual(find('nothing', true), []);
});

// Links and other Markdown in a task's text: search and sort go by the words shown.
const LINKED = [
	row('- [ ] [[Zed|Ask Ann]] about it', 'A', 0),
	row('- [ ] **Call** [[Jim Smith]]', 'A', 0),
	row('- [ ] [Budget](https://example.com/aaa) review #work', 'A', 0),
	row('- [ ] Zip files', 'A', 0),
];

test('Markdown in task text: sorting goes by the words shown', () => {
	const byText = q({ sort: [{ key: 'text', desc: false }], group: 'none' });
	const order = [0, 2, 1, 3].map((i) => LINKED[i]!.task.text);
	assert.deepEqual(texts(applyQuery([...LINKED].reverse(), byText, TODAY)), order);
	assert.deepEqual(texts(applyQuery(LINKED, { ...byText, sort: [{ key: 'text', desc: true }] }, TODAY)), [...order].reverse());
	assert.deepEqual(texts(applyQuery([...LINKED].reverse(), byText, TODAY, { hideTags: true })), order);
});

test('Markdown in task text: search finds the words shown and the text as written', () => {
	const find = (text: string, hideTags?: boolean) => texts(applyQuery(LINKED, q({ text, group: 'none' }), TODAY, { hideTags })).map((x) => LINKED.findIndex((l) => l.task.text === x));
	assert.deepEqual(find('call jim'), [1]);
	assert.deepEqual(find('CALL JIM'), [1]);
	assert.deepEqual(find('[[jim'), [1]);
	assert.deepEqual(find('**call**'), [1]);
	assert.deepEqual(find('ask ann about'), [0]);
	assert.deepEqual(find('zed'), [0], 'the note behind an alias');
	assert.deepEqual(find('example.com'), [2], 'the address behind a link');
	assert.deepEqual(find('budget review'), [2]);
	assert.deepEqual(find('budget review #work', true), [2], 'the words shown, with a hidden tag');
	assert.deepEqual(find('ann it'), []);
	assert.deepEqual(find('call zed'), []);
	assert.equal(find('').length, LINKED.length);
});

test('search and sort: the due, note, priority and status keys are unchanged by Markdown in the text', () => {
	const rows = [
		row('- [x] **B** task 📅 2026-11-25', 'Beta', 1),
		row('- [ ] [[A]] task ⏫', 'Alpha', 0),
		row('- [/] ==C== task 🔽 📅 2026-11-21', 'Gamma', 2),
	];
	const by = (key: string, desc = false) => sortRows(rows, [{ key, desc }]).map((r) => rows.indexOf(r));
	assert.deepEqual(by('note'), [1, 0, 2]);
	assert.deepEqual(by('note', true), [2, 0, 1]);
	assert.deepEqual(by('priority'), [1, 0, 2]);
	assert.deepEqual(by('status'), [1, 2, 0]);
	assert.deepEqual(by('due'), [2, 0, 1], 'no date sorts last');
	assert.deepEqual(by('text'), [1, 0, 2]);
	const find = (due: 'has' | 'none', text = '') => texts(applyQuery(rows, q({ due, text, group: 'none' }), TODAY)).length;
	assert.equal(find('has'), 2);
	assert.equal(find('none'), 1);
	assert.equal(find('has', 'b task'), 1);
	assert.equal(find('none', 'b task'), 0);
});
