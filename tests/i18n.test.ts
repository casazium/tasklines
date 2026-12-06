// Localization: the string tables, the language choice, and English as the fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { currentLanguage, labels, languageFor, setLanguage, t, TABLES, tn } from '../src/i18n.ts';
import { en } from '../src/locales/en.ts';
import { describePlan, describeSummary, planBulk, summarize } from '../src/bulk.ts';
import { formatSummary } from '../src/query.ts';
import { shortDate } from '../src/timeline.ts';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const english = en as Record<string, string>;

test('every translation uses English keys and the same placeholders', () => {
	for (const [code, table] of Object.entries(TABLES)) {
		for (const [key, text] of Object.entries(table)) {
			assert.ok(key in en, `${code}: ${key} is not an English key`);
			// A counted phrase may leave out {n} in one form ("一个任务"), but adds no other placeholder.
			const want = placeholders(english[key] ?? '');
			const got = placeholders(text ?? '');
			assert.deepEqual(got.filter((p) => !want.includes(p)), [], `${code}: ${key} has a placeholder English doesn't`);
			assert.deepEqual(want.filter((p) => p !== 'n' && !got.includes(p)), [], `${code}: ${key} drops a placeholder`);
		}
	}
});

test('a translation gives every counted phrase an .other form', () => {
	for (const [code, table] of Object.entries(TABLES)) {
		for (const key of Object.keys(table)) if (key.endsWith('.one')) assert.ok(`${key.slice(0, -4)}.other` in table, `${code}: ${key} without .other`);
	}
});

test('every English key is used somewhere in the source', () => {
	const src = readdirSync('src', { recursive: true })
		.filter((f) => String(f).endsWith('.ts') && !String(f).startsWith('locales'))
		.map((f) => readFileSync(`src/${String(f)}`, 'utf8'))
		.join('\n');
	const unused = Object.keys(en).filter((k) => !src.includes(`'${k.replace(/\.(one|other)$/, '')}'`));
	assert.deepEqual(unused, []);
});

test('English by default; an exact language, then the language without its region; else English', () => {
	assert.equal(t('status.todo'), 'To do');
	setLanguage('zh');
	assert.equal(currentLanguage(), 'zh');
	assert.equal(t('status.todo'), '待办');
	setLanguage('zh-TW');
	assert.equal(currentLanguage(), 'zh', 'no Traditional table yet: Simplified beats English');
	setLanguage('fr');
	assert.equal(currentLanguage(), 'en');
	assert.equal(t('status.todo'), 'To do');
	setLanguage('en');
});

test('the Language setting: English whatever Obsidian uses, or follow Obsidian', () => {
	assert.equal(languageFor('en', 'zh-TW'), 'en');
	assert.equal(languageFor('auto', 'zh-TW'), 'zh-TW');
	assert.equal(languageFor(undefined, 'zh'), 'zh', 'settings saved before 1.8.1 follow Obsidian');
	setLanguage(languageFor('en', 'zh'));
	assert.equal(t('status.todo'), 'To do');
	setLanguage('en');
});

test('placeholders are filled; unknown ones are left as written', () => {
	assert.equal(t('toolbar.sortKey', { n: 2 }), 'Sort key 2');
	assert.equal(t('toolbar.sortKey'), 'Sort key {n}');
	assert.equal(t('task.openAt', { task: 'A {b}', path: 'x.md', line: 3 }), 'A {b} — open x.md at line 3', 'a value is never filled in again');
});

test('counted phrases: English one and other; a language with only .other uses it for 1 too', () => {
	assert.equal(tn('task', 1), '1 task');
	assert.equal(tn('task', 0), '0 tasks');
	assert.equal(tn('task', 2), '2 tasks');
	setLanguage('zh');
	assert.equal(tn('task', 1), '1 个任务');
	assert.equal(tn('task', 3), '3 个任务');
	setLanguage('en');
});

test('a missing translation falls back to English, key by key', () => {
	const saved = TABLES.zh ?? {};
	TABLES.zh = { 'status.todo': '待办' };
	setLanguage('zh');
	assert.equal(t('status.todo'), '待办');
	assert.equal(t('status.done'), 'Done');
	assert.equal(tn('task', 2), '2 tasks');
	TABLES.zh = saved;
	setLanguage('en');
});

test('label tables read the language when used, not when built', () => {
	const words = labels({ a: 'status.todo' });
	assert.equal(words.a, 'To do');
	setLanguage('zh');
	assert.equal(words.a, '待办');
	assert.deepEqual(Object.keys(words), ['a']);
	setLanguage('en');
});

test('whole sentences in Chinese: summaries, bulk reports, dates', () => {
	setLanguage('zh');
	assert.equal(formatSummary({ total: 10, open: 2, done: 3, cancelled: 1, overdue: 1 }), '2 未完成 · 1 逾期 · 3 已完成（60%） · 1 已取消');
	const s = summarize([{ outcome: 'written' }, { outcome: 'skipped', reason: t('bulk.skip.finished') }]);
	assert.equal(describeSummary({ kind: 'complete' }, 2, s), '已完成 2 个任务中的 1 个。1 个已跳过：已经完成。');
	assert.match(describePlan({ kind: 'complete' }, planBulk([], { kind: 'complete' }, '2026-12-05')).text, /^完成 0 篇笔记中的 0 个任务？$/);
	assert.equal(shortDate('2026-12-03', '2026-12-05', 'zh-cn'), '12月3日');
	assert.equal(shortDate('2027-01-03', '2026-12-05', 'zh-cn'), '2027年1月3日');
	setLanguage('en');
	assert.equal(shortDate('2026-12-03', '2026-12-05'), '3 Dec', 'English keeps its own order');
});

test('the timeline axis in Chinese: month and day in Chinese order, the year with its own month', async () => {
	const { axisTicks } = await import('../src/timeline.ts');
	assert.deepEqual(axisTicks({ from: '2026-11-15', to: '2027-02-10' }, 'month', 1, 'zh-cn').map((x) => x.label), ['2026年12月', '2027年1月', '2月']);
	assert.deepEqual(axisTicks({ from: '2026-11-30', to: '2026-12-14' }, 'week', 1, 'zh-cn').map((x) => x.label), ['11月30日', '12月7日', '12月14日']);
});
