// Task-level filter, multi-key sort and grouping. Pure: no DOM, no Obsidian runtime.
// Note-level filtering is done by the base's own filters before rows reach here.

import { compareFieldValues, fieldItems, fieldValue, isFieldKey, matchesFieldFilter, normalizeFieldFilters, type FieldFilter } from './fields.ts';
import type { IndexedTask } from './extract.ts';
import { labels, t } from './i18n.ts';
import { shownWords } from './inline-text.ts';
import { statusKind, textWithoutTags, type Priority, type StatusKind } from './parser.ts';

/** View options that change what a task looks like, and so how its text is searched and sorted. */
export interface ShownText {
	/** The Hide tags in task text option: search and sort the text as shown. */
	hideTags?: boolean;
}

export const STATUS_KINDS: StatusKind[] = ['todo', 'in-progress', 'done', 'cancelled', 'other'];
export const STATUS_LABELS = labels<StatusKind>({ todo: 'status.todo', 'in-progress': 'status.inProgress', done: 'status.done', cancelled: 'status.cancelled', other: 'status.other' });
export const PRIORITY_ORDER: Priority[] = ['highest', 'high', 'medium', 'none', 'low', 'lowest'];
export const PRIORITY_LABELS = labels<Priority>({ highest: 'priority.highest', high: 'priority.high', medium: 'priority.medium', none: 'priority.none', low: 'priority.low', lowest: 'priority.lowest' });
export const DUE_PRESETS = ['any', 'overdue', 'today', 'next7', 'next30', 'has', 'none', 'range'] as const;
export type DuePreset = (typeof DUE_PRESETS)[number];

/** Task fields that can be sort or group keys. Note properties use `prop:<BasesPropertyId>`, and inline fields `field:<key>`. */
export const TASK_SORT_KEYS = ['due', 'scheduled', 'start', 'created', 'done', 'priority', 'status', 'text', 'note', 'position'] as const;
export const TASK_GROUP_KEYS = ['bases', 'none', 'note', 'section', 'status', 'due', 'priority', 'tag'] as const;

export interface SortKey {
	key: string;
	desc: boolean;
}

export interface TaskQuery {
	/** Empty means all statuses. */
	statuses: StatusKind[];
	due: DuePreset;
	/** Inclusive YYYY-MM-DD bounds, used when due === 'range'. */
	dueFrom: string;
	dueTo: string;
	/** Empty means all priorities. */
	priorities: Priority[];
	/**
	 * `#area` keeps tasks with that tag (any one of them is enough); `-#area` hides tasks with it, whatever
	 * else they match. Both also cover `#area/home`. Empty means no tag filter.
	 */
	tags: string[];
	text: string;
	/** Inline field filters, all of which must pass. */
	fields: FieldFilter[];
	/** Show completed or cancelled tasks only if they finished within this many days; null shows all. */
	doneWithinDays: number | null;
	/** Applied in order; ties fall back to the base's note order, then position in the note. */
	sort: SortKey[];
	group: string;
	/** A second level of grouping inside each group; 'none' for one level. */
	subgroup: string;
}

export const DEFAULT_QUERY: TaskQuery = {
	statuses: [],
	due: 'any',
	dueFrom: '',
	dueTo: '',
	priorities: [],
	tags: [],
	text: '',
	fields: [],
	doneWithinDays: null,
	sort: [],
	group: 'bases',
	subgroup: 'none',
};

export interface QueryRow {
	task: IndexedTask;
	/** Position of the note in the base's (already sorted) result. */
	noteIndex: number;
	noteName: string;
	/** The base's own group label for this note ('' when not grouped). */
	baseGroup: string;
	/** Index of the base group, to keep the base's group order. */
	baseGroupIndex: number;
	/** Note property values as display text, keyed by property id. */
	props: ReadonlyMap<string, string>;
}

export interface RowGroup<R extends QueryRow = QueryRow> {
	/** null: a single ungrouped list with no heading. */
	label: string | null;
	/** Names the group in the .base file: the label, or for the built-in groups a word that is the same in every language. */
	id: string;
	rows: R[];
	/** Present when the query has a second level: the group's rows split again (a tag can put a row in several). */
	subgroups?: RowGroup<R>[];
}

export { fieldNumber, fieldValue } from './fields.ts';

