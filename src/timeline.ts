// Task timeline (spike): where each task sits on a time axis, the axis itself, and words for each
// bar. Pure: no DOM, no Obsidian runtime. Read-only: nothing here writes to a note. Uses only the
// dates tasks already have, so it adds no task syntax.
//
// Bar rules:
// - An open task with a start (or, failing that, a scheduled) date and a due date is a bar between them.
// - With only one of those dates it is a milestone on that day.
// - A finished task (done or cancelled) ends on its done or cancelled date when it has one.
// - A start after the end is never "fixed": it becomes a milestone on the end date and is flagged.
// - A date that isn't a real day (2026-11-31) is ignored and flagged; with nothing left, the task
//   is left off the chart and counted.

import type { IndexedTask } from './extract.ts';
import { statusKind } from './parser.ts';
import { addDays, daysBetween } from './query.ts';
import { isRealDate } from './calendar.ts';

export type BarShape = 'bar' | 'milestone';
export type BarProblem = 'start-after-end' | 'not-a-real-date';
type DateKey = 'start' | 'scheduled' | 'due' | 'done' | 'cancelled';

export interface Bar {
	shape: BarShape;
	/** First day, YYYY-MM-DD. For a milestone, from === to. */
	from: string;
	/** Last day, inclusive. */
	to: string;
	/** Which task fields gave the two ends. */
	fromField: DateKey;
	toField: DateKey;
	finished: boolean;
	problems: BarProblem[];
}

export const TIMELINE_ZOOMS = ['day', 'week', 'month'] as const;
export type TimelineZoom = (typeof TIMELINE_ZOOMS)[number];
export const TIMELINE_ZOOM_LABELS: Record<TimelineZoom, string> = { day: 'Days', week: 'Weeks', month: 'Months' };
/** Pixels per day at each zoom. */
export const DAY_WIDTH: Record<TimelineZoom, number> = { day: 28, week: 10, month: 3 };
/** The longest span drawn; beyond it bars are clipped at the edge, so a stray year-3000 date can't build a mile-wide chart. */
export const MAX_DAYS = 3 * 366;

export function normalizeZoom(raw: unknown): TimelineZoom {
	return typeof raw === 'string' && (TIMELINE_ZOOMS as readonly string[]).includes(raw) ? (raw as TimelineZoom) : 'week';
}

/** How a task appears on the timeline, or null if it has no usable date. */
export function barFor(task: Pick<IndexedTask, 'status' | DateKey>): Bar | null {
	const problems: BarProblem[] = [];
	const real = (key: DateKey): string | undefined => {
		const v = task[key];
		if (v === undefined) return undefined;
		if (isRealDate(v)) return v;
		if (!problems.includes('not-a-real-date')) problems.push('not-a-real-date');
		return undefined;
	};
	const kind = statusKind(task.status);
	const finished = kind === 'done' || kind === 'cancelled';
	const startKey: DateKey | undefined = real('start') ? 'start' : real('scheduled') ? 'scheduled' : undefined;
	const finishKey: DateKey | undefined = finished && real('done') ? 'done' : finished && real('cancelled') ? 'cancelled' : undefined;
	const endKey: DateKey | undefined = finishKey ?? (real('due') ? 'due' : undefined);
	const start = startKey ? task[startKey] : undefined;
	const end = endKey ? task[endKey] : undefined;
	if (start && end && startKey && endKey) {
		if (start <= end) return { shape: start === end ? 'milestone' : 'bar', from: start, to: end, fromField: startKey, toField: endKey, finished, problems };
		problems.push('start-after-end');
		return { shape: 'milestone', from: end, to: end, fromField: endKey, toField: endKey, finished, problems };
	}
	const only = end && endKey ? { d: end, k: endKey } : start && startKey ? { d: start, k: startKey } : null;
	if (!only) return null;
	return { shape: 'milestone', from: only.d, to: only.d, fromField: only.k, toField: only.k, finished, problems };
}

/**
 * The days the chart shows: every bar, plus today, with a little room on each side. Longer than
 * MAX_DAYS, it is cut to MAX_DAYS around today, keeping as much of the bars as fits.
 */
