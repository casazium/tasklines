// DOM rendering for the task calendar (month grid and agenda). Uses only types from Obsidian;
// the adapter passes in callbacks for writing, opening notes, menus and the date picker.

import { CARD_PAGE, type MenuChoice } from './board-view.ts';
import { agenda, byDay, canClear, dayMarks, isMovable, isRealDate, monthGrid, monthOf, quickDates, shiftMonth, shownDay, type CalendarDate, type CalendarLayout } from './calendar.ts';
import type { IndexedTask } from './extract.ts';
import type { IndexStats } from './indexer.ts';
import { statusKind } from './parser.ts';
import { formatSummary, summarize } from './query.ts';
import { tintAlreadySaid, type Tint } from './tint.ts';
import { drawTint, drawWaiting, type ViewRow } from './view.ts';
import { drawTaskText, findFocus, openNoteChoice, taskWords, type LinkHooks } from './task-text.ts';
import { drawGroupSelect, drawSelectBox, type SelectionHooks } from './selection-bar.ts';
import { t, tn } from './i18n.ts';

/** Tasks shown in a month cell before a "+N more" button. */
export const CELL_TASKS = 3;
/** Days at the start of the agenda shown even when empty, as drop targets (desktop only). */
const AGENDA_EMPTY_DAYS = 7;
const DRAG_TYPE = 'application/x-tasklines-task';

export interface CalendarInput {
	/** Filtered and sorted rows. */
	rows: ViewRow[];
	/** The view's Color option: a tint for each task, or null. */
	tint?: (row: ViewRow) => Tint | null;
	/** The view's Hide tags option: show each task's text without its tags. */
	hideTags?: boolean;
	/** Following links in task text. */
	links: LinkHooks;
	/** Tasks before task-level filters, for the "N filtered out" count. */
	total: number;
	today: string;
	/** The date that places tasks. Done is view-only: no dragging, no reschedule choices. */
	field: CalendarDate;
	layout: CalendarLayout;
	/** The month's Show all tasks option: a day's cell lists its tasks a page at a time instead of the first three. */
	showAll?: boolean;
	/** First day of the week, 0 = Sunday. */
	weekStart: number;
	/** Obsidian's language, for month and day names. */
	locale?: string;
	stats: IndexStats;
	notes: { total: number; withTasks: number };
	openTask: (path: string, line: number, newTab: boolean) => void;
	toggleTask: (task: IndexedTask) => Promise<boolean>;
	/** Open the text editor for a task. */
	editText: (task: IndexedTask) => void;
	/** Put the task on `date` (null removes the date); resolves true if the note changed. */
	move: (task: IndexedTask, date: string | null, label: string) => Promise<boolean>;
	showMenu: (anchor: HTMLElement, ev: MouseEvent, choices: MenuChoice[]) => void;
	/** Ask for a date; resolves to the date, or undefined if cancelled. */
	pickDate: (current: string | undefined) => Promise<string | undefined>;
	tasksPluginAvailable: boolean;
	touch: boolean;
	/** Phones: the month fits the screen, with dots on each day and the chosen day's tasks listed below. */
	phone?: boolean;
	/** Words for a task waiting on others, or null. */
	waiting?: (task: IndexedTask) => string | null;
	/** Select mode for bulk actions. */
	selection?: SelectionHooks;
}

const cardKey = (task: IndexedTask) => `${task.path}\n${task.line}`;
const isOpen = (task: IndexedTask) => !['done', 'cancelled'].includes(statusKind(task.status));
let idCount = 0;

/** A YYYY-MM-DD date as a Date at midnight UTC, so formatting never shifts the day. */
const utc = (date: string) => {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
};
const formats = (locale: string | undefined) => {
	const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' });
	return {
		locale,
		longDay: fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
		agendaDay: fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
		shortDate: fmt({ day: 'numeric', month: 'short' }),
		monthTitle: fmt({ month: 'long', year: 'numeric' }),
		weekdayShort: fmt({ weekday: 'short' }),
	};
};
/** Dates in Obsidian's language (the system's until a calendar is drawn). */
let dates = formats(undefined);
const useLocale = (locale: string | undefined) => {
	if (locale !== dates.locale) dates = formats(locale);
};

export function dayLabel(date: string, today: string): string {
	const name = dates.agendaDay.format(utc(date));
	return date === today ? t('calendar.todayDay', { day: name }) : name;
}

