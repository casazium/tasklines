// Bulk actions: what one action does to each selected task, the order to write them in, and
// the report. Pure: no DOM, no Obsidian runtime. Every step is one existing single-line write
// (an edit, or the checkbox's toggle for completing an open recurring task), reusing the board's
// and calendar's move rules, so a batch adds no new way of changing a note.

import { boardColumns, moveFor } from './board.ts';
import { canClear, isRealDate, type CalendarField } from './calendar.ts';
import { tagsHoldingFilter, type TaskEdit } from './edit.ts';
import type { IndexedTask } from './extract.ts';
import { t, tn, type MessageKey } from './i18n.ts';
import { statusKind, statusName, type Priority } from './parser.ts';
import { addDays, PRIORITY_LABELS } from './query.ts';

const tEmpty = () => t('common.empty');

export type BulkAction =
	| { kind: 'complete' }
	| { kind: 'reopen' }
	| { kind: 'status'; char: string }
	| { kind: 'priority'; value: Priority }
	/** Set the same date on every task (null removes it). */
	| { kind: 'set-date'; field: CalendarField; value: string | null }
	/** Move each task's own date by `days`, counting from today when the date has passed. */
	| { kind: 'shift-date'; field: CalendarField; days: number }
	/** Add a tag to every task (written as `#tag`), or take it off. */
	| { kind: 'add-tag'; tag: string }
	| { kind: 'remove-tag'; tag: string };

export type StepOp = { kind: 'edit'; edit: TaskEdit } | { kind: 'toggle' } | { kind: 'skip'; reason: string } | { kind: 'refuse'; reason: string };

export interface PlannedStep {
	task: IndexedTask;
	op: StepOp;
}

const isOpen = (t: IndexedTask) => !['done', 'cancelled'].includes(statusKind(t.status));

/** The status board's column for a kind, which carries the status character to write. */
function statusColumn(kind: 'todo' | 'done', today: string) {
	return boardColumns([], 'status', today).find((c) => c.key === kind) ?? null;
}

/**
 * What `action` does to one task. `globalFilter` is the Tasks plugin's, if any: removing a tag
 * never takes it off a line.
 */
export function planStep(task: IndexedTask, action: BulkAction, today: string, globalFilter?: string): StepOp {
	switch (action.kind) {
		case 'complete': {
			if (!isOpen(task)) return { kind: 'skip', reason: t('bulk.skip.finished') };
			const col = statusColumn('done', today);
			const move = col ? moveFor(task, col, today) : null;
			if (!move) return { kind: 'skip', reason: t('bulk.skip.finished') };
			if (move.kind === 'blocked') return { kind: 'refuse', reason: move.reason };
			return move.kind === 'toggle' ? { kind: 'toggle' } : { kind: 'edit', edit: move.edit };
		}
		case 'reopen': {
			if (isOpen(task)) return { kind: 'skip', reason: t('bulk.skip.open') };
			const col = statusColumn('todo', today);
			const move = col ? moveFor(task, col, today) : null;
			if (!move || move.kind !== 'edit') return { kind: 'skip', reason: t('bulk.skip.open') };
			return { kind: 'edit', edit: move.edit };
		}
		case 'status': {
			if (task.status === action.char) return { kind: 'skip', reason: t('bulk.skip.sameStatus') };
			const kind = statusKind(action.char);
			// Completing an open task goes through the same rules as the board's Done column
			// (a recurring task is completed through the Tasks plugin; a cancelled one is blocked).
			if (kind === 'done' && isOpen(task)) {
				const col = statusColumn('done', today);
				const move = col ? moveFor(task, { ...col, target: { field: 'status', char: action.char, statusKind: 'done' } }, today) : null;
				if (move?.kind === 'blocked') return { kind: 'refuse', reason: move.reason };
				if (move?.kind === 'toggle') return { kind: 'toggle' };
			}
			if (kind === 'done' && statusKind(task.status) === 'cancelled' && task.recurrence) {
				return { kind: 'refuse', reason: t('move.recurringCancelled') };
			}
			return { kind: 'edit', edit: { kind: 'status', value: action.char } };
		}
		case 'priority':
			return task.priority === action.value ? { kind: 'skip', reason: t('bulk.skip.samePriority') } : { kind: 'edit', edit: { kind: 'priority', value: action.value } };
		case 'set-date': {
			const own = task[action.field] ?? null;
			if (action.value === null) {
				if (!own) return { kind: 'skip', reason: t('bulk.skip.noDateToRemove') };
				if (!canClear(task, action.field)) return { kind: 'refuse', reason: t('move.recurringKeepsDate') };
				return { kind: 'edit', edit: { kind: 'date', field: action.field, value: null } };
			}
			if (!isRealDate(action.value)) return { kind: 'refuse', reason: t('bulk.refuse.notADate', { date: action.value }) };
			if (own === action.value) return { kind: 'skip', reason: t('bulk.skip.sameDate') };
			return { kind: 'edit', edit: { kind: 'date', field: action.field, value: action.value } };
		}
		case 'shift-date': {
			const own = task[action.field];
			if (!own || !isRealDate(own)) return { kind: 'skip', reason: t('bulk.skip.noDateToMove') };
			// Like the calendar's "One day later": from the task's own date, or from today once it has passed.
			const base = own >= today ? own : today;
			const value = addDays(base, action.days);
			if (value === own) return { kind: 'skip', reason: t('bulk.skip.sameDate') };
			return { kind: 'edit', edit: { kind: 'date', field: action.field, value } };
		}
		case 'add-tag':
		case 'remove-tag': {
			const has = task.tags.some((x) => x.toLowerCase() === action.tag.toLowerCase());
			if (action.kind === 'add-tag') return has ? { kind: 'skip', reason: t('bulk.skip.hasTag') } : { kind: 'edit', edit: { kind: 'tags', add: [action.tag], remove: [] } };
			if (!has) return { kind: 'skip', reason: t('bulk.skip.noTag') };
			if (tagsHoldingFilter(task.raw, [action.tag], globalFilter).length) return { kind: 'refuse', reason: t('tagEdit.globalFilter', { tag: action.tag, filter: globalFilter ?? '' }) };
			return { kind: 'edit', edit: { kind: 'tags', add: [], remove: [action.tag] } };
		}
	}
}

