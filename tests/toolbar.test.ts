// The toolbar as drawn: folding it behind one button, what stays in reach, and keyboard focus.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_QUERY, type TaskQuery } from '../src/query.ts';
import { TaskToolbar } from '../src/toolbar.ts';
import { asReal, FakeEl, focused, installFakeDom } from './fake-dom.ts';

installFakeDom();

const FIELDS = [{ key: 'cost', label: 'cost', values: ['5', '7'] }];

function toolbar(options: { compact?: boolean; showGroup?: boolean } = {}, query: Partial<TaskQuery> = {}) {
	const root = new FakeEl();
	const calls = { folds: [] as boolean[], added: 0, selected: 0, queries: 0 };
	const q = { ...DEFAULT_QUERY, ...query };
	const bar = new TaskToolbar(asReal(root), q, () => calls.queries++, () => calls.added++, {
		...options,
		onSelect: () => calls.selected++,
		onFold: (folded) => calls.folds.push(folded),
	});
	const get = (s: string) => {
		const el = root.querySelector(s);
		assert.ok(el, `no ${s}`);
		return el;
	};
	return { root, bar, q, calls, get, toggle: () => get('.tasklines-filter-toggle'), rows: () => root.querySelectorAll('.tasklines-toolbar-row').length };
}

test('on desktop the toolbar starts open, with an arrow named for what it folds', () => {
	const { toggle, rows, root } = toolbar();
	assert.equal(rows(), 3);
	assert.equal(toggle().text, '▾');
	assert.equal(toggle().getAttr('aria-label'), 'Filter, sort, group');
	assert.equal(toggle().getAttr('aria-expanded'), 'true');
	assert.equal(root.querySelectorAll('.tasklines-add').length, 1);
});

test('folding leaves one row: the button with its count, New task and Select', () => {
	const { toggle, rows, root, get, calls } = toolbar({}, { statuses: ['todo'], text: 'plan' });
	toggle().click();
	assert.equal(rows(), 1);
	assert.equal(toggle().text, '▾Filter, sort, group (2)');
	assert.equal(toggle().getAttr('aria-expanded'), 'false');
	assert.equal(toggle().getAttr('aria-label'), null);
	assert.equal(root.querySelectorAll('select').length, 0);
	get('.tasklines-add').click();
	get('.tasklines-select-mode').click();
	assert.deepEqual([calls.added, calls.selected], [1, 1]);
	assert.equal(calls.queries, 0);
});

test('folding and unfolding report what to save, and keep focus on the button', () => {
	const { toggle, calls } = toolbar();
	toggle().click();
	assert.equal(focused(), toggle());
	toggle().click();
	assert.equal(focused(), toggle());
	assert.deepEqual(calls.folds, [true, false]);
});

test('the saved view folds the toolbar without saving again, but not while a control is in use', () => {
	const { bar, toggle, rows, calls, get } = toolbar();
	bar.setFolded(true);
	assert.equal(rows(), 1);
	bar.setFolded(false);
	assert.equal(rows(), 3);
	get('input').focus();
	bar.setFolded(true);
	assert.equal(rows(), 3);
	toggle().focus();
	bar.setFolded(true);
	assert.equal(rows(), 1);
	assert.equal(focused(), toggle());
	assert.deepEqual(calls.folds, []);
});

test('a changed query reaches the button while it has focus', () => {
	const { bar, q, toggle } = toolbar();
	toggle().click();
	bar.update({ ...q, due: 'overdue' }, [], []);
	assert.equal(toggle().text, '▾Filter, sort, group (1)');
	assert.equal(focused(), toggle());
});

test('Select stays pressed when the toolbar folds in select mode', () => {
	const { bar, toggle, get } = toolbar();
	bar.setSelecting(true);
	toggle().click();
	assert.equal(get('.tasklines-select-mode').getAttr('aria-pressed'), 'true');
});

test('phones start folded and keep their header above the open controls', () => {
	const { toggle, rows, root } = toolbar({ compact: true, showGroup: false });
	assert.equal(rows(), 1);
	assert.equal(toggle().text, '▾Filter, sort');
	toggle().click();
	assert.equal(rows(), 4);
	assert.equal(toggle().text, '▾Filter, sort');
	assert.equal(root.querySelectorAll('.tasklines-add').length, 1);
	assert.equal(root.querySelectorAll('.tasklines-select-mode').length, 1);
});

test('Filter by field sits beside the search box, and filters in use get their own row', () => {
	const { bar, q, rows, get } = toolbar();
	bar.update(q, [], FIELDS);
	assert.equal(rows(), 3);
	assert.equal(get('.tasklines-add-field-filter').parent, get('input[type="search"]').parent);
	bar.update({ ...q, fields: [{ key: 'cost', op: 'has' }] }, [], FIELDS);
	assert.equal(rows(), 4);
	assert.equal(get('.tasklines-field-filters').querySelectorAll('.tasklines-field-filter').length, 1);
});