type Refocus = { key: string; from: string; dayEl: string; index: number; until: number };

export class TaskCalendar {
	readonly el: HTMLElement;
	private live: HTMLElement;
	private statsEl: HTMLElement;
	private input: CalendarInput | null = null;
	/** The month shown (YYYY-MM-01); null until the first render, then kept across refreshes. */
	private month: string | null = null;
	/** The day a phone's month lists below the grid, once one is tapped. */
	private chosenDay: string | null = null;
	/** Month cells showing all their tasks. */
	private expanded = new Set<string>();
	/** Tasks shown per long list (tray, Overdue, Later, No date), keyed by field and list. */
	private limits = new Map<string, number>();
	private dragged: IndexedTask | null = null;
	private deferred = false;
	/** Scroll back to the top on the next draw (the month changed). */
	private resetScroll = false;
	/** After a move from the menu: follow the task, or fall back near where it was. */
	private refocus: Refocus | null = null;

	constructor(parent: HTMLElement, statsEl: HTMLElement) {
		this.statsEl = statsEl;
		this.el = parent.createDiv({ cls: 'tasklines-calendar' });
		this.live = parent.createDiv({ cls: 'tasklines-sr-only', attr: { 'aria-live': 'polite', role: 'status' } });
	}

	resetLimits(): void {
		this.limits.clear();
	}

	render(input: CalendarInput): void {
		useLocale(input.locale);
		this.input = input;
		if (this.month === null) this.month = monthOf(input.today);
		if (this.dragged) {
			this.deferred = true;
			return;
		}
		this.deferred = false;
		this.draw(input);
	}

	private redraw(): void {
		if (this.input) this.draw(this.input);
	}

	private announce(text: string): void {
		this.live.setText('');
		window.setTimeout(() => this.live.setText(text), 50);
	}

	private async doMove(task: IndexedTask, date: string | null): Promise<void> {
		const input = this.input;
		if (!input) return;
		const label = date === null ? t('calendar.noDate') : dayLabel(date, input.today);
		if (await input.move(task, date, label)) this.announce(t('board.moved', { task: taskWords(task), place: label }));
	}

	private draw(input: CalendarInput): void {
		// Keep keyboard focus and scroll positions across the redraw.
		const focused = this.el.ownerDocument.activeElement;
		const inView = focused?.instanceOf(HTMLElement) && this.el.contains(focused);
		const focusCard = inView ? focused.closest<HTMLElement>('[data-key]')?.dataset.key : undefined;
		const focusKey = inView ? focused.closest<HTMLElement>('[data-focus-key]')?.dataset.focusKey : undefined;
		const scrolls = new Map<string, [number, number]>();
		if (!this.resetScroll) {
			this.el.querySelectorAll<HTMLElement>('[data-scroll]').forEach((s) => {
				if (s.dataset.scroll) scrolls.set(s.dataset.scroll, [s.scrollLeft, s.scrollTop]);
			});
		}
		this.resetScroll = false;

		this.el.empty();
		this.el.toggleClass('is-agenda', input.layout === 'agenda');
		let shown: ViewRow[] = input.rows;
		if (input.total === 0) {
			this.el.createDiv({ cls: 'tasklines-empty', text: t('empty.noTasks') });
		} else if (input.layout === 'month') {
			this.drawMonth(input);
		} else {
			shown = this.drawAgenda(input);
		}
		this.drawStats(input, shown);

		this.el.querySelectorAll<HTMLElement>('[data-scroll]').forEach((s) => {
			const pos = s.dataset.scroll ? scrolls.get(s.dataset.scroll) : undefined;
			if (pos) {
				s.scrollLeft = pos[0];
				s.scrollTop = pos[1];
			}
		});
		if (this.restoreMoveFocus()) return;
		if (focusKey) this.focusIn(focusCard, focusKey);
	}

	private drawStats(input: CalendarInput, shown: ViewRow[]): void {
		const s = input.stats;
		const hidden = input.total - shown.length;
		this.statsEl.empty();
		this.statsEl.createSpan({ cls: 'tasklines-summary', text: formatSummary(summarize(shown, input.today)) });
		this.statsEl.createSpan({
			text: `${hidden > 0 ? ` · ${t('stats.filteredOut', { n: hidden })}` : ''} · ${t('stats.notes', { notes: input.notes.total, without: input.notes.total - input.notes.withTasks })} · ${s.ms.toFixed(0)}\u00a0ms`,
		});
	}

