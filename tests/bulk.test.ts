import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyText, describePlan, describeSummary, orderForWrite, planBulk, planStep, rangeKeys, shiftRecords, summarize, type BulkAction, type UndoRecord } from '../src/bulk.ts';
import { applyEdit, type EditOptions } from '../src/edit.ts';
import type { IndexedTask } from '../src/extract.ts';
import { parseTaskLine, statusKind } from '../src/parser.ts';
import { editInContent, replaceLineInContent, toggleInContent, toggleTaskLine } from '../src/writeback.ts';
import { fixtureLines } from './fixture-lines.ts';

const TODAY = '2026-11-21';
const OPTS: EditOptions = { today: TODAY, completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };
const fixtures = fixtureLines;

function task(line: string, n = 0, path = 'A.md'): IndexedTask {
	const p = parseTaskLine(line);
	assert.ok(p, line);
	return { ...p, path, line: n, depth: 0, children: [] };
}
const kindOf = (a: ReturnType<typeof planStep>) => a.kind;

test('complete: open tasks only; recurring ones through the toggle; cancelled recurring refused', () => {
	assert.deepEqual(planStep(task('- [ ] a'), { kind: 'complete' }, TODAY), { kind: 'edit', edit: { kind: 'status', value: 'x' } });
	assert.deepEqual(planStep(task('- [/] a'), { kind: 'complete' }, TODAY), { kind: 'edit', edit: { kind: 'status', value: 'x' } });
	assert.equal(kindOf(planStep(task('- [ ] a 🔁 every day 📅 2026-11-21'), { kind: 'complete' }, TODAY)), 'toggle');
	assert.equal(kindOf(planStep(task('- [x] a'), { kind: 'complete' }, TODAY)), 'skip');
	assert.equal(kindOf(planStep(task('- [-] a'), { kind: 'complete' }, TODAY)), 'skip', 'Complete leaves cancelled tasks alone');
});

test('reopen: finished tasks back to to-do', () => {
	assert.deepEqual(planStep(task('- [x] a ✅ 2026-11-01'), { kind: 'reopen' }, TODAY), { kind: 'edit', edit: { kind: 'status', value: ' ' } });
	assert.deepEqual(planStep(task('- [-] a'), { kind: 'reopen' }, TODAY), { kind: 'edit', edit: { kind: 'status', value: ' ' } });
	assert.equal(kindOf(planStep(task('- [ ] a'), { kind: 'reopen' }, TODAY)), 'skip');
});

test('status: same rules as the board for done; a specific character otherwise', () => {
	assert.equal(kindOf(planStep(task('- [ ] a 🔁 every day 📅 2026-11-21'), { kind: 'status', char: 'x' }, TODAY)), 'toggle');
	assert.equal(kindOf(planStep(task('- [-] a 🔁 every day 📅 2026-11-21'), { kind: 'status', char: 'x' }, TODAY)), 'refuse');
	assert.deepEqual(planStep(task('- [ ] a'), { kind: 'status', char: '!' }, TODAY), { kind: 'edit', edit: { kind: 'status', value: '!' } }, 'a custom status of the same kind still changes');
	assert.equal(kindOf(planStep(task('- [/] a'), { kind: 'status', char: '/' }, TODAY)), 'skip');
});

test('dates: set, remove (a recurring task keeps its last date), shift from today once past', () => {
	const set: BulkAction = { kind: 'set-date', field: 'due', value: '2026-12-01' };
	assert.deepEqual(planStep(task('- [ ] a'), set, TODAY), { kind: 'edit', edit: { kind: 'date', field: 'due', value: '2026-12-01' } });
	assert.equal(kindOf(planStep(task('- [ ] a 📅 2026-12-01'), set, TODAY)), 'skip');
	const remove: BulkAction = { kind: 'set-date', field: 'due', value: null };
	assert.equal(kindOf(planStep(task('- [ ] a'), remove, TODAY)), 'skip');
	assert.equal(kindOf(planStep(task('- [ ] a 🔁 every week 📅 2026-11-20'), remove, TODAY)), 'refuse');
	assert.equal(kindOf(planStep(task('- [ ] a 🔁 every week ⏳ 2026-11-19 📅 2026-11-20'), remove, TODAY)), 'edit');
	const later: BulkAction = { kind: 'shift-date', field: 'due', days: 1 };
	assert.deepEqual(planStep(task('- [ ] a 📅 2026-12-01'), later, TODAY), { kind: 'edit', edit: { kind: 'date', field: 'due', value: '2026-12-02' } });
	assert.deepEqual(planStep(task('- [ ] a 📅 2026-11-01'), later, TODAY), { kind: 'edit', edit: { kind: 'date', field: 'due', value: '2026-11-22' } }, 'overdue: from today');
	assert.equal(kindOf(planStep(task('- [ ] a'), later, TODAY)), 'skip', 'no date to move');
	assert.equal(kindOf(planStep(task('- [ ] a 📅 2026-11-31'), later, TODAY)), 'skip', 'not a real date');
	assert.equal(kindOf(planStep(task('- [ ] a'), { kind: 'set-date', field: 'due', value: '2026-02-30' }, TODAY)), 'refuse');
	assert.deepEqual(planStep(task('- [ ] a'), { kind: 'set-date', field: 'scheduled', value: '2026-12-01' }, TODAY), { kind: 'edit', edit: { kind: 'date', field: 'scheduled', value: '2026-12-01' } });
});

