// The list's collapsible groups as drawn: headings, the arrow for all groups, clicks and keyboard focus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collapseAll, normalizeCollapsed, savedCollapsed, toggleGroup, type Collapsed } from '../src/collapse.ts';
import { parseTaskLine } from '../src/parser.ts';
import { TASK_COLUMNS } from '../src/columns.ts';
import { applyQuery, DEFAULT_QUERY, type TaskQuery } from '../src/query.ts';
import type { SelectionHooks } from '../src/selection-bar.ts';
import { renderRows, type RenderInput, type ViewRow } from '../src/view.ts';
import { VirtualList } from '../src/virtual-list.ts';
import { asReal, FakeEl, focused, installFakeDom } from './fake-dom.ts';

installFakeDom();

const TODAY = '2026-11-20';
function row(line: string, note: string, i: number): ViewRow {
	const parsed = parseTaskLine(line);
	assert.ok(parsed);
	return { task: { ...parsed, path: `${note}.md`, line: i, depth: 0, children: [] }, noteIndex: i, noteName: note, baseGroup: '', baseGroupIndex: 0, props: new Map(), entry: { file: null as never, values: new Map() } };
}
const ROWS = [
	row('- [ ] late [cost:: 5] 📅 2026-11-01', 'Alpha', 0),
	row('- [x] paid [cost:: 7]', 'Alpha', 1),
	row('- [ ] plan [cost:: 2] #a #b', 'Beta', 2),
];

/** The list with a base's saved setting: clicks save to it, as the view does, and draw again. */
function list(query: Partial<TaskQuery>, over: Partial<RenderInput> = {}, rows = ROWS) {
	const root = new FakeEl();
	const stats = new FakeEl();
	const virtual = new VirtualList(asReal(root));
	const base: { saved: unknown; writes: number } = { saved: undefined, writes: 0 };
	let q: TaskQuery = { ...DEFAULT_QUERY, ...query };
	const render = () => {
		const collapsed = normalizeCollapsed(base.saved, q);
		const save = (next: Collapsed) => {
			base.saved = savedCollapsed(next);
			base.writes++;
			render();
		};
		renderRows(asReal(stats), virtual, {
			groups: applyQuery(rows, q, TODAY),
			collapsed,
			toggleGroup: (path) => save(toggleGroup(collapsed, path)),
			collapseAll: (all) => save(collapseAll(collapsed, all)),
			total: rows.length,
			columns: [],
			columnNames: [],
			taskColumns: [],
			totals: [{ label: 'cost', values: (r) => [...r.task.raw.matchAll(/cost:: (\d+)/g)].map((m) => m[1] ?? '') }],
			context: { today: TODAY, taskAt: () => undefined, noteProgress: () => ({ done: 0, total: 0 }) },
			openTask: () => {},
			toggleTask: () => Promise.resolve(false),
			editTask: () => Promise.resolve(false),
			editText: () => {},
			renderValue: () => {},
			tasksPluginAvailable: false,
			touch: false,
			links: { open: () => {}, hover: () => {}, exists: () => true, openIcon: () => {} },
			...over,
		});
	};
	render();
	const all = () => root.querySelector('.tasklines-collapse-all');
	return {
		root,
		base,
		all,
		regroup: (next: Partial<TaskQuery>) => {
			q = { ...q, ...next };
			render();
		},
		/** What is on screen: "- name" and "+ name" for expanded and collapsed headings (indented for the second level), and task texts. */
		screen: () =>
			root.querySelectorAll('.tasklines-item').map((el) => {
				const button = el.querySelector('.tasklines-group-toggle');
				if (!button) return el.querySelector('.tasklines-open, .tasklines-select-text')?.text.split(' ')[0];
				return `${el.hasClass('tasklines-subgroup') ? '  ' : ''}${button.getAttr('aria-expanded') === 'true' ? '-' : '+'} ${button.querySelector('.tasklines-group-name')?.text}`;
			}),
		heading: (name: string, nth = 0) => root.querySelectorAll('.tasklines-group').filter((g) => g.querySelector('.tasklines-group-name')?.text === name)[nth] ?? assert.fail(`no heading ${name}`),
		toggle(name: string, nth = 0) {
			(this.heading(name, nth).querySelector('.tasklines-group-toggle') ?? assert.fail()).click();
		},
		toggleAll: () => (all() ?? assert.fail('no arrow')).click(),
		summary: () => stats.querySelector('.tasklines-summary')?.text,
		statsLine: () => stats.text,
	};
}

