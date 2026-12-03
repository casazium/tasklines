// Task timeline: subtasks in outline order (treeOrder) and the summary bar for a group (groupSpan).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rangeKeys } from '../src/bulk.ts';
import { groupSpan, screenOrder, spanLabel, treeOrder } from '../src/timeline.ts';

type Row = { task: { path: string; line: number; parentLine?: number }; name: string };
const row = (name: string, line: number, parentLine?: number, path = 'A.md'): Row => ({ name, task: { path, line, parentLine } });
const outline = (rows: Row[]) => treeOrder(rows).map((x) => `${'  '.repeat(x.depth)}${x.row.name}`);

// ---- Positive: outlines as the note shows them ----

test('subtasks follow their parent, indented', () => {
	const rows = [row('Plan', 1), row('Draft', 2, 1), row('Review', 3, 1), row('Ship', 5)];
	assert.deepEqual(outline(rows), ['Plan', '  Draft', '  Review', 'Ship']);
});

test('deep nesting keeps each level under its own parent', () => {
	const rows = [row('A', 1), row('A1', 2, 1), row('A1a', 3, 2), row('A1a-i', 4, 3), row('A2', 5, 1), row('B', 6)];
	assert.deepEqual(outline(rows), ['A', '  A1', '    A1a', '      A1a-i', '  A2', 'B']);
});

test('a sort that puts a subtask before its parent is undone for the outline, siblings keep the sort', () => {
	// Sorted by due date: the subtasks happen to come first, and in reverse line order.
	const rows = [row('Review', 3, 1), row('Draft', 2, 1), row('Ship', 5), row('Plan', 1)];
	assert.deepEqual(outline(rows), ['Ship', 'Plan', '  Review', '  Draft']);
});

test('the same line number in different notes is not a parent', () => {
	const rows = [row('A parent', 1, undefined, 'A.md'), row('B child', 2, 1, 'B.md')];
	assert.deepEqual(outline(rows), ['A parent', 'B child'], 'B.md line 1 is not in the list');
});

// ---- Negative and edge cases ----

test('a subtask whose parent is filtered out moves to the top level', () => {
	const rows = [row('Draft', 2, 1), row('Review', 3, 1), row('Ship', 5)];
	assert.deepEqual(outline(rows), ['Draft', 'Review', 'Ship']);
});

test('a grandchild whose parent is filtered out goes to the top level, not under its grandparent', () => {
	// Plan > Draft > Detail, with Draft filtered out: Detail's nearest parent task is Draft, not Plan.
	const rows = [row('Plan', 1), row('Detail', 3, 2)];
	assert.deepEqual(outline(rows), ['Plan', 'Detail']);
});

test('empty, single, and a row listed twice', () => {
	assert.deepEqual(treeOrder([]), []);
	assert.deepEqual(outline([row('Only', 1)]), ['Only']);
	const twice = row('Twice', 1);
	assert.deepEqual(outline([twice, twice]), ['Twice'], 'shown once');
});

test('a row naming itself as parent, or a parent loop, still appears exactly once', () => {
	assert.deepEqual(outline([row('Self', 4, 4)]), ['Self']);
	const loop = [row('X', 1, 2), row('Y', 2, 1), row('Z', 3)];
	const out = outline(loop);
	assert.equal(out.length, 3);
	assert.deepEqual([...out].map((x) => x.trim()).sort(), ['X', 'Y', 'Z']);
});

// ---- Property: outline order is always a faithful rearrangement ----

test('random task trees: every row once, children right after their parent, siblings in order', () => {
	let seed = 11;
	const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	for (let n = 0; n < 2000; n++) {
		// Build a random outline as a note would have it, then shuffle and filter it like a query would.
		const notes = ['A.md', 'B.md'];
		const all: Row[] = [];
		for (const path of notes) {
			const stack: number[] = [];
			const count = Math.floor(r() * 12);
			for (let line = 1; line <= count; line++) {
				const depth = Math.min(stack.length, Math.floor(r() * 4));
				stack.length = depth;
				all.push(row(`${path}:${line}`, line, depth ? stack[depth - 1] : undefined, path));
				stack.push(line);
			}
		}
		const shown = all.filter(() => r() > 0.25).sort(() => r() - 0.5);
		const out = treeOrder(shown);
		const key = (x: Row) => `${x.task.path}:${x.task.line}`;
		assert.deepEqual(out.map((x) => key(x.row)).sort(), shown.map(key).sort(), 'a permutation');
		const pos = new Map(out.map((x, i) => [x.row, i]));
		const present = new Map(shown.map((x) => [key(x), x]));
		for (const [i, x] of out.entries()) {
			const parent = x.row.task.parentLine === undefined ? undefined : present.get(`${x.row.task.path}:${x.row.task.parentLine}`);
			if (parent) {
				const p = pos.get(parent) ?? -1;
				assert.ok(p < i, 'after its parent');
				assert.equal(x.depth, (out[p]?.depth ?? -1) + 1, 'one deeper than its parent');
				// Everything between the parent and this row is deeper than the parent (the subtree is contiguous).
				for (let j = p + 1; j < i; j++) assert.ok((out[j]?.depth ?? 0) > (out[p]?.depth ?? 0), 'contiguous subtree');
			} else assert.equal(x.depth, 0, 'no parent shown: top level');
		}
		// Siblings keep their relative order from the input.
		const byParent = new Map<string, Row[]>();
		for (const x of shown) {
			const p = x.task.parentLine === undefined || !present.has(`${x.task.path}:${x.task.parentLine}`) ? 'root' : `${x.task.path}:${x.task.parentLine}`;
			byParent.set(p, [...(byParent.get(p) ?? []), x]);
		}
		for (const sibs of byParent.values()) {
			const idx = sibs.map((s) => pos.get(s) ?? -1);
			assert.deepEqual(idx, [...idx].sort((a, b) => a - b), 'siblings in input order');
		}
	}
});

