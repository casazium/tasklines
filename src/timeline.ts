// Task timeline (spike): where each task sits on a time axis, the axis itself, and words for each
// bar. Pure: no DOM, no Obsidian runtime. Nothing here writes to a note. Uses only the
// dates tasks already have, so it adds no task syntax.
//
// Bar rules:
// - An open task with a start (or, failing that, a scheduled) date and a due date is a bar between them.
// - With only one of those dates it is a milestone on that day.
// - A finished task (done or cancelled) ends on its done or cancelled date when it has one.
// - A start after the end is never "fixed": it becomes a milestone on the end date and is flagged.
// - A date that isn't a real day (2026-11-31) is ignored and flagged; with nothing left, the task
//   gets a "No dates" row and no bar.

import type { IndexedTask } from './extract.ts';
import { statusKind } from './parser.ts';
import { addDays, daysBetween } from './query.ts';
import { isRealDate, weekday } from './calendar.ts';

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
	// A done task ends on its done date, a cancelled one on its cancelled date (falling back to the other).
	const order: DateKey[] = kind === 'cancelled' ? ['cancelled', 'done'] : ['done', 'cancelled'];
	const finishKey: DateKey | undefined = finished ? order.find((k) => real(k)) : undefined;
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

/** How far before today a cut window may start, so upcoming work keeps most of the room. */
export const MAX_DAYS_BEFORE_TODAY = 274;

/**
 * The days the chart shows: today and the open tasks' bars, with a little room on each side.
 * Finished tasks don't stretch it (a vault holds years of them); they are drawn where they fall
 * inside it. With no open task, the finished ones set it. Longer than MAX_DAYS, it is cut to a
 * window that holds today and starts at most MAX_DAYS_BEFORE_TODAY days before it, so a single
 * old date can never push the coming weeks off the chart.
 */
export function timelineRange(bars: Array<Pick<Bar, 'from' | 'to'> & { finished?: boolean }>, today: string, pad = 3): { from: string; to: string; clipped: boolean } {
	const open = bars.filter((b) => !b.finished);
	const counted = open.length ? open : bars;
	let from = today;
	let to = today;
	for (const b of counted) {
		if (b.from < from) from = b.from;
		if (b.to > to) to = b.to;
	}
	from = addDays(from, -pad);
	to = addDays(to, pad);
	if (daysBetween(from, to) + 1 <= MAX_DAYS) return { from, to, clipped: false };
	const earliest = addDays(today, -MAX_DAYS_BEFORE_TODAY);
	const start = from > earliest ? from : earliest;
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

/** Short month names in the given language, January first. */
export function monthNames(locale = 'en'): string[] {
	const f = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
	return Array.from({ length: 12 }, (_, m) => f.format(new Date(Date.UTC(2026, m, 15))));
}

/** Days a leading partial label needs before the next one, so the two don't overlap. */
const LEAD_GAP: Record<TimelineZoom, number> = { day: 1, week: 4, month: 16 };

/** Axis labels: every day, every week (on `weekStart`, 0 = Sunday), or every month, in `locale`. */
export function axisTicks(range: { from: string; to: string }, zoom: TimelineZoom, weekStart = 1, locale = 'en'): Tick[] {
	const months = monthNames(locale);
	const out: Tick[] = [];
	const total = daysBetween(range.from, range.to);
	for (let i = 0; i <= total; i++) {
		const date = addDays(range.from, i);
		const [y, m, d] = date.split('-').map(Number) as [number, number, number];
		const monthStart = d === 1;
		const name = months[m - 1] ?? '';
		if (zoom === 'day') out.push({ date, offset: i, label: monthStart ? `${name} ${d}` : String(d), major: monthStart });
		else if (zoom === 'week' && weekday(date) === weekStart) out.push({ date, offset: i, label: `${name} ${d}`, major: d <= 7 });
		else if (zoom === 'month' && monthStart) out.push({ date, offset: i, label: m === 1 ? `${name} ${y}` : name, major: m === 1 });
	}
	// Label the start of the range too, unless a regular label follows too closely to read.
	const first = out[0];
	if (zoom !== 'day' && (!first || first.offset >= LEAD_GAP[zoom]) && !(first && first.offset === 0)) {
		const [y, m, d] = range.from.split('-').map(Number) as [number, number, number];
		const name = months[m - 1] ?? '';
		out.unshift({ date: range.from, offset: 0, label: zoom === 'month' ? `${name} ${y}` : `${name} ${d}`, major: false });
	}
	// The first month label always says the year, whichever it is.
	const head = out[0];
	if (zoom === 'month' && head && !/\d{4}/.test(head.label)) head.label = `${head.label} ${head.date.slice(0, 4)}`;
	return out;
}

const FIELD_WORDS: Record<DateKey, string> = { start: 'starts', scheduled: 'scheduled', due: 'due', done: 'done', cancelled: 'cancelled' };

const shortDate = (date: string, today: string, locale: string): string => {
	const [y, m, d] = date.split('-').map(Number) as [number, number, number];
	return `${d} ${monthNames(locale)[m - 1] ?? ''}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${y}`}`;
};

/** Words for a bar, for screen readers and the tooltip: "Write report, 2 Dec to 9 Dec, overdue". */
export function barLabel(text: string, bar: Bar, today: string, locale = 'en'): string {
	// A start that has passed reads "started"; it isn't late, since only a due date can be missed.
	const word = bar.toField === 'start' && bar.to < today ? 'started' : FIELD_WORDS[bar.toField];
	const when = bar.shape === 'milestone' ? `${word} ${shortDate(bar.to, today, locale)}` : `${shortDate(bar.from, today, locale)} to ${shortDate(bar.to, today, locale)}`;
	const notes: string[] = [];
	if (bar.finished) notes.push('finished');
	else if (bar.toField === 'due' && bar.to < today) notes.push('overdue');
	if (bar.problems.includes('start-after-end')) notes.push('starts after it ends');
	if (bar.problems.includes('not-a-real-date')) notes.push('has a date that is not a real day');
	return [text || '(empty)', when, ...notes].join(', ');
}

/** The line under the toolbar: open, overdue and done counts, and how many filters hid. */
export function timelineSummary(shown: Array<{ task: Pick<IndexedTask, 'status' | 'due'> }>, total: number, today: string): string {
	let open = 0;
	let overdue = 0;
	let done = 0;
	let cancelled = 0;
	for (const { task } of shown) {
		const kind = statusKind(task.status);
		if (kind === 'done') done++;
		else if (kind === 'cancelled') cancelled++;
		else {
			open++;
			if (task.due && isRealDate(task.due) && task.due < today) overdue++;
		}
	}
	const parts = [`${open} open`];
	if (overdue) parts.push(`${overdue} overdue`);
	if (done) parts.push(`${done} done`);
	if (cancelled) parts.push(`${cancelled} cancelled`);
	const hidden = total - shown.length;
	if (hidden > 0) parts.push(`${hidden} filtered out`);
	return parts.join(' · ');
}
