// Task-level columns. Note-level columns come from the Bases Properties menu instead.

import type { IndexedTask } from './extract.ts';
import { statusKind, statusName } from './parser.ts';
import { FIELDS_WITH_OWN_COLUMNS } from './fields.ts';
import { daysBetween, fieldValue, PRIORITY_LABELS } from './query.ts';
import { t as tr } from './i18n.ts';

export type CellEditor = 'status' | 'date' | 'priority' | 'tags' | 'recurrence' | 'field';

export interface ColumnContext {
	today: string;
	/** Another task in the same note, by line. */
	taskAt: (path: string, line: number) => IndexedTask | undefined;
	/** Done and total tasks in a note. */
	noteProgress: (path: string) => { done: number; total: number };
}

export interface TaskColumn {
	key: string;
	label: string;
	/** Shown by default in a new view. */
	defaultOn: boolean;
	/** Click-to-edit control, if the column can be edited in place. */
	editor?: CellEditor;
	value: (t: IndexedTask, ctx: ColumnContext) => string;
}

const isOpen = (t: IndexedTask) => !['done', 'cancelled'].includes(statusKind(t.status));

export const TASK_COLUMNS: TaskColumn[] = [
	{ key: 'status', get label() { return tr('column.status'); }, defaultOn: true, editor: 'status', value: (t) => statusName(t.status) },
	{ key: 'due', get label() { return tr('column.due'); }, defaultOn: true, editor: 'date', value: (t) => t.due ?? '' },
	{ key: 'priority', get label() { return tr('column.priority'); }, defaultOn: true, editor: 'priority', value: (t) => (t.priority === 'none' ? '' : PRIORITY_LABELS[t.priority]) },
	{ key: 'scheduled', get label() { return tr('column.scheduled'); }, defaultOn: false, editor: 'date', value: (t) => t.scheduled ?? '' },
	{ key: 'start', get label() { return tr('column.start'); }, defaultOn: false, editor: 'date', value: (t) => t.start ?? '' },
	{ key: 'created', get label() { return tr('column.created'); }, defaultOn: false, value: (t) => t.created ?? '' },
	{ key: 'done', get label() { return tr('column.done'); }, defaultOn: false, value: (t) => t.done ?? '' },
	{ key: 'recurrence', get label() { return tr('column.recurrence'); }, defaultOn: false, editor: 'recurrence', value: (t) => t.recurrence ?? '' },
	{ key: 'tags', get label() { return tr('column.tags'); }, defaultOn: false, editor: 'tags', value: (t) => t.tags.join(' ') },
	{ key: 'section', get label() { return tr('column.section'); }, defaultOn: false, value: (t) => t.section ?? '' },
	{ key: 'line', get label() { return tr('column.line'); }, defaultOn: false, value: (t) => String(t.line + 1) },
	{ key: 'note', get label() { return tr('column.note'); }, defaultOn: true, value: (t) => t.path.replace(/^.*\//, '').replace(/\.md$/, '') },
	// Computed columns.
	{
		key: 'overdue',
		get label() {
			return tr('column.overdue');
		},
		defaultOn: false,
		value: (t, c) => (t.due && t.due < c.today && isOpen(t) ? tr('column.daysValue', { n: daysBetween(t.due, c.today) }) : ''),
	},
	{
		key: 'daysUntilDue',
		get label() {
			return tr('column.daysUntilDue');
		},
		defaultOn: false,
		value: (t, c) => (t.due && isOpen(t) ? String(daysBetween(c.today, t.due)) : ''),
	},
	{ key: 'age', get label() { return tr('column.age'); }, defaultOn: false, value: (t, c) => (t.created ? String(daysBetween(t.created, t.done ?? c.today)) : '') },
	{
		key: 'subtasks',
		get label() {
			return tr('column.subtasks');
		},
		defaultOn: false,
		value: (t, c) => {
			if (!t.children.length) return '';
			const done = t.children.filter((l) => {
				const child = c.taskAt(t.path, l);
				return child && !isOpen(child);
			}).length;
			return `${done}/${t.children.length}`;
		},
	},
	{
		key: 'noteProgress',
		get label() {
			return tr('column.noteProgress');
		},
		defaultOn: false,
		value: (t, c) => {
			const p = c.noteProgress(t.path);
			return p.total ? `${p.done}/${p.total} (${Math.round((100 * p.done) / p.total)}%)` : '';
		},
	},
];

/** Option key used in the .base view config for a task column toggle. */
export const columnOptionKey = (key: string): string => `taskCol_${key}`;

// ---- Dataview inline field columns ----

const fieldOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Inline field keys found on these tasks that can be columns, in alphabetical order. */
export function fieldKeys(tasks: Iterable<IndexedTask>): string[] {
	const keys = new Set<string>();
	for (const t of tasks) for (const k of Object.keys(t.fields)) if (!FIELDS_WITH_OWN_COLUMNS.has(k)) keys.add(k);
	return [...keys].sort((a, b) => fieldOrder.compare(a, b));
}

/** Option key used in the .base view config for a field column toggle. */
export const fieldOptionKey = (key: string): string => `taskField_${key}`;

/** Option key used in the .base view config for a field total toggle. */
export const totalOptionKey = (key: string): string => `taskTotal_${key}`;

/** Option key used in the .base view config for a property total toggle (`id`: `note.runtime`). */
export const propertyTotalOptionKey = (id: string): string => `taskPropertyTotal_${id}`;

/** A column showing one inline field's value as written, headed with the key as the notes spell it. Its key is `field:<key>`, as in sorting. */
export function fieldColumn(key: string, label = key): TaskColumn {
	return { key: `field:${key}`, label, defaultOn: false, editor: 'field', value: (t) => fieldValue(t.fields, key) ?? '' };
}
