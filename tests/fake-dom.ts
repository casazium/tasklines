// Just enough of a page, with Obsidian's element helpers, to draw a view in Node, click it and see
// where keyboard focus goes. It has no layout: sizes are fixed, and nothing here checks styles.

interface ElOptions {
	cls?: string;
	text?: string;
	type?: string;
	href?: string;
	value?: string;
	attr?: Record<string, string>;
}
export type FakeEvent = { type: string; target: FakeEl; shiftKey: boolean; metaKey: boolean; ctrlKey: boolean; button: number; preventDefault: () => void; stopPropagation: () => void };

const dataAttr = (k: string) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
/** The page's focused element, shared by every fake element. */
const page: { activeElement: FakeEl | null } = { activeElement: null };

export class FakeEl {
	readonly tag: string;
	parent: FakeEl | null;
	nodes: Array<FakeEl | string> = [];
	attrs: Record<string, string> = {};
	classes = new Set<string>();
	/** data-* attributes, as the DOM pairs them: data-focus-key is dataset.focusKey. */
	dataset: Record<string, string | undefined> = new Proxy(this.attrs, {
		get: (attrs, k) => attrs[dataAttr(String(k))],
		set: (attrs, k, v: string) => ((attrs[dataAttr(String(k))] = v), true),
	});
	private listeners: Record<string, Array<(ev: FakeEvent) => void>> = {};
	readonly ownerDocument = page;
	readonly doc = page;
	readonly clientHeight = 600;
	readonly clientWidth = 800;
	readonly offsetHeight = 0;
	/** What getBoundingClientRect reports; a test sets it where a height matters. */
	height = 0;
	/** Custom properties, as set by setCssProps. */
	css: Record<string, string> = {};
	scrollTop = 0;
	scrollLeft = 0;
	checked = false;
	value = '';
	indeterminate = false;
	draggable = false;

	constructor(tag = 'div', parent: FakeEl | null = null) {
		this.tag = tag;
		this.parent = parent;
	}
	get children(): FakeEl[] {
		return this.nodes.filter((n): n is FakeEl => typeof n !== 'string');
	}
	/** Every word drawn in here, as one string. */
	get text(): string {
		return this.nodes.map((n) => (typeof n === 'string' ? n : n.text)).join('');
	}

	createEl(tag: string, o: ElOptions = {}): FakeEl {
		const el = new FakeEl(tag, this);
		el.addClasses((o.cls ?? '').split(' ').filter(Boolean));
		Object.assign(el.attrs, o.attr, o.type === undefined ? {} : { type: o.type }, o.href === undefined ? {} : { href: o.href });
		if (o.value !== undefined) el.value = o.value;
		if (o.text) el.nodes.push(o.text);
		this.nodes.push(el);
		return el;
	}
	createDiv(o?: ElOptions): FakeEl {
		return this.createEl('div', o);
	}
	createSpan(o?: ElOptions): FakeEl {
		return this.createEl('span', o);
	}
	appendText(s: string): void {
		this.nodes.push(s);
	}
	setText(s: string): void {
		this.nodes = [s];
	}
	prepend(el: FakeEl): void {
		el.parent = this;
		this.nodes.unshift(el);
	}
	/** As in a browser, removing the focused element leaves nothing focused. */
	empty(): void {
		if (page.activeElement && page.activeElement !== this && this.contains(page.activeElement)) page.activeElement = null;
		this.nodes = [];
	}

	addClass(c: string): void {
		this.classes.add(c);
	}
	addClasses(cs: string[]): void {
		for (const c of cs) this.classes.add(c);
	}
	removeClass(c: string): void {
		this.classes.delete(c);
	}
	toggleClass(c: string, on: boolean): void {
		if (on) this.classes.add(c);
		else this.classes.delete(c);
	}
	hasClass(c: string): boolean {
		return this.classes.has(c);
	}
	setAttr(k: string, v: string): void {
		this.attrs[k] = v;
	}
	getAttr(k: string): string | null {
		return this.attrs[k] ?? null;
	}
	setCssProps(props: Record<string, string>): void {
		Object.assign(this.css, props);
	}
	getBoundingClientRect(): { height: number } {
		return { height: this.height };
	}
	scrollIntoView(): void {}

	instanceOf(): boolean {
		return true;
	}
	contains(el: FakeEl): boolean {
		return el === this || (el.parent !== null && this.contains(el.parent));
	}
	focus(): void {
		page.activeElement = this;
	}
	addEventListener(type: string, fn: (ev: FakeEvent) => void): void {
		(this.listeners[type] ??= []).push(fn);
	}
	/** Focus the element and click it, as a person would. */
	click(o: Partial<FakeEvent> = {}): void {
		this.focus();
		this.emit('click', o);
	}
	/** Send an event to the element and up through its parents. */
	emit(type: string, o: Partial<FakeEvent> = {}): void {
		let stopped = false;
		const ev: FakeEvent = { type, target: this, shiftKey: false, metaKey: false, ctrlKey: false, button: 0, preventDefault: () => {}, stopPropagation: () => (stopped = true), ...o };
		this.bubble(ev, () => stopped);
	}
	private bubble(ev: FakeEvent, stopped: () => boolean): void {
		for (const fn of [...(this.listeners[ev.type] ?? [])]) fn(ev);
		if (!stopped()) this.parent?.bubble(ev, stopped);
	}

	/** A tag, classes and attributes, such as `button.more[data-day="x"]`. */
	private is(simple: string): boolean {
		const tag = /^[a-z]+/.exec(simple)?.[0];
		if (tag && tag !== this.tag) return false;
		for (const [, c] of simple.matchAll(/\.([\w-]+)/g)) if (!this.classes.has(c ?? '')) return false;
		for (const [, k, v] of simple.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) if (!(k! in this.attrs) || (v !== undefined && this.attrs[k!] !== v)) return false;
		return true;
	}
	/** Selectors with `,` and descendants; attribute values can't hold spaces or commas. */
	private matches(selector: string): boolean {
		return selector.split(',').some((one) => {
			const parts = one.trim().split(/\s+/);
			if (!this.is(parts.pop() ?? '')) return false;
			let el = this.parent;
			while (parts.length) {
				while (el && !el.is(parts[parts.length - 1] ?? '')) el = el.parent;
				if (!el) return false;
				parts.pop();
				el = el.parent;
			}
			return true;
		});
	}
	querySelectorAll(selector: string): FakeEl[] {
		return this.children.flatMap((c) => [...(c.matches(selector) ? [c] : []), ...c.querySelectorAll(selector)]);
	}
	querySelector(selector: string): FakeEl | null {
		return this.querySelectorAll(selector)[0] ?? null;
	}
	closest(selector: string): FakeEl | null {
		return this.matches(selector) ? this : (this.parent?.closest(selector) ?? null);
	}
}

export const focused = (): FakeEl | null => page.activeElement;
export const asReal = (el: FakeEl): HTMLElement => el as unknown as HTMLElement;

/** Put the globals the views use in place. Call once, before drawing. */
export function installFakeDom(): void {
	const nothing = () => {};
	Object.assign(globalThis, {
		HTMLElement: FakeEl,
		createEl: (tag: string, o?: ElOptions) => new FakeEl('div').createEl(tag, o),
		ResizeObserver: class {
			observe = nothing;
			disconnect = nothing;
		},
		window: { setTimeout: () => 0, clearTimeout: nothing, requestAnimationFrame: () => 0, cancelAnimationFrame: nothing },
	});
}
