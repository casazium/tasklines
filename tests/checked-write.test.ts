// The checked write every change goes through (src/checked-write.ts): read and check, then
// re-check inside the atomic write, one change per task at a time. These tests run it against a
// fake note that can change between the two reads, fail, or hold a write open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busyMessage, checkedWrite, errorMessage, FAILURE_TEXT, missingMessage, toggleCompute, type Compute, type NoteIO, type TaskTarget } from '../src/checked-write.ts';
import { editInContent, insertTaskInContent, replaceLineInContent, type ToggleOptions } from '../src/writeback.ts';

const OPTS: ToggleOptions = { today: '2026-11-20', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };

/** A note in memory. `between` runs inside process() before the write sees the content, as another writer would. */
class FakeNote implements NoteIO {
	content: string;
	reads = 0;
	processes = 0;
	writes = 0;
	between?: (content: string) => string;
	failRead = false;
	failProcess = false;
	/** When set, the next read() waits for this before returning (to hold one write open); later reads don't. */
	gate?: Promise<void>;
	/** When true, process() returns without calling the callback (as if the file vanished). */
	skipCallback = false;

	constructor(content: string) {
		this.content = content;
	}

	async read(): Promise<string> {
		this.reads++;
		const gate = this.gate;
		this.gate = undefined;
		if (gate) await gate;
		if (this.failRead) throw new Error('disk read failed');
		return this.content;
	}

	async process(fn: (data: string) => string): Promise<string> {
		this.processes++;
		if (this.failProcess) throw new Error('disk write failed');
		if (this.between) this.content = this.between(this.content);
		if (this.skipCallback) return this.content;
		const next = fn(this.content);
		if (next !== this.content) this.writes++;
		this.content = next;
		return next;
	}
}

const target = (raw: string, line = 1, path = 'Note.md'): TaskTarget => ({ path, line, raw });
const due = (t: TaskTarget, value: string): Compute => (data) => editInContent(data, t, { kind: 'date', field: 'due', value }, OPTS);
const DOC = '# Tasks\r\n- [ ] Buy milk 📅 2026-01-01\r\n- [ ] Other\r\n';
/** Silence the error log for tests that make the disk fail on purpose. */
async function quietly<T>(t: { mock: { method: (o: object, k: string, f: () => void) => unknown } }, run: () => Promise<T>): Promise<T> {
	t.mock.method(console, 'error', () => {});
	return run();
}

// ---- Positive ----

test('a change is written once, through the atomic write, and only its line changes', async () => {
	const note = new FakeNote(DOC);
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const pending = new Set<string>();
	const r = await checkedWrite(note, t, pending, due(t, '2026-02-02'));
	assert.deepEqual(r, { status: 'written', lines: ['- [ ] Buy milk 📅 2026-02-02'] });
	assert.equal(note.content, '# Tasks\r\n- [ ] Buy milk 📅 2026-02-02\r\n- [ ] Other\r\n');
	assert.equal(note.reads, 1);
	assert.equal(note.processes, 1);
	assert.equal(pending.size, 0, 'the lock is released');
});

test('a change elsewhere in the note between the read and the write is kept', async () => {
	const note = new FakeNote(DOC);
	note.between = (c) => c.replace('- [ ] Other', '- [x] Other');
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const r = await checkedWrite(note, t, new Set(), due(t, '2026-02-02'));
	assert.equal(r.status, 'written');
	assert.equal(note.content, '# Tasks\r\n- [ ] Buy milk 📅 2026-02-02\r\n- [x] Other\r\n');
});

test('nothing to change: no atomic write at all', async () => {
	const note = new FakeNote(DOC);
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const r = await checkedWrite(note, t, new Set(), due(t, '2026-01-01'));
	assert.deepEqual(r, { status: 'unchanged' });
	assert.equal(note.processes, 0);
	assert.equal(note.content, DOC);
});

