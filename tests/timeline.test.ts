// Task timeline (spike): bar rules, the range, placement, the axis and the words for each bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axisTicks, barFor, barLabel, DAY_WIDTH, labelWidth, MAX_DAYS, nameColumnWidth, MAX_DAYS_BEFORE_TODAY, monthNames, normalizeZoom, placeBar, squeezedTick, STICK_GAP, tickSpans, timelineRange, timelineSummary, type Bar } from '../src/timeline.ts';
import { limitRows, ROW_PAGE } from '../src/timeline-view.ts';
import { configureStatuses, DEFAULT_STATUSES, statusKind } from '../src/parser.ts';
import { addDays, daysBetween } from '../src/query.ts';
import { isRealDate } from '../src/calendar.ts';

type T = Parameters<typeof barFor>[0];
const t = (o: Partial<T>): T => ({ status: ' ', ...o });
const TODAY = '2026-12-01';

// ---- Bar rules ----

test('start and due make a bar', () => {
	assert.deepEqual(barFor(t({ start: '2026-12-02', due: '2026-12-09' })), { shape: 'bar', from: '2026-12-02', to: '2026-12-09', fromField: 'start', toField: 'due', finished: false, problems: [] });
});

test('scheduled stands in for a missing start; start wins over scheduled', () => {
	assert.equal(barFor(t({ scheduled: '2026-12-03', due: '2026-12-09' }))?.fromField, 'scheduled');
	assert.equal(barFor(t({ start: '2026-12-02', scheduled: '2026-12-05', due: '2026-12-09' }))?.from, '2026-12-02');
});

test('one date makes a milestone on that day', () => {
	for (const [o, field] of [[{ due: '2026-12-09' }, 'due'], [{ start: '2026-12-02' }, 'start'], [{ scheduled: '2026-12-05' }, 'scheduled']] as const) {
		const b = barFor(t(o));
		assert.equal(b?.shape, 'milestone', field);
		assert.equal(b?.from, b?.to);
		assert.equal(b?.toField, field);
	}
	assert.equal(barFor(t({ start: '2026-12-09', due: '2026-12-09' }))?.shape, 'milestone', 'same day');
});

test('no usable date: not on the chart', () => {
	assert.equal(barFor(t({})), null);
	assert.equal(barFor({ status: ' ', done: '2026-12-01' }), null, 'an open task with a stray done date');
});

test('a start after the end is flagged, never fixed', () => {
	const b = barFor(t({ start: '2026-12-10', due: '2026-12-01' }));
	assert.deepEqual([b?.shape, b?.from, b?.problems], ['milestone', '2026-12-01', ['start-after-end']]);
});

test('dates that are not real days are ignored and flagged', () => {
	const b = barFor(t({ start: '2026-11-31', due: '2026-12-09' }));
	assert.deepEqual([b?.shape, b?.from, b?.problems], ['milestone', '2026-12-09', ['not-a-real-date']]);
	assert.equal(barFor(t({ due: '2026-02-29' })), null, '2026 is not a leap year');
	assert.equal(barFor(t({ due: '2028-02-29' }))?.to, '2028-02-29', '2028 is');
	assert.deepEqual(barFor(t({ start: '2026-13-01', scheduled: '2026-00-10', due: '2026-12-09' }))?.problems, ['not-a-real-date'], 'flagged once');
});

test('finished tasks end on their done or cancelled date', () => {
	const done = barFor({ status: 'x', start: '2026-11-20', due: '2026-12-09', done: '2026-11-28' });
	assert.deepEqual([done?.from, done?.to, done?.toField, done?.finished], ['2026-11-20', '2026-11-28', 'done', true]);
	const cancelled = barFor({ status: '-', start: '2026-11-20', cancelled: '2026-11-25' });
	assert.deepEqual([cancelled?.to, cancelled?.toField], ['2026-11-25', 'cancelled']);
	const noDate = barFor({ status: 'x', start: '2026-11-20', due: '2026-12-09' });
	assert.deepEqual([noDate?.to, noDate?.toField, noDate?.finished], ['2026-12-09', 'due', true], 'no done date: falls back to due');
	const both = barFor({ status: '-', start: '2026-11-20', done: '2026-11-24', cancelled: '2026-11-26' });
	assert.deepEqual([both?.to, both?.toField], ['2026-11-26', 'cancelled'], 'a cancelled task ends on its cancelled date');
	const bothDone = barFor({ status: 'x', start: '2026-11-20', done: '2026-11-24', cancelled: '2026-11-26' });
	assert.deepEqual([bothDone?.to, bothDone?.toField], ['2026-11-24', 'done'], 'a done task on its done date');
	const early = barFor({ status: 'x', start: '2026-11-20', done: '2026-11-10' });
	assert.deepEqual(early?.problems, ['start-after-end'], 'done before it started');
});

