// Draws a task's text in the views, with its links and formatting. Uses no Obsidian runtime:
// following links comes in as callbacks from bases-adapter.ts.

import { t } from './i18n.ts';
import { shownPieces, shownWords, type Inline } from './inline-text.ts';
import type { StatusKind } from './parser.ts';

/** What links in task text need from Obsidian. `source` is the path of the task's note. */
export interface LinkHooks {
	open: (path: string, source: string, newTab: boolean) => void;
	/** The pointer is over a link: Obsidian may show its page preview. */
	hover: (ev: MouseEvent, el: HTMLElement, path: string, source: string) => void;
	/** Whether the note a link names exists. */
	exists: (path: string, source: string) => boolean;
	/** Draw the icon of an Open note button. */
	openIcon: (el: HTMLElement) => void;
}

export interface TextInput {
	links: LinkHooks;
	hideTags?: boolean;
	openTask: (path: string, line: number, newTab: boolean) => void;
}

interface TextTask {
	path: string;
	line: number;
	text: string;
}

const MARK_TAG = { strong: 'strong', em: 'em', del: 'del', highlight: 'mark' } as const;
const wantsNewTab = (ev: MouseEvent) => ev.metaKey || ev.ctrlKey || ev.button === 1;

/** A task's words for a label or tooltip, tags included, or "(empty)". */
export function taskWords(task: { text: string }): string {
	return shownWords(task.text).trim() || t('common.empty');
}

/**
 * Show a task's status on its checkbox. In progress is indeterminate and not checked as well:
 * Safari, so also Obsidian on iPhone and iPad, would draw a box that is both as done.
 */
export function markBox(box: HTMLInputElement, kind: StatusKind): void {
	box.checked = kind !== 'todo' && kind !== 'in-progress';
	box.indeterminate = kind === 'in-progress';
}

/** Draw pieces of text. Without `link`, links are only their words. */
function drawPieces(parent: HTMLElement, pieces: Inline[], link?: (parent: HTMLElement, piece: Extract<Inline, { kind: 'link' }>) => HTMLElement): void {
	for (const p of pieces) {
		if (p.kind === 'text') parent.appendText(p.text);
		else if (p.kind === 'code') parent.createEl('code', { text: p.text });
		else if (p.kind === 'mark') drawPieces(parent.createEl(MARK_TAG[p.mark]), p.children, link);
		else drawPieces(link ? link(parent, p) : parent, p.children, link);
	}
}

/**
 * A task's text. A click on a link follows it; a click on any other word opens the task's note.
 * The words are not a control themselves (links can't sit inside one), so every view also has an
 * Open note button or menu item for keyboards and screen readers.
 */
export function drawTaskText(parent: HTMLElement, task: TextTask, input: TextInput, cls = '', title = taskWords(task)): HTMLElement {
	const el = parent.createSpan({ cls: `tasklines-open ${cls}`.trim(), attr: { title } });
	let count = 0;
	const pieces = shownPieces(task.text, input.hideTags);
	if (!pieces.length) el.setText(t('common.empty'));
	drawPieces(el, pieces, (at, { to }) => {
		// Not draggable, so a drag that starts on a link moves the card.
		const attr = { draggable: 'false', 'data-focus-key': `link:${count++}` };
		// The address shows on hover, since a link's words can say anything.
		if (to.kind === 'url') return at.createEl('a', { cls: 'tasklines-link external-link', href: to.href, attr: { ...attr, title: to.href, target: '_blank', rel: 'noopener nofollow' } });
		// A note's path never goes in `href`: only Obsidian's own link opener gets it.
		const a = at.createEl('a', { cls: 'tasklines-link internal-link', href: '#', attr });
		a.dataset.href = to.path;
		a.dataset.source = task.path;
		markMissing(a, input.links);
		const follow = (ev: MouseEvent) => {
			ev.preventDefault();
			input.links.open(to.path, task.path, wantsNewTab(ev));
		};
		a.addEventListener('click', follow);
		a.addEventListener('auxclick', (ev) => {
			if (ev.button === 1) follow(ev);
		});
		a.addEventListener('mouseover', (ev) => input.links.hover(ev, a, to.path, task.path));
		return a;
	});
	el.addEventListener('click', (ev) => {
		if ((ev.target as HTMLElement | null)?.closest('a')) return;
		input.openTask(task.path, task.line, wantsNewTab(ev));
	});
	// Focusing a link past the "…" scrolls the text sideways; put it back afterwards.
	el.addEventListener('focusout', () => {
		el.scrollLeft = 0;
	});
	return el;
}

function markMissing(a: HTMLElement, links: LinkHooks): void {
	a.toggleClass('is-unresolved', !links.exists(a.dataset.href ?? '', a.dataset.source ?? ''));
}

/** Notes came or went: show which of the drawn links lead to one now. */
export function refreshLinks(root: HTMLElement, links: LinkHooks): void {
	root.querySelectorAll<HTMLElement>('.tasklines-link.internal-link').forEach((a) => markMissing(a, links));
}

/**
 * The control to focus again after a redraw. A link may be gone, if the text was edited: then the
 * task's Open note button or its ⋯ menu, so keyboard focus stays on the task.
 */
export function findFocus(scope: ParentNode | null | undefined, focusKey: string): HTMLElement | undefined {
	const all = Array.from(scope?.querySelectorAll<HTMLElement>('[data-focus-key]') ?? []);
	const keys = focusKey.startsWith('link:') ? [focusKey, 'open', 'menu'] : [focusKey];
	for (const key of keys) {
		const el = all.find((e) => e.dataset.focusKey === key);
		if (el) return el;
	}
	return undefined;
}

/** The ⋯ menu's Open note; Cmd/Ctrl opens a new tab, as on the words. */
export function openNoteChoice(task: TextTask, input: TextInput): { label: string; run: (ev?: MouseEvent | KeyboardEvent) => void } {
	return { label: t('task.openNote'), run: (ev) => input.openTask(task.path, task.line, !!ev && (ev.metaKey || ev.ctrlKey)) };
}

/** A task's text in select mode: formatted, but a click anywhere on it only selects. */
export function drawPlainText(el: HTMLElement, task: { text: string }, hideTags = false): void {
	const pieces = shownPieces(task.text, hideTags);
	if (pieces.length) drawPieces(el, pieces);
	else el.setText(t('common.empty'));
}

/** The button that opens a task's note at its line. */
export function drawOpenButton(parent: HTMLElement, task: TextTask, input: TextInput): HTMLElement {
	const btn = parent.createEl('button', {
		cls: 'clickable-icon tasklines-open-note',
		attr: { 'aria-label': t('task.openAt', { task: taskWords(task), path: task.path, line: task.line + 1 }), 'data-focus-key': 'open' },
	});
	input.links.openIcon(btn);
	btn.addEventListener('click', (ev) => {
		ev.preventDefault();
		input.openTask(task.path, task.line, wantsNewTab(ev));
	});
	return btn;
}