test('two different tasks can be written at the same time', async () => {
	const note = new FakeNote(DOC);
	const pending = new Set<string>();
	const a = target('- [ ] Buy milk 📅 2026-01-01');
	const b = target('- [ ] Other', 2);
	const [ra, rb] = await Promise.all([
		checkedWrite(note, a, pending, due(a, '2026-02-02')),
		checkedWrite(note, b, pending, (d) => editInContent(d, b, { kind: 'priority', value: 'high' }, OPTS)),
	]);
	assert.equal(ra.status, 'written');
	assert.equal(rb.status, 'written');
	assert.equal(note.content, '# Tasks\r\n- [ ] Buy milk 📅 2026-02-02\r\n- [ ] Other ⏫\r\n');
});

test('undo puts the line back, then refuses a second undo', async () => {
	const note = new FakeNote(DOC);
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const pending = new Set<string>();
	const w = await checkedWrite(note, t, pending, due(t, '2026-02-02'));
	assert.ok(w.status === 'written');
	const written = target(w.lines[0] ?? '');
	const back = await checkedWrite(note, written, pending, (d) => replaceLineInContent(d, written, t.raw));
	assert.equal(back.status, 'written');
	assert.equal(note.content, DOC);
	const again = await checkedWrite(note, written, pending, (d) => replaceLineInContent(d, written, t.raw));
	assert.equal(again.status, 'refused');
	assert.equal(note.content, DOC);
});

test('adding a task inserts one line after the anchor', async () => {
	const note = new FakeNote(DOC);
	const anchor = target('- [ ] Other', 2);
	const r = await checkedWrite(note, anchor, new Set(), (d) => insertTaskInContent(d, anchor, { text: 'New', due: '2026-03-03' }, OPTS));
	assert.equal(r.status, 'written');
	assert.equal(note.content, '# Tasks\r\n- [ ] Buy milk 📅 2026-01-01\r\n- [ ] Other\r\n- [ ] New 📅 2026-03-03\r\n');
});

// ---- Negative: refused before writing ----

test('a line changed before the read is refused without an atomic write', async () => {
	const note = new FakeNote(DOC.replace('Buy milk', 'Buy bread'));
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const before = note.content;
	const r = await checkedWrite(note, t, new Set(), due(t, '2026-02-02'));
	assert.deepEqual(r, { status: 'refused', reason: 'line-changed', message: FAILURE_TEXT['line-changed'] });
	assert.equal(note.processes, 0, 'a refusal never touches the file or its mtime');
	assert.equal(note.content, before);
});

test('a line that is gone, or no longer a task, is refused', async () => {
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const gone = new FakeNote('# Tasks\r\n');
	assert.equal((await checkedWrite(gone, t, new Set(), due(t, '2026-02-02'))).status, 'refused');
	const prose = new FakeNote('# Tasks\r\nBuy milk\r\n');
	const r = await checkedWrite(prose, target('Buy milk'), new Set(), due(target('Buy milk'), '2026-02-02'));
	assert.deepEqual(r, { status: 'refused', reason: 'not-a-task', message: FAILURE_TEXT['not-a-task'] });
	assert.equal(prose.processes, 0);
});

test('a reason with no plain-words text falls back to its detail', async () => {
	const note = new FakeNote(DOC);
	const r = await checkedWrite(note, target('x'), new Set(), () => ({ ok: false, reason: 'something-new', detail: 'what happened' }));
	assert.deepEqual(r, { status: 'refused', reason: 'something-new', message: 'what happened' });
});