	private drawMonth(input: CalendarInput): void {
		const month = this.month ?? monthOf(input.today);
		const nav = this.el.createDiv({ cls: 'tasklines-cal-nav' });
		const titleId = `tasklines-cal-title-${++idCount}`;
		const navBtn = (text: string, label: string, key: string, to: string) => {
			const b = nav.createEl('button', { cls: 'tasklines-btn', text, attr: { 'aria-label': label, 'data-focus-key': key } });
			b.addEventListener('click', () => {
				if (this.month === to) return;
				this.month = to;
				this.chosenDay = null;
				this.expanded.clear();
				this.resetScroll = true;
				this.redraw();
				this.announce(dates.monthTitle.format(utc(to)));
			});
		};
		navBtn('‹', t('calendar.prevMonth'), 'nav-prev', shiftMonth(month, -1));
		navBtn(t('dateChoice.today'), t('calendar.thisMonth'), 'nav-today', monthOf(input.today));
		navBtn('›', t('calendar.nextMonth'), 'nav-next', shiftMonth(month, 1));
		nav.createEl('h3', { cls: 'tasklines-cal-title', text: dates.monthTitle.format(utc(month)), attr: { id: titleId } });

		const { days, undated } = byDay(input.rows, input.field);
		const compact = !!input.phone;
		this.el.toggleClass('is-compact', compact);
		const chosen = compact ? shownDay(this.chosenDay, month, input.today) : null;
		const body = this.el.createDiv({ cls: 'tasklines-cal-body', attr: { 'data-scroll': 'body' } });
		const scroll = body.createDiv({ cls: 'tasklines-cal-scroll', attr: { 'data-scroll': 'grid' } });
		const grid = scroll.createDiv({ cls: 'tasklines-cal-grid', attr: { role: 'group', 'aria-labelledby': titleId } });
		const weeks = monthGrid(month, input.weekStart);
		const head = grid.createDiv({ cls: 'tasklines-cal-weekdays', attr: { 'aria-hidden': 'true' } });
		for (const day of weeks[0] ?? []) head.createDiv({ text: dates.weekdayShort.format(utc(day)) });
		for (const week of weeks) {
			const row = grid.createDiv({ cls: 'tasklines-cal-week' });
			for (const day of week) {
				const inMonth = day.startsWith(month.slice(0, 7));
				if (compact) this.drawCompactDay(row, day, days.get(day) ?? [], input, inMonth, day === chosen);
				else this.drawDay(row, day, days.get(day) ?? [], input, inMonth);
			}
		}
		if (chosen) this.drawDayList(body, chosen, days.get(chosen) ?? [], input);
		this.drawTray(body, undated, input);
	}

	private drawDay(parent: HTMLElement, day: string, rows: ViewRow[], input: CalendarInput, inMonth: boolean): void {
		const n = rows.length;
		const cell = parent.createDiv({ cls: 'tasklines-cal-day' });
		cell.dataset.day = day;
		cell.toggleClass('is-today', day === input.today);
		cell.toggleClass('is-other-month', !inMonth);
		cell.toggleClass('is-past', day < input.today);
		const titleId = `tasklines-cal-day-${++idCount}`;
		// Focusable (not in the tab order) so focus can land here when a moved task leaves the day.
		const head = cell.createDiv({ cls: 'tasklines-cal-daynum', attr: { id: titleId, tabindex: '-1', 'data-focus-key': `day:${day}` } });
		head.createSpan({ text: String(Number(day.slice(8))) });
		head.createSpan({ cls: 'tasklines-sr-only', text: ` ${tn(day === input.today ? 'calendar.daySrToday' : 'calendar.daySr', n, { day: dates.longDay.format(utc(day)) })}` });
		const list = cell.createDiv({ cls: 'tasklines-cal-list', attr: { role: 'list', 'aria-labelledby': titleId } });
		if (input.showAll) {
			this.drawPaged(list, cell, rows, input, `day:${day}`, false, day);
		} else {
			const all = this.expanded.has(day);
			for (const row of all ? rows : rows.slice(0, CELL_TASKS)) this.drawChip(list, row, input, false, day);
			if (n > CELL_TASKS) {
				const more = cell.createEl('button', { cls: 'tasklines-cal-more', text: all ? t('calendar.showFewer') : t('calendar.plusMore', { n: n - CELL_TASKS }), attr: { 'data-focus-key': `more:${day}` } });
				more.addEventListener('click', () => {
					if (all) this.expanded.delete(day);
					else this.expanded.add(day);
					this.redraw();
				});
			}
		}
		this.dropTarget(cell, day, input);
	}