test('clicking a heading hides its tasks, and clicking again shows them', () => {
	const l = list({ group: 'note' });
	assert.deepEqual(l.screen(), ['- Alpha', 'late', 'paid', '- Beta', 'plan']);
	l.toggle('Alpha');
	assert.deepEqual(l.screen(), ['+ Alpha', '- Beta', 'plan']);
	l.toggle('Alpha');
	assert.deepEqual(l.screen(), ['- Alpha', 'late', 'paid', '- Beta', 'plan']);
	assert.deepEqual([l.base.saved, l.base.writes], [null, 2], 'nothing is left in the base');
});

test('a collapsed heading keeps its counts and totals, and so does the line above the table', () => {
	const l = list({ group: 'note' });
	const words = () => [l.heading('Alpha').querySelector('.tasklines-group-summary')?.text, l.summary()];
	const before = words();
	assert.match(before[0] ?? '', /1 open · 1 overdue · 1 done.*12/);
	l.toggle('Alpha');
	assert.deepEqual(words(), before);
	l.toggleAll();
	assert.deepEqual(words(), before);
});

test('the arrow beside Task collapses while any group is open, then expands', () => {
	const l = list({ group: 'note' });
	assert.equal(l.all()?.getAttr('aria-label'), 'Collapse all groups');
	l.toggle('Alpha');
	assert.equal(l.all()?.getAttr('aria-label'), 'Collapse all groups', 'Beta is still open');
	l.toggleAll();
	assert.deepEqual(l.screen(), ['+ Alpha', '+ Beta']);
	assert.equal(l.all()?.getAttr('aria-label'), 'Expand all groups');
	l.toggleAll();
	assert.deepEqual(l.screen(), ['- Alpha', 'late', 'paid', '- Beta', 'plan']);
});

test('collapsing the groups one by one also turns the arrow to expand', () => {
	const l = list({ group: 'note' });
	l.toggle('Alpha');
	l.toggle('Beta');
	l.toggleAll();
	assert.deepEqual(l.screen(), ['- Alpha', 'late', 'paid', '- Beta', 'plan']);
});

test('no groups, no arrow: ungrouped, a base without groups, and an empty result', () => {
	assert.equal(list({ group: 'none' }).all(), null);
	assert.equal(list({ group: 'bases' }).all(), null);
	assert.equal(list({ group: 'note', text: 'nothing matches this' }).all(), null);
	assert.equal(list({ group: 'note' }, {}, []).all(), null);
});

test('a setting saved for groups never hides an ungrouped list', () => {
	const l = list({ group: 'note' });
	l.toggleAll();
	l.regroup({ group: 'none' });
	assert.deepEqual(l.screen(), ['late', 'paid', 'plan']);
	l.regroup({ group: 'status' });
	assert.deepEqual(l.screen(), ['- To do', 'late', 'plan', '- Done', 'paid']);
});

test('two levels: a subgroup collapses alone, and a collapsed group hides its subgroups', () => {
	const l = list({ group: 'note', subgroup: 'status' });
	l.toggle('To do');
	assert.deepEqual(l.screen(), ['- Alpha', '  + To do', '  - Done', 'paid', '- Beta', '  - To do', 'plan']);
	l.toggle('Alpha');
	assert.deepEqual(l.screen(), ['+ Alpha', '- Beta', '  - To do', 'plan']);
	l.toggle('Alpha');
	assert.deepEqual(l.screen(), ['- Alpha', '  + To do', '  - Done', 'paid', '- Beta', '  - To do', 'plan'], 'the subgroup is as it was left');
});

test('two levels: opening a group after collapsing all shows its subgroups collapsed', () => {
	const l = list({ group: 'note', subgroup: 'status' });
	l.toggleAll();
	l.toggle('Alpha');
	assert.deepEqual(l.screen(), ['- Alpha', '  + To do', '  + Done', '+ Beta']);
});

test('a search match in a collapsed group shows as its heading, and other groups leave', () => {
	const l = list({ group: 'note' });
	l.toggleAll();
	l.regroup({ text: 'late' });
	assert.deepEqual(l.screen(), ['+ Alpha']);
	assert.match(l.heading('Alpha').querySelector('.tasklines-group-summary')?.text ?? '', /^1 open/);
});

test('a task under two tags hides only under the collapsed one, and a group with no name can collapse', () => {
	const l = list({ group: 'tag' });
	l.toggle('#a');
	assert.deepEqual(l.screen(), ['+ #a', '- #b', 'plan', '- (none)', 'late', 'paid']);
	l.toggle('(none)');
	assert.deepEqual(l.screen(), ['+ #a', '- #b', 'plan', '+ (none)']);
});

test('keyboard focus stays on the heading, and on the arrow', () => {
	const l = list({ group: 'note', subgroup: 'status' });
	l.toggle('To do', 1);
	assert.equal(focused()?.getAttr('aria-expanded'), 'false');
	assert.equal(focused()?.closest('.tasklines-item'), l.heading('To do', 1), 'the one in Beta, not in Alpha');
	l.toggleAll();
	assert.equal(focused(), l.all());
});

