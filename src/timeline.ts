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
import { labels, t as tr, type MessageKey } from './i18n.ts';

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
export const TIMELINE_ZOOM_LABELS = labels<TimelineZoom>({ day: 'timeline.zoom.day', week: 'timeline.zoom.week', month: 'timeline.zoom.month' });
/** Pixels per day at each zoom. */
export const DAY_WIDTH: Record<TimelineZoom, number> = { day: 28, week: 10, month: 3 };

/** The task name column: a share of the view's width, between a phone's width and a desktop's. */
export const NAME_COLUMN = { min: 120, max: 260, share: 0.3 } as const;

/**
 * How wide the task name column is, in px, for a view `viewWidth` px wide: 120 on a phone or a
 * narrow pane, up to 260 on a tablet or desktop, so names aren't cut short where there's room and
 * the chart keeps most of a narrow view. A view not laid out yet (0 wide) gets the narrow column.
 */
export function nameColumnWidth(viewWidth: number): number {
	if (!Number.isFinite(viewWidth) || viewWidth <= 0) return NAME_COLUMN.min;
	return Math.round(Math.min(NAME_COLUMN.max, Math.max(NAME_COLUMN.min, viewWidth * NAME_COLUMN.share)));
}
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

const isEnglish = (locale: string): boolean => locale.toLowerCase().startsWith('en');
const utcFormat = (locale: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' });

/** "Dec 3" in English; other languages put day and month in their own order ("12月3日"). */
function dayMonthFormat(locale: string, months: string[]): (date: string) => string {
	const f = isEnglish(locale) ? null : utcFormat(locale, { month: 'short', day: 'numeric' });
	return (date) => {
		const [y, m, d] = date.split('-').map(Number) as [number, number, number];
		return f ? f.format(Date.UTC(y, m - 1, d)) : `${months[m - 1] ?? ''} ${d}`;
	};
}

/** "Jan 2027", or the language's own order ("2027年1月"). */
const monthYear = (name: string, year: number, month: number, locale: string): string => (isEnglish(locale) ? `${name} ${year}` : utcFormat(locale, { year: 'numeric', month: 'short' }).format(Date.UTC(year, month - 1, 15)));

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
	const dayMonth = dayMonthFormat(locale, months);
	const out: Tick[] = [];
	const total = daysBetween(range.from, range.to);
	for (let i = 0; i <= total; i++) {
		const date = addDays(range.from, i);
		const [y, m, d] = date.split('-').map(Number) as [number, number, number];
		const monthStart = d === 1;
		const name = months[m - 1] ?? '';
		if (zoom === 'day') out.push({ date, offset: i, label: monthStart ? dayMonth(date) : String(d), major: monthStart });
		else if (zoom === 'week' && weekday(date) === weekStart) out.push({ date, offset: i, label: dayMonth(date), major: d <= 7 });
		else if (zoom === 'month' && monthStart) out.push({ date, offset: i, label: m === 1 ? monthYear(name, y, m, locale) : name, major: m === 1 });
	}
	// Label the start of the range too, unless a regular label follows too closely to read.
	const first = out[0];
	if (zoom !== 'day' && !(first && first.offset === 0)) {
		const [y, m] = range.from.split('-').map(Number) as [number, number, number];
		const name = months[m - 1] ?? '';
		const label = zoom === 'month' ? monthYear(name, y, m, locale) : dayMonth(range.from);
		// It must fit before the next label, by days and by width.
		if (!first || (first.offset >= LEAD_GAP[zoom] && first.offset * DAY_WIDTH[zoom] >= labelWidth(label))) out.unshift({ date: range.from, offset: 0, label, major: false });
	}
	// The first month label always says the year, whichever it is.
	const head = out[0];
	if (zoom === 'month' && head && !/\d{4}/.test(head.label)) head.label = monthYear(head.label, Number(head.date.slice(0, 4)), Number(head.date.slice(5, 7)), locale);
	// A label wider than the gap to the next one (a month name at day zoom, "Dec 1" in a day's
	// width; a long month name at week zoom) would run into it: blank the labels it covers. The
	// ticks stay, so the day lines are still drawn.
	let coveredTo = -1;
	for (const t of out) {
		if (t.offset * DAY_WIDTH[zoom] < coveredTo) {
			t.label = '';
			continue;
		}
		coveredTo = t.offset * DAY_WIDTH[zoom] + labelWidth(t.label);
	}
	return out;
}

