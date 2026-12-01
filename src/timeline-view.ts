// Task timeline (spike): rendering. A row per task with its bar or milestone on a time axis,
// grouped like the table. Changes nothing by itself; rows offer the same Edit text as other views.
// Uses only types from Obsidian; the adapter passes callbacks in.

import type { IndexedTask } from './extract.ts';
import { daysBetween, type RowGroup } from './query.ts';
import { axisTicks, barFor, barLabel, DAY_WIDTH, groupSpan, placeBar, shortDate, spanLabel, timelineRange, timelineSummary, treeOrder, TIMELINE_ZOOM_LABELS, TIMELINE_ZOOMS, type Bar, type TimelineZoom } from './timeline.ts';
import { drawTint, type ViewRow } from './view.ts';
import type { Tint } from './tint.ts';

export interface TimelineInput {
	groups: RowGroup<ViewRow>[];
	/** Tasks in the base before task filters; 0 shows the empty message. */
	total: number;
	today: string;
	zoom: TimelineZoom;
	weekStart: number;
	/** Language for month names (Obsidian's). */
	locale: string;
	setZoom: (zoom: TimelineZoom) => void;
	openTask: (path: string, line: number, newTab: boolean) => void;
	editText: (task: IndexedTask) => void;
	tint?: (row: ViewRow) => Tint | null;
	/** Phones and tablets: a narrower name column. */
	touch: boolean;
	/** Words for a task waiting on others, or null. */
	waiting?: (task: IndexedTask) => string | null;
}

/** Rows drawn at first, and added by each Show more (like the calendar's paging). */
export const ROW_PAGE = 200;
const NAME_WIDTH = 260;
const TOUCH_NAME_WIDTH = 120;

const key = (t: IndexedTask) => `${t.path}\n${t.line}`;

/** Which rows fit under the limit, group by group, and how many didn't. Pure, so it can be tested. */
export function limitRows<R>(groups: Array<{ rows: R[] }>, limit: number): { shown: R[][]; hidden: number } {
	let left = limit;
	let hidden = 0;
	const shown = groups.map((g) => {
		const take = Math.max(0, Math.min(left, g.rows.length));
		left -= take;
		hidden += g.rows.length - take;
		return g.rows.slice(0, take);
	});
	return { shown, hidden };
}

export class TaskTimeline {
	readonly el: HTMLElement;
	private statsEl: HTMLElement;
	/** Zoom of the last draw: a new zoom starts at today, a redraw keeps the reader's place. */
	private lastZoom: TimelineZoom | null = null;
	/** Rows shown; grows with Show more, back to one page when the filters change. */
	private limit = ROW_PAGE;
	private input: TimelineInput | null = null;
	/** Shows the dates of the bar last tapped or focused: touch and keyboard users get no tooltip. */
	private detailEl: HTMLElement | null = null;
	private scrollEl: HTMLElement | null = null;

	resetLimit(): void {
		this.limit = ROW_PAGE;
	}

	constructor(parent: HTMLElement, statsEl: HTMLElement) {
		this.el = parent.createDiv({ cls: 'tasklines-timeline' });
		this.statsEl = statsEl;
	}

