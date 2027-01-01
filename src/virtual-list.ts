// Virtual list: only rows inside the scroll viewport (plus overscan) exist in the DOM, so
// 10,000 tasks cost the same to show as 40. Rows are one fixed height unless wrapping is on;
// then each drawn row is measured and RowLayout keeps the positions.

import { findFocus } from './task-text.ts';
import { t } from './i18n.ts';
import { RowLayout } from './row-layout.ts';

export const ROW_HEIGHT = 30;
/** Taller rows on phones and tablets so checkboxes and cells are easy to tap. */
export const TOUCH_ROW_HEIGHT = 40;
const OVERSCAN = 10;
/** No scrolling for this long means the list has stopped; the last pixels of a fling come slowly. */
const STILL_MS = 200;
let tableCount = 0;

export class VirtualList {
	readonly scroller: HTMLElement;
	readonly header: HTMLElement;
	private spacer: HTMLElement;
	private windowEl: HTMLElement;
	private layout: RowLayout;
	private wrap = false;
	private width = 0;
	private renderItem: (index: number, el: HTMLElement) => void = () => {};
	private frame = 0;
	private drawn: [number, number] = [-1, -1];
	private resize: ResizeObserver;
	/**
	 * iOS overwrites a scroll position set while a finger or a fling is moving the list. There, a
	 * correction for rows that turned out taller above the view waits here until the list is still:
	 * meanwhile everything is drawn this much higher than its place, which looks the same.
	 */
	private held = 0;
	private moving = false;
	private touching = false;
	private stillTimer: number | undefined;

	constructor(parent: HTMLElement, rowHeight = ROW_HEIGHT, holdWhileMoving = false) {
		this.layout = new RowLayout(rowHeight);
		// A table to assistive tech. Only the rows near the viewport exist, so the full row count
		// and each row's position are given explicitly (header is row 1).
		// Named by a hidden element, not aria-label: Obsidian shows an aria-label as a tooltip,
		// which would pop up over every row.
		const labelId = `tasklines-table-${++tableCount}`;
		parent.createSpan({ cls: 'tasklines-sr-only', text: t('list.label'), attr: { id: labelId } });
		this.scroller = parent.createDiv({ cls: 'tasklines-scroller', attr: { role: 'table', 'aria-labelledby': labelId } });
		this.header = this.scroller.createDiv({ cls: 'tasklines-header' });
		this.spacer = this.scroller.createDiv({ cls: 'tasklines-spacer' });
		this.windowEl = this.spacer.createDiv({ cls: 'tasklines-window' });
		this.scroller.setCssProps({ '--tasklines-row-height': `${rowHeight}px` });
		this.scroller.addEventListener('scroll', () => this.schedule(), { passive: true });
		if (holdWhileMoving) this.watchMoving();
		// Redraw when the pane is resized (more rows may fit); wrapped rows rewrap at a new width.
		this.resize = new ResizeObserver(() => {
			const width = this.scroller.clientWidth;
			if (this.wrap && width !== this.width) {
				this.width = width;
				this.forget();
			}
			this.schedule();
		});
		this.resize.observe(this.scroller);
	}

	/** Let rows grow to fit wrapped text. Off, every row is one fixed height. */
	setWrap(on: boolean): void {
		if (on === this.wrap) return;
		this.wrap = on;
		this.scroller.toggleClass('is-wrapping', on);
		this.width = this.scroller.clientWidth;
		this.forget();
	}

	/** Drop every measured height, and the correction held for them. */
	private forget(): void {
		this.layout.clear();
		this.held = 0;
		this.drawn = [-1, -1];
	}

	private watchMoving(): void {
		const moved = () => {
			this.moving = true;
			window.clearTimeout(this.stillTimer);
			if (!this.touching) this.stillTimer = window.setTimeout(() => this.settle(), STILL_MS);
		};
		this.scroller.addEventListener('scroll', moved, { passive: true });
		this.scroller.addEventListener(
			'touchstart',
			(ev) => {
				this.touching = true;
				moved();
				const lifted = () => {
					this.touching = false;
					moved();
				};
				// On the touched element itself: a redraw can remove it, and then its events no longer reach the list.
				for (const end of ['touchend', 'touchcancel']) ev.target?.addEventListener(end, lifted, { once: true });
			},
			{ passive: true },
		);
	}