/**
 * How many days each tick's label may travel: to the next tick with a label (blanked ones don't
 * count), the last to the end of the range. A label scrolled under the name column sticks at its
 * edge until the next label pushes it on, so the first label in view is always readable.
 */
export function tickSpans(ticks: Tick[], range: { from: string; to: string }): number[] {
	const end = daysBetween(range.from, range.to) + 1;
	return ticks.map((t, i) => (ticks.slice(i + 1).find((n) => n.label)?.offset ?? end) - t.offset);
}

/** How far a stuck label sits from the name column's edge, in px (the stylesheet's offset). */
export const STICK_GAP = 4;

/**
 * The label stuck at the name column's edge without room to show whole, because the next label
 * is pushing it under the column; -1 if none. `at` is how far the chart is scrolled from its start
 * in px, and `width(i)` how wide label i draws. That label is hidden rather than shown cut.
 */
export function squeezedTick(ticks: Tick[], spans: number[], px: number, at: number, width: (i: number) => number): number {
	for (let i = 0; i < ticks.length; i++) {
		const tick = ticks[i]!;
		if (tick.offset * px >= at) break;
		if (!tick.label) continue;
		const room = (tick.offset + (spans[i] ?? 0)) * px - at - STICK_GAP;
		if (room > -STICK_GAP && room < width(i)) return i;
	}
	return -1;
}

/**
 * About how wide an axis label draws, in px, with its padding: generous, so a label is blanked
 * rather than overlapped. Wide (CJK) characters count double.
 */
export function labelWidth(label: string): number {
	let w = TICK_PAD;
	for (const ch of label) {
		const c = ch.codePointAt(0) ?? 0;
		// Measured in Obsidian at the axis's font size (2026-12-01): Latin and Cyrillic letters and
		// digits up to about 7.4 px, Arabic and Hebrew about 5.5, CJK about 12, a space about 3.
		w += c === 0x20 ? 3.5 : c >= 0x2e80 ? 13 : c >= 0x0590 && c <= 0x08ff ? 6 : 7.5;
	}
	return w;
}
const TICK_PAD = 4 + 2; // the tick's padding and border, and a small gap before the next label

const FIELD_WORDS: Record<DateKey, MessageKey> = { start: 'timeline.bar.starts', scheduled: 'timeline.bar.scheduled', due: 'timeline.bar.due', done: 'timeline.bar.done', cancelled: 'timeline.bar.cancelled' };