test('a refused tag or repeat edit shows its own reason and writes nothing', async () => {
	const line = '- [ ] Buy milk 📅 2026-01-01';
	const note = new FakeNote(`# Tasks\r\n${line}\r\n`);
	const t = target(line);
	const rule = await checkedWrite(note, t, new Set(), (data) => editInContent(data, t, { kind: 'recurrence', value: 'weekly' }, OPTS));
	assert.equal(rule.status, 'refused');
	assert.equal(rule.status === 'refused' ? rule.reason : '', 'edit-refused');
	assert.match(rule.status === 'refused' ? rule.message : '', /starts with “every”/);
	const tag = await checkedWrite(note, t, new Set(), (data) => editInContent(data, t, { kind: 'tags', add: ['123'], remove: [] }, OPTS));
	assert.match(tag.status === 'refused' ? tag.message : '', /“123” can’t be a tag/);
	// Other refused edits keep the general words.
	const other = await checkedWrite(note, t, new Set(), (data) => editInContent(data, t, { kind: 'date', field: 'due', value: 'soon' }, OPTS));
	assert.deepEqual(other, { status: 'refused', reason: 'invalid-edit', message: FAILURE_TEXT['invalid-edit'] });
	assert.deepEqual([note.processes, note.writes], [0, 0]);
});

test('a missing note is reported and takes no lock', async () => {
	const pending = new Set<string>();
	const r = await checkedWrite(null, target('- [ ] A'), pending, () => assert.fail('must not compute'));
	assert.deepEqual(r, { status: 'missing', message: missingMessage() });
	assert.equal(pending.size, 0);
});

// ---- Negative: the note changes between the read and the write ----

test('the task line edited between the read and the write: refused, other writer wins', async () => {
	const note = new FakeNote(DOC);
	note.between = (c) => c.replace('Buy milk', 'Buy bread');
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const r = await checkedWrite(note, t, new Set(), due(t, '2026-02-02'));
	assert.equal(r.status, 'refused');
	assert.equal(note.writes, 0, 'the atomic write returned the content as it found it');
	assert.equal(note.content, DOC.replace('Buy milk', 'Buy bread'));
});

test('a line inserted above between the read and the write: refused, never the wrong line', async () => {
	const note = new FakeNote(DOC);
	note.between = (c) => c.replace('# Tasks\r\n', '# Tasks\r\n- [ ] Inserted\r\n');
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const r = await checkedWrite(note, t, new Set(), due(t, '2026-02-02'));
	assert.equal(r.status, 'refused');
	assert.equal(note.content, '# Tasks\r\n- [ ] Inserted\r\n- [ ] Buy milk 📅 2026-01-01\r\n- [ ] Other\r\n');
});

test('the note emptied between the read and the write: refused, nothing written', async () => {
	const note = new FakeNote(DOC);
	note.between = () => '';
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const r = await checkedWrite(note, t, new Set(), due(t, '2026-02-02'));
	assert.deepEqual(r, { status: 'refused', reason: 'line-missing', message: FAILURE_TEXT['line-missing'] });
	assert.equal(note.content, '');
});

test('someone else made the same change in between: unchanged, not written twice', async () => {
	const note = new FakeNote(DOC);
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	// The precheck wants a change; by the atomic write there is nothing left to do.
	let calls = 0;
	const r = await checkedWrite(note, t, new Set(), (d, pre) => {
		calls++;
		return pre ? due(t, '2026-02-02')(d, pre) : { ok: true, content: d, changed: false };
	});
	assert.deepEqual(r, { status: 'unchanged' });
	assert.equal(calls, 2);
	assert.equal(note.content, DOC);
});

test('the atomic write never called back (file gone mid-write): unchanged, nothing claimed', async () => {
	const note = new FakeNote(DOC);
	note.skipCallback = true;
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const r = await checkedWrite(note, t, new Set(), due(t, '2026-02-02'));
	assert.deepEqual(r, { status: 'unchanged' });
	assert.equal(note.content, DOC);
});

// ---- Negative: failures and the lock ----

test('a failed read is an error, writes nothing and frees the lock', async (t) => {
	const note = new FakeNote(DOC);
	note.failRead = true;
	const pending = new Set<string>();
	const tt = target('- [ ] Buy milk 📅 2026-01-01');
	const r = await quietly(t, () => checkedWrite(note, tt, pending, due(tt, '2026-02-02')));
	assert.deepEqual(r, { status: 'error', message: errorMessage() });
	assert.equal(note.processes, 0);
	assert.equal(pending.size, 0);
});