export function planBulk(tasks: IndexedTask[], action: BulkAction, today: string, globalFilter?: string): PlannedStep[] {
	return tasks.map((task) => ({ task, op: planStep(task, action, today, globalFilter) }));
}

/**
 * The order to write in: note by note, and within a note from the bottom line up. A recurring
 * completion puts two lines where one was (Tasks adds the next occurrence), which shifts only
 * the lines below it; working upwards, every task still to be written keeps its line number.
 */
export function orderForWrite<S extends { task: IndexedTask }>(steps: S[]): S[] {
	const notes = new Map<string, S[]>();
	for (const s of steps) {
		const list = notes.get(s.task.path);
		if (list) list.push(s);
		else notes.set(s.task.path, [s]);
	}
	return [...notes.values()].flatMap((list) => [...list].sort((a, b) => b.task.line - a.task.line));
}

/** A line the batch wrote, to put back on Undo. */
export interface UndoRecord {
	path: string;
	line: number;
	/** The line as the batch wrote it. */
	written: string;
	/** The line before the batch. */
	original: string;
}

/**
 * After a write at `line` of `path` left `count` lines where one was, move the undo records for
 * lines below it. (Records are only ever below, since a batch works upwards in each note.)
 */
export function shiftRecords(records: UndoRecord[], path: string, line: number, count: number): void {
	const delta = count - 1;
	if (!delta) return;
	for (const r of records) if (r.path === path && r.line > line) r.line += delta;
}

export type StepOutcome = 'written' | 'skipped' | 'refused' | 'failed';

export interface BulkSummary {
	written: number;
	skipped: number;
	refused: number;
	failed: number;
	/** How many of the written steps were recurring completions (not undoable). */
	toggled: number;
	/** Distinct reasons, with counts, for what was skipped, refused or failed. */
	reasons: Array<{ outcome: Exclude<StepOutcome, 'written'>; reason: string; count: number }>;
}

export function summarize(outcomes: Array<{ outcome: StepOutcome; reason?: string; toggle?: boolean }>): BulkSummary {
	const s: BulkSummary = { written: 0, skipped: 0, refused: 0, failed: 0, toggled: 0, reasons: [] };
	const reasons = new Map<string, BulkSummary['reasons'][number]>();
	for (const o of outcomes) {
		s[o.outcome]++;
		if (o.outcome === 'written') {
			if (o.toggle) s.toggled++;
			continue;
		}
		const key = `${o.outcome}\n${o.reason ?? ''}`;
		const r = reasons.get(key);
		if (r) r.count++;
		else reasons.set(key, { outcome: o.outcome, reason: o.reason ?? '', count: 1 });
	}
	s.reasons = [...reasons.values()];
	return s;
}

const FIELD_NAME: Record<'due' | 'scheduled' | 'start', MessageKey> = { due: 'bulk.field.due', scheduled: 'bulk.field.scheduled', start: 'bulk.field.start' };

