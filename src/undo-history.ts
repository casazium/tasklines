// The session's undo history: every change Tasklines writes to a note, newest last, so the
// "Undo last change" command, a notice's Undo button and the bulk bar's Undo all undo from the
// same place. Pure: the writer records into it and puts lines back with its checked write, which
// refuses unless a line is still exactly what Tasklines wrote. Nothing is kept between sessions.

import { shownWords } from './inline-text.ts';
import type { TaskEdit } from './edit.ts';
import type { TaskTarget, WriteResult } from './checked-write.ts';
import { parseTaskLine, statusKind } from './parser.ts';
import { t, type MessageKey } from './i18n.ts';

/** One line to put back: where it is, what Tasklines wrote there, and what was there before. */
export interface UndoStep {
	path: string;
	line: number;
	written: string;
	original: string;
}

/** One change as the user made it: a single edit, a move, a tick, or a whole bulk change. */
export interface UndoEntry {
	/** What was done, for the notice: "due date change on “Fix gate”", or "change" for a bulk change. */
	label: string;
	steps: UndoStep[];
}

/** What undoing an entry did. */
export interface UndoOutcome {
	label: string;
	restored: number;
	total: number;
	/** Why lines couldn't be put back (one entry per line, in plain words). */
	failed: string[];
	/** The notes the change was in, to re-index afterwards. */
	paths: string[];
}

export const UNDO_LIMIT = 20;

export class UndoHistory {
	private entries: UndoEntry[] = [];
	private limit: number;

	constructor(limit = UNDO_LIMIT) {
		this.limit = limit;
	}

	/** Record a change. An entry with no lines is not kept. Returns the entry, for a notice's Undo button. */
	push(label: string, steps: UndoStep[]): UndoEntry | null {
		if (steps.length === 0) return null;
		const entry: UndoEntry = { label, steps: steps.map((s) => ({ ...s })) };
		this.entries.push(entry);
		if (this.entries.length > this.limit) this.entries.splice(0, this.entries.length - this.limit);
		return entry;
	}

	/** The change "Undo last change" would undo. */
	latest(): UndoEntry | undefined {
		return this.entries[this.entries.length - 1];
	}

	/** Take an entry out before undoing it. False if it is no longer there (already undone, or dropped). */
	take(entry: UndoEntry): boolean {
		const i = this.entries.indexOf(entry);
		if (i < 0) return false;
		this.entries.splice(i, 1);
		return true;
	}

	/** Whether an entry can still be undone (it wasn't undone already, or dropped as too old). */
	has(entry: UndoEntry): boolean {
		return this.entries.includes(entry);
	}

	get size(): number {
		return this.entries.length;
	}

	/**
	 * A write replaced line `line` of `path` with `count` lines (a recurring task's completion adds
	 * its next occurrence; adding a task is a replacement of nothing, `count` 2 from the line above).
	 * Lines below move, so recorded line numbers after it follow.
	 */
	shift(path: string, line: number, count: number): void {
		const delta = count - 1;
		if (!delta) return;
		for (const e of this.entries) for (const s of e.steps) if (s.path === path && s.line > line) s.line += delta;
	}

	/** A note or folder was renamed or moved: recorded lines in it follow. */
	rename(oldPath: string, newPath: string): void {
		for (const e of this.entries)
			for (const s of e.steps) {
				if (s.path === oldPath) s.path = newPath;
				else if (s.path.startsWith(`${oldPath}/`)) s.path = newPath + s.path.slice(oldPath.length);
			}
	}
}

/** The order to put lines back in: last written first, as a batch is undone. */
export function undoOrder(entry: UndoEntry): UndoStep[] {
	return [...entry.steps].reverse();
}

/**
 * Undo `entry`, or the latest change: take it out of the history, then put each line back with
 * `restore` (the writer's checked write, which refuses unless the line is still exactly
 * `written`). Null when there is nothing to undo, or `entry` was already undone.
 */
export async function undoFrom(history: UndoHistory, entry: UndoEntry | undefined, restore: (step: UndoStep) => Promise<WriteResult>, onStep?: () => void): Promise<UndoOutcome | null> {
	const e = entry ?? history.latest();
	if (!e || !history.take(e)) return null;
	let restored = 0;
	const failed: string[] = [];
	for (const step of undoOrder(e)) {
		const res = await restore(step);
		if (res.status === 'written') restored++;
		// The usual reason, said for an undo: the line was edited after Tasklines wrote it.
		else if (res.status === 'refused' && res.reason === 'line-changed') failed.push(t('undo.lineChanged'));
		else if (res.status !== 'unchanged') failed.push(res.message);
		onStep?.();
	}
	return { label: e.label, restored, total: e.steps.length, failed, paths: [...new Set(e.steps.map((s) => s.path))] };
}