	render(input: TimelineInput): void {
		this.input = input;
		// Keep the reader's place and keyboard focus across the redraw, as the calendar does.
		const old = this.el.querySelector<HTMLElement>('.tasklines-tl-scroll');
		const keep = old && this.lastZoom === input.zoom ? { start: this.scrollStart(old), top: old.scrollTop } : null;
		const focused = this.el.ownerDocument.activeElement;
		const inView = focused?.instanceOf(HTMLElement) && this.el.contains(focused);
		const focusRow = inView ? focused.closest<HTMLElement>('[data-key]')?.dataset.key : undefined;
		const focusKey = inView ? focused.closest<HTMLElement>('[data-focus-key]')?.dataset.focusKey : undefined;
		const startAtToday = this.lastZoom !== input.zoom;
		this.lastZoom = input.zoom;
		this.el.empty();

		this.statsEl.empty();
		if (input.total === 0) {
			this.el.createDiv({ cls: 'tasklines-empty', text: 'No checkbox tasks in the notes this base selects.' });
			return;
		}
		this.statsEl.createSpan({ cls: 'tasklines-summary', text: timelineSummary([...new Map(input.groups.flatMap((g) => g.rows).map((r) => [key(r.task), r])).values()], input.total, input.today) });

		const bars = new Map<ViewRow, Bar | null>();
		for (const g of input.groups) for (const r of g.rows) bars.set(r, barFor(r.task));
		const placed = [...bars.values()].filter((b): b is Bar => b !== null);
		const undated = [...bars.values()].filter((b) => b === null).length;
		const range = timelineRange(placed, input.today);
		const px = DAY_WIDTH[input.zoom];
		const width = (daysBetween(range.from, range.to) + 1) * px;
		// Each group in outline order (subtasks under their parent) before paging, so a page can't split them.
		const outlined = input.groups.map((g) => treeOrder(g.rows));
		const depthOf = new Map<ViewRow, number>();
		for (const o of outlined) for (const x of o) depthOf.set(x.row, x.depth);
		const { shown, hidden } = limitRows(outlined.map((o) => ({ rows: o.map((x) => x.row) })), this.limit);

		const bar = this.el.createDiv({ cls: 'tasklines-tl-bar' });
		const zooms = bar.createDiv({ cls: 'tasklines-tl-zooms', attr: { role: 'group', 'aria-label': 'Zoom' } });
		for (const z of TIMELINE_ZOOMS) {
			const b = zooms.createEl('button', { cls: 'tasklines-btn', text: TIMELINE_ZOOM_LABELS[z], attr: { 'aria-pressed': String(z === input.zoom), 'data-focus-key': `zoom-${z}` } });
			b.addEventListener('click', () => input.setZoom(z));
		}
		const todayBtn = bar.createEl('button', { cls: 'tasklines-btn', text: 'Today', attr: { 'data-focus-key': 'today' } });
		const notes: string[] = [];
		if (undated) notes.push(`${undated} without dates`);
		if (range.clipped) notes.push('dates far from today are marked with an arrow');
		if (hidden) notes.push(`${hidden} more below`);
		if (notes.length) bar.createSpan({ cls: 'tasklines-tl-note', text: notes.join(' · ') });
		this.detailEl = this.el.createDiv({ cls: 'tasklines-tl-detail', attr: { 'aria-live': 'polite' } });

		const scroll = this.el.createDiv({ cls: 'tasklines-tl-scroll', attr: { tabindex: '0', 'aria-label': 'Timeline, scrolls sideways' } });
		this.scrollEl = scroll;
		scroll.setCssProps({ '--tl-name-width': `${input.touch ? TOUCH_NAME_WIDTH : NAME_WIDTH}px`, '--tl-width': `${width}px`, '--tl-day': `${px}px` });
		const grid = scroll.createDiv({ cls: 'tasklines-tl-grid', attr: { role: 'table', 'aria-label': 'Task timeline' } });

		// Axis.
		const head = grid.createDiv({ cls: 'tasklines-tl-row tasklines-tl-head', attr: { role: 'row' } });
		head.createDiv({ cls: 'tasklines-tl-name', text: 'Task', attr: { role: 'columnheader' } });
		const axis = head.createDiv({ cls: 'tasklines-tl-track', attr: { role: 'columnheader', 'aria-label': 'Dates' } });
		for (const tick of axisTicks(range, input.zoom, input.weekStart, input.locale)) {
			const el = axis.createDiv({ cls: `tasklines-tl-tick${tick.major ? ' is-major' : ''}`, text: tick.label, attr: { 'aria-hidden': 'true' } });
			el.setCssProps({ '--tl-x': `${tick.offset * px}px` });
		}
		const todayLeft = placeBar({ from: input.today, to: input.today }, range)?.left;
		// One today line over the whole chart, not one per row.
		if (todayLeft !== undefined) grid.createDiv({ cls: 'tasklines-tl-today', attr: { 'aria-hidden': 'true' } }).setCssProps({ '--tl-x': `${todayLeft * px + px / 2}px` });

		input.groups.forEach((g, gi) => {
			const rows = shown[gi] ?? [];
			if (!rows.length) return;
			if (g.label || input.groups.length > 1) {
				const gh = grid.createDiv({ cls: 'tasklines-tl-row tasklines-tl-group', attr: { role: 'row' } });
				const count = rows.length === g.rows.length ? String(g.rows.length) : `${rows.length} of ${g.rows.length}`;
				gh.createDiv({ cls: 'tasklines-tl-name', text: `${g.label || '(none)'} · ${count}`, attr: { role: 'rowheader' } });
				const ghTrack = gh.createDiv({ cls: 'tasklines-tl-track', attr: { role: 'cell' } });
				// The group's summary bar: from its tasks' earliest to latest date (all of them, not just this page).
				const span = groupSpan(g.rows.map((r) => bars.get(r) ?? null));
				const place = span && placeBar(span, range);
				if (span && place) {
					const words = spanLabel(g.label ?? '', span, input.today, input.locale);
					const sum = ghTrack.createDiv({ cls: 'tasklines-tl-summary', attr: { role: 'img', 'aria-label': words } });
					sum.setAttr('title', words);
					sum.setCssProps({ '--tl-x': `${place.left * px}px`, '--tl-w': `${place.width * px}px` });
				}
			}
			for (const r of rows) this.drawRow(grid, r, bars.get(r) ?? null, range, px, input, depthOf.get(r) ?? 0);
		});
		if (hidden) {
			const more = this.el.createEl('button', { cls: 'tasklines-btn tasklines-more', text: `Show ${Math.min(ROW_PAGE, hidden)} more`, attr: { 'data-focus-key': 'more' } });
			more.addEventListener('click', () => {
				const firstNew = this.limit;
				this.limit += ROW_PAGE;
				if (this.input) this.render(this.input);
				// The button may be gone now; keyboard focus moves to the first task it brought in.
				this.el.querySelectorAll<HTMLElement>('.tasklines-tl-row[data-key] .tasklines-open')[firstNew]?.focus();
			});
		}

		const scrollToToday = () => {
			if (todayLeft !== undefined) this.setScrollStart(scroll, Math.max(0, todayLeft * px - scroll.clientWidth / 3));
		};
		todayBtn.addEventListener('click', scrollToToday);
		if (keep) {
			this.setScrollStart(scroll, keep.start);
			scroll.scrollTop = keep.top;
		} else if (startAtToday) scrollToToday();
		if (focusKey) {
			const scope = focusRow ? Array.from(this.el.querySelectorAll<HTMLElement>('[data-key]')).find((e) => e.dataset.key === focusRow) : this.el;
			Array.from(scope?.querySelectorAll<HTMLElement>('[data-focus-key]') ?? []).find((e) => e.dataset.focusKey === focusKey)?.focus({ preventScroll: true });
		}
	}