/** "Completed 8 of 10 tasks.": what the batch did. */
/** `action` as the user picked it: Today and Tomorrow not yet turned into dates. */
function resultWords(action: BulkAction, written: number, total: number): string {
	const counts = { written, total: tn('task', total) };
	switch (action.kind) {
		case 'complete':
			return t('bulk.result.complete', counts);
		case 'reopen':
			return t('bulk.result.reopen', counts);
		case 'status':
			return t('bulk.result.status', { ...counts, status: statusName(action.char) });
		case 'priority':
			return t('bulk.result.priority', { ...counts, priority: PRIORITY_LABELS[action.value] });
		case 'set-date': {
			const field = t(FIELD_NAME[action.field]);
			if (action.value === null) return t('bulk.result.removeDate', { ...counts, field });
			if (action.value === 'today') return t('bulk.result.dateToday', { ...counts, field });
			if (action.value === 'tomorrow') return t('bulk.result.dateTomorrow', { ...counts, field });
			return t('bulk.result.setDate', { ...counts, field, date: action.value });
		}
		case 'add-tag':
			return t('bulk.result.addTag', { ...counts, tag: action.tag });
		case 'remove-tag':
			return t('bulk.result.removeTag', { ...counts, tag: action.tag });
		case 'shift-date':
			return t(action.days === 1 ? 'bulk.result.shiftDay' : action.days === 7 ? 'bulk.result.shiftWeek' : 'bulk.result.shiftDays', { ...counts, field: t(FIELD_NAME[action.field]), days: action.days });
	}
}

const OUTCOME: Record<Exclude<StepOutcome, 'written'>, MessageKey> = { skipped: 'bulk.outcome.skipped', refused: 'bulk.outcome.refused', failed: 'bulk.outcome.failed' };

/** "Completed 8 of 10 tasks. 1 skipped: already finished. 1 refused: …" */
export function describeSummary(action: BulkAction, total: number, s: BulkSummary): string {
	const parts = [resultWords(action, s.written, total)];
	for (const r of s.reasons) parts.push(t(OUTCOME[r.outcome], { n: r.count, reason: /[.!?。！？]$/.test(r.reason) ? r.reason : `${r.reason}${t('bulk.sentenceEnd')}` }));
	if (s.toggled) parts.push(tn('bulk.toggledNoUndo', s.toggled));
	return parts.join(t('bulk.sentenceGap'));
}

/** The confirm button's word, and the start of the question. */
export const confirmVerb = (action: BulkAction): string => t(action.kind === 'complete' ? 'bulk.confirm.complete' : action.kind === 'reopen' ? 'bulk.confirm.reopen' : 'bulk.confirm.change');

/** Plain words for the confirmation: what will be written, and what can't be undone. */
export function describePlan(action: BulkAction, steps: PlannedStep[]): { writes: number; notes: number; toggles: number; text: string } {
	const writes = steps.filter((s) => s.op.kind === 'edit' || s.op.kind === 'toggle');
	const notes = new Set(writes.map((s) => s.task.path)).size;
	const toggles = writes.filter((s) => s.op.kind === 'toggle').length;
	const parts = [t('bulk.confirm.question', { verb: confirmVerb(action), tasks: tn('task', writes.length), notes: tn('note', notes) })];
	const skipped = steps.length - writes.length;
	if (skipped) parts.push(tn('bulk.confirm.skipped', skipped));
	if (toggles) parts.push(tn('bulk.confirm.toggles', toggles));
	return { writes: writes.length, notes, toggles, text: parts.join(t('bulk.sentenceGap')) };
}

/**
 * Shift-click: the keys from `anchor` to `target` in the order the view shows them, both ends
 * included. Null when either is not shown (then the click selects just the one task).
 */
export function rangeKeys(order: string[], anchor: string, target: string): string[] | null {
	const a = order.indexOf(anchor);
	const b = order.indexOf(target);
	if (a < 0 || b < 0) return null;
	return order.slice(Math.min(a, b), Math.max(a, b) + 1);
}

/** "links": a plain list, one task per item with a link to its note. "lines": the task lines as written. */
export type CopyMode = 'links' | 'lines';

/**
 * Text for the clipboard. The list form leaves out the checkbox, so pasting it doesn't make
 * copies of the tasks; the line form is the line itself, without its indent or callout prefix.
 */
export function copyText(tasks: IndexedTask[], mode: CopyMode, link: (task: IndexedTask) => string): string {
	return tasks
		.map((t) => {
			if (mode === 'lines') return t.raw.slice(t.indent.length).replace(/\r$/, '');
			return `- ${t.text.trim() || tEmpty()} (${link(t)})`;
		})
		.join('\n');
}
