import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RowLayout, wrapsRows } from '../src/row-layout.ts';

const keys = (n: number) => Array.from({ length: n }, (_, i) => `k${i}`);

function fixedRange(top: number, viewport: number, overscan: number, count: number, h: number): [number, number] {
	// What the list did before rows could wrap.
	return [Math.max(0, Math.floor(top / h) - overscan), Math.min(count, Math.ceil((top + viewport) / h) + overscan)];
}

test('unmeasured rows: same positions and range as the old fixed-height list', () => {
	const l = new RowLayout(30);
	l.setKeys(keys(1000));
	assert.equal(l.total, 30000);
	assert.equal(l.offsetOf(10), 300);
	for (const [top, vp] of [[0, 600], [15, 600], [300, 600], [299, 1], [12345, 777], [29400, 600], [29999, 600]] as const) {
		assert.deepEqual(l.range(top, vp, 10), fixedRange(top, vp, 10, 1000, 30), `top ${top}`);
	}
});

test('an empty list has no range and no height', () => {
	const l = new RowLayout(30);
	l.setKeys([]);
	assert.deepEqual(l.range(0, 600, 10), [0, 0]);
	assert.equal(l.total, 0);
	assert.equal(l.heightOf(0), 0);
});

test('a measured row moves the rows after it, and the total', () => {
	const l = new RowLayout(30);
	l.setKeys(keys(5));
	const r = l.measure([[1, 70]], 0);
	assert.deepEqual(r, { changed: true, shiftAbove: 0 });
	assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => l.offsetOf(i)), [0, 30, 100, 130, 160, 190]);
	// Inside the tall row: it is the first one shown.
	assert.deepEqual(l.range(90, 1, 0), [1, 2]);
	assert.deepEqual(l.range(100, 30, 0), [2, 3]);
});

test('the same height again is no change; zero and unknown rows are ignored', () => {
	const l = new RowLayout(30);
	l.setKeys(keys(3));
	assert.equal(l.measure([[0, 30], [1, 0], [9, 50]], 0).changed, false);
	l.measure([[0, 45]], 0);
	assert.deepEqual(l.measure([[0, 45]], 0), { changed: false, shiftAbove: 0 });
});

test('rows above the anchor report how far they moved, so the view can keep its place', () => {
	const l = new RowLayout(30);
	l.setKeys(keys(10));
	const r = l.measure([[2, 60], [3, 20], [5, 90]], 5);
	assert.deepEqual(r, { changed: true, shiftAbove: 30 - 10 });
});

test('measured heights follow keys across refreshes; clear forgets them', () => {
	const l = new RowLayout(30);
	l.setKeys(['a', 'b', 'c']);
	l.measure([[1, 80]], 0);
	l.setKeys(['b', 'c']); // a filtered out, b moved up
	assert.equal(l.heightOf(0), 80);
	assert.equal(l.total, 110);
	l.clear();
	assert.equal(l.total, 60);
});

test('random heights: every row in view is in the range, and offsets add up', () => {
	let seed = 7;
	const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
	const n = 500;
	const l = new RowLayout(30);
	l.setKeys(keys(n));
	l.measure(Array.from({ length: n }, (_, i) => [i, 20 + Math.floor(rand() * 100)] as [number, number]), 0);
	let sum = 0;
	for (let i = 0; i < n; i++) {
		assert.equal(l.offsetOf(i), sum);
		sum += l.heightOf(i);
	}
	assert.equal(l.total, sum);
	for (let k = 0; k < 200; k++) {
		const top = Math.floor(rand() * sum);
		const vp = 1 + Math.floor(rand() * 900);
		const [s, e] = l.range(top, vp, 0);
		for (let i = 0; i < n; i++) {
			const visible = l.offsetOf(i) < top + vp && l.offsetOf(i + 1) > top;
			assert.equal(visible, i >= s && i < e, `row ${i}, top ${top}, viewport ${vp}`);
		}
	}
});

test('long tasks wrap on phones unless the view says otherwise', () => {
	for (const phone of [true, false]) {
		assert.equal(wrapsRows(undefined, phone), phone, 'nobody has chosen');
		assert.equal(wrapsRows(null, phone), phone);
		assert.equal(wrapsRows('false', phone), phone, 'not a setting this option saves');
		assert.equal(wrapsRows(true, phone), true);
		assert.equal(wrapsRows(false, phone), false);
	}
});
