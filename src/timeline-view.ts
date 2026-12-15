// Task timeline (spike): rendering. A row per task with its bar or milestone on a time axis,
// grouped like the table. Changes nothing by itself; rows offer the same Edit text and select mode as other views.
// Uses only types from Obsidian; the adapter passes callbacks in.

import type { MenuChoice } from './board-view.ts';
import type { TaskEdit } from './edit.ts';
import type { IndexedTask } from './extract.ts';
import { textWithoutTags } from './parser.ts';
import { addDays, daysBetween, type RowGroup } from './query.ts';
import { axisTicks, barFor, barLabel, canMoveBar, DAY_WIDTH, DragGesture, dragEdit, editableField, groupSpan, moveBarEdit, nameColumnWidth, pickEdit, placeBar, shortDate, singleDate, spanLabel, squeezedTick, tickSpans, timelineChoices, timelineRange, timelineSummary, treeOrder, TIMELINE_ZOOM_LABELS, TIMELINE_ZOOMS, type Bar, type TimelineZoom } from './timeline.ts';
import { drawGroupSelect, drawSelectBox, type SelectionHooks } from './selection-bar.ts';
import { drawTint, type ViewRow } from './view.ts';
import type { Tint } from './tint.ts';
import { t, type MessageKey } from './i18n.ts';

const DRAG_DETAIL: Record<'start' | 'scheduled' | 'due', MessageKey> = { due: 'timeline.drag.due', start: 'timeline.drag.start', scheduled: 'timeline.drag.scheduled' };
const DATE_SET: Record<'start' | 'scheduled' | 'due', MessageKey> = { due: 'timeline.set.due', start: 'timeline.set.start', scheduled: 'timeline.set.scheduled' };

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
	/** The view's Hide tags option: show each task's text without its tags. */
	hideTags?: boolean;
	/** Phones and tablets: a narrower name column. */
	touch: boolean;
	/** Words for a task waiting on others, or null. */
	waiting?: (task: IndexedTask) => string | null;
	/** Write one date edit, with Undo in the notice (`said` starts the notice). Resolves true if the note changed. */
	changeDate?: (task: IndexedTask, edit: TaskEdit, said: string) => Promise<boolean>;
	showMenu?: (anchor: HTMLElement, ev: MouseEvent, choices: MenuChoice[]) => void;
	pickDate?: (current: string | undefined) => Promise<string | undefined>;
	/** A short message to the user (a refused pick). */
	notify?: (message: string) => void;
	/** Select mode: a selection box on each row and group heading, and no dragging. */
	selection?: SelectionHooks;
}