test('a redraw does not pull focus into the list', () => {
	const l = list({ group: 'note' });
	const elsewhere = new FakeEl('input');
	elsewhere.focus();
	l.regroup({ text: 'late' });
	assert.equal(focused(), elsewhere);
});

test('select mode: a collapsed heading\'s checkbox still covers its tasks and does not toggle the group', () => {
	const picked: string[] = [];
	const selection: SelectionHooks = { active: true, has: () => false, toggle: () => {}, setMany: (tasks) => picked.push(...tasks.map((t) => `${t.path}:${t.line}`)) };
	const l = list({ group: 'note' }, { selection });
	l.toggle('Alpha');
	(l.heading('Alpha').querySelector('.tasklines-select-box') ?? assert.fail()).click();
	assert.deepEqual(picked, ['Alpha.md:0', 'Alpha.md:1']);
	assert.deepEqual(l.screen(), ['+ Alpha', '- Beta', 'plan']);
});

test('screen readers: the row count follows what is shown, and a subgroup says which group it is in', () => {
	const l = list({ group: 'note', subgroup: 'status' });
	const count = () => l.root.querySelector('.tasklines-scroller')?.getAttr('aria-rowcount');
	assert.equal(count(), '9'); // 3 tasks, 5 headings and the column names
	l.toggleAll();
	assert.equal(count(), '3');
	l.toggleAll();
	assert.match(l.heading('To do').querySelector('.tasklines-group-toggle')?.text ?? '', /To do, in Alpha$/);
});

const DUE = TASK_COLUMNS.filter((c) => c.key === 'due');
const DUE_ROWS = [
	row('- [ ] late 📅 2026-11-01', 'Alpha', 0),
	row('- [ ] today 📅 2026-11-20', 'Alpha', 1),
	row('- [x] finished 📅 2026-11-01', 'Alpha', 2),
	row('- [ ] impossible 📅 2026-02-30', 'Alpha', 3),
];
const red: NonNullable<RenderInput['tint']> = (r) => (r.task.line === 0 ? { kind: 'overdue', tone: 'red', label: 'overdue' } : null);

test("only an open task's past due date is marked overdue, and its cell says so once", () => {
	const l = list({}, { taskColumns: DUE, tint: red }, DUE_ROWS);
	const cells = l.root.querySelectorAll('.tasklines-col-due');
	assert.deepEqual(cells.map((c) => c.hasClass('is-overdue')), [true, false, false, false]);
	assert.equal(cells[0]?.getAttr('aria-label'), 'Edit Due: 2026-11-01 (overdue)');
	assert.equal(cells[2]?.getAttr('aria-label'), 'Edit Due: 2026-11-01');
	assert.equal(cells[0]?.text, '2026-11-01', 'no hidden words that cancelling an edit would turn into visible text');
	assert.equal(l.root.querySelectorAll('.tasklines-row')[0]?.querySelector('.tasklines-sr-only'), null, 'the tint does not say it again');
});

test('without the Due column the tint says overdue', () => {
	const l = list({}, { tint: red }, DUE_ROWS);
	assert.equal(l.root.querySelectorAll('.tasklines-row')[0]?.querySelector('.tasklines-sr-only')?.text, ' (overdue)');
});

test('in select mode, where cells are not edited, the date says overdue in hidden words', () => {
	const selection: SelectionHooks = { active: true, has: () => false, set: () => {}, setMany: () => {} } as never;
	const l = list({}, { taskColumns: DUE, tint: red, selection }, DUE_ROWS);
	assert.deepEqual(l.root.querySelectorAll('.tasklines-row')[0]?.querySelectorAll('.tasklines-sr-only').map((e) => e.text), [' (overdue)']);
});

test('the line above the table shows counts, totals and how many tasks the filters hide', () => {
	assert.equal(list({}).statsLine(), list({}).summary());
	assert.match(list({ text: 'late' }).statsLine(), / · 2 filtered out$/);
});

test('checkboxes: in progress is only indeterminate, as Safari draws a box that is also checked as done', () => {
	const rows = [' ', '/', 'x', '-', '>'].map((mark, i) => row(`- [${mark}] task ${i}`, 'Alpha', i));
	const boxes = list({ statuses: [] }, {}, rows).root.querySelectorAll('.tasklines-checkbox');
	assert.deepEqual(
		boxes.map((b) => [b.attrs['data-task'], b.checked, b.indeterminate]),
		[
			[' ', false, false],
			['/', false, true],
			['x', true, false],
			['-', true, false],
			['>', true, false],
		],
	);
});