test('custom statuses count as open unless they are done or cancelled kinds', () => {
	assert.equal(barFor({ status: '/', due: '2026-12-09' })?.finished, false);
	assert.equal(barFor({ status: '?', due: '2026-12-09' })?.finished, false);
	// A status the user set up as a done kind finishes the task.
	configureStatuses([...DEFAULT_STATUSES, { char: 'd', name: 'Delivered', kind: 'done' }]);
	try {
		assert.deepEqual([barFor({ status: 'd', start: '2026-11-20', done: '2026-11-22' })?.finished, barFor({ status: 'd', start: '2026-11-20', done: '2026-11-22' })?.toField], [true, 'done']);
	} finally {
		configureStatuses(DEFAULT_STATUSES);
	}
});

// ---- Property: the rules never break their own promises ----

test('random tasks: bars are always well-formed', () => {
	let seed = 99;
	const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const pick = <X>(xs: X[]): X => xs[Math.floor(r() * xs.length)] as X;
	const dates = ['2026-11-30', '2026-12-01', '2026-12-15', '2027-01-01', '2026-11-31', '2026-02-29', '2028-02-29', '1999-12-31', '3000-01-01', undefined];
	for (let i = 0; i < 5000; i++) {
		const task: T = { status: pick([' ', 'x', 'X', '-', '/', '?']), start: pick(dates), scheduled: pick(dates), due: pick(dates), done: pick(dates), cancelled: pick(dates) };
		const b = barFor(task);
		const realOnes = (['start', 'scheduled', 'due', 'done', 'cancelled'] as const).filter((k) => task[k] && isRealDate(task[k] ?? ''));
		if (!b) {
			const finished = ['done', 'cancelled'].includes(statusKind(task.status));
			assert.ok(!realOnes.some((k) => k === 'start' || k === 'scheduled' || k === 'due' || (finished && (k === 'done' || k === 'cancelled'))), JSON.stringify(task));
			continue;
		}
		assert.ok(isRealDate(b.from) && isRealDate(b.to), JSON.stringify(task));
		assert.ok(b.from <= b.to, JSON.stringify(task));
		assert.equal(b.shape === 'milestone', b.from === b.to, JSON.stringify(task));
		assert.equal(task[b.fromField], b.from, 'from comes from the task as written');
		assert.equal(task[b.toField], b.to, 'to comes from the task as written');
	}
});

// ---- Range and placement ----

test('the range covers every bar and today, with room either side', () => {
	assert.deepEqual(timelineRange([], TODAY), { from: '2026-11-28', to: '2026-12-04', clipped: false });
	assert.deepEqual(timelineRange([{ from: '2026-10-01', to: '2026-10-05' }], TODAY, 0), { from: '2026-10-01', to: TODAY, clipped: false }, 'all in the past: still reaches today');
	assert.deepEqual(timelineRange([{ from: '2027-03-01', to: '2027-03-02' }], TODAY, 0), { from: TODAY, to: '2027-03-02', clipped: false });
});

test('a very long span is cut to MAX_DAYS and always keeps today', () => {
	for (const bars of [[{ from: '1999-01-01', to: '1999-01-02' }], [{ from: '3000-01-01', to: '3000-01-01' }], [{ from: '1999-01-01', to: '3000-01-01' }], [{ from: '2020-01-01', to: '2026-12-31' }]]) {
		const range = timelineRange(bars, TODAY);
		assert.equal(range.clipped, true, JSON.stringify(bars));
		assert.equal(daysBetween(range.from, range.to) + 1, MAX_DAYS);
		assert.ok(range.from <= TODAY && TODAY <= range.to, `today in ${JSON.stringify(range)}`);
		assert.ok(daysBetween(range.from, TODAY) <= MAX_DAYS_BEFORE_TODAY, 'at most nine months of the past');
	}
});

