// Collapsed groups: what is saved in the base, and which rows stay on screen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collapseAll, isCollapsed, MAX_EXCEPT, normalizeCollapsed, savedCollapsed, toggleGroup, visibleRows } from '../src/collapse.ts';
import { setLanguage } from '../src/i18n.ts';
import { parseTaskLine } from '../src/parser.ts';
import { applyQuery, DEFAULT_QUERY, type QueryRow, type TaskQuery } from '../src/query.ts';

const TODAY = '2026-11-20';
const q = (over: Partial<TaskQuery>): TaskQuery => ({ ...DEFAULT_QUERY, ...over });
const byNote = q({ group: 'note' });
const none = normalizeCollapsed(undefined, byNote);
const row = (line: string, note: string, i: number): QueryRow => {
	const parsed = parseTaskLine(line);
	assert.ok(parsed);
	return { task: { ...parsed, path: `${note}.md`, line: i, depth: 0, children: [], section: undefined }, noteIndex: i, noteName: note, baseGroup: '', baseGroupIndex: 0, props: new Map() };
};
const ROWS = [row('- [ ] a 📅 2026-11-01', 'Alpha', 0), row('- [x] b', 'Alpha', 1), row('- [ ] c ⏫', 'Beta', 2)];
const lines = (rows: QueryRow[]) => rows.map((r) => r.task.line);

test('nothing saved: every group is expanded, and there is nothing to save', () => {
	assert.equal(isCollapsed(none, ['Alpha']), false);
	assert.equal(savedCollapsed(none), null);
});

test('collapsing a group survives a round trip through the base, and expanding it leaves no setting', () => {
	const c = toggleGroup(none, ['Alpha']);
	const read = normalizeCollapsed(JSON.parse(JSON.stringify(savedCollapsed(c))), byNote);
	assert.equal(isCollapsed(read, ['Alpha']), true);
	assert.equal(isCollapsed(read, ['Beta']), false);
	assert.equal(savedCollapsed(toggleGroup(read, ['Alpha'])), null);
});

test('after Collapse all, new groups start collapsed and opened ones stay open', () => {
	const c = toggleGroup(collapseAll(none, true), ['Alpha']);
	assert.equal(isCollapsed(c, ['Alpha']), false);
	assert.equal(isCollapsed(c, ['A note added later']), true);
	assert.equal(savedCollapsed(collapseAll(c, false)), null);
});

test('state saved under other groups does not apply', () => {
	const c = savedCollapsed(collapseAll(none, true));
	assert.equal(normalizeCollapsed(c, q({ group: 'status' })).all, false);
	assert.equal(normalizeCollapsed(c, q({ group: 'note', subgroup: 'status' })).all, false);
	assert.equal(normalizeCollapsed(c, q({ group: 'note', subgroup: 'note' })).all, true, 'a second level equal to the group is no second level');
});

test('a subgroup is told apart from the same subgroup of another group', () => {
	const c = toggleGroup(none, ['Alpha', 'todo']);
	assert.equal(isCollapsed(c, ['Alpha', 'todo']), true);
	assert.equal(isCollapsed(c, ['Beta', 'todo']), false);
	assert.equal(isCollapsed(c, ['Alpha']), false);
});

test('a hand-edited setting that makes no sense is ignored', () => {
	for (const raw of [null, 'all', [], { all: true }, { by: 'note', all: true }]) assert.equal(savedCollapsed(normalizeCollapsed(raw, byNote)), null);
	const c = normalizeCollapsed({ by: ['note', 'none'], all: 'yes', except: [['Alpha'], 'Beta', [], [1], ['a', 'b', 'c']] }, byNote);
	assert.deepEqual([c.all, c.except], [false, [['Alpha']]]);
});

test('the oldest groups are forgotten past the limit', () => {
	let c = none;
	for (let i = 0; i <= MAX_EXCEPT; i++) c = toggleGroup(c, [`Note ${i}`]);
	assert.equal(c.except.length, MAX_EXCEPT);
	assert.equal(isCollapsed(c, ['Note 0']), false);
	assert.equal(isCollapsed(c, [`Note ${MAX_EXCEPT}`]), true);
});

test('visible rows leave out collapsed groups and subgroups, but not an ungrouped list', () => {
	const query = q({ group: 'note', subgroup: 'status' });
	const groups = applyQuery(ROWS, query, TODAY);
	const start = normalizeCollapsed(undefined, query);
	assert.deepEqual(lines(visibleRows(groups, start)), [0, 1, 2]);
	assert.deepEqual(lines(visibleRows(groups, toggleGroup(start, ['Alpha']))), [2]);
	assert.deepEqual(lines(visibleRows(groups, toggleGroup(start, ['Alpha', 'done']))), [0, 2]);
	const flat = q({ group: 'none' });
	assert.deepEqual(lines(visibleRows(applyQuery(ROWS, flat, TODAY), collapseAll(normalizeCollapsed(undefined, flat), true))), [0, 1, 2]);
});

test('group ids do not change with the language', () => {
	const ids = (group: string) => applyQuery(ROWS, q({ group }), TODAY).map((g) => g.id);
	const all = () => ['status', 'due', 'priority'].map(ids);
	const english = all();
	assert.deepEqual(english, [['todo', 'done'], ['overdue', 'none'], ['high', 'none']]);
	setLanguage('zh');
	try {
		assert.deepEqual(all(), english);
	} finally {
		setLanguage('en');
	}
});

test('expanding a group forgets only that group', () => {
	const c = toggleGroup(toggleGroup(toggleGroup(none, ['Alpha']), ['Beta']), ['Alpha']);
	assert.deepEqual(c.except, [['Beta']]);
});

test('awkward group names: empty, numbers and one that looks like a path', () => {
	const c = toggleGroup(toggleGroup(none, ['']), ['Alpha/todo']);
	const read = normalizeCollapsed(JSON.parse(JSON.stringify(savedCollapsed(c))), byNote);
	assert.equal(isCollapsed(read, ['']), true);
	assert.equal(isCollapsed(read, ['Alpha/todo']), true);
	assert.equal(isCollapsed(read, ['Alpha', 'todo']), false);
});

test('a saved list that is too long, or not a list, is cut or ignored', () => {
	const by = ['note', 'none'];
	assert.equal(normalizeCollapsed({ by, all: false, except: Array.from({ length: MAX_EXCEPT + 5 }, (_, i) => [`N${i}`]) }, byNote).except.length, MAX_EXCEPT);
	assert.deepEqual(normalizeCollapsed({ by, all: true, except: 'Alpha' }, byNote), { by, all: true, except: [] });
});
