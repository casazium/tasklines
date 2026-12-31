// Which groups of the list view are collapsed, as saved in the .base file. Pure: no DOM, no Obsidian runtime.

import type { QueryRow, RowGroup, TaskQuery } from './query.ts';

/** A group's place: its id, or its parent's id and its own. */
export type GroupPath = readonly string[];

export interface Collapsed {
	/** What the list was grouped by when this was saved. Under other groups it doesn't apply. */
	by: [group: string, subgroup: string];
	/** Collapse all was used: every group is collapsed except those in `except`, also ones that appear later. */
	all: boolean;
	/** The groups that differ from `all`, oldest first. */
	except: string[][];
}

/** Groups come and go (a finished note, a passed date), so what is remembered about them has a limit. */
export const MAX_EXCEPT = 500;

const groupedBy = (q: TaskQuery): Collapsed['by'] => [q.group, q.group === 'none' || q.subgroup === q.group ? 'none' : q.subgroup];
const same = (a: GroupPath, b: GroupPath) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Read the saved state. Anything unreadable, or saved under other groups, means nothing is collapsed. */
export function normalizeCollapsed(raw: unknown, q: TaskQuery): Collapsed {
	const by = groupedBy(q);
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	if (!Array.isArray(r.by) || !same(r.by as string[], by)) return { by, all: false, except: [] };
	const isPath = (p: unknown): p is string[] => Array.isArray(p) && (p.length === 1 || p.length === 2) && p.every((x) => typeof x === 'string');
	return { by, all: r.all === true, except: (Array.isArray(r.except) ? r.except : []).filter(isPath).slice(-MAX_EXCEPT) };
}

export function isCollapsed(c: Collapsed, path: GroupPath): boolean {
	return c.except.some((p) => same(p, path)) !== c.all;
}

export function toggleGroup(c: Collapsed, path: GroupPath): Collapsed {
	const rest = c.except.filter((p) => !same(p, path));
	return { ...c, except: rest.length < c.except.length ? rest : [...rest, [...path]].slice(-MAX_EXCEPT) };
}

export function collapseAll(c: Collapsed, all: boolean): Collapsed {
	return { ...c, all, except: [] };
}

/** What to save: null (no setting) when every group is expanded. */
export function savedCollapsed(c: Collapsed): Collapsed | null {
	return c.all || c.except.length ? c : null;
}

/** The rows under expanded headings, in screen order. */
export function visibleRows<R extends QueryRow>(groups: Array<RowGroup<R>>, c: Collapsed): R[] {
	return groups.flatMap((g) => {
		if (g.label === null) return g.rows;
		if (isCollapsed(c, [g.id])) return [];
		return g.subgroups ? g.subgroups.flatMap((s) => (isCollapsed(c, [g.id, s.id]) ? [] : s.rows)) : g.rows;
	});
}
