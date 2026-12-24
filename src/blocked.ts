// Blocked tasks: which tasks are waiting on others, from the Tasks plugin's dependency fields
// (`🆔 id` / `⛔ id,id`, or Dataview's `[id:: …]` / `[dependsOn:: …]`). Pure: no DOM, no Obsidian.
// Read-only and no new syntax: it only reads what Tasks already writes.
//
// The rules follow the Tasks plugin:
// - A task is waiting while any task it depends on is still open (not done or cancelled).
// - An id that no task has doesn't block (it may be a typo, or in a note that was deleted).
// - A task that depends on itself, or a finished task, is never shown as waiting.
// - Ids are vault-wide: the task it waits on can be in another note.

import { shownWords } from './inline-text.ts';
import { statusKind } from './parser.ts';
import { t as tr } from './i18n.ts';

export interface DepTask {
	path: string;
	line: number;
	text: string;
	status: string;
	id?: string;
	dependsOn?: string[];
	fields: Record<string, string>;
}

// Tasks ids: letters, digits, hyphen and underscore.
const ID = /^[\w-]+$/u;

const isOpen = (t: Pick<DepTask, 'status'>) => !['done', 'cancelled'].includes(statusKind(t.status));

/** A task's own id, from either format. */
export function taskId(t: Pick<DepTask, 'id' | 'fields'>): string | undefined {
	const raw = t.id ?? t.fields['id'];
	const id = raw?.trim();
	return id && ID.test(id) ? id : undefined;
}

/** The ids a task depends on, from either format, without blanks or repeats. */
export function taskDeps(t: Pick<DepTask, 'dependsOn' | 'fields'>): string[] {
	const list = t.dependsOn ?? (t.fields['dependson'] ?? '').split(',');
	return [...new Set(list.map((d) => d.trim()).filter((d) => ID.test(d)))];
}

/** Every task with an id, by id (an id may be shared by mistake: all of them are kept). */
export function idIndex<T extends DepTask>(tasks: Iterable<T>): Map<string, T[]> {
	const out = new Map<string, T[]>();
	for (const t of tasks) {
		const id = taskId(t);
		if (!id) continue;
		const list = out.get(id) ?? [];
		list.push(t);
		out.set(id, list);
	}
	return out;
}

/** Ids that `tasks` depend on but `known` doesn't have: these need looking up beyond the base. */
export function unresolvedIds(tasks: Iterable<DepTask>, known: Map<string, unknown>): string[] {
	const out = new Set<string>();
	for (const t of tasks) for (const d of taskDeps(t)) if (!known.has(d)) out.add(d);
	return [...out];
}

export interface Waiting<T extends DepTask = DepTask> {
	/** The open tasks it waits on, in the order its dependency list names them. */
	on: T[];
}

/** What an open task is waiting on, or null when nothing blocks it. */
export function waitingOn<T extends DepTask>(task: DepTask, ids: Map<string, T[]>): Waiting<T> | null {
	if (!isOpen(task)) return null;
	const on: T[] = [];
	for (const d of taskDeps(task)) {
		for (const dep of ids.get(d) ?? []) {
			const isSelf = dep.path === task.path && dep.line === task.line;
			if (!isSelf && isOpen(dep) && !on.includes(dep)) on.push(dep);
		}
	}
	return on.length ? { on } : null;
}

/** Words for a waiting task: "waiting on Draft the spec", "waiting on A, B and 2 more". */
export function waitingLabel(w: Waiting): string {
	const names = w.on.map((t) => shownWords(t.text).trim() || tr('common.empty'));
	const shown = names.slice(0, 2);
	const more = names.length - shown.length;
	const list = shown.join(tr('common.listSeparator'));
	return more > 0 ? tr('waiting.more', { names: list, n: more }) : tr('waiting.on', { names: list });
}