	/**
	 * A day on a phone's month: its number and up to three dots (red when a task is overdue). Tapping
	 * it lists its tasks below the grid; a day of the next or previous month goes to that month.
	 */
	private drawCompactDay(parent: HTMLElement, day: string, rows: ViewRow[], input: CalendarInput, inMonth: boolean, chosen: boolean): void {
		const n = rows.length;
		const cell = parent.createEl('button', { cls: 'tasklines-cal-day is-compact-day', attr: { 'aria-pressed': String(chosen), 'data-focus-key': `pick:${day}` } });
		cell.toggleClass('is-today', day === input.today);
		cell.toggleClass('is-other-month', !inMonth);
		cell.toggleClass('is-past', day < input.today);
		cell.toggleClass('is-chosen', chosen);
		cell.setAttr('aria-label', tn(day === input.today ? 'calendar.daySrToday' : 'calendar.daySr', n, { day: dates.longDay.format(utc(day)) }));
		cell.createDiv({ cls: 'tasklines-cal-daynum', attr: { 'aria-hidden': 'true' } }).createSpan({ text: String(Number(day.slice(8))) });
		if (n) {
			const marks = dayMarks(rows, input.field, input.today);
			const dots = cell.createDiv({ cls: `tasklines-cal-dots${marks.overdue ? ' is-overdue' : ''}`, attr: { 'aria-hidden': 'true' } });
			for (let i = 0; i < marks.dots; i++) dots.createSpan({ cls: 'tasklines-cal-dot' });
			if (marks.more) dots.createSpan({ cls: 'tasklines-cal-dot-more', text: '+' });
		}
		cell.addEventListener('click', () => {
			this.chosenDay = day;
			if (!inMonth) {
				this.month = monthOf(day);
				this.expanded.clear();
			}
			this.redraw();
		});
	}

	/** A phone's chosen day, listed below the month with its tasks whole. */
	private drawDayList(parent: HTMLElement, day: string, rows: ViewRow[], input: CalendarInput): void {
		const sec = parent.createDiv({ cls: 'tasklines-agenda-section tasklines-cal-daylist' });
		sec.dataset.day = day;
		const titleId = `tasklines-cal-daylist-${++idCount}`;
		const label = dayLabel(day, input.today);
		const head = sec.createDiv({ cls: 'tasklines-agenda-head', attr: { role: 'heading', 'aria-level': '3', id: titleId, tabindex: '-1', 'data-focus-key': `day:${day}` } });
		head.createSpan({ cls: 'tasklines-column-title', text: label });
		const count = head.createSpan({ cls: 'tasklines-column-count', text: String(rows.length) });
		count.createSpan({ cls: 'tasklines-sr-only', text: ` ${tn('word.task', rows.length)}` });
		if (input.selection?.active) drawGroupSelect(head, rows.map((r) => r.task), input.selection, label);
		const list = sec.createDiv({ cls: 'tasklines-card-list', attr: { role: 'list', 'aria-labelledby': titleId } });
		this.drawPaged(list, sec, rows, input, `day:${day}`, false, day);
		if (!rows.length) sec.createDiv({ cls: 'tasklines-column-empty', text: isMovable(input.field) ? t('calendar.nothingScheduled') : t('calendar.nothingDone') });
	}

	/** Draw up to the list's limit, then a "Show more" button. */
	private drawPaged(list: HTMLElement, after: HTMLElement, rows: ViewRow[], input: CalendarInput, listKey: string, showDate: boolean, dayEl: string): void {
		const limitKey = `${input.field}:${listKey}`;
		const limit = this.limits.get(limitKey) ?? CARD_PAGE;
		for (const row of rows.slice(0, limit)) this.drawChip(list, row, input, showDate, dayEl);
		if (rows.length > limit) {
			const more = after.createEl('button', { cls: 'tasklines-btn tasklines-more', text: t('common.showMore', { n: Math.min(CARD_PAGE, rows.length - limit) }), attr: { 'data-focus-key': `more:${listKey}` } });
			more.addEventListener('click', () => {
				this.limits.set(limitKey, limit + CARD_PAGE);
				this.redraw();
				// The last page takes the button away: go on from the first task it added.
				const next = rows[limit];
				if (next && !findFocus(this.el, `more:${listKey}`)) this.focusIn(cardKey(next.task), 'check');
			});
		}
	}

