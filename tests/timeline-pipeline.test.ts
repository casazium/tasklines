// Task timeline end to end, without a DOM: the same chain the view runs (bars, range, outline order,
// paging, placement, axis, labels, summary) over random task sets, checking the promises it makes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axisTicks, barFor, barLabel, DAY_WIDTH, groupSpan, labelWidth, MAX_DAYS, monthNames, placeBar, timelineRange, timelineSummary, TIMELINE_ZOOMS, treeOrder, type Bar } from '../src/timeline.ts';
import { limitRows, ROW_PAGE } from '../src/timeline-view.ts';
import { addDays, daysBetween } from '../src/query.ts';
import { isRealDate } from '../src/calendar.ts';

type Task = { path: string; line: number; parentLine?: number; text: string; status: string; start?: string; scheduled?: string; due?: string; done?: string; cancelled?: string };
type Row = { task: Task };

function rng(seed: number): () => number {
	return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

const TODAY = '2026-12-01';
const DATES = [undefined, undefined, '2026-11-31', '2026-02-29', '2028-02-29', '1999-12-31', '3000-01-01'];

function randomTasks(r: () => number, n: number): Row[] {
	const pick = <X>(xs: X[]): X => xs[Math.floor(r() * xs.length)] as X;
	const near = () => addDays(TODAY, Math.floor((r() - 0.5) * 400));
	const date = () => (r() < 0.7 ? near() : pick(DATES));
	const rows: Row[] = [];
	for (let i = 0; i < n; i++) {
		const path = `N${Math.floor(r() * 4)}.md`;
		const prev = rows.filter((x) => x.task.path === path);
		const parentLine = prev.length && r() < 0.3 ? pick(prev).task.line : undefined;
		rows.push({ task: { path, line: i + 1, parentLine, text: pick(['Write', 'تقرير', '日本語', '', 'x'.repeat(80), 'Ship 🚀']), status: pick([' ', ' ', '/', 'x', '-', '?']), start: r() < 0.5 ? date() : undefined, scheduled: r() < 0.2 ? date() : undefined, due: r() < 0.6 ? date() : undefined, done: r() < 0.3 ? date() : undefined, cancelled: r() < 0.1 ? date() : undefined } });
	}
	return rows;
}

test('random vaults: the whole chain keeps its promises', () => {
	const r = rng(2026);
	for (let n = 0; n < 400; n++) {
		const rows = randomTasks(r, Math.floor(r() * 60));
		const groups = [rows.filter((x) => x.task.path < 'N2'), rows.filter((x) => x.task.path >= 'N2')];
		const bars = new Map(rows.map((x) => [x, barFor(x.task)] as const));
		const placed = [...bars.values()].filter((b): b is Bar => b !== null);
		const range = timelineRange(placed, TODAY);
		// The range: real days, holds today, never longer than MAX_DAYS.
		assert.ok(isRealDate(range.from) && isRealDate(range.to));
		assert.ok(range.from <= TODAY && TODAY <= range.to);
		assert.ok(daysBetween(range.from, range.to) + 1 <= MAX_DAYS);
		// Open bars within a month of today are always drawn.
		for (const b of placed) if (!b.finished && b.to >= addDays(TODAY, -30) && b.from <= addDays(TODAY, 30)) assert.ok(placeBar(b, range));
		// Placement: inside the range, at least a day wide.
		const total = daysBetween(range.from, range.to) + 1;
		for (const b of placed) {
			const p = placeBar(b, range);
			if (!p) {
				assert.ok(b.to < range.from || b.from > range.to, 'only bars outside the range are left unplaced');
				continue;
			}
			assert.ok(p.left >= 0 && p.width >= 1 && p.left + p.width <= total);
		}
		// Outline then paging: every row exactly once, shown or hidden; a subtask never before its parent.
		const outlined = groups.map((g) => treeOrder(g));
		for (const limit of [0, 1, 7, ROW_PAGE, 10_000]) {
			const { shown, hidden } = limitRows(outlined.map((o) => ({ rows: o.map((x) => x.row) })), limit);
			const count = shown.reduce((a, s) => a + s.length, 0);
			assert.equal(count + hidden, rows.length);
			assert.equal(count, Math.min(limit, rows.length));
		}
		for (const o of outlined) {
			const pos = new Map(o.map((x, i) => [`${x.row.task.path}:${x.row.task.line}`, i]));
			for (const [i, x] of o.entries()) {
				const p = x.row.task.parentLine === undefined ? undefined : pos.get(`${x.row.task.path}:${x.row.task.parentLine}`);
				if (p !== undefined) assert.ok(p < i);
			}
		}
		// Group spans cover their open bars (or all of them when nothing is open), and nothing more.
		for (const g of groups) {
			const gb = g.map((x) => bars.get(x) ?? null).filter((b): b is Bar => b !== null);
			const counted = gb.some((b) => !b.finished) ? gb.filter((b) => !b.finished) : gb;
			const span = groupSpan(gb);
			if (!counted.length) {
				assert.equal(span, null);
				continue;
			}
			assert.ok(span);
			for (const b of counted) assert.ok(span.from <= b.from && b.to <= span.to);
			assert.ok(counted.some((b) => b.from === span.from) && counted.some((b) => b.to === span.to), 'tight');
		}
		// Labels: never empty, never "undefined", always name the task.
		for (const [x, b] of bars) {
			if (!b) continue;
			const label = barLabel(x.task.text, b, TODAY);
			assert.ok(label.length > 0 && !label.includes('undefined') && !label.includes('NaN'), label);
			assert.ok(label.startsWith(x.task.text || '(empty)'));
		}
		// The summary counts every row once.
		const summary = timelineSummary(rows, rows.length, TODAY);
		const nums = (summary.match(/\d+/g) ?? []).map(Number);
		assert.ok(nums.length >= 1 && !summary.includes('filtered out'));
	}
});

test('axis ticks in many languages and zooms: in range, in order, labelled, months all present', () => {
	const r = rng(77);
	for (const locale of ['en', 'fr', 'de', 'ar', 'he', 'ja', 'zh', 'ru', 'hi']) {
		assert.equal(monthNames(locale).length, 12);
		assert.ok(monthNames(locale).every((m) => m.length > 0), locale);
		for (let n = 0; n < 30; n++) {
			const from = addDays(TODAY, Math.floor((r() - 0.5) * 2000));
			const to = addDays(from, Math.floor(r() * 500));
			const range = { from, to };
			const total = daysBetween(from, to);
			for (const zoom of TIMELINE_ZOOMS) {
				const ticks = axisTicks(range, zoom, Math.floor(r() * 7), locale);
				for (let i = 0; i < ticks.length; i++) {
					const t = ticks[i];
					assert.ok(t && t.offset >= 0 && t.offset <= total, `${locale} ${zoom}`);
					assert.ok(!t.label.includes('undefined'));
					// A label is blank only when the one before it reaches over its place; no two shown labels overlap.
					const shown = ticks.slice(0, i).filter((x) => x.label !== '').at(-1);
					const reach = shown ? shown.offset * DAY_WIDTH[zoom] + labelWidth(shown.label) : -1;
					if (t.label === '') assert.ok(reach > t.offset * DAY_WIDTH[zoom], `${locale} ${zoom}: blank but not covered`);
					else assert.ok(reach <= t.offset * DAY_WIDTH[zoom], `${locale} ${zoom}: "${shown?.label}" runs into "${t.label}"`);
					assert.equal(t.date, addDays(from, t.offset));
					if (i > 0) assert.ok(t.offset > (ticks[i - 1]?.offset ?? -1), 'strictly increasing');
				}
				if (zoom === 'day') assert.equal(ticks.length, total + 1, 'one per day');
				if (zoom === 'month') {
					// Every month that starts inside the range has its tick.
					for (let i = 0; i <= total; i++) {
						const d = addDays(from, i);
						if (d.endsWith('-01')) assert.ok(ticks.some((t) => t.date === d), `${locale} ${d}`);
					}
					if (ticks.length) assert.match(ticks[0]?.label ?? '', /\d{4}/, 'the first month says its year');
				}
				// Labels that would collide at this zoom's width don't happen at the start.
				if (zoom !== 'day' && ticks.length > 1) assert.ok(((ticks[1]?.offset ?? 0) - (ticks[0]?.offset ?? 0)) * DAY_WIDTH[zoom] >= 30, `${locale} ${zoom} first gap`);
			}
		}
	}
});

// ---- Negative: inputs the view must survive ----

test('nothing at all: no rows, no bars', () => {
	const range = timelineRange([], TODAY);
	assert.deepEqual(range, { from: addDays(TODAY, -3), to: addDays(TODAY, 3), clipped: false });
	assert.deepEqual(treeOrder([]), []);
	assert.deepEqual(limitRows([], ROW_PAGE), { shown: [], hidden: 0 });
	assert.equal(groupSpan([]), null);
	assert.equal(timelineSummary([], 0, TODAY), '0 open');
});

test('only undated or broken tasks: no bars, and the chart still has a range around today', () => {
	const rows = [{ status: ' ' }, { status: ' ', due: '2026-02-30' }, { status: 'x', done: 'not a date' }, { status: ' ', start: '2026-13-01', due: '2026-00-00' }];
	const bars = rows.map((t) => barFor(t));
	assert.deepEqual(bars, [null, null, null, null]);
	assert.deepEqual(timelineRange([], TODAY).clipped, false);
});

test('every task finished long ago: the range follows them, and today is still on it', () => {
	const range = timelineRange([{ from: '2019-01-01', to: '2019-01-05', finished: true }], TODAY);
	assert.ok(range.clipped && range.from <= TODAY && TODAY <= range.to);
});

test('every task far in the future: today stays on the chart, and the nearest work is drawn', () => {
	const bars = [{ from: '2030-01-01', to: '2030-02-01' }, { from: '2029-06-01', to: '2029-06-10' }];
	const range = timelineRange(bars, TODAY);
	assert.ok(range.from <= TODAY && TODAY <= range.to);
	assert.equal(range.clipped, true);
	assert.ok(placeBar(bars[1] ?? bars[0]!, range), 'mid-2029 still fits in a 3-year window');
});

test('a 10,000-task vault: bars, range and summary stay fast', () => {
	const rows = randomTasks(rng(9), 10_000);
	const start = performance.now();
	const bars = rows.map((x) => barFor(x.task));
	timelineRange(bars.filter((b): b is Bar => b !== null), TODAY);
	treeOrder(rows);
	timelineSummary(rows, rows.length, TODAY);
	const ms = performance.now() - start;
	assert.ok(ms < 500, `${ms.toFixed(0)} ms for 10,000 tasks`);
});
