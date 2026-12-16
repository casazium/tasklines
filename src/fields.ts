// Dataview inline fields as values to sort, group and filter by. Pure: no DOM, no Obsidian runtime.

/**
 * Dataview keys Tasklines reads into its own columns (dates, priority, the repeat rule), with their
 * own editors. They never get a field column or a field edit. Every other key does, including
 * `id`, `dependsOn` and `blockedBy`: ids the Tasks rules can't use, and `blockedBy`, are read by
 * nothing else, so a column is the only place they show.
 */
export const FIELDS_WITH_OWN_COLUMNS: ReadonlySet<string> = new Set(['due', 'scheduled', 'start', 'created', 'completion', 'cancelled', 'priority', 'repeat']);

/**
 * A field filter in the toolbar. Filters on different fields all apply; values inside one are any-of.
 * One not filled in yet (no values, no text, no bounds) lets every task through, so the toolbar
 * can keep it while you finish it.
 */
export type FieldFilter =
	/** The value is one of these (each link counts on its own when the value is a list of links). */
	| { key: string; op: 'any'; values: string[] }
	/** The task has a non-empty value, or has none. */
	| { key: string; op: 'has' | 'missing' }
	/** Some value contains this text, ignoring case and emoji variation selectors. */
	| { key: string; op: 'contains'; text: string }
	/** Some value is a number between these bounds (inclusive); a missing bound is open. */
	| { key: string; op: 'range'; min: number | null; max: number | null };

export const FIELD_FILTER_OPS = ['any', 'has', 'missing', 'contains', 'range'] as const;

/** At most this many field filters, and values in one, are read from a .base file. */
const MAX_FIELD_FILTERS = 10;
const MAX_FILTER_VALUES = 50;

/**
 * A task's own value for an inline field. `fields` is a plain object, so a key such as
 * `constructor` would otherwise find Object's.
 */
export function fieldValue(fields: Record<string, string>, key: string): string | undefined {
	return Object.prototype.hasOwnProperty.call(fields, key) ? fields[key] : undefined;
}

/** Every value a task has for a field, in line order: several when the key repeats. Empty values included. */
export function fieldValues(task: { fields: Record<string, string>; fieldLists?: Record<string, string[]> }, key: string): string[] {
	const lists = task.fieldLists;
	if (lists && Object.prototype.hasOwnProperty.call(lists, key)) return lists[key] ?? [];
	const v = fieldValue(task.fields, key);
	return v === undefined ? [] : [v];
}