const SORT_KEY_SET = new Set<string>(TASK_SORT_KEYS);
const GROUP_KEY_SET = new Set<string>(TASK_GROUP_KEYS);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Validate a query read from a .base file; anything unrecognised falls back to the default. */
export function normalizeQuery(raw: unknown): TaskQuery {
	const q = { ...DEFAULT_QUERY };
	if (!raw || typeof raw !== 'object') return q;
	const r = raw as Record<string, unknown>;
	const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
	q.statuses = strings(r.statuses).filter((s): s is StatusKind => (STATUS_KINDS as string[]).includes(s));
	q.priorities = strings(r.priorities).filter((p): p is Priority => (PRIORITY_ORDER as string[]).includes(p));
	if (typeof r.due === 'string' && (DUE_PRESETS as readonly string[]).includes(r.due)) q.due = r.due as DuePreset;
	if (typeof r.dueFrom === 'string' && ISO_DATE.test(r.dueFrom)) q.dueFrom = r.dueFrom;
	if (typeof r.dueTo === 'string' && ISO_DATE.test(r.dueTo)) q.dueTo = r.dueTo;
	q.tags = strings(r.tags).map(normalizeTagFilter).filter(Boolean);
	if (typeof r.text === 'string') q.text = r.text;
	q.fields = normalizeFieldFilters(r.fields);
	if (typeof r.doneWithinDays === 'number' && Number.isInteger(r.doneWithinDays) && r.doneWithinDays >= 0 && r.doneWithinDays <= 3650) q.doneWithinDays = r.doneWithinDays;
	if (Array.isArray(r.sort)) {
		q.sort = r.sort
			.filter((s): s is { key: string; desc?: unknown } => !!s && typeof s === 'object' && typeof (s as SortKey).key === 'string')
			.filter((s) => isValidKey(s.key, SORT_KEY_SET) || isFieldKey(s.key))
			.map((s) => ({ key: s.key, desc: s.desc === true }))
			.slice(0, 3);
	}
	if (typeof r.group === 'string' && (isValidKey(r.group, GROUP_KEY_SET) || isFieldKey(r.group))) q.group = r.group;
	if (typeof r.subgroup === 'string' && (isValidKey(r.subgroup, GROUP_KEY_SET) || isFieldKey(r.subgroup))) q.subgroup = r.subgroup;
	return q;
}

function isValidKey(key: string, taskKeys: Set<string>): boolean {
	return taskKeys.has(key) || /^prop:(note|file|formula)\..+/.test(key);
}

export function normalizeTag(tag: string): string {
	const t = tag.trim();
	if (!t) return '';
	return (t.startsWith('#') ? t : `#${t}`).toLowerCase();
}

/**
 * One word of the tags filter: `work` → `#work`, and `-work`, `-#work` or `!#work` → `-#work` (hide tasks
 * with that tag). A lone `-` or `-#`, as while typing, is no filter yet: ''. `#-work` is a tag with a dash.
 */
export function normalizeTagFilter(word: string): string {
	const w = word.trim();
	if (!/^[-!]/.test(w)) return normalizeTag(w);
	const tag = normalizeTag(w.slice(1));
	return tag.length > 1 ? `-${tag}` : '';
}

/** Whether a task's tags pass the tags filter (see `TaskQuery.tags`). */
function tagsMatch(tags: string[], filter: string[]): boolean {
	const own = tags.map((x) => x.toLowerCase());
	const has = (want: string) => own.some((have) => have === want || have.startsWith(`${want}/`));
	const wanted = filter.filter((f) => !f.startsWith('-'));
	if (filter.some((f) => f.startsWith('-') && has(f.slice(1)))) return false;
	return !wanted.length || wanted.some(has);
}

