import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawOpenButton, drawPlainText, drawTaskText, findFocus, openNoteChoice, refreshLinks, taskWords, type TextInput } from '../src/task-text.ts';
import { drawSelectBox, type SelectionHooks } from '../src/selection-bar.ts';

// Just enough of an element, with Obsidian's createEl helpers, to see what is drawn and click it.
type Ev = { type: string; target: FakeEl; button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; prevented: boolean; preventDefault: () => void };
const dataAttr = (k: string) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
class FakeEl {
	tag: string;
	parent: FakeEl | null;
	children: Array<FakeEl | string> = [];
	attrs: Record<string, string> = {};
	classes = new Set<string>();
	/** data-* attributes, as the DOM pairs them: data-focus-key is dataset.focusKey. */
	dataset: Record<string, string | undefined> = new Proxy(this.attrs, {
		get: (attrs, k) => attrs[dataAttr(String(k))],
		set: (attrs, k, v: string) => ((attrs[dataAttr(String(k))] = v), true),
	});
	listeners: Record<string, Array<(ev: Ev) => void>> = {};
	scrollLeft = 0;
	checked = false;
	constructor(tag: string, parent: FakeEl | null = null) {
		this.tag = tag;
		this.parent = parent;
	}
	createEl(tag: string, o: { cls?: string; text?: string; href?: string; type?: string; attr?: Record<string, string> } = {}): FakeEl {
		const el = new FakeEl(tag, this);
		for (const c of (o.cls ?? '').split(' ').filter(Boolean)) el.classes.add(c);
		Object.assign(el.attrs, o.attr, o.href === undefined ? {} : { href: o.href });
		if (o.text) el.children.push(o.text);
		this.children.push(el);
		return el;
	}
	createSpan(o: Parameters<FakeEl['createEl']>[1]): FakeEl {
		return this.createEl('span', o);
	}
	appendText(s: string): void {
		this.children.push(s);
	}
	setText(s: string): void {
		this.children = [s];
	}
	addClass(c: string): void {
		this.classes.add(c);
	}
	toggleClass(c: string, on: boolean): void {
		if (on) this.classes.add(c);
		else this.classes.delete(c);
	}
	addEventListener(type: string, fn: (ev: Ev) => void): void {
		(this.listeners[type] ??= []).push(fn);
	}
	closest(tag: string): FakeEl | null {
		return this.tag === tag ? this : (this.parent?.closest(tag) ?? null);
	}
	/** Send an event here and up through the parents. */
	send(type: string, o: Partial<Ev> = {}): Ev {
		const ev: Ev = { type, target: this, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, prevented: false, preventDefault: () => (ev.prevented = true), ...o };
		this.bubble(ev);
		return ev;
	}
	private bubble(ev: Ev): void {
		for (const fn of this.listeners[ev.type] ?? []) fn(ev);
		this.parent?.bubble(ev);
	}
	all(tag: string): FakeEl[] {
		return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...(c.tag === tag ? [c] : []), ...c.all(tag)]));
	}
	/** The two selectors the code under test uses. */
	querySelectorAll(selector: string): FakeEl[] {
		const hit = (e: FakeEl) => (selector === '[data-focus-key]' ? 'data-focus-key' in e.attrs : selector === '.tasklines-link.internal-link' && e.classes.has('internal-link'));
		return this.children.flatMap((c) => (typeof c === 'string' ? [] : [...(hit(c) ? [c] : []), ...c.querySelectorAll(selector)]));
	}
	get html(): string {
		return this.children.map((c) => (typeof c === 'string' ? c : `<${c.tag}>${c.html}</${c.tag}>`)).join('');
	}
}
const real = (el: FakeEl) => el as unknown as HTMLElement;
const TASK = { path: 'Work/Plan.md', line: 4, raw: '', text: '' };