test('a failed atomic write is an error, leaves the note and frees the lock', async (t) => {
	const note = new FakeNote(DOC);
	note.failProcess = true;
	const pending = new Set<string>();
	const tt = target('- [ ] Buy milk 📅 2026-01-01');
	const r = await quietly(t, () => checkedWrite(note, tt, pending, due(tt, '2026-02-02')));
	assert.equal(r.status, 'error');
	assert.equal(note.content, DOC);
	assert.equal(pending.size, 0);
	// The next try goes ahead normally.
	note.failProcess = false;
	assert.equal((await checkedWrite(note, tt, pending, due(tt, '2026-02-02'))).status, 'written');
});

test('a compute that throws is an error, not a half-written note', async (t) => {
	const note = new FakeNote(DOC);
	const r = await quietly(t, () =>
		checkedWrite(note, target('x'), new Set(), (_d, pre) => {
			if (pre) return { ok: true, content: 'changed' };
			throw new Error('boom');
		}),
	);
	assert.equal(r.status, 'error');
	assert.equal(note.content, DOC);
});

test('a second change to the same task while one is in flight is refused as busy', async () => {
	const note = new FakeNote(DOC);
	let open!: () => void;
	note.gate = new Promise((resolve) => (open = resolve));
	const pending = new Set<string>();
	const t = target('- [ ] Buy milk 📅 2026-01-01');
	const first = checkedWrite(note, t, pending, due(t, '2026-02-02'));
	const second = await checkedWrite(note, t, pending, due(t, '2026-03-03'));
	assert.deepEqual(second, { status: 'busy', message: busyMessage() });
	open();
	assert.equal((await first).status, 'written');
	assert.equal(note.content, '# Tasks\r\n- [ ] Buy milk 📅 2026-02-02\r\n- [ ] Other\r\n', 'only the first change landed');
	assert.equal(pending.size, 0);
});

test('the lock is per task: same line number in another note is not busy', async () => {
	const a = new FakeNote(DOC);
	const b = new FakeNote(DOC);
	let open!: () => void;
	a.gate = new Promise((resolve) => (open = resolve));
	const pending = new Set<string>();
	const ta = target('- [ ] Buy milk 📅 2026-01-01', 1, 'A.md');
	const tb = target('- [ ] Buy milk 📅 2026-01-01', 1, 'B.md');
	const first = checkedWrite(a, ta, pending, due(ta, '2026-02-02'));
	assert.equal((await checkedWrite(b, tb, pending, due(tb, '2026-02-02'))).status, 'written');
	open();
	assert.equal((await first).status, 'written');
});

// ---- Ticking a checkbox, with and without the Tasks plugin ----

const REC = '- [ ] Water plants 🔁 every week 📅 2026-11-20';
const REC_DOC = `# Garden\n${REC}\n`;
const NEXT = '- [ ] Water plants 🔁 every week 📅 2026-11-27\n- [x] Water plants 🔁 every week 📅 2026-11-20 ✅ 2026-11-20';

test('toggle: a plain task is ticked by Tasklines itself', async () => {
	const note = new FakeNote('- [ ] A\n');
	const t = target('- [ ] A', 0);
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, false, undefined, undefined, OPTS));
	assert.deepEqual(r, { status: 'written', lines: ['- [x] A'] });
});

test('toggle: Tasks is called only inside the atomic write, never during the precheck', async () => {
	const note = new FakeNote(REC_DOC);
	const t = target(REC);
	const calls: Array<[string, string]> = [];
	const tasks = (line: string, path: string) => {
		calls.push([line, path]);
		return NEXT;
	};
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, tasks, undefined, OPTS));
	assert.equal(r.status, 'written');
	assert.deepEqual(calls, [[REC, 'Note.md']], 'exactly once, with the line and the note');
	assert.ok(r.status === 'written' && r.lines.length === 2, 'the next occurrence and the completed line');
	assert.equal(note.content, `# Garden\n${NEXT}\n`);
});

