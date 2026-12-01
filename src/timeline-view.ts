// Task timeline (spike): rendering. Read-only: a row per task with its bar or milestone on a time
// axis, grouped like the table. Uses only types from Obsidian; the adapter passes callbacks in.

import type { IndexedTask } from './extract.ts';
import type { RowGroup } from './query.ts';
import { axisTicks, barFor, barLabel, DAY_WIDTH, placeBar, timelineRange, TIMELINE_ZOOM_LABELS, TIMELINE_ZOOMS, type Bar, type TimelineZoom } from './timeline.ts';
import { drawTint, type ViewRow } from './view.ts';
import type { Tint } from './tint.ts';

export interface TimelineInput {
	groups: RowGroup<ViewRow>[];
	today: string;
	zoom: TimelineZoom;
	weekStart: number;
	setZoom: (zoom: TimelineZoom) => void;
	openTask: (path: string, line: number, newTab: boolean) => void;
	editText: (task: IndexedTask) => void;
	tint?: (row: ViewRow) => Tint | null;
	/** Phones and tablets: a narrower name column. */
	touch: boolean;
}

/** Rows drawn at most, for the spike: the table's virtual list would take over here. */
const ROW_LIMIT = 500;
const NAME_WIDTH = 260;
const TOUCH_NAME_WIDTH = 140;

const key = (t: IndexedTask) => `${t.path}\n${t.line}`;

export class TaskTimeline {
	readonly el: HTMLElement;
	private scrolledTo = '';

	constructor(parent: HTMLElement) {
		this.el = parent.createDiv({ cls: 'tasklines-timeline' });
	}