export function addDays(isoDate: string, days: number): string {
	// In UTC, so a time zone that skipped a day (Samoa, 30 Dec 2011) can't shift the result.
	const [y, m, d] = isoDate.split('-').map(Number);
	const date = new Date(0);
	// setUTCFullYear takes the year as given (Date.UTC reads 0-99 as 1900-1999).
	date.setUTCFullYear(y ?? 1970, (m ?? 1) - 1, d ?? 1);
	date.setUTCDate(date.getUTCDate() + days);
	const pad = (n: number, w = 2) => String(n).padStart(w, '0');
	return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Whole days from `a` to `b` (both YYYY-MM-DD); negative if b is earlier. */
export function daysBetween(a: string, b: string): number {
	const t = (d: string) => {
		const [y, m, day] = d.split('-').map(Number);
		return Date.UTC(y ?? 1970, (m ?? 1) - 1, day ?? 1);
	};
	return Math.round((t(b) - t(a)) / 86_400_000);
}

/**
 * Whether a task's text holds a lower-case search: as written (`#shop`, `[[Jim`), or in the words
 * shown (`talk to jim` finds `Talk to [[Jim Smith]]`, and with tags hidden `plan home` finds
 * `Plan #home trip`).
 */
function textMatches(text: string, needle: string, shown: ShownText): boolean {
	const has = (s: string) => s.toLowerCase().includes(needle);
	return has(text) || has(shownWords(text)) || (shown.hideTags === true && (has(textWithoutTags(text)) || has(shownWords(text, true))));
}

export function matches(row: QueryRow, q: TaskQuery, today: string, shown: ShownText = {}): boolean {
	const t = row.task;
	if (q.statuses.length && !q.statuses.includes(statusKind(t.status))) return false;
	if (q.priorities.length && !q.priorities.includes(t.priority)) return false;
	if (q.tags.length && !tagsMatch(t.tags, q.tags)) return false;
	if (q.doneWithinDays !== null) {
		const kind = statusKind(t.status);
		if (kind === 'done' || kind === 'cancelled') {
			// No date means we cannot tell when it finished: treat it as outside the window.
			const finished = t.done ?? t.cancelled;
			if (!finished || daysBetween(finished, today) > q.doneWithinDays) return false;
		}
	}
	if (!q.fields.every((f) => matchesFieldFilter(t, f))) return false;
	const needle = q.text.trim().toLowerCase();
	if (needle && !textMatches(t.text, needle, shown)) return false;
	const due = t.due;
	switch (q.due) {
		case 'any':
			break;
		case 'has':
			if (!due) return false;
			break;
		case 'none':
			if (due) return false;
			break;
		case 'overdue':
			if (!due || due >= today) return false;
			break;
		case 'today':
			if (due !== today) return false;
			break;
		case 'next7':
		case 'next30': {
			const end = addDays(today, q.due === 'next7' ? 7 : 30);
			if (!due || due < today || due > end) return false;
			break;
		}
		case 'range':
			if (!due) return false;
			if (q.dueFrom && due < q.dueFrom) return false;
			if (q.dueTo && due > q.dueTo) return false;
			break;
	}
	return true;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Compare two optional strings; empty values always sort last, whatever the direction. */
function compareText(a: string | undefined, b: string | undefined, desc: boolean): number {
	const ea = !a;
	const eb = !b;
	if (ea || eb) return ea === eb ? 0 : ea ? 1 : -1;
	const c = collator.compare(a, b);
	return desc ? -c : c;
}

function compareBy(a: QueryRow, b: QueryRow, s: SortKey, text: (row: QueryRow) => string): number {
	const dir = s.desc ? -1 : 1;
	switch (s.key) {
		case 'due':
		case 'scheduled':
		case 'start':
		case 'created':
		case 'done':
			return compareText(a.task[s.key], b.task[s.key], s.desc);
		case 'priority':
			return dir * (PRIORITY_ORDER.indexOf(a.task.priority) - PRIORITY_ORDER.indexOf(b.task.priority));
		case 'status':
			return dir * (STATUS_KINDS.indexOf(statusKind(a.task.status)) - STATUS_KINDS.indexOf(statusKind(b.task.status)));
		case 'text':
			return compareText(text(a), text(b), s.desc);
		case 'note':
			return compareText(a.noteName, b.noteName, s.desc);
		case 'position':
			return dir * (a.noteIndex - b.noteIndex || a.task.line - b.task.line);
		default: {
			if (s.key.startsWith('field:')) {
				const field = s.key.slice('field:'.length);
				return compareFieldValues(fieldValue(a.task.fields, field), fieldValue(b.task.fields, field), s.desc, compareText);
			}
			const prop = s.key.slice('prop:'.length);
			return compareText(a.props.get(prop), b.props.get(prop), s.desc);
		}
	}
}

export function sortRows<R extends QueryRow>(rows: R[], keys: SortKey[], shown: ShownText = {}): R[] {
	// Sorting by text uses the words as shown, worked out once per task.
	const cache = new Map<QueryRow, string>();
	const text = (row: QueryRow): string => {
		let v = cache.get(row);
		if (v === undefined) cache.set(row, (v = shownWords(row.task.text, shown.hideTags)));
		return v;
	};
	return [...rows].sort((a, b) => {
		for (const k of keys) {
			const c = compareBy(a, b, k, text);
			if (c) return c;
		}
		return a.noteIndex - b.noteIndex || a.task.line - b.task.line;
	});
}

const DUE_BUCKET = labels({ overdue: 'dueBucket.overdue', today: 'dueBucket.today', next7: 'dueBucket.next7', later: 'dueBucket.later', none: 'dueBucket.none' });
const dueBuckets = (): string[] => [DUE_BUCKET.overdue, DUE_BUCKET.today, DUE_BUCKET.next7, DUE_BUCKET.later, DUE_BUCKET.none];

/** Note names that belong to more than one of these rows' notes, in different folders. */
function sharedNoteNames(rows: QueryRow[]): Set<string> {
	const pathOf = new Map<string, string>();
	const shared = new Set<string>();
	for (const { noteName, task } of rows) {
		const path = pathOf.get(noteName);
		if (path === undefined) pathOf.set(noteName, task.path);
		else if (path !== task.path) shared.add(noteName);
	}
	return shared;
}

function groupLabels(row: QueryRow, key: string, today: string, sharedNames: ReadonlySet<string>): string[] {
	const t = row.task;
	switch (key) {
		case 'note':
			// Labels tell groups apart, so notes that share a name go by path. A note name can't hold a
			// slash, so a path is never mistaken for another note.
			return [sharedNames.has(row.noteName) ? t.path.replace(/\.md$/, '') : row.noteName];
		case 'section':
			return [t.section ?? ''];
		case 'status':
			return [STATUS_LABELS[statusKind(t.status)]];
		case 'priority':
			return [PRIORITY_LABELS[t.priority]];
		case 'tag':
			// A task with several tags appears under each of them, once even if a tag is written twice.
			return t.tags.length ? [...new Set(t.tags)] : [''];
		case 'due':
			if (!t.due) return [DUE_BUCKET.none];
			if (t.due < today) return [DUE_BUCKET.overdue];
			if (t.due === today) return [DUE_BUCKET.today];
			return [t.due <= addDays(today, 7) ? DUE_BUCKET.next7 : DUE_BUCKET.later];
		case 'bases':
			return [row.baseGroup];
		default: {
			// A task with several values, or a list of links, appears under each of them.
			if (key.startsWith('field:')) {
				const items = fieldItems(t, key.slice('field:'.length));
				return items.length ? items : [''];
			}
			return [row.props.get(key.slice('prop:'.length)) ?? ''];
		}
	}
}

function groupOrder(key: string, groups: Map<string, { first: QueryRow }>): string[] {
	const labels = [...groups.keys()];
	const fixed = (order: readonly string[]) => labels.sort((a, b) => order.indexOf(a) - order.indexOf(b));
	switch (key) {
		case 'due':
			return fixed(dueBuckets());
		case 'priority':
			return fixed(PRIORITY_ORDER.map((p) => PRIORITY_LABELS[p]));
		case 'status':
			return fixed(STATUS_KINDS.map((k) => STATUS_LABELS[k]));
		case 'bases':
			return labels.sort((a, b) => (groups.get(a)?.first.baseGroupIndex ?? 0) - (groups.get(b)?.first.baseGroupIndex ?? 0));
		case 'note':
			return labels.sort((a, b) => (groups.get(a)?.first.noteIndex ?? 0) - (groups.get(b)?.first.noteIndex ?? 0));
		default:
			// Fields: numbers first and by value. Otherwise alphabetical. Empty last either way.
			if (key.startsWith('field:')) return labels.sort((a, b) => compareFieldValues(a, b, false, compareText));
			return labels.sort((a, b) => compareText(a, b, false));
	}
}

/** Filter, sort and group rows. Rows keep their sorted order inside each group. */
export function applyQuery<R extends QueryRow>(rows: R[], q: TaskQuery, today: string, shown: ShownText = {}): RowGroup<R>[] {
	const sorted = sortRows(
		rows.filter((r) => matches(r, q, today, shown)),
		q.sort,
		shown,
	);
	// From all the rows, so a filter or a first level doesn't change what a note is called.
	const sharedNames = q.group === 'note' || q.subgroup === 'note' ? sharedNoteNames(rows) : new Set<string>();
	const top = groupRows(sorted, q.group, today, sharedNames);
	// "No grouping" means none at all: its toolbar has no second-level control to explain one.
	if (q.group === 'none' || q.subgroup === 'none' || q.subgroup === q.group) return top;
	// A base without groups as the first level: the second level takes its place.
	if (top.length === 1 && top[0]?.label === null) return groupRows(top[0].rows, q.subgroup, today, sharedNames);
	return top.map((g) => {
		const subgroups = groupRows(g.rows, q.subgroup, today, sharedNames);
		// The second level found nothing to split by (a base without groups): leave the group whole.
		return subgroups.length === 1 && subgroups[0]?.label === null ? g : { ...g, subgroups };
	});
}

/** A group's id from its label: the built-in groups' labels are translated, so they go by their key. */
function groupIds(key: string): (label: string) => string {
	const names: Record<string, string> | null = key === 'status' ? STATUS_LABELS : key === 'priority' ? PRIORITY_LABELS : key === 'due' ? DUE_BUCKET : null;
	if (!names) return (label) => label;
	const ids = new Map(Object.entries(names).map(([id, label]) => [label, id]));
	return (label) => ids.get(label) ?? label;
}

/** One level of grouping. A single group with a null label means "not grouped". */
function groupRows<R extends QueryRow>(sorted: R[], key: string, today: string, sharedNames: ReadonlySet<string>): RowGroup<R>[] {
	if (key === 'none') return [{ label: null, id: '', rows: sorted }];
	const groups = new Map<string, { first: R; rows: R[] }>();
	for (const r of sorted) {
		for (const label of groupLabels(r, key, today, sharedNames)) {
			const g = groups.get(label);
			if (g) g.rows.push(r);
			else groups.set(label, { first: r, rows: [r] });
		}
	}
	// No base grouping configured: one unlabeled list.
	if (key === 'bases' && groups.size <= 1 && (groups.has('') || groups.size === 0)) {
		return [{ label: null, id: '', rows: sorted }];
	}
	const id = groupIds(key);
	return groupOrder(key, groups).map((label) => ({ label, id: id(label), rows: groups.get(label)?.rows ?? [] }));
}

export interface Summary {
	total: number;
	open: number;
	done: number;
	cancelled: number;
	overdue: number;
}

/** Counts for a set of rows: shown in group headers and the stats line. */
export function summarize(rows: Array<{ task: IndexedTask }>, today: string): Summary {
	const s: Summary = { total: rows.length, open: 0, done: 0, cancelled: 0, overdue: 0 };
	for (const { task } of rows) {
		const kind = statusKind(task.status);
		if (kind === 'done') s.done++;
		else if (kind === 'cancelled') s.cancelled++;
		else {
			s.open++;
			if (task.due && task.due < today) s.overdue++;
		}
	}
	return s;
}

/** "12 open · 3 overdue · 5 done (29%)" — cancelled tasks are left out of the percentage. */
export function formatSummary(s: Summary): string {
	const parts = [t('summary.open', { n: s.open })];
	if (s.overdue) parts.push(t('summary.overdue', { n: s.overdue }));
	const finished = s.open + s.done;
	if (s.done) parts.push(finished ? t('summary.donePercent', { n: s.done, percent: Math.round((100 * s.done) / finished) }) : t('summary.done', { n: s.done }));
	if (s.cancelled) parts.push(t('summary.cancelled', { n: s.cancelled }));
	return parts.join(' · ');
}

/** How many toolbar settings differ from the defaults (shown on the collapsed toolbar's button). */
export function activeQueryCount(q: TaskQuery): number {
	return [
		q.statuses.length > 0,
		q.priorities.length > 0,
		q.due !== 'any',
		q.doneWithinDays !== null,
		q.tags.length > 0,
		q.text.trim() !== '',
		q.sort.length > 0,
		q.group !== DEFAULT_QUERY.group,
		q.group !== 'none' && q.subgroup !== DEFAULT_QUERY.subgroup && q.subgroup !== q.group,
	].filter(Boolean).length + q.fields.length;
}