test('one old date never pushes the coming weeks off the chart (review finding)', () => {
	const tasks = [{ status: 'x', done: '2023-06-01' }, { status: ' ', start: '2026-12-03', due: '2026-12-20' }, { status: ' ', due: '2027-01-15' }];
	const bars = tasks.map((x) => barFor(x)).filter((b): b is Bar => b !== null);
	const range = timelineRange(bars, TODAY);
	assert.ok(placeBar(bars[1] ?? bars[0]!, range), 'the bar starting in two days is drawn');
	assert.ok(placeBar(bars[2] ?? bars[0]!, range), 'the milestone next month is drawn');
	// Even an old open task can't do it.
	const old = timelineRange([{ from: '2019-01-01', to: '2019-01-01' }, { from: '2026-12-03', to: '2026-12-20' }, { from: '2027-01-15', to: '2027-01-15' }], TODAY);
	assert.ok(old.clipped && old.to >= '2027-01-15', JSON.stringify(old));
});

test('finished tasks are drawn but do not stretch the range', () => {
	const range = timelineRange([{ from: '2020-01-01', to: '2020-01-01', finished: true }, { from: '2026-12-03', to: '2026-12-20' }], TODAY, 0);
	assert.deepEqual(range, { from: TODAY, to: '2026-12-20', clipped: false });
	const onlyFinished = timelineRange([{ from: '2026-11-01', to: '2026-11-05', finished: true }], TODAY, 0);
	assert.equal(onlyFinished.from, '2026-11-01', 'with no open task, finished ones set the range');
});

test('random task sets: open bars near today are always drawn', () => {
	let seed = 7;
	const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	for (let i = 0; i < 3000; i++) {
		const bars = Array.from({ length: 1 + Math.floor(r() * 8) }, () => {
			const a = addDays(TODAY, Math.floor((r() - 0.5) * 20000));
			return { from: a, to: addDays(a, Math.floor(r() * 400)), finished: r() < 0.4 };
		});
		const range = timelineRange(bars, TODAY);
		assert.ok(range.from <= TODAY && TODAY <= range.to);
		assert.ok(daysBetween(range.from, range.to) + 1 <= MAX_DAYS);
		for (const b of bars) {
			const near = !b.finished && b.to >= addDays(TODAY, -30) && b.from <= addDays(TODAY, 30);
			if (near) assert.ok(placeBar(b, range), `${JSON.stringify(b)} near today in ${JSON.stringify(range)}`);
		}
	}
});

test('placing bars: inside, cut at either edge, or not at all', () => {
	const range = { from: '2026-12-01', to: '2026-12-31' };
	assert.deepEqual(placeBar({ from: '2026-12-03', to: '2026-12-05' }, range), { left: 2, width: 3, cutStart: false, cutEnd: false });
	assert.deepEqual(placeBar({ from: '2026-12-09', to: '2026-12-09' }, range), { left: 8, width: 1, cutStart: false, cutEnd: false }, 'a milestone is one day wide');
	assert.deepEqual(placeBar({ from: '2026-11-20', to: '2026-12-02' }, range), { left: 0, width: 2, cutStart: true, cutEnd: false });
	assert.deepEqual(placeBar({ from: '2026-12-30', to: '2027-01-10' }, range), { left: 29, width: 2, cutStart: false, cutEnd: true });
	assert.deepEqual(placeBar({ from: '2026-11-01', to: '2027-02-01' }, range), { left: 0, width: 31, cutStart: true, cutEnd: true });
	assert.equal(placeBar({ from: '2026-11-01', to: '2026-11-30' }, range), null);
	assert.equal(placeBar({ from: '2027-01-01', to: '2027-01-02' }, range), null);
});

// ---- Axis ----

test('day zoom: one tick a day, months marked', () => {
	const ticks = axisTicks({ from: '2026-11-29', to: '2026-12-02' }, 'day');
	// "Dec 1" is wider than a day: the day it covers keeps its tick but not its label.
	assert.deepEqual(ticks.map((x) => x.label), ['29', '30', 'Dec 1', '']);
	assert.deepEqual(ticks.map((x) => x.major), [false, false, true, false]);
	assert.deepEqual(ticks.map((x) => x.offset), [0, 1, 2, 3]);
});

