// Durations in field values: what reads as one, what doesn't, and the order they sort in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskLine } from '../src/parser.ts';
import { compareFieldValues, DURATION_WORDS, fieldChoices, fieldDuration, fieldNumber, matchesFieldFilter } from '../src/fields.ts';
import { sortRows, type QueryRow } from '../src/query.ts';

const S = 1;
const MIN = 60;
const H = 3600;
const D = 24 * H;
const W = 7 * D;
const MO = 30 * D;
const Y = 365 * D;
const SECONDS: Record<string, number> = { y: Y, mo: MO, w: W, d: D, h: H, m: MIN, s: S };

const check = (cases: Array<[string, number | null]>) => {
	for (const [value, want] of cases) assert.equal(fieldDuration(value), want, JSON.stringify(value));
};

let lineNo = 0;
function row(line: string): QueryRow & { id: string } {
	const parsed = parseTaskLine(line);
	assert.ok(parsed, line);
	const task = { ...parsed, path: 'A.md', line: lineNo++, depth: 0, children: [] };
	return { id: task.text, task, noteIndex: 0, noteName: 'A', baseGroup: '', baseGroupIndex: 0, props: new Map() };
}
const sorted = (rows: Array<QueryRow & { id: string }>, key: string, desc = false) => sortRows(rows, [{ key, desc }]).map((r) => r.id);

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
// The view's text order: empty values last both ways, the rest by the collator.
const text = (a: string | undefined, b: string | undefined, desc: boolean) => {
	if (!a || !b) return (a ? -1 : 0) + (b ? 1 : 0);
	return desc ? collator.compare(b, a) : collator.compare(a, b);
};
const cmp = (a: string, b: string, desc = false) => compareFieldValues(a, b, desc, text);

