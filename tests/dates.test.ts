// Date arithmetic shared by every view (query.ts addDays/daysBetween, calendar.ts isRealDate).
// Dates are plain YYYY-MM-DD days: the user's time zone must never change the answer, so the same
// checks also run in child processes with awkward time zones (review finding 17).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { addDays, daysBetween } from '../src/query.ts';
import { isRealDate } from '../src/calendar.ts';

const CASES: Array<[string, number, string]> = [
	['2026-03-01', -1, '2026-02-28'],
	['2028-03-01', -1, '2028-02-29'],
	['2026-02-28', 1, '2026-03-01'],
	['2028-02-28', 1, '2028-02-29'],
	['2026-12-31', 1, '2027-01-01'],
	['2027-01-01', -1, '2026-12-31'],
	['2011-12-29', 1, '2011-12-30'], // Samoa skipped this day locally
	['2026-10-25', 1, '2026-10-26'], // a European clock change
	['2026-11-01', 1, '2026-11-02'], // a North American clock change
	['0050-01-01', 1, '0050-01-02'], // years 0-99 stay as written
	['2026-06-15', 400, '2027-07-20'],
	['2026-06-15', -400, '2025-05-11'],
];

test('addDays: leap years, year ends, clock changes and early years', () => {
	for (const [from, n, want] of CASES) assert.equal(addDays(from, n), want, `${from} + ${n}`);
});

test('addDays and daysBetween agree', () => {
	for (const [from, n] of CASES) assert.equal(daysBetween(from, addDays(from, n)), n, `${from} + ${n}`);
});

test('isRealDate: real days only', () => {
	for (const d of ['2026-12-01', '2028-02-29', '2011-12-30', '2000-02-29']) assert.equal(isRealDate(d), true, d);
	for (const d of ['2026-11-31', '2026-02-29', '1900-02-29', '2026-13-01', '2026-00-10', '2026-1-1', '']) assert.equal(isRealDate(d), false, d);
});

test('the same answers in any time zone', () => {
	const script = `
		const { addDays, daysBetween } = await import(${JSON.stringify(new URL('../src/query.ts', import.meta.url).href)});
		const { isRealDate } = await import(${JSON.stringify(new URL('../src/calendar.ts', import.meta.url).href)});
		const cases = ${JSON.stringify(CASES)};
		console.log(JSON.stringify({ added: cases.map(([d, n]) => addDays(d, n)), between: cases.map(([d, n]) => daysBetween(d, addDays(d, n))), real: isRealDate('2011-12-30') }));
	`;
	for (const tz of ['UTC', 'Pacific/Apia', 'America/Sao_Paulo', 'Pacific/Kiritimati', 'America/Los_Angeles', 'Asia/Kolkata']) {
		const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ: tz }, encoding: 'utf8' });
		const got = JSON.parse(out) as { added: string[]; between: number[]; real: boolean };
		assert.deepEqual(got.added, CASES.map(([, , want]) => want), tz);
		assert.deepEqual(got.between, CASES.map(([, n]) => n), tz);
		assert.equal(got.real, true, `${tz}: 2011-12-30 is a real day`);
	}
});