test('week zoom: the first day, then each week start (Monday or Sunday)', () => {
	const range = { from: '2026-12-02', to: '2026-12-20' }; // a Wednesday to a Sunday
	assert.deepEqual(axisTicks(range, 'week', 1).map((x) => x.date), ['2026-12-02', '2026-12-07', '2026-12-14']);
	assert.deepEqual(axisTicks(range, 'week', 0).map((x) => x.date), ['2026-12-02', '2026-12-06', '2026-12-13', '2026-12-20']);
});

test('month zoom: months, with the year on January and on the first tick', () => {
	const ticks = axisTicks({ from: '2026-12-01', to: '2027-02-10' }, 'month');
	assert.deepEqual(ticks.map((x) => x.label), ['Dec 2026', 'Jan 2027', 'Feb']);
	assert.deepEqual(ticks.map((x) => x.major), [false, true, false]);
	// Starting mid-month: "Nov 2026" would run into "Dec" (16 days at 3 px is 48 px), so the start isn't labelled.
	assert.deepEqual(axisTicks({ from: '2026-11-15', to: '2027-02-10' }, 'month').map((x) => x.label), ['Dec 2026', 'Jan 2027', 'Feb']);
	assert.deepEqual(axisTicks({ from: '2026-11-01', to: '2027-02-10' }, 'month').map((x) => x.label), ['Nov 2026', 'Dec', 'Jan 2027', 'Feb']);
});

test('a cramped label at the start is dropped, and the first month still says the year', () => {
	const week = axisTicks({ from: '2026-10-30', to: '2026-11-20' }, 'week', 1);
	assert.deepEqual(week.slice(0, 2).map((x) => `${x.label}@${x.offset}`), ['Nov 2@3', 'Nov 9@10'], 'no "Oct 30" three days before "Nov 2"');
	const month = axisTicks({ from: '2026-10-29', to: '2027-01-10' }, 'month');
	assert.deepEqual(month.map((x) => x.label), ['Nov 2026', 'Dec', 'Jan 2027']);
	const short = axisTicks({ from: '2026-11-28', to: '2026-12-04' }, 'month');
	assert.deepEqual(short.map((x) => `${x.label}@${x.offset}`), ['Dec 2026@3'], 'a short range: just the month that starts in it');
});

test('month names follow the language', () => {
	assert.equal(monthNames('en')[11], 'Dec');
	const fr = monthNames('fr');
	assert.notEqual(fr[11], 'Dec');
	assert.ok(axisTicks({ from: '2026-11-15', to: '2027-02-10' }, 'month', 1, 'fr').some((x) => x.label.startsWith(fr[11] ?? '?')));
});

test('zoom names are checked, with a sensible default', () => {
	assert.equal(normalizeZoom('day'), 'day');
	assert.equal(normalizeZoom('fortnight'), 'week');
	assert.equal(normalizeZoom(undefined), 'week');
	assert.ok(DAY_WIDTH.day > DAY_WIDTH.week && DAY_WIDTH.week > DAY_WIDTH.month);
});

// ---- Words ----

test('bar labels say what a sighted user sees', () => {
	const bar = (o: Partial<Bar>): Bar => ({ shape: 'bar', from: '2026-12-02', to: '2026-12-09', fromField: 'start', toField: 'due', finished: false, problems: [], ...o });
	const ms = (field: Bar['toField'], date: string, o: Partial<Bar> = {}) => bar({ shape: 'milestone', from: date, to: date, fromField: field, toField: field, ...o });
	assert.equal(barLabel('Write report', bar({}), TODAY), 'Write report, 2 Dec to 9 Dec');
	assert.equal(barLabel('Write report', bar({ from: '2026-11-20', to: '2026-11-28' }), TODAY), 'Write report, 20 Nov to 28 Nov, overdue');
	assert.equal(barLabel('Ship', ms('due', '2027-01-05'), TODAY), 'Ship, due 5 Jan 2027', 'another year is spelled out');
	assert.equal(barLabel('Begin', ms('start', '2026-12-04'), TODAY), 'Begin, starts 4 Dec');
	assert.equal(barLabel('Begun', ms('start', '2026-11-20'), TODAY), 'Begun, started 20 Nov', 'a start that has passed: "started", and not late');
	assert.equal(barLabel('Today', ms('start', TODAY), TODAY), 'Today, starts 1 Dec', 'starting today is not past');
	assert.equal(barLabel('Meet', ms('scheduled', '2026-12-04'), TODAY), 'Meet, scheduled 4 Dec');
	assert.equal(barLabel('Old', ms('done', '2026-11-20', { finished: true }), TODAY), 'Old, done 20 Nov, finished');
	assert.equal(barLabel('Dropped', ms('cancelled', '2026-11-20', { finished: true }), TODAY), 'Dropped, cancelled 20 Nov, finished');
	assert.equal(barLabel('Late', bar({ from: '2026-11-01', to: '2026-11-05', toField: 'done', finished: true }), TODAY), 'Late, 1 Nov to 5 Nov, finished', 'finished, never overdue');
	assert.equal(barLabel('', bar({ problems: ['start-after-end', 'not-a-real-date'] }), TODAY), '(empty), 2 Dec to 9 Dec, starts after it ends, has a date that is not a real day');
});