test('priority', () => {
	assert.deepEqual(planStep(task('- [ ] a'), { kind: 'priority', value: 'high' }, TODAY), { kind: 'edit', edit: { kind: 'priority', value: 'high' } });
	assert.equal(kindOf(planStep(task('- [ ] a ⏫'), { kind: 'priority', value: 'high' }, TODAY)), 'skip');
});

test('write order: note by note, bottom line first', () => {
	const steps = [task('- [ ] a', 2, 'A.md'), task('- [ ] b', 9, 'B.md'), task('- [ ] c', 7, 'A.md'), task('- [ ] d', 1, 'B.md')].map((t) => ({ task: t }));
	assert.deepEqual(orderForWrite(steps).map((s) => `${s.task.path}:${s.task.line}`), ['A.md:7', 'A.md:2', 'B.md:9', 'B.md:1']);
});

test('undo records below an insertion move down', () => {
	const records: UndoRecord[] = [
		{ path: 'A.md', line: 9, written: 'x', original: 'y' },
		{ path: 'A.md', line: 2, written: 'x', original: 'y' },
		{ path: 'B.md', line: 9, written: 'x', original: 'y' },
	];
	shiftRecords(records, 'A.md', 5, 2);
	assert.deepEqual(records.map((r) => r.line), [10, 2, 9]);
	shiftRecords(records, 'A.md', 5, 1);
	assert.deepEqual(records.map((r) => r.line), [10, 2, 9], 'one line for one: nothing moves');
});

test('reports and confirmations', () => {
	const s = summarize([{ outcome: 'written' }, { outcome: 'written', toggle: true }, { outcome: 'skipped', reason: 'already finished' }, { outcome: 'skipped', reason: 'already finished' }, { outcome: 'refused', reason: 'line changed' }]);
	assert.deepEqual([s.written, s.skipped, s.refused, s.toggled], [2, 2, 1, 1]);
	assert.equal(describeSummary({ kind: 'complete' }, 5, s), "Completed 2 of 5 tasks. 2 skipped: already finished. 1 refused: line changed. 1 recurring task completed through the Tasks plugin can't be undone here.");
	const plan = planBulk([task('- [ ] a', 0, 'A.md'), task('- [x] b', 1, 'A.md'), task('- [ ] c 🔁 every day 📅 2026-11-21', 0, 'B.md')], { kind: 'complete' }, TODAY);
	const d = describePlan({ kind: 'complete' }, plan);
	assert.deepEqual([d.writes, d.notes, d.toggles], [2, 2, 1]);
	assert.match(d.text, /^Complete 2 tasks in 2 notes\? 1 selected task will be skipped or refused\. 1 recurring task/);
});

