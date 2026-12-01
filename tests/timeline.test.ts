// Task timeline (spike): bar rules, the range, placement, the axis and the words for each bar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { axisTicks, barFor, barLabel, DAY_WIDTH, MAX_DAYS, normalizeZoom, placeBar, timelineRange, type Bar } from '../src/timeline.ts';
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
	const early = barFor({ status: 'x', start: '2026-11-20', done: '2026-11-10' });
	assert.deepEqual(early?.problems, ['start-after-end'], 'done before it started');
});

test('custom statuses count as open unless they are done or cancelled kinds', () => {
	assert.equal(barFor({ status: '/', due: '2026-12-09' })?.finished, false);
	assert.equal(barFor({ status: '?', due: '2026-12-09' })?.finished, false);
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
			const finished = ['x', 'X', '-'].includes(task.status);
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
	}
	const past = timelineRange([{ from: '2020-01-01', to: '2026-11-01' }], TODAY);
	assert.equal(past.to, TODAY, 'all history: ends at today, showing as much of it as fits');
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
	assert.deepEqual(ticks.map((x) => x.label), ['29', '30', 'Dec 1', '2']);
	assert.deepEqual(ticks.map((x) => x.major), [false, false, true, false]);
	assert.deepEqual(ticks.map((x) => x.offset), [0, 1, 2, 3]);
});

test('week zoom: the first day, then each week start (Monday or Sunday)', () => {
	const range = { from: '2026-12-02', to: '2026-12-20' }; // a Wednesday to a Sunday
	assert.deepEqual(axisTicks(range, 'week', 1).map((x) => x.date), ['2026-12-02', '2026-12-07', '2026-12-14']);
	assert.deepEqual(axisTicks(range, 'week', 0).map((x) => x.date), ['2026-12-02', '2026-12-06', '2026-12-13', '2026-12-20']);
});

test('month zoom: months, with the year on January and on the first tick', () => {
	const ticks = axisTicks({ from: '2026-11-15', to: '2027-02-10' }, 'month');
	assert.deepEqual(ticks.map((x) => x.label), ['Nov 2026', 'Dec', 'Jan 2027', 'Feb']);
	assert.deepEqual(ticks.map((x) => x.major), [false, false, true, false]);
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
	assert.equal(barLabel('Write report', bar({}), TODAY), 'Write report, 2 Dec to 9 Dec');
	assert.equal(barLabel('Write report', bar({ from: '2026-11-20', to: '2026-11-28' }), TODAY), 'Write report, 20 Nov to 28 Nov, overdue');
	assert.equal(barLabel('Ship', bar({ shape: 'milestone', from: '2027-01-05', to: '2027-01-05', fromField: 'due' }), TODAY), 'Ship, due 5 Jan 2027', 'another year is spelled out');
	assert.equal(barLabel('Start', bar({ shape: 'milestone', from: '2026-12-04', to: '2026-12-04', fromField: 'start', toField: 'start' }), TODAY), 'Start, start 4 Dec');
	assert.equal(barLabel('Old', bar({ to: '2026-11-01', toField: 'done', finished: true }), TODAY), 'Old, 2 Dec to 1 Nov, finished', 'finished, never overdue');
	assert.equal(barLabel('', bar({ problems: ['start-after-end', 'not-a-real-date'] }), TODAY), '(empty), 2 Dec to 9 Dec, starts after it ends, has a date that is not a real day');
	assert.equal(addDays(TODAY, 0), TODAY);
});