// A plain number, optionally signed, with one currency symbol and `,` thousands separators:
// `12`, `-3.5`, `$1,200`, `€ 5`. A decimal comma (`1,5`) stays text: it can't be told from thousands.
const NUMBER_VALUE = /^([-+]?)\s*[$€£¥]?\s*([-+]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/u;

/** A field value as a number, or null when it isn't one (or is too long to be a finite one). */
export function fieldNumber(value: string): number | null {
	const m = NUMBER_VALUE.exec(value.trim());
	if (!m || (m[1] && m[2])) return null;
	const n = Number(`${m[3]?.replace(/,/g, '') ?? ''}${m[4] ?? ''}`);
	// Hundreds of digits read as Infinity, and Infinity - Infinity would make the sort's compare NaN.
	if (!Number.isFinite(n)) return null;
	return (m[1] || m[2]) === '-' ? -n : n;
}

type DurationUnit = 'y' | 'mo' | 'w' | 'd' | 'h' | 'm' | 's';

// Seconds in each unit. A month and a year use Dataview's (Luxon's) casual lengths, 30 and 365
// days: only for ordering, never for date arithmetic.
const DAY = 86400;
const UNIT_SECONDS: Readonly<Record<DurationUnit, number>> = { y: 365 * DAY, mo: 30 * DAY, w: 7 * DAY, d: DAY, h: 3600, m: 60, s: 1 };

// ISO 8601 / RFC 5545: `P2W`, `P1DT6H`, `PT1H30M`, `PT0.5H`. Upper or lower case. Every part is
// optional, but at least one must be there, and a `T` needs a time part after it.
const ISO_DURATION = /^P(?:(\d+(?:[.,]\d+)?)Y)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/iu;
const ISO_UNITS: readonly DurationUnit[] = ['y', 'mo', 'w', 'd', 'h', 'm', 's'];

/** The unit words of Dataview's forms. `m` is minutes and `mo` months, as in Dataview. */
export const DURATION_WORDS: Readonly<Record<string, DurationUnit>> = {
	y: 'y', yr: 'y', yrs: 'y', year: 'y', years: 'y',
	mo: 'mo', mos: 'mo', month: 'mo', months: 'mo',
	w: 'w', wk: 'w', wks: 'w', week: 'w', weeks: 'w',
	d: 'd', day: 'd', days: 'd',
	h: 'h', hr: 'h', hrs: 'h', hour: 'h', hours: 'h',
	m: 'm', min: 'm', mins: 'm', minute: 'm', minutes: 'm',
	s: 's', sec: 's', secs: 's', second: 's', seconds: 's',
};

// Dataview's forms: `2h`, `30m`, `1h 30m`, `1h30m`, `2 days`, `1 hour, 30 minutes`. One part per
// match, with the comma or spaces after it. The words come from DURATION_WORDS, longest first, so
// the two can't disagree. Every part starts with a digit, so a word that runs on into more letters
// (`2hx`, `5mon`) leaves text no part matches, and the value isn't a duration.
const SHORT_PART = new RegExp(
	`(\\d+(?:\\.\\d+)?)\\s*(${Object.keys(DURATION_WORDS).sort((a, b) => b.length - a.length).join('|')})\\s*,?\\s*`,
	'iuy',
);

/**
 * A field value as a length of time in seconds, or null when it isn't a duration: ISO 8601 /
 * RFC 5545 (`PT1H30M`, `P2W`) or Dataview's forms (`1h 30m`, `2 days`). Parts repeat and add up
 * (`1h 1h`), as in Dataview. For sorting only.
 */
export function fieldDuration(value: string): number | null {
	const v = value.trim();
	if (!v) return null;
	let total = 0;
	const iso = ISO_DURATION.exec(v);
	if (iso) {
		if (/T$/iu.test(v) || v.length === 1) return null;
		ISO_UNITS.forEach((unit, i) => {
			const part = iso[i + 1];
			if (part) total += Number(part.replace(',', '.')) * UNIT_SECONDS[unit];
		});
	} else {
		// A part takes the comma after it, so `2h,` would pass: a list has to end in a part.
		if (/,\s*$/u.test(v)) return null;
		for (let at = 0; at < v.length; at = SHORT_PART.lastIndex) {
			SHORT_PART.lastIndex = at;
			const m = SHORT_PART.exec(v);
			const unit = m ? DURATION_WORDS[(m[2] ?? '').toLowerCase()] : undefined;
			if (!m || !unit) return null;
			total += Number(m[1]) * UNIT_SECONDS[unit];
		}
	}
	// Hundreds of digits read as Infinity, as for numbers.
	return Number.isFinite(total) ? total : null;
}

const WIKILINK = '\\[\\[[^\\]]*\\]\\]';
const MD_LINK = '\\[[^\\[\\]]*\\]\\([^()]*\\)';
const ONE_LINK = new RegExp(`${WIKILINK}|${MD_LINK}`, 'gu');

/**
 * Where a link points: a wikilink's note (`[[A#Heading|alias]]` → `A`), or a Markdown link's
 * address. Two links to the same place group and filter as one.
 */
export function linkTarget(link: string): string {
	if (link.startsWith('[[')) return link.slice(2, -2).split('|')[0]?.split('#')[0]?.trim() ?? '';
	const m = /\]\(([^()]*)\)$/u.exec(link);
	return (m?.[1] ?? '').trim();
}

/**
 * The items a field value stands for, for grouping and any-of filters: each link's target when the
 * value is only a list of links, otherwise the value itself. Commas never split other values
 * (`1,000`, free text).
 */
export function valueItems(value: string): string[] {
	const v = value.trim();
	if (!v) return [];
	// Only links when nothing but spaces and commas is left between them. (A single pattern for
	// "links separated by optional commas" backtracks exponentially on a long list ending in text.)
	const links = v.match(ONE_LINK) ?? [];
	if (!links.length || !/^[\s,]*$/u.test(v.replace(ONE_LINK, ''))) return [v];
	return links.map(linkTarget).filter(Boolean);
}

/** All items of a task's values for a field, without repeats, in line order. Empty when it has none. */
export function fieldItems(task: { fields: Record<string, string>; fieldLists?: Record<string, string[]> }, key: string): string[] {
	return [...new Set(fieldValues(task, key).flatMap(valueItems))];
}

/** Text compared without case and without emoji variation selectors (U+FE0E, U+FE0F). */
export function foldText(text: string): string {
	return text.replace(/[︎️]/gu, '').toLowerCase();
}

/** Whether a task passes one field filter. */
export function matchesFieldFilter(task: { fields: Record<string, string>; fieldLists?: Record<string, string[]> }, f: FieldFilter): boolean {
	const values = fieldValues(task, f.key).filter((v) => v.trim() !== '');
	switch (f.op) {
		case 'has':
			return values.length > 0;
		case 'missing':
			return values.length === 0;
		case 'contains': {
			const needle = foldText(f.text.trim());
			return !needle || values.some((v) => foldText(v).includes(needle));
		}
		case 'any': {
			if (!f.values.length) return true;
			const want = new Set(f.values.map(foldText));
			return values.flatMap(valueItems).some((item) => want.has(foldText(item)));
		}
		case 'range':
			if (f.min === null && f.max === null) return true;
			return values.some((v) => {
				const n = fieldNumber(v);
				return n !== null && (f.min === null || n >= f.min) && (f.max === null || n <= f.max);
			});
	}
}