// A whole batch on one note, in memory, with the real write-back functions: a recurring task
// (completed by a stand-in Tasks plugin, which adds a line) between two plain ones. Written in the
// planned order, then undone: every edited line goes back, and only the recurring completion stays.
test('a batch with a recurring completion keeps every line number right, and undoes cleanly', () => {
	const lines = ['# Note', '- [ ] first 📅 2026-11-20', '- [ ] water 🔁 every week 📅 2026-11-20', 'prose', '- [ ] last 📅 2026-11-25', ''];
	let content = lines.join('\n');
	const tasks = [1, 2, 4].map((n) => task(lines[n] ?? '', n, 'N.md'));
	const plan = orderForWrite(planBulk(tasks, { kind: 'complete' }, TODAY));
	const fakeTasks = (line: string) => {
		const p = parseTaskLine(line);
		assert.ok(p);
		return `${line.replace('2026-11-20', '2026-11-27')}\n${toggleTaskLine(line, p, OPTS)}`;
	};
	const records: UndoRecord[] = [];
	for (const step of plan) {
		const ref = { line: step.task.line, raw: step.task.raw };
		if (step.op.kind === 'toggle') {
			const r = toggleInContent(content, ref, { ...OPTS, external: fakeTasks, expectDone: true });
			assert.ok(r.ok, r.ok ? '' : r.detail);
			content = r.content;
			shiftRecords(records, 'N.md', step.task.line, r.newLines.length);
		} else if (step.op.kind === 'edit') {
			const r = editInContent(content, ref, step.op.edit, OPTS);
			assert.ok(r.ok && r.changed, r.ok ? '' : r.detail);
			content = r.content;
			records.push({ path: 'N.md', line: step.task.line, written: r.newLine, original: step.task.raw });
		}
	}
	assert.deepEqual(content.split('\n'), [
		'# Note',
		'- [x] first 📅 2026-11-20 ✅ 2026-11-21',
		'- [ ] water 🔁 every week 📅 2026-11-27',
		'- [x] water 🔁 every week 📅 2026-11-20 ✅ 2026-11-21',
		'prose',
		'- [x] last 📅 2026-11-25 ✅ 2026-11-21',
		'',
	]);
	assert.deepEqual(records.map((r) => r.line).sort(), [1, 5], 'the record for "last" moved down with the insertion');
	for (const r of [...records].reverse()) {
		const u = replaceLineInContent(content, { line: r.line, raw: r.written }, r.original);
		assert.ok(u.ok, u.ok ? '' : u.detail);
		content = u.content;
	}
	assert.deepEqual(content.split('\n'), ['# Note', '- [ ] first 📅 2026-11-20', '- [ ] water 🔁 every week 📅 2026-11-27', '- [x] water 🔁 every week 📅 2026-11-20 ✅ 2026-11-21', 'prose', '- [ ] last 📅 2026-11-25', '']);
});

// Every fixture through every action: the planned edit either refuses or does what the action says.
const ACTIONS: BulkAction[] = [
	{ kind: 'complete' },
	{ kind: 'reopen' },
	{ kind: 'status', char: '/' },
	{ kind: 'priority', value: 'high' },
	{ kind: 'set-date', field: 'due', value: '2026-12-24' },
	{ kind: 'set-date', field: 'due', value: null },
	{ kind: 'shift-date', field: 'scheduled', days: 7 },
	{ kind: 'add-tag', tag: '#bulk' },
	{ kind: 'remove-tag', tag: '#work' },
];
// Counted across the fixtures below, so a run where every edit is quietly refused can't pass.
const bulkRuns = { fixtures: 0, addTag: 0 };
for (const f of fixtures) {
	test(`bulk actions: ${f.name}`, () => {
		const t = task(f.line);
		bulkRuns.fixtures++;
		for (const action of ACTIONS) {
			const op = planStep(t, action, TODAY);
			if (op.kind !== 'edit') continue;
			let out: string;
			try {
				// applyEdit takes the parser's own reading of the line, as the writer gives it.
				out = applyEdit(f.line, parseTaskLine(f.line) ?? t, op.edit, OPTS);
			} catch {
				continue; // refused: nothing would be written
			}
			if (action.kind === 'add-tag') bulkRuns.addTag++;
			const after = task(out);
			const where = `${action.kind}: ${out}`;
			if (action.kind === 'complete') assert.equal(statusKind(after.status), 'done', where);
			if (action.kind === 'reopen') assert.equal(statusKind(after.status), 'todo', where);
			if (action.kind === 'status') assert.equal(after.status, action.char, where);
			if (action.kind === 'priority') assert.equal(after.priority, action.value, where);
			if (action.kind === 'set-date') assert.equal(after.due ?? null, action.value, where);
			if (action.kind === 'shift-date') assert.ok(after.scheduled && after.scheduled > TODAY, where);
			const lower = (l: string[]) => l.map((x) => x.toLowerCase());
			if (action.kind === 'add-tag') assert.ok(lower(after.tags).includes(action.tag), where);
			if (action.kind === 'remove-tag') assert.ok(!lower(after.tags).includes(action.tag), where);
			const words = (text: string) => (action.kind === 'add-tag' || action.kind === 'remove-tag' ? text.split(/\s+/).filter((w) => !w.startsWith('#')).join(' ') : text.replace(/\s+/g, ' ').trim());
			assert.equal(words(after.text), words(t.text), `${where}: text kept`);
		}
	});
}

test('bulk actions: Add tag writes on nearly every fixture', () => {
	assert.ok(bulkRuns.fixtures > 50, JSON.stringify(bulkRuns));
	assert.ok(bulkRuns.addTag > bulkRuns.fixtures * 0.9, JSON.stringify(bulkRuns));
});

test('rangeKeys: from the anchor to the clicked task in screen order, either direction', () => {
	const order = ['a', 'b', 'c', 'd', 'e'];
	assert.deepEqual(rangeKeys(order, 'b', 'd'), ['b', 'c', 'd']);
	assert.deepEqual(rangeKeys(order, 'd', 'b'), ['b', 'c', 'd']);
	assert.deepEqual(rangeKeys(order, 'c', 'c'), ['c']);
	assert.equal(rangeKeys(order, 'x', 'b'), null, 'an anchor no longer shown selects just the one task');
	assert.equal(rangeKeys(order, 'b', 'x'), null);
});