const DATE_CHANGE = { due: 'undo.label.due', scheduled: 'undo.label.scheduled', start: 'undo.label.start', created: 'undo.label.created', done: 'undo.label.done', cancelled: 'undo.label.cancelled' } as const satisfies Record<string, MessageKey>;
const FIELD_WORD = { due: 'undo.field.due', scheduled: 'undo.field.scheduled', start: 'undo.field.start', created: 'undo.field.created', done: 'undo.field.done', cancelled: 'undo.field.cancelled' } as const satisfies Record<string, MessageKey>;

/** "due date change on “Fix gate”", or just the change when the task has no text. */
const onTask = (what: string, raw: string): string => {
	const short = quoted(raw);
	return short ? t('undo.label.on', { what, task: short }) : what;
};

const quoted = (raw: string): string => {
	const text = shownWords(parseTaskLine(raw)?.text ?? '');
	const short = text.length > 40 ? `${text.slice(0, 39)}…` : text;
	return short;
};

/** A label for one edit of one task, from the line before the edit. */
export function editLabel(edit: TaskEdit, raw: string): string {
	const what =
		edit.kind === 'date'
			? t(DATE_CHANGE[edit.field])
			: edit.kind === 'dates'
				? t('undo.label.dates', { fields: edit.changes.map((c) => t(FIELD_WORD[c.field])).join(t('undo.label.and')) })
				: edit.kind === 'status'
					? t('undo.label.status')
					: edit.kind === 'priority'
						? t('undo.label.priority')
						: edit.kind === 'tags'
							? t('undo.label.tags')
							: edit.kind === 'recurrence'
								? t('undo.label.recurrence')
								: edit.kind === 'field'
									? t('undo.label.field', { field: edit.key })
									: t('undo.label.text');
	return onTask(what, raw);
}

/** A label for ticking or unticking a task's checkbox. */
export function toggleLabel(raw: string, nowDone: boolean): string {
	return onTask(t(nowDone ? 'undo.label.completion' : 'undo.label.reopening'), raw);
}

/** The notice after an undo, without the "Tasklines:" prefix. */
export function describeUndo(outcome: UndoOutcome | null): string {
	if (!outcome) return t('undo.nothing');
	const { label, restored, total, failed } = outcome;
	const reasons = [...new Set(failed)].join(t('bulk.sentenceGap'));
	if (total === 1) return restored === 1 ? t('undo.undid', { label }) : t('undo.couldNot', { label, reasons, nothing: t('notice.nothingChanged') });
	const head = t('undo.undidSome', { restored, total });
	return failed.length ? `${head}${t('bulk.sentenceGap')}${t('undo.notPutBack', { n: failed.length, reasons })}` : head;
}

// What the writer records after each write. Kept here, not in writer.ts, so the tests run exactly
// what the writer does.

/**
 * After any write: a recurring completion replaced one line with two (the next occurrence and the
 * completed task), so recorded lines below it move down.
 */
export function afterWrite(history: UndoHistory, target: TaskTarget, result: WriteResult): void {
	if (result.status === 'written' && result.lines.length > 1) history.shift(target.path, target.line, result.lines.length);
}

/** After an edit (status, date, priority or text): record it, unless nothing was written. */
export function recordEdit(history: UndoHistory, target: TaskTarget, result: WriteResult, label: string): UndoEntry | null {
	const written = result.status === 'written' ? result.lines[0] : undefined;
	if (written === undefined) return null;
	return history.push(label, [{ path: target.path, line: target.line, written, original: target.raw }]);
}

/**
 * After ticking or unticking a checkbox: one line back is undoable. Two (a recurring task and its
 * next occurrence) is not, because undoing would leave the new occurrence behind.
 */
export function recordToggle(history: UndoHistory, target: TaskTarget, result: WriteResult): UndoEntry | null {
	if (result.status !== 'written' || result.lines.length !== 1) return null;
	const written = result.lines[0] ?? '';
	const done = ['done', 'cancelled'].includes(statusKind(parseTaskLine(written)?.status ?? ''));
	return history.push(toggleLabel(target.raw, done), [{ path: target.path, line: target.line, written, original: target.raw }]);
}

/** After adding a task as line `at` of `path`: recorded lines from there down move down one. */
export function recordAdd(history: UndoHistory, path: string, at: number): void {
	if (at >= 0) history.shift(path, at - 1, 2);
}