	/** Tasks without the chosen date (or with one that is not a real day): dropping here removes the date. */
	private drawTray(parent: HTMLElement, rows: ViewRow[], input: CalendarInput): void {
		const tray = parent.createDiv({ cls: 'tasklines-cal-tray' });
		tray.dataset.day = 'none';
		const titleId = `tasklines-cal-tray-${++idCount}`;
		const head = tray.createDiv({ cls: 'tasklines-column-head', attr: { role: 'heading', 'aria-level': '3', id: titleId, tabindex: '-1', 'data-focus-key': 'day:none' } });
		head.createSpan({ cls: 'tasklines-column-title', text: t('calendar.noDate') });
		const count = head.createSpan({ cls: 'tasklines-column-count', text: String(rows.length) });
		count.createSpan({ cls: 'tasklines-sr-only', text: ` ${tn('word.task', rows.length)}` });
		if (input.selection?.active) drawGroupSelect(head, rows.map((r) => r.task), input.selection, t('calendar.noDate'));
		const scroll = tray.createDiv({ cls: 'tasklines-column-cards', attr: { 'data-scroll': 'tray' } });
		const list = scroll.createDiv({ cls: 'tasklines-card-list', attr: { role: 'list', 'aria-labelledby': titleId } });
		this.drawPaged(list, scroll, rows, input, 'none', false, 'none');
		// Dragging is off in select mode, so the hint would promise something that can't happen.
		if (!rows.length) scroll.createDiv({ cls: 'tasklines-column-empty', text: input.selection?.active || !isMovable(input.field) ? t('board.noTasks') : t('calendar.dropToRemove') });
		this.dropTarget(tray, null, input);
	}

	/** Draws the agenda; returns the rows it shows (finished tasks dated before today are left out). */
	private drawAgenda(input: CalendarInput): ViewRow[] {
		const scroll = this.el.createDiv({ cls: 'tasklines-cal-scroll tasklines-agenda', attr: { 'data-scroll': 'agenda' } });
		const shown: ViewRow[] = [];
		const movable = isMovable(input.field);
		for (const section of agenda(input.rows, input.field, input.today, input.touch ? 1 : AGENDA_EMPTY_DAYS)) {
			shown.push(...section.rows);
			const sec = scroll.createDiv({ cls: 'tasklines-agenda-section' });
			sec.dataset.day = section.key;
			sec.toggleClass('is-locked', movable && section.date === null && section.key !== 'none');
			const titleId = `tasklines-agenda-${++idCount}`;
			const label = section.key === 'overdue' ? t('dueBucket.overdue') : section.key === 'later' ? t('dueBucket.later') : section.key === 'earlier' ? t('calendar.earlier') : section.key === 'none' ? t('calendar.noDate') : dayLabel(section.key, input.today);
			const head = sec.createDiv({ cls: 'tasklines-agenda-head', attr: { role: 'heading', 'aria-level': '3', id: titleId, tabindex: '-1', 'data-focus-key': `day:${section.key}` } });
			head.createSpan({ cls: 'tasklines-column-title', text: label });
			const count = head.createSpan({ cls: 'tasklines-column-count', text: String(section.rows.length) });
			count.createSpan({ cls: 'tasklines-sr-only', text: ` ${tn('word.task', section.rows.length)}` });
			if (input.selection?.active) drawGroupSelect(head, section.rows.map((r) => r.task), input.selection, label);
			const list = sec.createDiv({ cls: 'tasklines-card-list', attr: { role: 'list', 'aria-labelledby': titleId } });
			if (section.date === null) this.drawPaged(list, sec, section.rows, input, section.key, section.key !== 'none', section.key);
			else for (const row of section.rows) this.drawChip(list, row, input, false, section.key);
			if (!section.rows.length) {
				const empty = section.key !== 'none' ? (movable ? t('calendar.nothingScheduled') : t('calendar.nothingDone')) : movable && !input.selection?.active ? t('calendar.dropToRemove') : t('board.noTasks');
				sec.createDiv({ cls: 'tasklines-column-empty', text: empty });
			}
			if (section.date !== null) this.dropTarget(sec, section.date, input);
			else if (section.key === 'none') this.dropTarget(sec, null, input);
		}
		return shown;
	}

