// The calendar's month cells as drawn: three tasks and "+N more", or every task a page at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_PAGE } from '../src/board-view.ts';
import { monthCutsDays } from '../src/calendar.ts';
import { CELL_TASKS, TaskCalendar, type CalendarInput } from '../src/calendar-view.ts';
import { parseTaskLine } from '../src/parser.ts';
import type { SelectionHooks } from '../src/selection-bar.ts';
import type { ViewRow } from '../src/view.ts';
import { asReal, FakeEl, focused, installFakeDom } from './fake-dom.ts';

installFakeDom();

const TODAY = '2026-11-20';
const DAY = '2026-11-25';
let line = 0;
/** `n` tasks due on `date` (or with no date), numbered from 0. */
function tasks(n: number, date: string | null, mark = ' '): ViewRow[] {
	return Array.from({ length: n }, (_, i) => {
		const parsed = parseTaskLine(`- [${mark}] ${date ?? 'undated'} no ${i}${date ? ` 📅 ${date}` : ''}`);
		assert.ok(parsed);
		return { task: { ...parsed, path: 'A.md', line: line++, depth: 0, children: [] }, noteIndex: 0, noteName: 'A', baseGroup: '', baseGroupIndex: 0, props: new Map(), entry: { file: null as never, values: new Map() } };
	});
}

function calendar(rows: ViewRow[], over: Partial<CalendarInput> = {}) {
	const root = new FakeEl();
	const view = new TaskCalendar(asReal(root), asReal(new FakeEl()));
	const base: CalendarInput = {
		rows,
		total: rows.length,
		today: TODAY,
		field: 'due',
		layout: 'month',
		weekStart: 0,
		locale: 'en',
		links: { open: () => {}, hover: () => {}, exists: () => true, openIcon: () => {} },
		openTask: () => {},
		toggleTask: () => Promise.resolve(false),
		editText: () => {},
		move: () => Promise.resolve(false),
		showMenu: () => {},
		pickDate: () => Promise.resolve(undefined),
		tasksPluginAvailable: false,
		touch: false,
	};
	const render = (more: Partial<CalendarInput> = {}) => view.render({ ...base, ...over, ...more });
	render();
	const cell = (day: string) => root.querySelector(`.tasklines-cal-day[data-day="${day}"]`) ?? assert.fail(`no cell for ${day}`);
	return {
		root,
		view,
		render,
		cell,
		shown: (day = DAY) => cell(day).querySelectorAll('.tasklines-cal-chip').length,
		/** The words of the cell's own button, if it has one. */
		button: (day = DAY) => cell(day).querySelector('.tasklines-cal-more, .tasklines-more')?.text ?? null,
		press: (day = DAY) => (cell(day).querySelector('.tasklines-cal-more, .tasklines-more') ?? assert.fail('no button')).click(),
		nav: (key: string) => (root.querySelector(`[data-focus-key="${key}"]`) ?? assert.fail(key)).click(),
	};
}
const focusedTask = () => focused()?.closest('.tasklines-cal-chip')?.querySelector('.tasklines-open, .tasklines-select-text')?.text;

test('off (the default): a busy day shows three tasks and a button for the rest', () => {
	for (const over of [{}, { showAll: false }]) {
		const c = calendar(tasks(5, DAY), over);
		assert.deepEqual([c.shown(), c.button()], [CELL_TASKS, '+2 more']);
		c.press();
		assert.deepEqual([c.shown(), c.button()], [5, 'Show fewer']);
		c.press();
		assert.deepEqual([c.shown(), c.button()], [CELL_TASKS, '+2 more']);
	}
});

test('off: a day expanded by hand is cut short again after changing month', () => {
	const c = calendar(tasks(5, DAY));
	c.press();
	c.nav('nav-next');
	c.nav('nav-prev');
	assert.equal(c.shown(), CELL_TASKS);
});

test('on: every task of a day shows, with no button', () => {
	const c = calendar([...tasks(5, DAY), ...tasks(1, '2026-11-26')], { showAll: true });
	assert.deepEqual([c.shown(), c.button()], [5, null]);
	assert.deepEqual([c.shown('2026-11-26'), c.button('2026-11-26')], [1, null]);
	assert.deepEqual([c.shown('2026-11-27'), c.button('2026-11-27')], [0, null], 'an empty day');
});

test('on: other months show every task too, there and back', () => {
	const c = calendar([...tasks(5, DAY), ...tasks(6, '2026-12-15')], { showAll: true });
	c.nav('nav-next');
	assert.equal(c.shown('2026-12-15'), 6);
	c.nav('nav-prev');
	assert.equal(c.shown(), 5);
});