// ---- Row paging (review finding: rows past the limit vanished without the note) ----

test('the row limit counts every hidden row, at a group boundary too', () => {
	const g = (n: number) => ({ rows: Array.from({ length: n }, (_, i) => i) });
	for (const [sizes, hidden] of [[[500, 40], 40], [[300, 200, 10], 10], [[499, 1, 1], 1], [[10, 20], 0], [[], 0], [[600], 100]] as Array<[number[], number]>) {
		const out = limitRows(sizes.map(g), 500);
		assert.equal(out.hidden, hidden, JSON.stringify(sizes));
		assert.equal(out.shown.reduce((n, rows) => n + rows.length, 0), Math.min(500, sizes.reduce((a, b) => a + b, 0)));
		assert.equal(out.shown.length, sizes.length);
	}
});

test('paging: one page at first, a page more each time, never past the end', () => {
	const g = (n: number) => ({ rows: Array.from({ length: n }, (_, i) => i) });
	const groups = [g(150), g(150), g(150)];
	const sizes = (limit: number) => limitRows(groups, limit).shown.map((r) => r.length);
	assert.deepEqual(sizes(ROW_PAGE), [150, 50, 0]);
	assert.deepEqual(sizes(ROW_PAGE * 2), [150, 150, 100]);
	assert.deepEqual(sizes(ROW_PAGE * 3), [150, 150, 150]);
	assert.equal(limitRows(groups, ROW_PAGE * 3).hidden, 0);
	assert.equal(limitRows(groups, ROW_PAGE).hidden, 250);
	assert.deepEqual(limitRows([g(5)], 0), { shown: [[]], hidden: 5 }, 'a limit of 0 shows nothing and hides all');
});

// ---- The summary line ----

test('the summary line counts open, overdue, done and filtered out', () => {
	const rows = [
		{ task: { status: ' ', due: '2026-11-20' } },
		{ task: { status: '/', due: '2026-12-20' } },
		{ task: { status: ' ', due: '2026-11-31' } }, // not a real day: not counted overdue
		{ task: { status: 'x', due: '2026-11-01' } },
		{ task: { status: '-' } },
	];
	assert.equal(timelineSummary(rows, 9, TODAY), '3 open · 1 overdue · 1 done · 1 cancelled · 4 filtered out');
	assert.equal(timelineSummary([], 0, TODAY), '0 open');
	assert.equal(timelineSummary(rows.slice(1, 2), 1, TODAY), '1 open', 'nothing filtered: no count');
});

test('axis labels never overlap: widths measured in Obsidian stay under the estimate', () => {
	// Rendered widths (padding and border included) at the axis's font size, Obsidian 1.15.1, macOS.
	const measured: Record<string, number> = { 'Dec 1': 35, 'Nov 23': 44, 'Jan 2027': 56, 'Sept 30': 49, 'déc. 1': 37, 'janv. 2027': 62, 'ديسمبر 1': 47, 'نوفمبر 16': 51, 'يناير 2027': 55, '12月 1': 37, '2027年1月': 61, 'Dez 1': 35, 'мар. 30': 49, '0123456789': 77 };
	for (const [label, px] of Object.entries(measured)) assert.ok(labelWidth(label) >= px + 3, `${label}: estimate ${labelWidth(label)} vs ${px}`);
	// Not so generous that labels go missing: a month name and day fit in two days at day zoom,
	// and every week label shows at week zoom, in English and Arabic.
	for (const locale of ['en', 'ar']) {
		const day = axisTicks({ from: '2026-11-28', to: '2026-12-05' }, 'day', 1, locale);
		assert.deepEqual(day.map((t) => t.label === ''), [false, false, false, false, true, false, false, false], locale);
		assert.ok(axisTicks({ from: '2026-11-02', to: '2027-01-05' }, 'week', 1, locale).every((t) => t.label !== ''), locale);
	}
});