	/** The list is still: put rows in their own places and scroll by the held correction, so nothing moves on screen. */
	private settle(): void {
		this.moving = false;
		const by = this.held;
		if (!by) return;
		this.held = 0;
		this.place(Math.max(0, this.drawn[0]));
		this.scroller.scrollTop += by;
	}

	/** Set the list's height, and where the drawn rows start. */
	private place(start: number): void {
		this.spacer.setCssProps({ '--tasklines-total-height': `${this.layout.total - this.held}px` });
		this.windowEl.setCssProps({ '--tasklines-offset': `${this.layout.offsetOf(start) - this.held}px` });
	}

	/**
	 * Replace the items. Keeps the scroll position so refreshes do not jump. `keyOf` names each
	 * item so a wrapped row's measured height survives a refresh that moves it.
	 */
	setItems(count: number, renderItem: (index: number, el: HTMLElement) => void, keyOf: (index: number) => string = String): void {
		this.renderItem = renderItem;
		this.scroller.setAttr('aria-rowcount', String(count + 1));
		this.layout.setKeys(Array.from({ length: count }, (_, i) => keyOf(i)));
		this.spacer.setCssProps({ '--tasklines-total-height': `${this.layout.total - this.held}px` });
		this.drawn = [-1, -1];
		this.draw();
	}

	private schedule(): void {
		if (this.frame) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = 0;
			this.draw();
		});
	}

	private draw(): void {
		const viewport = this.scroller.clientHeight || 600;
		const top = Math.max(0, this.scroller.scrollTop - this.header.offsetHeight + this.held);
		const [start, end] = this.layout.range(top, viewport, OVERSCAN);
		if (start === this.drawn[0] && end === this.drawn[1]) return;
		this.drawn = [start, end];
		this.place(start);
		// Redrawing replaces the rows; keep keyboard focus on the same control of the same item.
		const focused = this.windowEl.ownerDocument.activeElement;
		const inList = focused?.instanceOf(HTMLElement) && this.windowEl.contains(focused);
		const itemKey = inList ? focused.closest<HTMLElement>('.tasklines-item')?.dataset.key : undefined;
		// A control inside a cell (an open editor) counts as its cell.
		const focusKey = inList ? focused.closest<HTMLElement>('[data-focus-key]')?.dataset.focusKey : undefined;
		this.windowEl.empty();
		const drawnEls: HTMLElement[] = [];
		for (let i = start; i < end; i++) {
			const el = this.windowEl.createDiv({ cls: 'tasklines-item', attr: { 'aria-rowindex': String(i + 2) } });
			this.renderItem(i, el);
			drawnEls.push(el);
		}
		if (this.wrap) this.measure(start, drawnEls, top);
		if (itemKey && focusKey) {
			const item = Array.from(this.windowEl.children).find((c) => c.instanceOf(HTMLElement) && c.dataset.key === itemKey);
			findFocus(item, focusKey)?.focus({ preventScroll: true });
		}
	}

	/** Take the drawn rows' real heights; if any changed, move the rest and draw again. */
	private measure(start: number, els: HTMLElement[], top: number): void {
		const anchor = this.layout.range(top, 0, 0)[0];
		const { changed, shiftAbove } = this.layout.measure(
			els.map((el, k) => [start + k, el.getBoundingClientRect().height]),
			anchor,
		);
		if (!changed) return;
		// Rows above the first one in view grew or shrank: scroll by as much, so it stays put.
		if (this.moving) this.held += shiftAbove;
		this.place(start);
		if (shiftAbove && !this.moving) this.scroller.scrollTop += shiftAbove;
		// More or fewer rows may now fit in the viewport.
		this.drawn = [-1, -1];
		this.schedule();
	}

	destroy(): void {
		if (this.frame) window.cancelAnimationFrame(this.frame);
		window.clearTimeout(this.stillTimer);
		this.resize.disconnect();
		this.scroller.remove();
	}
}
