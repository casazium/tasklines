// The virtual list's scroll corrections when wrapped rows above the view turn out taller, at rest and while iOS is scrolling.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VirtualList } from '../src/virtual-list.ts';
import { asReal, FakeEl, installFakeDom } from './fake-dom.ts';

installFakeDom();
let timers = new Map<number, () => void>();
let frames: Array<() => void> = [];
let nextId = 1;
Object.assign(window, {
	setTimeout: (fn: () => void) => (timers.set(nextId, fn), nextId++),
	clearTimeout: (id: number) => timers.delete(id),
	requestAnimationFrame: (fn: () => void) => frames.push(fn),
});
const drawFrames = () => {
	while (frames.length) for (const fn of frames.splice(0)) fn();
};
const wait = () => {
	const due = [...timers.values()];
	timers = new Map();
	for (const fn of due) fn();
};

/** 1,000 rows assumed 40 px tall; every third is really 100 px. */
const height = (i: number) => (i % 3 ? 40 : 100);
function list(hold: boolean) {
	timers = new Map();
	frames = [];
	const root = new FakeEl();
	const v = new VirtualList(asReal(root), 40, hold);
	const scroller = v.scroller as unknown as FakeEl;
	v.setWrap(true);
	const get = (s: string) => root.querySelector(s) as FakeEl;
	v.setItems(1000, (i, el) => {
		const f = el as unknown as FakeEl;
		f.height = height(i);
		f.dataset.key = String(i);
	});
	drawFrames();
	/** Where row `i` is on screen, from the drawn rows' offset and heights. */
	const at = (i: number): number => {
		let y = parseFloat(get('.tasklines-window').css['--tasklines-offset'] ?? '') - scroller.scrollTop;
		for (const el of get('.tasklines-window').children) {
			if (el.dataset.key === String(i)) return y;
			y += el.height;
		}
		throw new Error(`row ${i} is not drawn`);
	};
	const scrollTo = (top: number) => {
		scroller.scrollTop = top;
		scroller.emit('scroll');
		drawFrames();
	};
	const firstInView = () => Number(get('.tasklines-window').children.find((el) => at(Number(el.dataset.key)) >= 0)?.dataset.key);
	return { scroller, at, scrollTo, firstInView, total: () => parseFloat(get('.tasklines-spacer').css['--tasklines-total-height'] ?? '') };
}

test('at rest, and where scrolling keeps corrections, rows that grow above the view scroll it by as much', () => {
	const l = list(false);
	l.scrollTo(20000);
	assert.ok(l.scroller.scrollTop > 20000);
});

test('while iOS scrolls, the scroll position is left alone and the rows in view stay put', () => {
	const l = list(true);
	l.scrollTo(20000);
	wait();
	for (let k = 0; k < 40; k++) {
		const [row, top] = [l.firstInView(), l.scroller.scrollTop];
		const y = l.at(row);
		l.scrollTo(top - 30);
		assert.equal(l.scroller.scrollTop, top - 30);
		assert.equal(l.at(row), y + 30, `step ${k}`);
	}
});

test('once still, the held correction is applied without moving anything on screen', () => {
	const l = list(true);
	l.scrollTo(20000);
	const [row, top, total] = [l.firstInView(), l.scroller.scrollTop, l.total()];
	const y = l.at(row);
	wait();
	const held = l.scroller.scrollTop - top;
	assert.ok(held > 0);
	assert.equal(l.at(row), y);
	assert.equal(l.total(), total + held);
	l.scroller.emit('scroll');
	drawFrames();
	assert.equal(l.at(row), y);
});

test('a finger resting on the list holds the correction until it lifts, even if its row was redrawn', () => {
	const l = list(true);
	const touched = l.scroller.querySelector('.tasklines-item') as FakeEl;
	touched.emit('touchstart');
	l.scrollTo(20000);
	wait();
	assert.equal(l.scroller.scrollTop, 20000);
	touched.emit('touchend');
	wait();
	assert.ok(l.scroller.scrollTop > 20000);
});