/** Rows drawn at first, and added by each Show more (like the calendar's paging). */
export const ROW_PAGE = 200;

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
	/** The bar being dragged: while it's on the page, redraws wait (they would drop it from under the pointer). */
	private dragEl: HTMLElement | null = null;
	/** The latest redraw that waited for a drag to end. */
	private held: TimelineInput | null = null;

	resetLimit(): void {
		this.limit = ROW_PAGE;
	}

	/** Keeps the name column's width matched to the view's when a pane or window is resized. */
	private resize: ResizeObserver | null = null;

	constructor(parent: HTMLElement, statsEl: HTMLElement) {
		this.el = parent.createDiv({ cls: 'tasklines-timeline' });
		this.statsEl = statsEl;
		// The element's own window: a separate Obsidian window has its own ResizeObserver.
		const win = this.el.win as Window & { ResizeObserver?: typeof ResizeObserver };
		const Observer = win.ResizeObserver;
		if (Observer) {
			this.resize = new Observer(() => {
				const scroll = this.scrollEl;
				const want = `${nameColumnWidth(this.el.clientWidth)}px`;
				if (scroll && scroll.style.getPropertyValue('--tl-name-width') !== want) scroll.setCssProps({ '--tl-name-width': want });
			});
			this.resize.observe(this.el);
		}
	}

	/** Stop watching for resizes: call when the view closes. */
	destroy(): void {
		this.resize?.disconnect();
		this.resize = null;
	}

	render(input: TimelineInput): void {
		if (this.dragEl?.isConnected) {
			this.held = input;
			return;
		}
		this.dragEl = null;
		this.held = null;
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
			this.el.createDiv({ cls: 'tasklines-empty', text: t('empty.noTasks') });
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
		const zooms = bar.createDiv({ cls: 'tasklines-tl-zooms', attr: { role: 'group', 'aria-label': t('option.zoom') } });
		for (const z of TIMELINE_ZOOMS) {
			const b = zooms.createEl('button', { cls: 'tasklines-btn', text: TIMELINE_ZOOM_LABELS[z], attr: { 'aria-pressed': String(z === input.zoom), 'data-focus-key': `zoom-${z}` } });
			b.addEventListener('click', () => input.setZoom(z));
		}
		const todayBtn = bar.createEl('button', { cls: 'tasklines-btn', text: t('dateChoice.today'), attr: { 'data-focus-key': 'today' } });
		const notes: string[] = [];
		if (undated) notes.push(t('timeline.note.undated', { n: undated }));
		if (range.clipped) notes.push(t('timeline.note.clipped'));
		if (hidden) notes.push(t('timeline.note.moreBelow', { n: hidden }));
		if (notes.length) bar.createSpan({ cls: 'tasklines-tl-note', text: notes.join(' · ') });
		this.detailEl = this.el.createDiv({ cls: 'tasklines-tl-detail', attr: { 'aria-live': 'polite' } });

		const scroll = this.el.createDiv({ cls: 'tasklines-tl-scroll', attr: { tabindex: '0', 'aria-label': t('timeline.scrollLabel') } });
		this.scrollEl = scroll;
		scroll.setCssProps({ '--tl-name-width': `${nameColumnWidth(this.el.clientWidth)}px`, '--tl-width': `${width}px`, '--tl-day': `${px}px` });
		const grid = scroll.createDiv({ cls: 'tasklines-tl-grid', attr: { role: 'table', 'aria-label': t('viewName.timeline') } });

		// Axis.
		const head = grid.createDiv({ cls: 'tasklines-tl-row tasklines-tl-head', attr: { role: 'row' } });
		head.createDiv({ cls: 'tasklines-tl-name', text: t('column.task'), attr: { role: 'columnheader' } });
		const axis = head.createDiv({ cls: 'tasklines-tl-track', attr: { role: 'columnheader', 'aria-label': t('timeline.dates') } });
		const ticks = axisTicks(range, input.zoom, input.weekStart, input.locale);
		const spans = tickSpans(ticks, range);
		const labels = ticks.map((tick, i) => {
			const el = axis.createDiv({ cls: `tasklines-tl-tick${tick.major ? ' is-major' : ''}`, attr: { 'aria-hidden': 'true' } });
			el.setCssProps({ '--tl-x': `${tick.offset * px}px`, '--tl-span': `${(spans[i] ?? 1) * px}px` });
			return el.createSpan({ cls: 'tasklines-tl-tick-label', text: tick.label });
		});
		// A label the next one is pushing under the name column is hidden rather than shown cut.
		let squeezed = -1;
		const unsqueeze = () => {
			const i = squeezedTick(ticks, spans, px, this.scrollStart(scroll), (j) => labels[j]?.offsetWidth ?? 0);
			if (i === squeezed) return;
			labels[squeezed]?.removeClass('is-squeezed');
			labels[i]?.addClass('is-squeezed');
			squeezed = i;
		};
		scroll.addEventListener('scroll', unsqueeze, { passive: true });
		this.el.win.requestAnimationFrame(unsqueeze);
		const todayLeft = placeBar({ from: input.today, to: input.today }, range)?.left;
		// One today line over the whole chart, not one per row.
		if (todayLeft !== undefined) grid.createDiv({ cls: 'tasklines-tl-today', attr: { 'aria-hidden': 'true' } }).setCssProps({ '--tl-x': `${todayLeft * px + px / 2}px` });

		input.groups.forEach((g, gi) => {
			const rows = shown[gi] ?? [];
			if (!rows.length) return;
			if (g.label || input.groups.length > 1) {
				const gh = grid.createDiv({ cls: 'tasklines-tl-row tasklines-tl-group', attr: { role: 'row' } });
				const count = rows.length === g.rows.length ? String(g.rows.length) : `${rows.length} of ${g.rows.length}`;
				const ghName = gh.createDiv({ cls: 'tasklines-tl-name', text: `${g.label || t('common.none')} · ${count}`, attr: { role: 'rowheader' } });
				// Every task in the group, including those past Show more, as a board column's box does.
				if (input.selection?.active) drawGroupSelect(ghName, g.rows.map((r) => r.task), input.selection, g.label ?? '');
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
			const more = this.el.createEl('button', { cls: 'tasklines-btn tasklines-more', text: t('common.showMore', { n: Math.min(ROW_PAGE, hidden) }), attr: { 'data-focus-key': 'more' } });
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
		const selecting = input.selection?.active === true;
		// Select mode: a selection box and the text, which also toggles; no ⋯ menu and no dragging,
		// so a tap on a row only ever selects.
		if (selecting && input.selection) drawSelectBox(name, row, r.task, input.selection);
		else this.drawName(name, r, b, input);
		const track = row.createDiv({ cls: 'tasklines-tl-track', attr: { role: 'cell' } });
		this.drawTrack(row, name, track, r, b, range, px, input, selecting);
	}

	/** The task's text as a link to its line, and its ⋯ menu. */
	private drawName(name: HTMLElement, r: ViewRow, b: Bar | null, input: TimelineInput): void {
		const link = name.createEl('a', { text: (input.hideTags ? textWithoutTags(r.task.text) : r.task.text) || t('common.empty'), href: '#', cls: 'tasklines-open', attr: { title: r.task.text } });
		link.dataset.focusKey = 'open';
		link.addEventListener('click', (ev) => {
			ev.preventDefault();
			input.openTask(r.task.path, r.task.line, ev.metaKey || ev.ctrlKey);
		});
		// One ⋯ menu per row: Edit text first (F2 also opens it), then the date changes a drag makes,
		// for phones and keyboards, where there is no drag.
		const menu = name.createEl('button', { cls: 'clickable-icon tasklines-card-menu tasklines-tl-menu', text: '⋯', attr: { 'aria-label': t('task.actions', { task: r.task.text }), 'aria-haspopup': 'menu', 'data-focus-key': 'menu' } });
		menu.addEventListener('click', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			const choices: MenuChoice[] = [{ label: t('task.editTextMenu'), run: () => input.editText(r.task) }];
			if (b) for (const c of timelineChoices(b)) choices.push({ label: c.label, run: () => void this.applyChoice(r.task, b, c.end, c.days, c.pick === true, input) });
			input.showMenu?.(menu, ev, choices);
		});
	}

	/** The row's bar or diamond (or why there is none), its words, and its drag handles. */
	private drawTrack(row: HTMLElement, name: HTMLElement, track: HTMLElement, r: ViewRow, b: Bar | null, range: { from: string; to: string }, px: number, input: TimelineInput, selecting: boolean): void {
		const waiting = input.waiting?.(r.task) ?? null;
		const base = b ? barLabel(r.task.text, b, input.today, input.locale) : t('timeline.noDatesLabel', { task: r.task.text || t('common.empty') });
		const label = waiting ? `${base}${t('common.listSeparator')}${waiting}` : base;
		const place = b ? placeBar(b, range) : null;
		const detail = b && !place ? t('timeline.outside', { label }) : label;
		// Tapping anywhere on the row's track shows its full text and dates: on a phone the name is cut short.
		track.addEventListener('click', () => this.showDetail(detail));
		if (!b || !place) row.addEventListener('focusin', () => this.showDetail(detail));
		if (!b) {
			track.createSpan({ cls: 'tasklines-tl-nodate', text: t('timeline.noDates') });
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
		if (!input.touch && !selecting && input.changeDate) this.makeDraggable(item, r.task, b, range, px, input);
	}

	/** Pointer drags on a bar's ends (or a whole milestone), previewed live, written on release; Escape cancels. */
	private makeDraggable(item: HTMLElement, task: IndexedTask, b: Bar, range: { from: string; to: string }, px: number, input: TimelineInput): void {
		// 'auto': a same-day start and due dragged as a diamond; the direction picks which date moves.
		const ends: Array<{ end: 'start' | 'end' | 'auto'; el: HTMLElement }> = [];
		if (b.shape === 'milestone') {
			if (singleDate(b) && editableField(b, 'end')) ends.push({ end: 'end', el: item });
			else if (!singleDate(b) && editableField(b, 'start') && editableField(b, 'end')) ends.push({ end: 'auto', el: item });
		} else {
			for (const end of ['start', 'end'] as const) {
				if (!editableField(b, end)) continue;
				ends.push({ end, el: item.createDiv({ cls: `tasklines-tl-handle is-${end}`, attr: { 'aria-hidden': 'true' } }) });
			}
		}
		if (!ends.length) return;
		item.addClass('is-draggable');
		if (b.shape === 'bar' && canMoveBar(b)) this.makeMovable(item, task, b, range, px, input);
		for (const { end, el } of ends) {
			el.addEventListener('pointerdown', (down) => {
				if (down.button !== 0) return;
				down.preventDefault();
				down.stopPropagation();
				el.setPointerCapture(down.pointerId);
				const g = new DragGesture(px, this.rtl());
				const which = (): 'start' | 'end' => (end === 'auto' ? (g.days < 0 ? 'start' : 'end') : end);
				// This drag's own listeners, removed together when it ends.
				const live = new AbortController();
				const redraw = this.holdRedraws(item);
				item.addClass('is-dragging');
				const preview = () => {
					const e = dragEdit(b, which(), g.days);
					const from = e && (singleDate(b) || which() === 'start') ? e.value : b.from;
					const to = e && (singleDate(b) || which() === 'end') ? e.value : b.to;
					const place = placeBar({ from, to }, range);
					// A single-date diamond moves; a bar (or a same-day pair being stretched) is drawn as a bar.
					if (place && singleDate(b)) item.setCssProps({ '--tl-x': `${place.left * px + px / 2 - 6}px` });
					else if (place && (b.shape === 'bar' || from !== to)) {
						item.removeClass('is-milestone');
						item.setCssProps({ '--tl-x': `${place.left * px}px`, '--tl-w': `${place.width * px}px` });
					} else if (place) {
						item.addClass('is-milestone');
						item.setCssProps({ '--tl-x': `${place.left * px + px / 2 - 6}px` });
					}
					this.showDetail(e ? t(DRAG_DETAIL[e.field], { date: shortDate(e.value, input.today, input.locale) }) : barLabel(task.text, b, input.today, input.locale));
				};
				const finish = (commit: boolean) => {
					if (g.ended) return;
					const days = g.end(commit);
					live.abort();
					item.removeClass('is-dragging');
					if (el.hasPointerCapture(down.pointerId)) el.releasePointerCapture(down.pointerId);
					const e = days === null ? null : dragEdit(b, which(), days);
					if (e) void input.changeDate?.(task, e, t(DATE_SET[e.field], { date: shortDate(e.value, input.today, input.locale) }));
					else {
						g.days = 0;
						preview(); // back where it was
					}
					redraw();
				};
				const opts = { signal: live.signal };
				el.ownerDocument.addEventListener('keydown', (k: KeyboardEvent) => {
					if (k.key !== 'Escape') return;
					k.preventDefault();
					k.stopPropagation();
					finish(false);
				}, { capture: true, signal: live.signal });
				el.addEventListener('pointermove', (move) => { if (g.move(move.clientX - down.clientX)) preview(); }, opts);
				el.addEventListener('pointerup', () => finish(true), opts);
				el.addEventListener('pointercancel', () => finish(false), opts);
				el.addEventListener('lostpointercapture', () => finish(false), opts);
			});
			// A drag must not also count as a click on the bar or its track.
			el.addEventListener('click', (ev) => ev.stopPropagation());
		}
	}

	/** A ⋯ menu choice: nudge an end by some days, or pick its date (refused with a reason if it would cross the other end). */
	private async applyChoice(task: IndexedTask, b: Bar, end: 'start' | 'end' | 'both', days: number | undefined, pick: boolean, input: TimelineInput): Promise<void> {
		if (end === 'both') {
			const move = moveBarEdit(b, days ?? 0);
			if (move) await input.changeDate?.(task, move, this.movedWords(move, input));
			return;
		}
		let edit: TaskEdit | null = null;
		if (pick) {
			const current = singleDate(b) || end === 'start' ? b.from : b.to;
			const date = await input.pickDate?.(current);
			if (!date) return;
			const r = pickEdit(b, end, date);
			if (!r) return;
			if ('refused' in r) return input.notify?.(r.refused);
			edit = r.edit;
		} else edit = dragEdit(b, end, days ?? 0);
		if (edit?.kind !== 'date' || !edit.value) return;
		const field = edit.field;
		await input.changeDate?.(task, edit, t(DATE_SET[field], { date: shortDate(edit.value, input.today, input.locale) }));
	}

	/**
	 * Holds redraws while `el` is dragged; call the returned function when the drag ends to draw
	 * what changed meanwhile. A note changed mid-drag then still gets the drop, through the checked
	 * write, which refuses it if the dragged line itself changed.
	 */
	private holdRedraws(el: HTMLElement): () => void {
		this.dragEl = el;
		return () => {
			if (this.dragEl !== el) return;
			this.dragEl = null;
			const held = this.held;
			this.held = null;
			if (held) this.render(held);
		};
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

	/** The notice after moving a whole bar: "Moved to 5 Dec – 12 Dec." */
	private movedWords(move: { changes: Array<{ value: string }> }, input: TimelineInput): string {
		const [a, z] = move.changes;
		return t('timeline.moved', { from: shortDate(a?.value ?? '', input.today, input.locale), to: shortDate(z?.value ?? '', input.today, input.locale) });
	}

	/** Dragging a bar's body moves the whole bar (both dates, one write); its ends still stretch it. Escape cancels. */
	private makeMovable(item: HTMLElement, task: IndexedTask, b: Bar, range: { from: string; to: string }, px: number, input: TimelineInput): void {
		item.addClass('is-movable');
		// Stops the click that follows a move; replaced at each press so an old one can't linger.
		let clickGuard: AbortController | null = null;
		item.addEventListener('pointerdown', (down) => {
			// The ends' handles stop their own presses, so a press here is on the body.
			if (down.button !== 0) return;
			down.preventDefault();
			item.setPointerCapture(down.pointerId);
			const g = new DragGesture(px, this.rtl());
			const live = new AbortController();
			const redraw = this.holdRedraws(item);
			item.addClass('is-dragging');
			const preview = () => {
				const place = placeBar({ from: addDays(b.from, g.days), to: addDays(b.to, g.days) }, range);
				if (place) item.setCssProps({ '--tl-x': `${place.left * px}px`, '--tl-w': `${place.width * px}px` });
				const m = moveBarEdit(b, g.days);
				this.showDetail(m ? this.movedWords(m, input).replace(/\.$/, '') : barLabel(task.text, b, input.today, input.locale));
			};
			const finish = (commit: boolean) => {
				if (g.ended) return;
				const days = g.end(commit);
				live.abort();
				item.removeClass('is-dragging');
				if (item.hasPointerCapture(down.pointerId)) item.releasePointerCapture(down.pointerId);
				const m = days === null ? null : moveBarEdit(b, days);
				if (m) void input.changeDate?.(task, m, this.movedWords(m, input));
				else {
					g.days = 0;
					preview();
				}
				redraw();
			};
			const opts = { signal: live.signal };
			item.ownerDocument.addEventListener('keydown', (k: KeyboardEvent) => {
				if (k.key !== 'Escape') return;
				k.preventDefault();
				k.stopPropagation();
				finish(false);
			}, { capture: true, signal: live.signal });
			item.addEventListener('pointermove', (move) => { if (g.move(move.clientX - down.clientX)) preview(); }, opts);
			item.addEventListener('pointerup', () => finish(true), opts);
			item.addEventListener('pointercancel', () => finish(false), opts);
			item.addEventListener('lostpointercapture', () => finish(false), opts);
			// A press without a move is still a click on the bar (its details), not a move.
			clickGuard?.abort();
			clickGuard = new AbortController();
			item.addEventListener('click', (ev) => { if (g.moved) ev.stopPropagation(); }, { once: true, capture: true, signal: clickGuard.signal });
		});
	}
}