function draw(text: string, hideTags = false) {
	const log: string[] = [];
	const input: TextInput = {
		hideTags,
		openTask: (path, line, tab) => log.push(`task ${path}:${line}${tab ? ' tab' : ''}`),
		links: {
			open: (path, source, tab) => log.push(`link ${path} from ${source}${tab ? ' tab' : ''}`),
			hover: (_ev, _el, path, source) => log.push(`hover ${path} from ${source}`),
			exists: (path) => path !== 'Missing',
			openIcon: () => log.push('icon'),
		},
	};
	const root = new FakeEl('div');
	const el = drawTaskText(real(root), { ...TASK, text }, input, 'extra') as unknown as FakeEl;
	return { log, input, root, el };
}

test('task text: pieces become elements', () => {
	const { el } = draw('#task **Call** [[Jim Smith|Jim]] on ==the== [*big* doc](https://e.com) `x` ~~y~~ #work');
	assert.equal(el.html, '#task <strong>Call</strong> <a>Jim</a> on <mark>the</mark> <a><em>big</em> doc</a> <code>x</code> <del>y</del> #work');
	assert.deepEqual([...el.classes], ['tasklines-open', 'extra']);
	assert.equal(el.attrs.title, '#task Call Jim on the big doc x y #work');
	assert.equal(draw('**Buy** milk #shop', true).el.html, '<strong>Buy</strong> milk');
	assert.equal(draw('Buy milk #shop', true).el.attrs.title, 'Buy milk #shop', 'the tooltip keeps hidden tags');
	assert.equal(draw('').el.html, taskWords({ text: '' }));
	assert.equal(draw('<img src=x onerror=a> <b>').el.html, '<img src=x onerror=a> <b>', 'HTML is text, not elements');
	assert.equal(draw('<img src=x>').el.all('img').length, 0);
});

test('task text: clicking words opens the note, clicking a link only follows the link', () => {
	const { el, log } = draw('**Call** [[Jim]] at https://e.com');
	const [note, web] = el.all('a') as [FakeEl, FakeEl];
	el.send('click');
	el.all('strong')[0]!.send('click');
	el.send('click', { metaKey: true });
	assert.deepEqual(log.splice(0), ['task Work/Plan.md:4', 'task Work/Plan.md:4', 'task Work/Plan.md:4 tab']);
	assert.equal(note.send('click').prevented, true);
	note.send('click', { ctrlKey: true });
	assert.equal(note.send('auxclick', { button: 1 }).prevented, true);
	assert.deepEqual(log.splice(0), ['link Jim from Work/Plan.md', 'link Jim from Work/Plan.md tab', 'link Jim from Work/Plan.md tab']);
	note.send('auxclick', { button: 2 });
	assert.equal(web.send('click').prevented, false, 'the browser opens it');
	assert.deepEqual(log, []);
	note.send('mouseover');
	assert.deepEqual(log, ['hover Jim from Work/Plan.md']);
});

test('task text: formatting inside a link still counts as the link', () => {
	const { el, log } = draw('[**big** doc](Doc.md)');
	el.all('strong')[0]!.send('click');
	assert.deepEqual(log, ['link Doc.md from Work/Plan.md']);
});

test('task text: link attributes', () => {
	const [note, missing, web] = draw('[[A]] [[Missing]] [x](https://e.com)').el.all('a') as [FakeEl, FakeEl, FakeEl];
	assert.equal(note.attrs.href, '#', 'a note path never goes in href');
	assert.equal(web.attrs.href, 'https://e.com');
	assert.equal(web.attrs.title, 'https://e.com', 'the address shows on hover');
	assert.equal(web.attrs.rel, 'noopener nofollow');
	assert.deepEqual([note, missing, web].map((a) => a.classes.has('is-unresolved')), [false, true, false]);
	assert.deepEqual([note, missing, web].map((a) => a.attrs['data-focus-key']), ['link:0', 'link:1', 'link:2']);
	assert.ok([note, missing, web].every((a) => a.attrs.draggable === 'false'));
	for (const bad of ['[x](javascript:alert(1))', '[x](data:text/html,a)', '[x](javascript%3Aa)', '[x]()']) assert.equal(draw(bad).el.all('a').length, 0, bad);
	assert.equal(draw('![x](https://e.com/a.png) ![[b.png]]').el.all('img').length, 0, 'embeds never load');
});

