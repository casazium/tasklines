// The checked write every change goes through, without Obsidian: read and check first, then
// re-check inside the atomic write, one change per task at a time. writer.ts supplies the note
// (Vault.read and Vault.process) and shows notices; this module decides what happens. Pure apart
// from the note it is given, so tests can run it against a fake note.

import { toggleInContent, type ToggleOptions } from './writeback.ts';
import { labels, t } from './i18n.ts';

export interface TaskTarget {
	path: string;
	line: number;
	raw: string;
}

export type Failure = { ok: false; reason: string; detail: string };
export type Computed = { ok: true; content: string; changed?: boolean; newLine?: string; newLines?: string[] } | Failure;
/** Works out the new note from its content. `precheck` is true for the read before the write. */
export type Compute = (data: string, precheck: boolean) => Computed;

/** What one write did. `lines` are the lines now in place of the target (two for a recurring completion). */
export type WriteResult =
	| { status: 'written'; lines: string[] }
	| { status: 'unchanged' }
	| { status: 'refused'; reason: string; message: string }
	| { status: 'busy' | 'missing' | 'error'; message: string };

/** A note to change: a plain read, and an atomic read-modify-write (Vault.process). */
export interface NoteIO {
	read(): Promise<string>;
	process(fn: (data: string) => string): Promise<unknown>;
}

export const FAILURE_TEXT: Readonly<Record<string, string>> = labels({
	'line-missing': 'write.lineMissing',
	'line-changed': 'write.lineChanged',
	'not-a-task': 'modal.editText.notATask',
	'recurring-needs-tasks': 'write.recurringNeedsTasks',
	'bad-external-output': 'write.badExternalOutput',
	'recurring-outside-global-filter': 'write.outsideGlobalFilter',
	'not-completed': 'write.notCompleted',
	'invalid-edit': 'write.invalidEdit',
	'tasks-localized-dates': 'write.localizedDates',
	'tasks-format-mismatch': 'write.formatMismatch',
});

export const missingMessage = (): string => t('write.missing');
export const busyMessage = (): string => t('write.busy');
export const errorMessage = (): string => t('write.error');

/**
 * One checked write. `note` is null when the note no longer exists. `pending` holds the tasks
 * being written now (shared by all writes), so a second change to the same task waits its turn
 * by being refused as busy instead of racing the first.
 */
export async function checkedWrite(note: NoteIO | null, target: TaskTarget, pending: Set<string>, compute: Compute): Promise<WriteResult> {
	const key = `${target.path}:${target.line}`;
	if (pending.has(key)) return { status: 'busy', message: busyMessage() };
	if (!note) return { status: 'missing', message: missingMessage() };
	pending.add(key);
	const refused = (f: Failure): WriteResult => ({ status: 'refused', reason: f.reason, message: FAILURE_TEXT[f.reason] ?? f.detail });
	try {
		// Check first without writing, so a refusal never touches the file or its mtime.
		const pre = compute(await note.read(), true);
		if (!pre.ok) return refused(pre);
		if (pre.changed === false) return { status: 'unchanged' };

		// Re-verify inside the atomic write: the file may have changed since the read.
		let outcome: Computed | null = null;
		await note.process((data) => {
			const r = compute(data, false);
			outcome = r;
			return r.ok ? r.content : data;
		});
		const result = outcome as Computed | null;
		if (!result) return { status: 'unchanged' };
		if (!result.ok) return refused(result);
		if (result.changed === false) return { status: 'unchanged' };
		return { status: 'written', lines: result.newLines ?? (result.newLine !== undefined ? [result.newLine] : []) };
	} catch (err) {
		console.error('Tasklines: write failed', err);
		return { status: 'error', message: errorMessage() };
	} finally {
		pending.delete(key);
	}
}

/** The Tasks plugin's toggle for one line, if it is in use. */
export type TasksToggle = (line: string, path: string) => string;

/**
 * Ticking a checkbox. The precheck runs without the Tasks plugin, so it has no side effects; a
 * recurring task is refused there only if Tasks isn't available to create its next occurrence.
 * The write itself hands recurring tasks to Tasks, with its global filter checked first.
 */
export function toggleCompute(target: TaskTarget, expectDone: boolean, tasks: TasksToggle | undefined, tasksGlobalFilter: string | undefined, base: ToggleOptions): Compute {
	const opts: ToggleOptions = { ...base, expectDone };
	const withTasks: ToggleOptions = { ...opts, tasksGlobalFilter, external: tasks ? (line) => tasks(line, target.path) : undefined };
	return (data, precheck) => {
		if (precheck) {
			const r = toggleInContent(data, target, opts);
			return !r.ok && r.reason === 'recurring-needs-tasks' && tasks ? { ok: true, content: data } : r;
		}
		return toggleInContent(data, target, withTasks);
	};
}
