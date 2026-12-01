// One drag on the timeline (src/timeline.ts DragGesture): pointer positions in, days to write out.
// The view only wires pointer and key events to it, so these are the rules a real drag follows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { barFor, dragDays, DragGesture, dragEdit, moveBarEdit } from '../src/timeline.ts';
import { parseTaskLine } from '../src/parser.ts';
import { editInContent } from '../src/writeback.ts';
import type { EditOptions } from '../src/edit.ts';

const PX = 28;
const OPTS: EditOptions = { today: '2026-12-01', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };

// ---- Positive ----

test('a drag then release writes the days moved', () => {
	const g = new DragGesture(PX);
	assert.equal(g.move(10), false, 'under half a day: no change');
	assert.equal(g.move(30), true, 'one day');
	assert.equal(g.move(40), false, 'still one day: no redraw');
	assert.equal(g.move(86), true, 'three days');
	assert.equal(g.end(true), 3);
	assert.equal(g.moved, true);
});

test('dragging the other way writes negative days; right to left flips it', () => {
	const g = new DragGesture(PX);
	g.move(-60);
	assert.equal(g.end(true), -2);
	const r = new DragGesture(PX, true);
	r.move(60);
	assert.equal(r.end(true), -2, 'right to left: dragging right is earlier');
	const l = new DragGesture(PX, true);
	l.move(-60);
	assert.equal(l.end(true), 2);
});

test('the last position counts, not the furthest', () => {
	const g = new DragGesture(PX);
	g.move(200);
	g.move(-30);
	assert.equal(g.end(true), -1);
});

// ---- Negative: nothing written ----

test('a press and release without moving writes nothing and is still a click', () => {
	const g = new DragGesture(PX);
	assert.equal(g.end(true), null);
	assert.equal(g.moved, false, 'the click shows the details');
	const small = new DragGesture(PX);
	small.move(13);
	assert.equal(small.end(true), null, 'under half a day');
	assert.equal(small.moved, false);
});

test('moving away and back writes nothing, and the click after it is not a tap', () => {
	const g = new DragGesture(PX);
	g.move(90);
	g.move(0);
	assert.equal(g.end(true), null);
	assert.equal(g.moved, true);
});

test('Escape (or a lost pointer) writes nothing and puts the preview back', () => {
	const g = new DragGesture(PX);
	g.move(90);
	assert.equal(g.end(false), null);
	assert.equal(g.days, 0);
	assert.equal(g.end(true), null, 'the release after Escape writes nothing');
});

test('after it ends, moves and ends are ignored: one write at most', () => {
	const g = new DragGesture(PX);
	g.move(60);
	assert.equal(g.end(true), 2);
	assert.equal(g.move(300), false);
	assert.equal(g.days, 2);
	assert.equal(g.end(true), null);
	assert.equal(g.end(false), null);
});

test('nonsense sizes and positions move nothing', () => {
	for (const [w, dx] of [[0, 100], [-28, 100], [NaN, 100], [PX, NaN], [PX, Infinity], [PX, -Infinity]] as const) {
		const g = new DragGesture(w);
		assert.equal(g.move(dx), false, `${w}, ${dx}`);
		assert.equal(g.end(true), null);
	}
});

// ---- Property: random gestures on real lines ----

test('random gestures: at most one write, only on release, matching the last position, read back as moved', () => {
	let seed = 11;
	const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const LINES = [
		'- [ ] A 🛫 2026-11-24 📅 2026-12-04 🆔 spec',
		'- [/] B [start:: 2026-11-30] [due:: 2026-12-18] [id:: proto]',
		'- [ ] C ⏳ 2026-12-02 📅 2026-12-09 ⏫',
		'- [ ] D 🛫 2026-12-05 📅 2026-12-05',
		'- [ ] E 📅 2026-12-10',
	];
	let writes = 0;
	for (let n = 0; n < 5000; n++) {
		const line = LINES[n % LINES.length]!;
		const task = parseTaskLine(line)!;
		const bar = barFor(task)!;
		const rtl = r() < 0.3;
		const g = new DragGesture(PX, rtl);
		let last = 0;
		let movedOnce = false;
		const steps = Math.floor(r() * 6);
		for (let i = 0; i < steps; i++) {
			const dx = Math.round((r() - 0.5) * 400);
			g.move(dx);
			last = dragDays(dx, PX, rtl);
			if (last !== 0) movedOnce = true;
		}
		const commit = r() < 0.75;
		const days = g.end(commit);
		assert.equal(g.moved, movedOnce);
		if (!commit || last === 0) {
			assert.equal(days, null);
			continue;
		}
		assert.equal(days, last);
		// The edit the view writes for this gesture, on the bar body or its due end.
		const body = r() < 0.5;
		const edit = body ? moveBarEdit(bar, days) : dragEdit(bar, 'end', days);
		if (!edit) continue;
		const out = editInContent(line, { line: 0, raw: line }, edit, OPTS);
		assert.ok(out.ok, `${line} ${JSON.stringify(edit)}`);
		writes++;
		const after = barFor(parseTaskLine(out.content)!)!;
		if (body && edit.kind === 'dates') {
			assert.equal(after.from, moveBarEdit(bar, days)!.changes[0]!.value);
			assert.equal(after.to, moveBarEdit(bar, days)!.changes[1]!.value);
		}
		assert.equal(g.end(true), null, 'never twice');
	}
	assert.ok(writes > 1500, `enough gestures wrote (${writes})`);
});