/** `field:<key>`, with a key as the parser reads one (trimmed, lower case). */
export function isFieldKey(key: string): boolean {
	if (!key.startsWith('field:')) return false;
	return isFieldName(key.slice('field:'.length));
}

function isFieldName(field: string): boolean {
	// Marks too: lower-casing can add one (`İ` becomes `i̇`).
	return /^[\p{L}\p{M}\p{N}_ -]+$/u.test(field) && field.trim() === field && field === field.toLowerCase();
}

/** Field filters read from a .base file; anything malformed is dropped. */
export function normalizeFieldFilters(raw: unknown): FieldFilter[] {
	if (!Array.isArray(raw)) return [];
	const out: FieldFilter[] = [];
	for (const item of raw) {
		if (out.length >= MAX_FIELD_FILTERS) break;
		if (!item || typeof item !== 'object') continue;
		const r = item as Record<string, unknown>;
		if (typeof r.key !== 'string' || !isFieldName(r.key)) continue;
		const key = r.key;
		switch (r.op) {
			case 'has':
			case 'missing':
				out.push({ key, op: r.op });
				break;
			case 'contains':
				out.push({ key, op: 'contains', text: typeof r.text === 'string' ? r.text : '' });
				break;
			case 'any': {
				const values = Array.isArray(r.values) ? [...new Set(r.values.filter((v): v is string => typeof v === 'string' && v.trim() !== ''))].slice(0, MAX_FILTER_VALUES) : [];
				out.push({ key, op: 'any', values });
				break;
			}
			case 'range': {
				const bound = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
				out.push({ key, op: 'range', min: bound(r.min), max: bound(r.max) });
				break;
			}
		}
	}
	return out;
}

/** A value's place among kinds (0 number, 1 duration, 2 text) and its size within its kind. */
function fieldRank(value: string): [number, number] {
	const n = fieldNumber(value);
	if (n !== null) return [0, n];
	const d = fieldDuration(value);
	return d !== null ? [1, d] : [2, 0];
}

/**
 * Field values: numbers, then durations, then text. Numbers by value, durations by length, text by
 * `text`, and equal durations written differently (`PT90M`, `1h 30m`) by `text`. Empty values last
 * in both directions.
 */
export function compareFieldValues(a: string | undefined, b: string | undefined, desc: boolean, text: (a: string | undefined, b: string | undefined, desc: boolean) => number): number {
	// Ranking first keeps the order consistent: the collator alone reads `1,000` as 1 then 000,
	// which would disagree with the numbers and make the result depend on input order.
	if (!a || !b) return text(a, b, desc);
	const [ka, va] = fieldRank(a);
	const [kb, vb] = fieldRank(b);
	if (ka !== kb) return (ka - kb) * (desc ? -1 : 1);
	if (ka === 0) return desc ? vb - va : va - vb;
	if (ka === 1 && va !== vb) return desc ? vb - va : va - vb;
	return text(a, b, desc);
}

type FieldTask = { fields: Record<string, string>; fieldLists?: Record<string, string[]>; fieldNames?: Record<string, string> };

/** A field the toolbar offers, with the values found for it (for "is any of"). */
export interface FieldChoice {
	key: string;
	/** The key as most tasks spell it (`dependsOn`), for labels. */
	label: string;
	/** The most common items, at most `limit`, in value order (numbers first). */
	values: string[];
}

/** Choices for these field keys from the tasks' values: each field's most common items. */
export function fieldChoices(tasks: Iterable<FieldTask>, keys: string[], limit = 30): FieldChoice[] {
	const counts = new Map<string, Map<string, number>>(keys.map((k) => [k, new Map()]));
	const spellings = new Map<string, Map<string, number>>(keys.map((k) => [k, new Map()]));
	for (const t of tasks) {
		for (const [key, seen] of counts) for (const item of fieldItems(t, key)) seen.set(item, (seen.get(item) ?? 0) + 1);
		for (const [key, seen] of spellings) {
			if (!Object.prototype.hasOwnProperty.call(t.fields, key)) continue;
			const name = (t.fieldNames && Object.prototype.hasOwnProperty.call(t.fieldNames, key) ? t.fieldNames[key] : undefined) ?? key;
			seen.set(name, (seen.get(name) ?? 0) + 1);
		}
	}
	const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
	const text = (a: string | undefined, b: string | undefined) => collator.compare(a ?? '', b ?? '');
	return keys.map((key) => {
		const seen = counts.get(key) ?? new Map<string, number>();
		const common = [...seen].sort((a, b) => b[1] - a[1] || text(a[0], b[0])).slice(0, limit).map(([v]) => v);
		// The most common spelling; a tie goes to the first in code-point order, so it doesn't depend on note order.
		const label = [...(spellings.get(key) ?? [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))[0]?.[0] ?? key;
		return { key, label, values: common.sort((a, b) => compareFieldValues(a, b, false, text)) };
	});
}