// A small seeded generator, so a failure names a case that can be run again.
function rng(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (s + 0x6d2b79f5) >>> 0;
		let t = s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// --- Positive: what reads as a duration ---

test('every Dataview unit word, in any case, with or without a space', () => {
	for (const [word, unit] of Object.entries(DURATION_WORDS)) {
		const want = 3 * (SECONDS[unit] ?? NaN);
		for (const v of [`3${word}`, `3 ${word}`, `3${word.toUpperCase()}`, `3 ${word[0]?.toUpperCase()}${word.slice(1)}`]) {
			assert.equal(fieldDuration(v), want, v);
		}
	}
	// Singular and plural both, for every long word.
	check([['1 year', Y], ['1 month', MO], ['1 week', W], ['1 day', D], ['1 hour', H], ['1 minute', MIN], ['1 second', S]]);
});

test('Dataview forms: several parts, spaces, commas, decimals, repeats', () => {
	check([
		['1h 30m', H + 30 * MIN],
		['1h30m', H + 30 * MIN],
		['1hr30min', H + 30 * MIN],
		['1h, 30m', H + 30 * MIN],
		['1h,30m', H + 30 * MIN],
		['1h ,30m', H + 30 * MIN],
		['1 hour, 30 minutes, 15 seconds', H + 30 * MIN + 15],
		['1 d 1 h', D + H],
		['2 weeks 3 days', 2 * W + 3 * D],
		['1y 2mo 3w 4d 5h 6m 7s', Y + 2 * MO + 3 * W + 4 * D + 5 * H + 6 * MIN + 7],
		['1.5h', 1.5 * H],
		['0.25 days', 0.25 * D],
		// Out of order and repeated parts add up, as in Dataview.
		['30m 1h', H + 30 * MIN],
		['1h 1h', 2 * H],
		['0h', 0],
		['0 minutes', 0],
		// Whitespace around and inside.
		['  2h  ', 2 * H],
		['2 h\n', 2 * H],
		['1\th', H],
		['1h 30m', H + 30 * MIN],
		[' 2h ', 2 * H],
	]);
});

test('ISO 8601 / RFC 5545: each designator alone, all together, fractions, case', () => {
	check([
		['P1Y', Y],
		['P1M', MO],
		['P1W', W],
		['P1D', D],
		['PT1H', H],
		['PT1M', MIN],
		['PT1S', S],
		['P1Y2M3W4DT5H6M7S', Y + 2 * MO + 3 * W + 4 * D + 5 * H + 6 * MIN + 7],
		['P1DT6H', D + 6 * H],
		['P1W2D', W + 2 * D],
		['PT1H30M', H + 30 * MIN],
		['PT1H30M15.5S', H + 30 * MIN + 15.5],
		['PT90M', 90 * MIN],
		['PT0.5H', 0.5 * H],
		['PT0,5H', 0.5 * H],
		['P0,5D', 0.5 * D],
		['P0D', 0],
		['PT0S', 0],
		['pt1h30m', H + 30 * MIN],
		['Pt1H', H],
		['P1w', W],
		[' P2W ', 2 * W],
	]);
	// M before T is months, after T minutes.
	assert.notEqual(fieldDuration('P1M'), fieldDuration('PT1M'));
});

// --- Negative: what stays text (or a number) ---

test('ISO look-alikes that are not durations', () => {
	check([
		['P', null],
		['PT', null],
		['p', null],
		['P1DT', null],
		['P1H', null], // hours need T
		['P1S', null],
		['PT1D', null], // days can't follow T
		['PT1W', null],
		['PT1Y', null],
		['PT30M1H', null], // out of order
		['PT1M30M', null], // repeated
		['P1D1Y', null],
		['P1.5', null],
		['P.5D', null],
		['P5.D', null],
		['P1,5,5D', null],
		['PT1H 30M', null],
		['P 1D', null],
		['-PT1H', null],
		['+PT1H', null],
		['P-1D', null],
		['PT1H.', null],
		['P1DT1H1', null],
		['XP1D', null],
		['P1D!', null],
	]);
});

test('Dataview look-alikes that are not durations', () => {
	check([
		['', null],
		['   ', null],
		['h', null],
		['hours', null],
		['h1', null],
		['2', null], // a number, not a duration
		['30', null],
		['1 hour 30', null],
		['2h,', null],
		['2 hours,', null],
		['1h,,30m', null],
		['1h and 30m', null],
		['2 hours ago', null],
		['30m run', null],
		['2hx', null],
		['2hh', null],
		['5mon', null],
		['2ms', null],
		['2km', null],
		['5min.', null],
		['1h.', null],
		['.5h', null],
		['5.h', null],
		['1.5.2h', null],
		['1e3h', null],
		['1_000h', null],
		['1,000h', null],
		['-1h', null],
		['+1h', null],
		['~2h', null],
		['2h?', null],
		['1d-1h', null],
		['2:30', null],
		['02:30:00', null],
		['a2h', null],
		['2h a', null],
		['👍2h', null],
		['2h👍', null],
		['１h', null], // fullwidth digit
		['٣h', null], // Arabic-Indic digit
		['2 heures', null],
		['[[2h]]', null],
	]);
});

test('Infinity is neither a number nor a duration', () => {
	const digits = '9'.repeat(400);
	assert.equal(fieldNumber(digits), null);
	assert.equal(fieldNumber(`-${digits}`), null);
	assert.equal(fieldNumber(`$${digits}`), null);
	assert.equal(fieldDuration(`${digits}h`), null);
	assert.equal(fieldDuration(`P${digits}D`), null);
	assert.equal(fieldDuration(`1h ${digits}s`), null);
	// Large but finite still reads.
	assert.equal(fieldNumber('9'.repeat(300)), Number('9'.repeat(300)));
	assert.equal(fieldDuration('99999999999999999999h'), Number('99999999999999999999') * H);
});

// --- Sorting ---

test('sort: numbers, then durations by length, then text, empty last; descending reverses all but empty', () => {
	const rows = [
		row('- [ ] text [e:: someday]'),
		row('- [ ] day [e:: P1D]'),
		row('- [ ] none'),
		row('- [ ] min [e:: 1m]'),
		row('- [ ] neg [e:: -3]'),
		row('- [ ] hour [e:: about an hour]'),
		row('- [ ] big [e:: 1,000]'),
		row('- [ ] zero [e:: 0h]'),
		row('- [ ] month [e:: P1M]'),
		row('- [ ] weeks [e:: 4 weeks]'),
	];
	// `about an hour` isn't a duration: text, before `someday` in collator order.
	assert.deepEqual(sorted(rows, 'field:e'), ['neg', 'big', 'zero', 'min', 'day', 'weeks', 'month', 'hour', 'text', 'none']);
	assert.deepEqual(sorted(rows, 'field:e', true), ['text', 'hour', 'month', 'weeks', 'day', 'min', 'zero', 'big', 'neg', 'none']);
});

test('sort: round brackets are a field, so (estimate:: 2h) sorts as a duration', () => {
	const rows = [row('- [ ] b (estimate:: 2h)'), row('- [ ] a [estimate:: PT30M]'), row('- [ ] c (estimate:: P1D)')];
	assert.deepEqual(sorted(rows, 'field:estimate'), ['a', 'b', 'c']);
});

test('sort: equal lengths written differently keep one order, whatever the note order', () => {
	const values = ['PT90M', '1h 30m', '90 minutes', 'PT1H30M', '1.5h', '5400s'];
	const first = sorted(values.map((v, i) => row(`- [ ] ${i} [e:: ${v}]`)), 'field:e');
	const r = rng(11);
	for (let n = 0; n < 50; n++) {
		const shuffled = values.map((v) => ({ v, k: r() })).sort((a, b) => a.k - b.k).map(({ v }) => v);
		const ids = sorted(shuffled.map((v) => row(`- [ ] ${values.indexOf(v)} [e:: ${v}]`)), 'field:e');
		assert.deepEqual(ids, first, shuffled.join(' | '));
	}
});

test('compareFieldValues is a consistent order on numbers, durations and text', () => {
	const pool = [
		'', '0', '-1', '2', '10', '1,000', '$5', '-$4', '9'.repeat(400),
		'0h', '30s', '1m', 'PT1M', '60s', '1h', 'PT1H', '60m', '1h 30m', 'PT90M', '1.5h', 'P1D', '24h', 'P1W', 'P1M', '30 days', 'P4W', 'P1Y', '1 yr',
		'P', 'PT', '2h,', 'soon', 'Soon', 'later', '(1h)', '🏠', '[[Plan]]', '2:30',
	];
	for (const desc of [false, true]) {
		for (const a of pool) {
			assert.equal(Math.sign(cmp(a, a, desc)), 0, `${a} vs itself`);
			for (const b of pool) {
				const ab = cmp(a, b, desc);
				const ba = cmp(b, a, desc);
				assert.ok(!Number.isNaN(ab), `NaN: ${a} vs ${b}`);
				assert.equal(Math.sign(ab), -Math.sign(ba) || 0, `antisymmetry: ${a} vs ${b} (${desc ? 'desc' : 'asc'})`);
				for (const c of pool) {
					if (ab <= 0 && cmp(b, c, desc) <= 0) assert.ok(cmp(a, c, desc) <= 0, `transitivity: ${a} ≤ ${b} ≤ ${c} (${desc ? 'desc' : 'asc'})`);
				}
			}
		}
	}
});

test('compareFieldValues on random values: no NaN, one order whatever the input order', () => {
	const r = rng(7);
	const pick = <T>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
	const num = () => String(Math.floor(r() * 1000) / (r() < 0.3 ? 10 : 1));
	const words = Object.keys(DURATION_WORDS);
	const gen = (): string => {
		switch (Math.floor(r() * 6)) {
			case 0:
				return num();
			case 1:
				return Array.from({ length: 1 + Math.floor(r() * 3) }, () => `${num()}${pick(['', ' '])}${pick(words)}`).join(pick([' ', ', ', '']));
			case 2:
				return `P${r() < 0.5 ? `${num()}D` : ''}T${num()}H`;
			case 3:
				return `PT${num()}M`;
			case 4:
				return pick(['', 'soon', 'P', 'PT', '2h,', 'x2h', '🏠']);
			default:
				return Array.from({ length: Math.floor(r() * 4) }, () => pick(['1', 'h', 'P', 'T', 'M', ' ', ',', '.', 'd'])).join('');
		}
	};
	for (let round = 0; round < 40; round++) {
		const values = Array.from({ length: 25 }, gen);
		for (const desc of [false, true]) {
			const once = [...values].sort((a, b) => cmp(a, b, desc));
			const again = [...values].reverse().sort((a, b) => cmp(a, b, desc));
			// Values that compare equal may differ in place; their ranks may not.
			assert.deepEqual(once.map((v) => [fieldNumber(v), fieldDuration(v)]), again.map((v) => [fieldNumber(v), fieldDuration(v)]), values.join(' | '));
			for (let i = 1; i < once.length; i++) assert.ok(cmp(once[i - 1] ?? '', once[i] ?? '', desc) <= 0, `${once[i - 1]} before ${once[i]}`);
		}
	}
});

// --- Elsewhere the comparison is used ---

test('toolbar choices list durations in order of length', () => {
	const tasks = ['P1D', '2h', 'PT30M', 'soon', '3', '45s'].map((v) => row(`- [ ] t [e:: ${v}]`).task);
	const [choice] = fieldChoices(tasks, ['e']);
	assert.deepEqual(choice?.values, ['3', '45s', 'PT30M', '2h', 'P1D', 'soon']);
});

test('the between filter takes numbers only: durations never match it', () => {
	const t = row('- [ ] t [e:: PT1H]').task;
	assert.equal(matchesFieldFilter(t, { key: 'e', op: 'range', min: 0, max: null }), false);
	assert.equal(matchesFieldFilter(row('- [ ] t [e:: 60]').task, { key: 'e', op: 'range', min: 0, max: null }), true);
	assert.equal(matchesFieldFilter(t, { key: 'e', op: 'contains', text: 'pt1' }), true);
	assert.equal(matchesFieldFilter(t, { key: 'e', op: 'any', values: ['PT1H'] }), true);
	assert.equal(matchesFieldFilter(t, { key: 'e', op: 'any', values: ['1h'] }), false, 'any-of matches the value as written');
});

// --- Speed: the readers stay linear on long, almost-matching values ---

test('long values read quickly', () => {
	const inputs = [
		`${'1h '.repeat(20000)}x`,
		`${'1h'.repeat(20000)}x`,
		`P${'1'.repeat(50000)}X`,
		`PT${'1.'.repeat(25000)}`,
		`${'1 '.repeat(25000)}z`,
		`${'1'.repeat(50000)}h`,
		`${'1h, '.repeat(20000)},`,
		`${'9'.repeat(50000)}`,
	];
	const start = performance.now();
	for (const v of inputs) {
		fieldDuration(v);
		fieldNumber(v);
	}
	assert.ok(performance.now() - start < 1000, `took ${Math.round(performance.now() - start)} ms`);
});