test('task text: leaving a link scrolls clipped text back', () => {
	const { el } = draw('Long [[A]]');
	el.scrollLeft = 90;
	el.all('a')[0]!.send('focusout');
	assert.equal(el.scrollLeft, 0);
});

test('Open note button: named by the words shown, opens the line', () => {
	const { root, input, log } = draw('Call [[Jim]]');
	const btn = drawOpenButton(real(root), { ...TASK, text: 'Call [[Jim]]' }, input) as unknown as FakeEl;
	assert.match(btn.attrs['aria-label'] ?? '', /^Call Jim .*Work\/Plan\.md.* 5$/);
	assert.equal(btn.attrs['data-focus-key'], 'open');
	btn.send('click');
	btn.send('click', { ctrlKey: true });
	assert.deepEqual(log, ['icon', 'task Work/Plan.md:4', 'task Work/Plan.md:4 tab']);
});

test('task text: a view can give its own tooltip', () => {
	const { root, input } = draw('A');
	const el = drawTaskText(real(root), { ...TASK, text: '**A**' }, input, '', 'A — Plan') as unknown as FakeEl;
	assert.equal(el.attrs.title, 'A — Plan');
});

test('task text: links follow notes that come and go', () => {
	const { root, input } = draw('[[A]] [[Missing]] [x](https://e.com)');
	const missing = () => root.all('a').map((a) => a.classes.has('is-unresolved'));
	assert.deepEqual(missing(), [false, true, false]);
	const asked: string[] = [];
	refreshLinks(real(root), { ...input.links, exists: (path, source) => (asked.push(`${path} from ${source}`), path === 'Missing') });
	assert.deepEqual(missing(), [true, false, false]);
	assert.deepEqual(asked, ['A from Work/Plan.md', 'Missing from Work/Plan.md']);
});

test('focus after a redraw: the same control, or the task when a link is gone', () => {
	const row = (...keys: string[]) => {
		const el = new FakeEl('div');
		for (const k of keys) el.createEl('button', { attr: { 'data-focus-key': k } });
		return real(el);
	};
	const found = (scope: HTMLElement | null, key: string) => findFocus(scope, key)?.dataset.focusKey;
	assert.equal(found(row('check', 'link:0', 'link:1', 'open', 'menu'), 'link:1'), 'link:1');
	assert.equal(found(row('check', 'link:0', 'open', 'menu'), 'link:1'), 'open');
	assert.equal(found(row('check', 'menu'), 'link:0'), 'menu');
	assert.equal(found(row('check'), 'link:0'), undefined);
	assert.equal(found(row('open', 'menu'), 'edit-text'), undefined, 'only links fall back');
	assert.equal(found(null, 'open'), undefined);
});

test('Open note menu item: opens the line, in a new tab with Cmd or Ctrl', () => {
	const { input, log } = draw('A');
	const item = openNoteChoice(TASK, input);
	item.run();
	item.run({ metaKey: false, ctrlKey: false } as MouseEvent);
	item.run({ metaKey: true, ctrlKey: false } as MouseEvent);
	item.run({ metaKey: false, ctrlKey: true } as KeyboardEvent);
	assert.deepEqual(log, ['task Work/Plan.md:4', 'task Work/Plan.md:4', 'task Work/Plan.md:4 tab', 'task Work/Plan.md:4 tab']);
});

test('select mode: formatted words with no links, and a click selects', () => {
	const root = new FakeEl('div');
	const toggles: boolean[] = [];
	const sel = { has: () => false, toggle: (_t: unknown, on: boolean) => toggles.push(on) } as unknown as SelectionHooks;
	drawSelectBox(real(root), real(new FakeEl('div')), { ...TASK, text: '**Call** [[Jim]] #work' }, sel, true);
	const [box, text] = root.children as [FakeEl, FakeEl];
	assert.equal(text.html, '<strong>Call</strong> Jim');
	assert.match(box.attrs['aria-label'] ?? '', /Call Jim #work/);
	text.children.length && text.all('strong')[0]!.send('click');
	assert.deepEqual(toggles, [true]);
	const empty = new FakeEl('span');
	drawPlainText(real(empty), { text: '' });
	assert.equal(empty.html, taskWords({ text: '' }));
});