export function timelineRange(bars: Array<Pick<Bar, 'from' | 'to'>>, today: string, pad = 3): { from: string; to: string; clipped: boolean } {
	let from = today;
	let to = today;
	for (const b of bars) {
		if (b.from < from) from = b.from;
		if (b.to > to) to = b.to;
	}
	from = addDays(from, -pad);
	to = addDays(to, pad);
	const span = daysBetween(from, to) + 1;
	if (span <= MAX_DAYS) return { from, to, clipped: false };
	// A window of MAX_DAYS that starts as early as the bars do, but never so early or so late that
	// today falls outside it.
	const maxD = (a: string, b: string) => (a > b ? a : b);
	const minD = (a: string, b: string) => (a < b ? a : b);
	const earliest = addDays(today, -(MAX_DAYS - 1));
	let start = maxD(from, earliest);
	start = minD(start, addDays(to, -(MAX_DAYS - 1)));
	start = maxD(minD(start, today), earliest);
	return { from: start, to: addDays(start, MAX_DAYS - 1), clipped: true };
}

/** Where a bar sits in the range, in days: left edge and width (both clipped to the range). Null if it is wholly outside. */
export function placeBar(bar: Pick<Bar, 'from' | 'to'>, range: { from: string; to: string }): { left: number; width: number; cutStart: boolean; cutEnd: boolean } | null {
	if (bar.to < range.from || bar.from > range.to) return null;
	const cutStart = bar.from < range.from;
	const cutEnd = bar.to > range.to;
	const a = cutStart ? range.from : bar.from;
	const b = cutEnd ? range.to : bar.to;
	return { left: daysBetween(range.from, a), width: daysBetween(a, b) + 1, cutStart, cutEnd };
}

export interface Tick {
	date: string;
	/** Days from the start of the range. */
	offset: number;
	label: string;
	/** A month boundary (or a year boundary at month zoom): drawn stronger. */
	major: boolean;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Axis labels: every day, every week (on `weekStart`, 0 = Sunday), or every month. */
export function axisTicks(range: { from: string; to: string }, zoom: TimelineZoom, weekStart = 1): Tick[] {
	const out: Tick[] = [];
	const total = daysBetween(range.from, range.to);
	for (let i = 0; i <= total; i++) {
		const date = addDays(range.from, i);
		const [y, m, d] = date.split('-').map(Number) as [number, number, number];
		const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
		const monthStart = d === 1;
		if (zoom === 'day') out.push({ date, offset: i, label: monthStart ? `${MONTHS[m - 1]} ${d}` : String(d), major: monthStart });
		else if (zoom === 'week' && (dow === weekStart || i === 0)) out.push({ date, offset: i, label: `${MONTHS[m - 1]} ${d}`, major: monthStart || (d <= 7 && dow === weekStart) });
		else if (zoom === 'month' && (monthStart || i === 0)) out.push({ date, offset: i, label: m === 1 || i === 0 ? `${MONTHS[m - 1]} ${y}` : (MONTHS[m - 1] ?? ''), major: m === 1 });
	}
	return out;
}

const shortDate = (date: string, today: string): string => {
	const [y, m, d] = date.split('-').map(Number) as [number, number, number];
	return `${d} ${MONTHS[m - 1]}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`}`;
};

/** Words for a bar, for screen readers and the tooltip: "Write report, 2 Dec to 9 Dec, overdue". */
export function barLabel(text: string, bar: Bar, today: string): string {
	const when = bar.shape === 'milestone' ? `${bar.toField === 'due' ? 'due' : bar.toField} ${shortDate(bar.to, today)}` : `${shortDate(bar.from, today)} to ${shortDate(bar.to, today)}`;
	const notes: string[] = [];
	if (bar.finished) notes.push('finished');
	else if (bar.toField === 'due' && bar.to < today) notes.push('overdue');
	if (bar.problems.includes('start-after-end')) notes.push('starts after it ends');
	if (bar.problems.includes('not-a-real-date')) notes.push('has a date that is not a real day');
	return [text || '(empty)', when, ...notes].join(', ');
}