test('toggle: a recurring task without Tasks is refused before any write', async () => {
	const note = new FakeNote(REC_DOC);
	const t = target(REC);
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, undefined, undefined, OPTS));
	assert.deepEqual(r, { status: 'refused', reason: 'recurring-needs-tasks', message: FAILURE_TEXT['recurring-needs-tasks'] });
	assert.equal(note.processes, 0);
});

test('toggle: a recurring task outside the Tasks global filter is refused, Tasks never called', async () => {
	const note = new FakeNote(REC_DOC);
	const t = target(REC);
	let called = 0;
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, () => (called++, NEXT), '#task', OPTS));
	assert.equal(r.status === 'refused' && r.reason, 'recurring-outside-global-filter');
	assert.equal(called, 0);
	assert.equal(note.content, REC_DOC);
});

test('toggle: with the global filter on the line, Tasks completes it', async () => {
	const line = '- [ ] Water plants #task 🔁 every week 📅 2026-11-20';
	const note = new FakeNote(`# Garden\n${line}\n`);
	const t = target(line);
	const next = '- [ ] Water plants #task 🔁 every week 📅 2026-11-27\n- [x] Water plants #task 🔁 every week 📅 2026-11-20 ✅ 2026-11-20';
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, () => next, '#task', OPTS));
	assert.equal(r.status, 'written');
});

test('toggle: Tasks returning something odd is refused and the note is left alone', async () => {
	for (const odd of ['not a task at all', `${NEXT}\n- [ ] a third line`, '    - [x] Water plants 🔁 every week 📅 2026-11-20']) {
		const note = new FakeNote(REC_DOC);
		const t = target(REC);
		const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, () => odd, undefined, OPTS));
		assert.equal(r.status === 'refused' && r.reason, 'bad-external-output', odd);
		assert.equal(note.content, REC_DOC);
	}
});

test('toggle: Tasks moving the task to a status other than done is refused', async () => {
	const note = new FakeNote(REC_DOC);
	const t = target(REC);
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, (l) => l.replace('[ ]', '[/]'), undefined, OPTS));
	assert.equal(r.status === 'refused' && r.reason, 'not-completed');
	assert.equal(note.content, REC_DOC);
});

test('toggle: Tasks writing dates in other digits is refused for a recurring task', async () => {
	const note = new FakeNote(REC_DOC);
	const t = target(REC);
	const arabic = (l: string) => l.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)] ?? d).replace('[ ]', '[x]');
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, arabic, undefined, OPTS));
	assert.equal(r.status === 'refused' && r.reason, 'tasks-localized-dates');
	assert.equal(note.content, REC_DOC);
});

test('toggle: the line changed underneath is refused even with Tasks, which is never called', async () => {
	const note = new FakeNote(REC_DOC);
	note.between = (c) => c.replace('Water plants', 'Water the plants');
	const t = target(REC);
	let called = 0;
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, () => (called++, NEXT), undefined, OPTS));
	assert.equal(r.status === 'refused' && r.reason, 'line-changed');
	assert.equal(called, 0);
});

test('toggle: with Tasks available, a line already changed is refused at the precheck, before any write', async () => {
	const note = new FakeNote(REC_DOC.replace('Water plants', 'Water the plants'));
	const t = target(REC);
	let called = 0;
	const r = await checkedWrite(note, t, new Set(), toggleCompute(t, true, () => (called++, NEXT), undefined, OPTS));
	assert.equal(r.status === 'refused' && r.reason, 'line-changed');
	assert.equal(note.processes, 0, 'only a recurring task waiting for Tasks may pass the precheck');
	assert.equal(called, 0);
});