	private dropTarget(el: HTMLElement, date: string | null, input: CalendarInput): void {
		const field = input.field;
		if (!isMovable(field)) return;
		const accepts = (ev: DragEvent) => {
			const t = this.dragged;
			if (!t || !ev.dataTransfer?.types.includes(DRAG_TYPE)) return false;
			if ((t[field] ?? null) === date) return false;
			return date !== null || canClear(t, field);
		};
		el.addEventListener('dragover', (ev) => {
			if (!accepts(ev)) return;
			ev.preventDefault();
			if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
			el.addClass('is-drop-target');
		});
		el.addEventListener('dragleave', (ev) => {
			const to = ev.relatedTarget as Node | null;
			if (!to || !el.contains(to)) el.removeClass('is-drop-target');
		});
		el.addEventListener('drop', (ev) => {
			el.removeClass('is-drop-target');
			if (!accepts(ev) || !this.dragged) return;
			ev.preventDefault();
			ev.stopPropagation();
			void this.doMove(this.dragged, date);
		});
	}

	/**
	 * One task: checkbox, text (opens the note), menu. `showDate` adds the date (the agenda's range
	 * sections); a date that is not a real day is always shown, so it can be found and fixed.
	 */
	private drawChip(parent: HTMLElement, row: ViewRow, input: CalendarInput, showDate: boolean, dayEl: string): void {
		const { task } = row;
		const kind = statusKind(task.status);
		const open = isOpen(task);
		const date = task[input.field];
		const valid = !!date && isRealDate(date);
		const overdue = open && valid && date < input.today;
		const chip = parent.createDiv({ cls: `tasklines-card tasklines-cal-chip tasklines-status-${kind}`, attr: { role: 'listitem', title: `${taskWords(task)} — ${row.noteName}` } });
		chip.dataset.key = cardKey(task);
		chip.dataset.day = dayEl;
		chip.toggleClass('is-overdue', overdue);
		const top = chip.createDiv({ cls: 'tasklines-card-top' });
		if (input.selection?.active) drawSelectBox(top, chip, task, input.selection, input.hideTags);
		else {
			const box = top.createEl('input', {
				type: 'checkbox',
				cls: 'task-list-item-checkbox tasklines-checkbox',
				attr: { 'aria-label': open ? t('task.complete', { task: taskWords(task) }) : t('task.reopen', { task: taskWords(task) }), 'data-task': task.status, 'data-focus-key': 'check' },
			});
			if (task.recurrence && open && !input.tasksPluginAvailable) {
				box.addClass('tasklines-needs-tasks');
				box.setAttr('title', t('task.needsTasksPlugin'));
			}
			box.checked = kind !== 'todo';
			box.indeterminate = kind === 'in-progress';
			box.addEventListener('click', (ev) => {
				ev.preventDefault();
				if (box.getAttr('aria-disabled') === 'true') return;
				box.setAttr('aria-disabled', 'true');
				void input.toggleTask(task).finally(() => box.removeAttribute('aria-disabled'));
			});
			drawTaskText(top, task, input, 'tasklines-card-text', `${taskWords(task)} — ${row.noteName}`);
			const menuBtn = top.createEl('button', { cls: 'clickable-icon tasklines-card-menu', text: '⋯', attr: { 'aria-label': t('task.actions', { task: taskWords(task) }), 'aria-haspopup': 'menu', 'data-focus-key': 'menu' } });
			menuBtn.addEventListener('click', (ev) => {
				ev.preventDefault();
				ev.stopPropagation();
				const index = Array.from(parent.children).indexOf(chip);
				const move = (d: string | null) => {
					this.refocus = { key: cardKey(task), from: date ?? '', dayEl, index, until: Date.now() + 5000 };
					// Make sure the task will be drawn where it lands.
					if (d) this.expanded.add(d);
					void this.doMove(task, d);
				};
				const field = input.field;
				const choices: MenuChoice[] = [];
				if (isMovable(field)) {
					choices.push(...quickDates(task, field, input.today).map((c) => ({ label: c.label, run: () => move(c.date) })));
					choices.push({
						label: t('dateChoice.pick'),
						run: () => {
							void input.pickDate(valid ? date : undefined).then((picked) => {
								if (picked !== undefined && picked !== date) move(picked);
							});
						},
					});
				}
				choices.push(openNoteChoice(task, input));
				choices.push({ label: t('task.editTextMenu'), run: () => input.editText(task) });
				input.showMenu(menuBtn, ev, choices);
			});
		}
		const waitingWords = input.waiting?.(task) ?? null;
		const showMeta = (showDate && !!date) || !!(date && !valid) || !!task.recurrence || overdue || !!waitingWords;
		if (showMeta) {
			const meta = chip.createDiv({ cls: 'tasklines-card-meta' });
			if (date && !valid) meta.createSpan({ cls: 'tasklines-card-due is-overdue', text: t('calendar.notADate', { date }) });
			else if (date && showDate) {
				const d = meta.createSpan({ cls: `tasklines-card-due${overdue ? ' is-overdue' : ''}`, text: dates.shortDate.format(utc(date)) });
				if (overdue) d.createSpan({ cls: 'tasklines-sr-only', text: ` (${t('dueBucket.overdue')})` });
			} else if (overdue) meta.createSpan({ cls: 'tasklines-sr-only', text: `(${t('dueBucket.overdue')})` });
			if (task.recurrence) meta.createSpan({ text: '🔁', attr: { role: 'img', 'aria-label': t('task.repeats', { rule: task.recurrence }) } });
			drawWaiting(meta, waitingWords);
		}

		const tint = input.tint?.(row);
		drawTint(chip, top, tint, !!tint && tintAlreadySaid(tint, { view: 'calendar', field: input.field }));

		// Phones reschedule with the menu; select mode doesn't drag; done dates follow the checkbox.
		if (input.touch || input.selection?.active || !isMovable(input.field)) return;
		chip.draggable = true;
		chip.addEventListener('dragstart', (ev) => {
			if (!ev.dataTransfer) return;
			this.dragged = task;
			ev.dataTransfer.setData(DRAG_TYPE, cardKey(task));
			ev.dataTransfer.effectAllowed = 'move';
			chip.addClass('is-dragging');
		});
		chip.addEventListener('dragend', () => {
			this.dragged = null;
			chip.removeClass('is-dragging');
			this.el.querySelectorAll('.is-drop-target').forEach((e) => e.removeClass('is-drop-target'));
			if (this.deferred && this.input) this.render(this.input);
		});
	}