/** A short date in `locale`, with the year only when it isn't today's: "1 Jun 2031", "3 Dec". */
export const shortDate = (date: string, today: string, locale = 'en'): string => {
	const [y, m, d] = date.split('-').map(Number) as [number, number, number];
	const sameYear = date.slice(0, 4) === today.slice(0, 4);
	if (!isEnglish(locale)) return utcFormat(locale, sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' }).format(Date.UTC(y, m - 1, d));
	return `${d} ${monthNames(locale)[m - 1] ?? ''}${sameYear ? '' : ` ${y}`}`;
};

/** Words for a bar, for screen readers and the tooltip: "Write report, 2 Dec to 9 Dec, overdue". */
export function barLabel(text: string, bar: Bar, today: string, locale = 'en'): string {
	// A start that has passed reads "started"; it isn't late, since only a due date can be missed.
	const word = bar.toField === 'start' && bar.to < today ? 'timeline.bar.started' : FIELD_WORDS[bar.toField];
	const when = bar.shape === 'milestone' ? tr(word, { date: shortDate(bar.to, today, locale) }) : tr('timeline.span', { from: shortDate(bar.from, today, locale), to: shortDate(bar.to, today, locale) });
	const notes: string[] = [];
	if (bar.finished) notes.push(tr('timeline.bar.finished'));
	else if (bar.toField === 'due' && bar.to < today) notes.push(tr('timeline.bar.overdue'));
	if (bar.problems.includes('start-after-end')) notes.push(tr('timeline.bar.startAfterEnd'));
	if (bar.problems.includes('not-a-real-date')) notes.push(tr('timeline.bar.notARealDay'));
	return [text || tr('common.empty'), when, ...notes].join(tr('common.listSeparator'));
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
	const parts = [tr('summary.open', { n: open })];
	if (overdue) parts.push(tr('summary.overdue', { n: overdue }));
	if (done) parts.push(tr('summary.done', { n: done }));
	if (cancelled) parts.push(tr('summary.cancelled', { n: cancelled }));
	const hidden = total - shown.length;
	if (hidden > 0) parts.push(tr('stats.filteredOut', { n: hidden }));
	return parts.join(' · ');
}

type TreeTask = Pick<IndexedTask, 'path' | 'line' | 'parentLine'>;

/**
 * Rows in outline order: each subtask right after its parent (and its parent's earlier subtasks),
 * siblings in the order given. `depth` is how many of a row's parent tasks are also in the list:
 * a subtask whose parent was filtered out sits at the top level rather than indented under nothing.
 */
export function treeOrder<R extends { task: TreeTask }>(rows: R[]): Array<{ row: R; depth: number }> {
	const keyOf = (path: string, line: number) => `${path}\n${line}`;
	const present = new Map<string, R>();
	for (const r of rows) present.set(keyOf(r.task.path, r.task.line), r);
	const children = new Map<R, R[]>();
	const roots: R[] = [];
	for (const r of rows) {
		const parent = r.task.parentLine === undefined ? undefined : present.get(keyOf(r.task.path, r.task.parentLine));
		if (parent && parent !== r) {
			const list = children.get(parent) ?? [];
			list.push(r);
			children.set(parent, list);
		} else roots.push(r);
	}
	const out: Array<{ row: R; depth: number }> = [];
	const seen = new Set<R>();
	const visit = (r: R, depth: number) => {
		if (seen.has(r)) return; // a row listed twice is shown once
		seen.add(r);
		out.push({ row: r, depth });
		for (const c of children.get(r) ?? []) visit(c, depth + 1);
	};
	for (const r of roots) visit(r, 0);
	// Anything not reached (a parent loop, which the indexer never produces) still appears, at the top level.
	for (const r of rows) visit(r, 0);
	return out;
}

/**
 * Every task in the order the timeline draws it (group by group, each in outline order), each
 * once: a task in two tag groups counts where it first appears. Shift-click selects a range in
 * this order, so it must match the screen.
 */
export function screenOrder<R extends { task: TreeTask }>(groups: Array<{ rows: R[] }>): R[] {
	const seen = new Set<string>();
	const out: R[] = [];
	for (const g of groups) {
		for (const { row } of treeOrder(g.rows)) {
			const k = `${row.task.path}\n${row.task.line}`;
			if (seen.has(k)) continue;
			seen.add(k);
			out.push(row);
		}
	}
	return out;
}

/**
 * The summary bar for a group heading: its tasks' earliest to latest date, or null when none has
 * one. Like the chart's range, finished tasks only count when the group has no open dated task, so
 * a project's bar shows the work still ahead, not years of history.
 */
export function groupSpan(bars: Array<(Pick<Bar, 'from' | 'to'> & { finished?: boolean }) | null>): { from: string; to: string } | null {
	const dated = bars.filter((b): b is Pick<Bar, 'from' | 'to'> & { finished?: boolean } => b !== null);
	const open = dated.filter((b) => !b.finished);
	let from: string | null = null;
	let to: string | null = null;
	for (const b of open.length ? open : dated) {
		if (from === null || b.from < from) from = b.from;
		if (to === null || b.to > to) to = b.to;
	}
	return from !== null && to !== null ? { from, to } : null;
}

/** Words for a group's summary bar: "Launch plan: 24 Nov to 21 Dec". */
export function spanLabel(group: string, span: { from: string; to: string }, today: string, locale = 'en'): string {
	const name = group || tr('common.none');
	const when = span.from === span.to ? shortDate(span.from, today, locale) : tr('timeline.span', { from: shortDate(span.from, today, locale), to: shortDate(span.to, today, locale) });
	return tr('timeline.groupSpan', { group: name, when });
}

// ---- Changing dates from the timeline (step 3: dragging a bar's ends) ----
// Every change is one ordinary single-date edit, the same as the calendar's moves: no new kind of
// write. Finished tasks and tasks with flagged dates can't be changed here (fix those in the note).

export type BarEnd = 'start' | 'end';
type EditableField = 'start' | 'scheduled' | 'due';
const EDITABLE: readonly DateKey[] = ['start', 'scheduled', 'due'];

/**
 * A diamond with one date behind it. A diamond can also be a start and due on the same day: that
 * one has two dates and drags like a one-day bar (earlier moves the start, later moves the due),
 * so it can stretch but never cross itself.
 */
export function singleDate(bar: Bar): boolean {
	return bar.shape === 'milestone' && bar.fromField === bar.toField;
}

/** The task field one end of a bar changes, or null when it can't be dragged. A single-date diamond's two ends are the same date. */
export function editableField(bar: Bar, end: BarEnd): EditableField | null {
	if (bar.finished || bar.problems.length) return null;
	const key = singleDate(bar) ? bar.toField : end === 'start' ? bar.fromField : bar.toField;
	return EDITABLE.includes(key) ? (key as EditableField) : null;
}

/** Whole days for a drag of `dx` pixels (in a right-to-left layout, dragging left moves later). */
export function dragDays(dx: number, dayWidth: number, rtl = false): number {
	if (!(dayWidth > 0) || !Number.isFinite(dx)) return 0;
	const days = Math.round((rtl ? -dx : dx) / dayWidth);
	return days === 0 ? 0 : days; // never -0
}

/**
 * One press-drag-release on a bar or one of its ends, as days moved. The view feeds it pointer
 * positions; it says when the preview needs redrawing and, at the end, how many days to write.
 * - Releasing writes the days moved, if any; cancelling (Escape, a lost pointer) writes nothing.
 * - Once ended, later moves and ends are ignored, so a gesture writes at most once.
 * - `moved` stays true once the pointer has gone a day or more, even if it comes back, so the
 *   click that follows the release isn't taken as a tap on the bar.
 */
export class DragGesture {
	days = 0;
	moved = false;
	ended = false;
	private readonly dayWidth: number;
	private readonly rtl: boolean;

	constructor(dayWidth: number, rtl = false) {
		this.dayWidth = dayWidth;
		this.rtl = rtl;
	}

	/** The pointer is `dx` px from where it went down: true when the day count changed (redraw the preview). */
	move(dx: number): boolean {
		if (this.ended) return false;
		const next = dragDays(dx, this.dayWidth, this.rtl);
		if (next !== 0) this.moved = true;
		if (next === this.days) return false;
		this.days = next;
		return true;
	}

	/** Release (`commit`) or cancel: the days to write, or null to write nothing. A cancel puts `days` back to 0. */
	end(commit: boolean): number | null {
		if (this.ended) return null;
		this.ended = true;
		if (!commit) this.days = 0;
		return commit && this.days !== 0 ? this.days : null;
	}
}

/**
 * The edit for moving one end of a bar by `days`, or null when nothing would change or it can't
 * be moved. A start never passes its end and an end never passes its start: they stop on the same
 * day (a milestone), so a drag never creates "starts after it ends".
 */
export function dragEdit(bar: Bar, end: BarEnd, days: number): { kind: 'date'; field: EditableField; value: string } | null {
	const field = editableField(bar, end);
	if (!field || !Number.isInteger(days) || days === 0) return null;
	let value: string;
	if (singleDate(bar)) value = addDays(bar.from, days);
	else if (end === 'start') {
		value = addDays(bar.from, days);
		if (value > bar.to) value = bar.to;
	} else {
		value = addDays(bar.to, days);
		if (value < bar.from) value = bar.from;
	}
	const current = singleDate(bar) || end === 'start' ? bar.from : bar.to;
	if (value === current || !isRealDate(value)) return null;
	return { kind: 'date', field, value };
}

/** The edit for setting one end to a picked date, or why it can't be set. */
export function pickEdit(bar: Bar, end: BarEnd, date: string): { edit: { kind: 'date'; field: EditableField; value: string } } | { refused: string } | null {
	const field = editableField(bar, end);
	if (!field) return { refused: tr('timeline.refuse.inNoteOnly') };
	if (!isRealDate(date)) return { refused: tr('timeline.refuse.notADate') };
	if (!singleDate(bar) && end === 'start' && date > bar.to) return { refused: tr('timeline.refuse.startAfterDue') };
	if (!singleDate(bar) && end === 'end' && date < bar.from) return { refused: tr('timeline.refuse.dueBeforeStart') };
	const current = singleDate(bar) || end === 'start' ? bar.from : bar.to;
	if (date === current) return null;
	return { edit: { kind: 'date', field, value: date } };
}

export interface TimelineChoice {
	label: string;
	/** Move this end by this many days ('both': the whole bar). */
	end: BarEnd | 'both';
	days?: number;
	/** Or ask for a date. */
	pick?: true;
}


const FIELD_MOVES: Record<EditableField, { earlier: MessageKey; later: MessageKey; week: MessageKey; pick: MessageKey }> = {
	start: { earlier: 'timeline.choice.startEarlier', later: 'timeline.choice.startLater', week: 'timeline.choice.startWeekLater', pick: 'timeline.choice.pickStart' },
	scheduled: { earlier: 'timeline.choice.scheduledEarlier', later: 'timeline.choice.scheduledLater', week: 'timeline.choice.scheduledWeekLater', pick: 'timeline.choice.pickScheduled' },
	due: { earlier: 'timeline.choice.dueEarlier', later: 'timeline.choice.dueLater', week: 'timeline.choice.dueWeekLater', pick: 'timeline.choice.pickDue' },
};

/** The ⋯ menu's date changes for a bar: the same moves a drag makes, for phones and keyboards. */
export function timelineChoices(bar: Bar): TimelineChoice[] {
	const out: TimelineChoice[] = [];
	const add = (label: string, end: BarEnd, days: number) => {
		if (dragEdit(bar, end, days)) out.push({ label, end, days });
	};
	if (singleDate(bar)) {
		if (!editableField(bar, 'end')) return out;
		add(tr('timeline.choice.dayEarlier'), 'end', -1);
		add(tr('dateChoice.dayLater'), 'end', 1);
		add(tr('dateChoice.weekLater'), 'end', 7);
		out.push({ label: tr('dateChoice.pick'), end: 'end', pick: true });
		return out;
	}
	const startField = editableField(bar, 'start');
	const endField = editableField(bar, 'end');
	if (startField) {
		add(tr(FIELD_MOVES[startField].earlier), 'start', -1);
		add(tr(FIELD_MOVES[startField].later), 'start', 1);
	}
	if (endField) {
		add(tr(FIELD_MOVES[endField].earlier), 'end', -1);
		add(tr(FIELD_MOVES[endField].later), 'end', 1);
		add(tr(FIELD_MOVES[endField].week), 'end', 7);
	}
	// The whole bar, keeping its length (step 4).
	if (canMoveBar(bar)) {
		out.push({ label: tr('timeline.choice.moveDayEarlier'), end: 'both', days: -1 }, { label: tr('timeline.choice.moveDayLater'), end: 'both', days: 1 }, { label: tr('timeline.choice.moveWeekLater'), end: 'both', days: 7 });
	}
	if (startField) out.push({ label: tr(FIELD_MOVES[startField].pick), end: 'start', pick: true });
	if (endField) out.push({ label: tr(FIELD_MOVES[endField].pick), end: 'end', pick: true });
	return out;
}

// ---- Moving a whole bar (step 4): both dates by the same days, in one write ----

/** Whether a whole bar can move: open, no flagged dates, and two dates behind it (a single-date diamond already moves whole). */
export function canMoveBar(bar: Bar): boolean {
	return !singleDate(bar) && editableField(bar, 'start') !== null && editableField(bar, 'end') !== null && bar.fromField !== bar.toField;
}

/** The edit for moving a whole bar by `days`: both dates in one write, or null when it can't or wouldn't move. */
export function moveBarEdit(bar: Bar, days: number): { kind: 'dates'; changes: Array<{ field: EditableField; value: string }> } | null {
	if (!canMoveBar(bar) || !Number.isInteger(days) || days === 0) return null;
	const from = addDays(bar.from, days);
	const to = addDays(bar.to, days);
	if (!isRealDate(from) || !isRealDate(to)) return null;
	return { kind: 'dates', changes: [{ field: bar.fromField as EditableField, value: from }, { field: bar.toField as EditableField, value: to }] };
}
