// The checked write every change goes through, without Obsidian: read and check first, then
// re-check inside the atomic write, one change per task at a time. writer.ts supplies the note
// (Vault.read and Vault.process) and shows notices; this module decides what happens. Pure apart
// from the note it is given, so tests can run it against a fake note.

import { toggleInContent, type ToggleOptions } from './writeback.ts';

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

export const FAILURE_TEXT: Record<string, string> = {
	'line-missing': 'The task is no longer in the note.',
	'line-changed': 'The task line changed since the view was drawn.',
	'not-a-task': 'That line is no longer a task.',
	'recurring-needs-tasks': 'Completing a recurring task needs the Tasks plugin (7.2.0 or later), so the next occurrence is created. Open the note to complete it there.',
	'bad-external-output': 'The Tasks plugin returned an unexpected result.',
	'recurring-outside-global-filter':
		'This recurring task does not contain your Tasks global filter, so the Tasks plugin would complete it without creating the next occurrence. Add the filter to the line, or complete it in the note.',
	'not-completed': 'The Tasks plugin would move this task to a status other than done (it follows your Tasks status cycle). Complete it in the note instead.',
	'invalid-edit': 'That change could not be made safely on this line (it has repeated or ambiguous fields). Make it in the note instead.',
	'tasks-localized-dates':
		"The Tasks plugin would write this recurring task's dates in your language's digits, which can't be read back as dates. To complete it, switch Obsidian to a language that uses 0-9, or edit the line by hand.",
	'tasks-format-mismatch':
		'The Tasks plugin is set to a different task format than this line uses (emoji or Dataview), so it cannot create the next occurrence. Change the format in the Tasks settings, or complete it in the note.',
};

export const MISSING_MESSAGE = 'The note was moved or deleted.';
export const BUSY_MESSAGE = 'Another change to this task was still being written.';
export const ERROR_MESSAGE = 'Could not write the change.';

/**
 * One checked write. `note` is null when the note no longer exists. `pending` holds the tasks
 * being written now (shared by all writes), so a second change to the same task waits its turn
 * by being refused as busy instead of racing the first.
 */
export async function checkedWrite(note: NoteIO | null, target: TaskTarget, pending: Set<string>, compute: Compute): Promise<WriteResult> {
	const key = `${target.path}:${target.line}`;
	if (pending.has(key)) return { status: 'busy', message: BUSY_MESSAGE };
	if (!note) return { status: 'missing', message: MISSING_MESSAGE };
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
		return { status: 'error', message: ERROR_MESSAGE };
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
