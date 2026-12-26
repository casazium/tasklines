// Totals of an inline field for group headings and the line above the table. Pure: no DOM, no Obsidian runtime.

import { fieldDuration, fieldNumber, fieldValues } from './fields.ts';
import { t } from './i18n.ts';

type FieldTask = { fields: Record<string, string>; fieldLists?: Record<string, string[]> };

/** What a value adds up with: plain numbers, one currency (its symbol), or durations. */
type Kind = 'number' | 'duration' | '$' | '€' | '£' | '¥';

interface Amount {
	kind: Kind;
	/** The number, or a duration's seconds. */
	n: number;
	/** Digits after the decimal point, as written. */
	decimals: number;
}

/** Fractions longer than this are rounded in a total. */
const MAX_DECIMALS = 6;

/** A field value as something that can be added, or null when it's text. */
function amount(value: string): Amount | null {
	const n = fieldNumber(value);
	if (n !== null) {
		const symbol = /[$€£¥]/u.exec(value)?.[0] as Kind | undefined;
		return { kind: symbol ?? 'number', n, decimals: Math.min(MAX_DECIMALS, /\.(\d+)\s*$/u.exec(value)?.[1]?.length ?? 0) };
	}
	const seconds = fieldDuration(value);
	return seconds === null ? null : { kind: 'duration', n: seconds, decimals: 0 };
}

/** Whether any of these values can be added up, so its field is worth offering as a total. */
export function canTotal(values: string[]): boolean {
	return values.some((v) => amount(v) !== null);
}

// Making a formatter is slow next to using one, and a view can have thousands of headings.
const formatters = new Map<string, Intl.NumberFormat>();

/** `n` the way field values are read (`1,200.5`), whatever the language: a decimal comma isn't read as a number. */
function formatNumber(n: number, minDigits = 0, maxDigits = 0): string {
	const id = `${minDigits} ${maxDigits}`;
	let f = formatters.get(id);
	if (!f) formatters.set(id, (f = new Intl.NumberFormat('en-US', { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits })));
	return f.format(n);
}

/** A total as shown: `14.5`, `$1,355.50`, `12h 30m`. */
function formatTotal(kind: Kind, sum: number, decimals: number): string {
	if (kind === 'duration') return formatDuration(sum);
	const digits = kind !== 'number' && decimals ? Math.max(2, decimals) : decimals;
	const text = formatNumber(Math.abs(sum), kind === 'number' ? 0 : digits, digits);
	// Rounding can leave nothing: no "-0".
	const minus = sum < 0 && /[1-9]/u.test(text) ? '-' : '';
	return `${minus}${kind === 'number' ? '' : kind}${text}`;
}

/** Hours, minutes and seconds. Never days: whether a day of work is 8 hours or 24 is the reader's to say. */
function formatDuration(seconds: number): string {
	const s = Math.round(seconds);
	const parts: string[] = [];
	const [h, m, sec] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
	if (h) parts.push(t('duration.hours', { n: formatNumber(h) }));
	if (m || !s) parts.push(t('duration.minutes', { n: m }));
	if (sec) parts.push(t('duration.seconds', { n: sec }));
	return parts.join(' ');
}

export interface FieldTotals {
	/** "estimate: 14.5" for each field these tasks have an amount for. */
	of(tasks: Iterable<FieldTask>): string[];
	/** The same for every task in the view, saying how many values were left out. */
	overall: string[];
}

/**
 * Totals for `fields` over a view's tasks (each task once). A field's kind is settled once from
 * all of them, so every heading adds up the same thing: the most common kind, and on a tie plain
 * numbers, then money, then durations. Currencies never mix. With only one currency in the field,
 * plain numbers count with it.
 */
export function fieldTotals(tasks: FieldTask[], fields: Array<{ key: string; label: string }>): FieldTotals {
	const read = new Map<string, Amount | null>();
	const amounts = (task: FieldTask, key: string) =>
		fieldValues(task, key)
			.filter((v) => v.trim() !== '')
			.map((v) => {
				let a = read.get(v);
				if (a === undefined) read.set(v, (a = amount(v)));
				return a;
			});

	const rules = fields.flatMap(({ key, label }) => {
		const seen = new Map<Kind, number>();
		for (const task of tasks) for (const a of amounts(task, key)) if (a) seen.set(a.kind, (seen.get(a.kind) ?? 0) + 1);
		const currencies = [...seen.keys()].filter((k) => k !== 'number' && k !== 'duration');
		const only = currencies.length === 1 ? currencies[0] : undefined;
		if (only) {
			seen.set(only, (seen.get(only) ?? 0) + (seen.get('number') ?? 0));
			seen.delete('number');
		}
		const place = (k: Kind) => ['number', '$', '€', '£', '¥', 'duration'].indexOf(k);
		const kind = [...seen].sort((a, b) => b[1] - a[1] || place(a[0]) - place(b[0]))[0]?.[0];
		return kind ? [{ key, label, kind, adds: (a: Amount) => a.kind === kind || (kind === only && a.kind === 'number') }] : [];
	});

	const add = (of: Iterable<FieldTask>, rule: (typeof rules)[number]) => {
		let sum = 0;
		let decimals = 0;
		let added = 0;
		let leftOut = 0;
		for (const task of of) {
			for (const a of amounts(task, rule.key)) {
				if (!a || !rule.adds(a)) {
					leftOut++;
					continue;
				}
				sum += a.n;
				decimals = Math.max(decimals, a.decimals);
				added++;
			}
		}
		return { added, leftOut, words: { field: rule.label, total: formatTotal(rule.kind, sum, decimals) } };
	};

	return {
		of: (group) => {
			const list = [...group];
			return rules.map((r) => add(list, r)).filter((x) => x.added > 0).map((x) => t('summary.fieldTotal', x.words));
		},
		overall: rules.map((r) => {
			const x = add(tasks, r);
			return x.leftOut ? t('summary.fieldTotalPartial', { ...x.words, n: x.leftOut }) : t('summary.fieldTotal', x.words);
		}),
	};
}