	/** Focus a control: inside a task when `key` is given, otherwise anywhere in the view (nav, "more", day headings). */
	private focusIn(key: string | undefined, focusKey: string): boolean {
		let scope: ParentNode = this.el;
		if (key) {
			const card = Array.from(this.el.querySelectorAll<HTMLElement>('.tasklines-cal-chip')).find((c) => c.dataset.key === key);
			if (!card) return false;
			scope = card;
		}
		const target = findFocus(scope, focusKey);
		if (!target) return false;
		target.closest<HTMLElement>('.tasklines-cal-day, .tasklines-agenda-section, .tasklines-cal-tray')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
		target.focus({ preventScroll: true });
		return true;
	}

	/**
	 * After a menu move, follow the task to its new day. Until the write lands the task is still in
	 * its old place; once it has moved (or is no longer drawn) this stops, falling back to the next
	 * task where it was, or that day's heading.
	 */
	private restoreMoveFocus(): boolean {
		const r = this.refocus;
		if (!r) return false;
		if (Date.now() > r.until) {
			this.refocus = null;
			return false;
		}
		const chip = Array.from(this.el.querySelectorAll<HTMLElement>('.tasklines-cal-chip')).find((c) => c.dataset.key === r.key);
		if (chip && chip.dataset.day === r.dayEl) return this.focusIn(r.key, 'menu'); // not written yet
		this.refocus = null;
		if (chip) return this.focusIn(r.key, 'menu');
		const place = Array.from(this.el.querySelectorAll<HTMLElement>('[data-day]')).find((d) => !d.hasClass('tasklines-cal-chip') && d.dataset.day === r.dayEl);
		const chips = place ? Array.from(place.querySelectorAll<HTMLElement>('.tasklines-cal-chip')) : [];
		const next = chips[Math.min(r.index, chips.length - 1)];
		if (next?.dataset.key && this.focusIn(next.dataset.key, 'menu')) return true;
		return this.focusIn(undefined, `day:${r.dayEl}`);
	}
}