test('the option changes nothing at exactly three tasks, and matters from four', () => {
	for (const showAll of [false, true]) assert.deepEqual([calendar(tasks(3, DAY), { showAll }).shown(), calendar(tasks(3, DAY), { showAll }).button()], [3, null]);
	assert.equal(calendar(tasks(4, DAY)).button(), '+1 more');
	assert.deepEqual([calendar(tasks(4, DAY), { showAll: true }).shown(), calendar(tasks(4, DAY), { showAll: true }).button()], [4, null]);
});

test('on: a day over a page long is drawn a page at a time', () => {
	assert.equal(calendar(tasks(CARD_PAGE, DAY), { showAll: true }).button(), null, 'exactly one page');
	const c = calendar(tasks(CARD_PAGE * 2 + 1, DAY), { showAll: true });
	assert.deepEqual([c.shown(), c.button()], [CARD_PAGE, `Show ${CARD_PAGE} more`]);
	c.press();
	assert.deepEqual([c.shown(), c.button()], [CARD_PAGE * 2, 'Show 1 more']);
	c.press();
	assert.deepEqual([c.shown(), c.button()], [CARD_PAGE * 2 + 1, null]);
});

test('on: one day\'s extra pages leave other days alone, and a new filter starts over', () => {
	const c = calendar([...tasks(CARD_PAGE + 5, DAY), ...tasks(CARD_PAGE + 5, '2026-11-26')], { showAll: true });
	c.press();
	assert.deepEqual([c.shown(), c.shown('2026-11-26')], [CARD_PAGE + 5, CARD_PAGE]);
	c.view.resetLimits();
	c.render();
	assert.equal(c.shown(), CARD_PAGE);
});

test('switching the option on and off redraws the same month', () => {
	const c = calendar(tasks(5, DAY));
	c.render({ showAll: true });
	assert.deepEqual([c.shown(), c.button()], [5, null]);
	c.render({ showAll: false });
	assert.deepEqual([c.shown(), c.button()], [CELL_TASKS, '+2 more']);
});

test('on: tasks without a real date stay in the tray, and finished ones show in their day', () => {
	const c = calendar([...tasks(5, DAY, 'x'), ...tasks(4, null), ...tasks(1, '2026-11-31')], { showAll: true });
	assert.equal(c.shown(), 5);
	assert.equal(c.root.querySelectorAll('.tasklines-cal-tray .tasklines-cal-chip').length, 5);
});

test('focus: Show more keeps it while there is more, then the last page hands it to the first new task', () => {
	const c = calendar(tasks(CARD_PAGE * 2 + 1, DAY), { showAll: true });
	c.press();
	assert.equal(focused()?.text, 'Show 1 more');
	c.press();
	assert.equal(focusedTask(), `${DAY} no ${CARD_PAGE * 2}`);
	assert.equal(focused()?.dataset.focusKey, 'check');
});

test('focus: the same in select mode, in No date and in the agenda', () => {
	const selection: SelectionHooks = { active: true, has: () => false, toggle: () => {}, setMany: () => {} };
	const c = calendar(tasks(CARD_PAGE + 1, DAY), { showAll: true, selection });
	c.press();
	assert.equal(focusedTask(), `${DAY} no ${CARD_PAGE}`);
	for (const layout of ['month', 'agenda'] as const) {
		const undated = calendar(tasks(CARD_PAGE + 1, null), { layout });
		(undated.root.querySelector('.tasklines-more') ?? assert.fail()).click();
		assert.equal(focusedTask(), `undated no ${CARD_PAGE}`, layout);
	}
});

test('phones: the month keeps its dots, whatever the option says', () => {
	const c = calendar(tasks(5, DAY), { showAll: true, phone: true, touch: true });
	assert.equal(c.root.querySelectorAll('.tasklines-cal-grid .tasklines-cal-chip').length, 0);
	assert.equal(c.root.querySelectorAll(`[data-focus-key="pick:${DAY}"] .tasklines-cal-dot`).length, 3);
	c.nav(`pick:${DAY}`);
	assert.equal(c.root.querySelectorAll('.tasklines-cal-daylist .tasklines-cal-chip').length, 5, 'the chosen day is listed whole');
});

test('the option is offered only where a day can be cut short', () => {
	assert.equal(monthCutsDays('month', false), true);
	assert.equal(monthCutsDays('agenda', false), false);
	assert.equal(monthCutsDays('month', true), false);
	assert.equal(monthCutsDays('agenda', true), false);
});

test('an in-progress task is indeterminate and not checked, so iPhones do not draw it as done', () => {
	const c = calendar(tasks(1, DAY, '/'));
	const box = c.root.querySelector('.tasklines-checkbox');
	assert.deepEqual([box?.checked, box?.indeterminate], [false, true]);
});