// ---- Name column width ----

test('name column: a phone keeps the narrow column, a tablet or desktop gets room for names', () => {
	assert.equal(nameColumnWidth(390), 120, 'phone portrait');
	assert.equal(nameColumnWidth(400), 120, 'exactly at the lower edge (30% of 400 is 120)');
	assert.equal(nameColumnWidth(500), 150, 'a narrow desktop pane');
	assert.equal(nameColumnWidth(800), 240, 'tablet portrait (iPad, Android tablet)');
	assert.equal(nameColumnWidth(866), 260, 'just reaches the desktop width (259.8 rounds up)');
	assert.equal(nameColumnWidth(1400), 260, 'wide desktop: never more than before');
	assert.equal(nameColumnWidth(5000), 260);
});

test('name column: widths that make no sense fall back to the narrow column', () => {
	for (const w of [0, -1, NaN, Infinity, -Infinity]) assert.equal(nameColumnWidth(w), 120, String(w));
});

test('name column: never narrower than a phone, never wider than a desktop, and grows with the view', () => {
	let prev = 0;
	for (let w = 1; w <= 3000; w += 7) {
		const n = nameColumnWidth(w);
		assert.ok(n >= 120 && n <= 260 && Number.isInteger(n), `${w} → ${n}`);
		assert.ok(n >= prev, `never shrinks as the view grows (${w})`);
		// The chart always keeps most of the view once there's room for it.
		if (w >= 400) assert.ok(n <= w * 0.3 + 0.5, `${w}: at most 30%`);
		prev = n;
	}
});

test('axis labels travel to the next label, so one scrolled under the name column stays readable', () => {
	const range = { from: '2026-11-02', to: '2026-11-30' }; // Mondays: 2, 9, 16, 23, 30
	const ticks = axisTicks(range, 'week', 1);
	assert.deepEqual(ticks.map((t) => t.offset), [0, 7, 14, 21, 28]);
	assert.deepEqual(tickSpans(ticks, range), [7, 7, 7, 7, 1], 'the last one runs to the end of the range');
	// At day zoom a month name blanks the days it covers; the label before it isn't cut short by them.
	const days = { from: '2026-11-29', to: '2026-12-04' };
	const dayTicks = axisTicks(days, 'day');
	const blank = dayTicks.findIndex((t) => !t.label);
	assert.ok(blank > 0, 'some day labels are blanked');
	const spans = tickSpans(dayTicks, days);
	const next = dayTicks.findIndex((t, i) => i > blank && t.label);
	const owner = dayTicks.slice(0, blank).map((t) => !!t.label).lastIndexOf(true);
	assert.equal(spans[owner], (next < 0 ? 6 : dayTicks[next]!.offset) - dayTicks[owner]!.offset);
	assert.equal(tickSpans([], range).length, 0);
});

test('a stuck label the next one is pushing under the name column is hidden, not shown cut', () => {
	const range = { from: '2026-11-02', to: '2026-11-30' };
	const ticks = axisTicks(range, 'week', 1); // every 7 days
	const spans = tickSpans(ticks, range);
	const px = 10; // a week is 70 px; each label 40 px wide
	const width = () => 40;
	assert.equal(squeezedTick(ticks, spans, px, 0, width), -1, 'not scrolled: nothing is stuck');
	assert.equal(squeezedTick(ticks, spans, px, 10, width), -1, 'the first label is stuck with room to spare');
	assert.equal(squeezedTick(ticks, spans, px, 70 - STICK_GAP - 39, width), 0, 'less room than its width: hidden');
	assert.equal(squeezedTick(ticks, spans, px, 70, width), -1, 'the next label has reached the edge and is whole');
	assert.equal(squeezedTick(ticks, spans, px, 75, width), -1);
	assert.equal(squeezedTick(ticks, spans, px, 140 - 20, width), 1, 'the second one in its turn');
});