// ---- Group summary bars ----

test('a group spans its earliest to its latest date', () => {
	assert.deepEqual(groupSpan([{ from: '2026-12-03', to: '2026-12-09' }, { from: '2026-11-28', to: '2026-12-01' }, { from: '2026-12-20', to: '2026-12-20' }]), { from: '2026-11-28', to: '2026-12-20' });
});

test('undated tasks are skipped; a group with no dates has no bar', () => {
	assert.deepEqual(groupSpan([null, { from: '2026-12-05', to: '2026-12-06' }, null]), { from: '2026-12-05', to: '2026-12-06' });
	assert.equal(groupSpan([null, null]), null);
	assert.equal(groupSpan([]), null);
});

test('a single milestone spans one day', () => {
	assert.deepEqual(groupSpan([{ from: '2026-12-21', to: '2026-12-21' }]), { from: '2026-12-21', to: '2026-12-21' });
});

test('random groups: the span covers every bar and touches the extremes', () => {
	let seed = 5;
	const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const day = (n: number) => `2026-${String(1 + (n % 12)).padStart(2, '0')}-${String(1 + (n % 28)).padStart(2, '0')}`;
	for (let n = 0; n < 2000; n++) {
		const bars = Array.from({ length: Math.floor(r() * 10) }, () => {
			if (r() < 0.2) return null;
			const a = day(Math.floor(r() * 400));
			const b = day(Math.floor(r() * 400));
			return a <= b ? { from: a, to: b } : { from: b, to: a };
		});
		const span = groupSpan(bars);
		const real = bars.filter((b): b is { from: string; to: string } => b !== null);
		if (!real.length) {
			assert.equal(span, null);
			continue;
		}
		assert.ok(span);
		for (const b of real) assert.ok(span.from <= b.from && b.to <= span.to);
		assert.ok(real.some((b) => b.from === span.from) && real.some((b) => b.to === span.to));
	}
});

test('a group with open work spans that work, not its history', () => {
	assert.deepEqual(groupSpan([{ from: '2023-06-01', to: '2023-06-01', finished: true }, { from: '2026-12-03', to: '2026-12-09' }]), { from: '2026-12-03', to: '2026-12-09' });
	assert.deepEqual(groupSpan([{ from: '2023-06-01', to: '2023-06-01', finished: true }, { from: '2026-11-01', to: '2026-11-05', finished: true }]), { from: '2023-06-01', to: '2026-11-05' }, 'all finished: the whole history');
	assert.deepEqual(groupSpan([{ from: '2026-11-01', to: '2026-11-05', finished: true }, null]), { from: '2026-11-01', to: '2026-11-05' });
});

test('summary bar words use the same dates as bars, in the chosen language', () => {
	const today = '2026-12-01';
	assert.equal(spanLabel('Launch plan', { from: '2026-11-24', to: '2026-12-21' }, today), 'Launch plan: 24 Nov to 21 Dec');
	assert.equal(spanLabel('Launch plan', { from: '2026-12-21', to: '2026-12-21' }, today), 'Launch plan: 21 Dec', 'one day');
	assert.equal(spanLabel('', { from: '2026-11-24', to: '2031-06-01' }, today), '(none): 24 Nov to 1 Jun 2031', 'another year is spelled out; no label reads "(none)"');
	assert.ok(!spanLabel('Plan', { from: '2026-12-01', to: '2026-12-02' }, today, 'fr').includes('Dec'), 'French month names');
});

// ---- Select mode: the order Shift-click ranges follow (screenOrder) ----

const names = (rows: Row[]) => rows.map((r) => r.name);

test('screen order is group by group, each in outline order', () => {
	const groups = [{ rows: [row('Review', 3, 1), row('Plan', 1)] }, { rows: [row('Other', 9, undefined, 'B.md')] }];
	assert.deepEqual(names(screenOrder(groups)), ['Plan', 'Review', 'Other']);
});

test('a task in two groups (two tags) counts once, where it first appears', () => {
	const shared = row('Shared', 4);
	const groups = [{ rows: [row('Alpha', 1), shared] }, { rows: [shared, row('Beta', 7)] }];
	assert.deepEqual(names(screenOrder(groups)), ['Alpha', 'Shared', 'Beta']);
});

test('empty groups and no groups', () => {
	assert.deepEqual(screenOrder([]), []);
	assert.deepEqual(names(screenOrder([{ rows: [] }, { rows: [row('Only', 1)] }])), ['Only']);
});

test('a Shift-click range follows the screen, not the sort: a subtask drawn under its parent is inside it', () => {
	// Sorted by due date the subtask comes first, but the timeline draws it under its parent.
	const groups = [{ rows: [row('Draft', 2, 1), row('Ship', 5), row('Plan', 1), row('Later', 8)] }];
	const keys = screenOrder(groups).map((r) => `${r.task.path}\n${r.task.line}`);
	// From Ship down to Draft: on screen that is Ship, Plan, Draft.
	assert.deepEqual(rangeKeys(keys, 'A.md\n5', 'A.md\n2'), ['A.md\n5', 'A.md\n1', 'A.md\n2']);
});