	render(input: TimelineInput): void {
		const prevLeft = this.el.querySelector('.tasklines-tl-scroll')?.scrollLeft ?? 0;
		this.el.empty();
		const bars = new Map<ViewRow, Bar | null>();
		for (const g of input.groups) for (const r of g.rows) bars.set(r, barFor(r.task));
		const placed = [...bars.values()].filter((b): b is Bar => b !== null);
		const undated = [...bars.values()].filter((b) => b === null).length;
		const range = timelineRange(placed, input.today);
		const px = DAY_WIDTH[input.zoom];
		const days = Math.round((Date.parse(range.to) - Date.parse(range.from)) / 864e5) + 1;
		const width = days * px;

		const bar = this.el.createDiv({ cls: 'tasklines-tl-bar' });
		const zooms = bar.createDiv({ cls: 'tasklines-tl-zooms', attr: { role: 'group', 'aria-label': 'Zoom' } });
		for (const z of TIMELINE_ZOOMS) {
			const b = zooms.createEl('button', { cls: 'tasklines-btn', text: TIMELINE_ZOOM_LABELS[z], attr: { 'aria-pressed': String(z === input.zoom) } });
			b.addEventListener('click', () => input.setZoom(z));
		}
		const todayBtn = bar.createEl('button', { cls: 'tasklines-btn', text: 'Today' });
		const notes: string[] = [];
		if (undated) notes.push(`${undated} without dates not shown`);
		if (range.clipped) notes.push('dates far from today are cut at the edge');
		if (notes.length) bar.createSpan({ cls: 'tasklines-tl-note', text: notes.join(' · ') });

		const scroll = this.el.createDiv({ cls: 'tasklines-tl-scroll' });
		scroll.setCssProps({ '--tl-name-width': `${input.touch ? TOUCH_NAME_WIDTH : NAME_WIDTH}px`, '--tl-width': `${width}px`, '--tl-day': `${px}px` });
		const grid = scroll.createDiv({ cls: 'tasklines-tl-grid', attr: { role: 'table', 'aria-label': 'Task timeline' } });

		// Axis.
		const head = grid.createDiv({ cls: 'tasklines-tl-row tasklines-tl-head', attr: { role: 'row' } });
		head.createDiv({ cls: 'tasklines-tl-name', text: 'Task', attr: { role: 'columnheader' } });
		const axis = head.createDiv({ cls: 'tasklines-tl-track', attr: { role: 'columnheader', 'aria-label': `${range.from} to ${range.to}` } });
		for (const tick of axisTicks(range, input.zoom, input.weekStart)) {
			const el = axis.createDiv({ cls: `tasklines-tl-tick${tick.major ? ' is-major' : ''}`, text: tick.label, attr: { 'aria-hidden': 'true' } });
			el.setCssProps({ left: `${tick.offset * px}px` });
		}

		// Rows, group by group.
		let drawn = 0;
		const todayLeft = placeBar({ from: input.today, to: input.today }, range)?.left;
		for (const g of input.groups) {
			if (drawn >= ROW_LIMIT) break;
			if (g.label || input.groups.length > 1) {
				const gh = grid.createDiv({ cls: 'tasklines-tl-row tasklines-tl-group', attr: { role: 'row' } });
				gh.createDiv({ cls: 'tasklines-tl-name', text: `${g.label || '(none)'} · ${g.rows.length}`, attr: { role: 'rowheader' } });
				gh.createDiv({ cls: 'tasklines-tl-track', attr: { role: 'cell' } });
			}
			for (const r of g.rows) {
				if (drawn++ >= ROW_LIMIT) break;
				const b = bars.get(r) ?? null;
				const row = grid.createDiv({ cls: 'tasklines-tl-row', attr: { role: 'row' } });
				row.dataset.key = key(r.task);
				const name = row.createDiv({ cls: 'tasklines-tl-name', attr: { role: 'cell' } });
				const link = name.createEl('a', { text: r.task.text || '(empty)', href: '#', cls: 'tasklines-open', attr: { title: r.task.text } });
				link.dataset.focusKey = 'open';
				link.addEventListener('click', (ev) => {
					ev.preventDefault();
					input.openTask(r.task.path, r.task.line, ev.metaKey || ev.ctrlKey);
				});
				const edit = name.createEl('button', { cls: 'clickable-icon tasklines-edit-text', text: '✎', attr: { 'aria-label': `Edit text: ${r.task.text}`, 'aria-keyshortcuts': 'F2' } });
				edit.addEventListener('click', (ev) => {
					ev.preventDefault();
					input.editText(r.task);
				});
				const track = row.createDiv({ cls: 'tasklines-tl-track', attr: { role: 'cell' } });
				if (todayLeft !== undefined) track.createDiv({ cls: 'tasklines-tl-today', attr: { 'aria-hidden': 'true' } }).setCssProps({ left: `${todayLeft * px + px / 2}px` });
				if (!b) {
					track.createSpan({ cls: 'tasklines-tl-nodate', text: 'No dates' });
					continue;
				}
				const place = placeBar(b, range);
				const label = barLabel(r.task.text, b, input.today);
				if (!place) {
					// Outside the drawn window (only when the range was cut): say where it went.
					const before = b.to < range.from;
					name.createSpan({ cls: 'tasklines-tl-offrange', text: before ? `← ${b.to}` : `→ ${b.from}`, attr: { title: label, 'aria-label': `${label} (outside the chart)` } });
					continue;
				}
				const overdue = !b.finished && b.toField === 'due' && b.to < input.today;
				const cls = ['tasklines-tl-item', b.shape === 'milestone' ? 'is-milestone' : 'is-bar', b.finished ? 'is-finished' : '', overdue ? 'is-overdue' : '', b.problems.length ? 'has-problem' : '', place.cutStart ? 'is-cut-start' : '', place.cutEnd ? 'is-cut-end' : ''].filter(Boolean);
				const item = track.createDiv({ cls: cls.join(' '), attr: { role: 'img', 'aria-label': label, title: label } });
				// A milestone is a fixed-size diamond centred on its day; a bar spans its days.
				if (b.shape === 'milestone') item.setCssProps({ left: `${place.left * px + px / 2 - 6}px` });
				else item.setCssProps({ left: `${place.left * px}px`, width: `${place.width * px}px` });
				drawTint(item, name, input.tint?.(r));
			}
		}
		if (drawn > ROW_LIMIT) grid.createDiv({ cls: 'tasklines-tl-note', text: `Showing the first ${ROW_LIMIT} tasks.` });

		const scrollToToday = () => {
			if (todayLeft === undefined) return;
			scroll.scrollLeft = Math.max(0, todayLeft * px - scroll.clientWidth / 3);
		};
		todayBtn.addEventListener('click', scrollToToday);
		// First draw (or a new zoom): start at today. Later redraws keep the scroll position.
		const stateKey = `${input.zoom}|${range.from}`;
		if (this.scrolledTo !== stateKey) {
			this.scrolledTo = stateKey;
			window.requestAnimationFrame(scrollToToday);
		} else scroll.scrollLeft = prevLeft;
	}
}