	private drawRow(grid: HTMLElement, r: ViewRow, b: Bar | null, range: { from: string; to: string }, px: number, input: TimelineInput, depth: number): void {
		const row = grid.createDiv({ cls: 'tasklines-tl-row', attr: { role: 'row' } });
		row.dataset.key = key(r.task);
		const name = row.createDiv({ cls: 'tasklines-tl-name', attr: { role: 'cell' } });
		if (depth) name.setCssProps({ '--tl-depth': String(depth) });
		const link = name.createEl('a', { text: r.task.text || '(empty)', href: '#', cls: 'tasklines-open', attr: { title: r.task.text } });
		link.dataset.focusKey = 'open';
		link.addEventListener('click', (ev) => {
			ev.preventDefault();
			input.openTask(r.task.path, r.task.line, ev.metaKey || ev.ctrlKey);
		});
		const edit = name.createEl('button', { cls: 'clickable-icon tasklines-edit-text', text: '✎', attr: { 'aria-label': `Edit text: ${r.task.text}`, 'aria-keyshortcuts': 'F2', 'data-focus-key': 'edit-text' } });
		edit.addEventListener('click', (ev) => {
			ev.preventDefault();
			input.editText(r.task);
		});
		const track = row.createDiv({ cls: 'tasklines-tl-track', attr: { role: 'cell' } });
		const waiting = input.waiting?.(r.task) ?? null;
		const base = b ? barLabel(r.task.text, b, input.today, input.locale) : `${r.task.text || '(empty)'}, no dates`;
		const label = waiting ? `${base}, ${waiting}` : base;
		const place = b ? placeBar(b, range) : null;
		const detail = b && !place ? `${label} (outside the chart)` : label;
		// Tapping anywhere on the row's track shows its full text and dates: on a phone the name is cut short.
		track.addEventListener('click', () => this.showDetail(detail));
		if (!b || !place) row.addEventListener('focusin', () => this.showDetail(detail));
		if (!b) {
			track.createSpan({ cls: 'tasklines-tl-nodate', text: 'No dates' });
			return;
		}
		if (!place) {
			// Outside the drawn window (only when the range was cut): say where it went.
			// The arrow points the way time runs: toward the start for earlier, the end for later.
			const before = b.to < range.from;
			const towardStart = this.rtl() ? '→' : '←';
			const towardEnd = this.rtl() ? '←' : '→';
			// In the track, like "No dates", where there is room for the whole date on a phone too.
			const when = shortDate(before ? b.to : b.from, input.today, input.locale);
			track.createSpan({ cls: 'tasklines-tl-offrange', text: `${before ? towardStart : towardEnd} ${when}`, attr: { 'aria-label': detail } });
			return;
		}
		const overdue = !b.finished && b.toField === 'due' && b.to < input.today;
		const cls = ['tasklines-tl-item', b.shape === 'milestone' ? 'is-milestone' : 'is-bar', b.finished ? 'is-finished' : '', overdue ? 'is-overdue' : '', waiting ? 'is-waiting' : '', b.problems.length ? 'has-problem' : '', place.cutStart ? 'is-cut-start' : '', place.cutEnd ? 'is-cut-end' : ''].filter(Boolean);
		// The words go to screen readers once (aria-label); the tooltip shows them to pointer users,
		// and the detail line to touch and keyboard users (tap the bar, or focus the task).
		const item = track.createDiv({ cls: cls.join(' '), attr: { role: 'img', 'aria-label': label } });
		item.setAttr('title', label);
		item.addEventListener('click', (ev) => {
			ev.stopPropagation(); // the track's own listener would show the same words again
			this.showDetail(label);
		});
		row.addEventListener('focusin', () => {
			this.showDetail(label);
			this.bringIntoView(start, start + size);
		});
		// A milestone is a fixed-size diamond centred on its day; a bar spans its days.
		const start = b.shape === 'milestone' ? place.left * px + px / 2 - 6 : place.left * px;
		const size = b.shape === 'milestone' ? 12 : place.width * px;
		item.setCssProps({ '--tl-x': `${start}px`, '--tl-w': `${size}px` });
		drawTint(item, name, input.tint?.(r));
	}

	private showDetail(text: string): void {
		this.detailEl?.setText(text);
	}

	/** Keyboard panning: scroll sideways so a focused task's bar (from `a` to `b` px along the time axis) is in view. */
	private bringIntoView(a: number, b: number): void {
		const scroll = this.scrollEl;
		if (!scroll) return;
		const nameWidth = parseFloat(scroll.style.getPropertyValue('--tl-name-width')) || 0;
		const view = scroll.clientWidth - nameWidth;
		const at = this.scrollStart(scroll);
		if (a < at || b > at + view) this.setScrollStart(scroll, Math.max(0, a - view / 3));
	}

	private rtl(): boolean {
		return this.el.win.getComputedStyle(this.el).direction === 'rtl';
	}

	/** How far the chart is scrolled from the start of time, in either text direction (right-to-left scrolls to negative values). */
	private scrollStart(scroll: HTMLElement): number {
		return this.rtl() ? -scroll.scrollLeft : scroll.scrollLeft;
	}

	private setScrollStart(scroll: HTMLElement, x: number): void {
		scroll.scrollLeft = this.rtl() ? -x : x;
	}
}