test('date field: scheduled and start are planned and written in the line\'s own format', () => {
	for (const field of ['scheduled', 'start'] as const) {
		const op = planStep(task('- [ ] a ⏫'), { kind: 'set-date', field, value: '2026-12-01' }, TODAY);
		assert.deepEqual(op, { kind: 'edit', edit: { kind: 'date', field, value: '2026-12-01' } });
		const t = task('- [ ] a [due:: 2026-11-01]');
		const written = applyEdit(t.raw, t, { kind: 'date', field, value: '2026-12-01' }, OPTS);
		assert.ok(written && written.includes(`[${field}:: 2026-12-01]`), `a Dataview line gets a Dataview ${field} field: ${written}`);
		assert.ok(written.includes('[due:: 2026-11-01]'), 'the due date stays');
	}
});

test('copyText: a plain list with links, or the task lines as written', () => {
	const tasks = [task('- [ ] Fix gate ⏫ 📅 2026-11-18', 3, 'Projects/Beta.md'), { ...task('> - [x] In a callout ✅ 2026-11-02 ^blk', 7, 'Projects/Alpha.md') }, task('\t- [/] Nested [due:: 2026-11-30]', 9, 'B.md')];
	const link = (t: IndexedTask) => `[[${t.path.replace(/\.md$/, '')}${t.blockId ? `#^${t.blockId}` : ''}]]`;
	assert.equal(copyText(tasks, 'links', link), ['- Fix gate ([[Projects/Beta]])', '- In a callout ([[Projects/Alpha#^blk]])', '- Nested ([[B]])'].join('\n'));
	assert.equal(copyText(tasks, 'lines', link), ['- [ ] Fix gate ⏫ 📅 2026-11-18', '- [x] In a callout ✅ 2026-11-02 ^blk', '- [/] Nested [due:: 2026-11-30]'].join('\n'));
	assert.ok(!copyText(tasks, 'links', link).includes('['.concat(' ]')), 'the list form has no checkboxes, so pasting it makes no new tasks');
});

test('tags: add skips tasks that have it, remove skips tasks without it, in any case', () => {
	assert.deepEqual(planStep(task('- [ ] a'), { kind: 'add-tag', tag: '#x' }, TODAY), { kind: 'edit', edit: { kind: 'tags', add: ['#x'], remove: [] } });
	assert.equal(kindOf(planStep(task('- [ ] a #X'), { kind: 'add-tag', tag: '#x' }, TODAY)), 'skip');
	assert.deepEqual(planStep(task('- [ ] a #X'), { kind: 'remove-tag', tag: '#x' }, TODAY), { kind: 'edit', edit: { kind: 'tags', add: [], remove: ['#x'] } });
	assert.equal(kindOf(planStep(task('- [ ] a'), { kind: 'remove-tag', tag: '#x' }, TODAY)), 'skip');
	const s = summarize([{ outcome: 'written' }, { outcome: 'skipped', reason: 'already has that tag' }]);
	assert.equal(describeSummary({ kind: 'add-tag', tag: '#x' }, 2, s), 'Added #x to 1 of 2 tasks. 1 skipped: already has that tag.');
	assert.equal(describeSummary({ kind: 'remove-tag', tag: '#x' }, 1, summarize([{ outcome: 'written' }])), 'Removed #x from 1 of 1 task.');
});

test('remove tag: refused on lines where it would take off the Tasks global filter', () => {
	const op = planStep(task('- [ ] a #task'), { kind: 'remove-tag', tag: '#task' }, TODAY, '#task');
	assert.equal(op.kind, 'refuse');
	assert.match(op.kind === 'refuse' ? op.reason : '', /global filter, #task,/);
	const holds = planStep(task('- [ ] a #tasks'), { kind: 'remove-tag', tag: '#tasks' }, TODAY, '#task');
	assert.match(holds.kind === 'refuse' ? holds.reason : '', /^#tasks stays: it holds the Tasks plugin’s global filter, #task,/);
	assert.equal(kindOf(planStep(task('- [ ] a #task #x'), { kind: 'remove-tag', tag: '#x' }, TODAY, '#task')), 'edit');
	assert.equal(kindOf(planStep(task('- [ ] a #task'), { kind: 'remove-tag', tag: '#task' }, TODAY)), 'edit', 'no filter set');
	const plan = planBulk([task('- [ ] a #task', 0), task('- [ ] b #task', 1)], { kind: 'remove-tag', tag: '#task' }, TODAY, '#task');
	assert.deepEqual(plan.map((s) => s.op.kind), ['refuse', 'refuse']);
});
