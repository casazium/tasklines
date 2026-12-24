// The session's undo history (src/undo-history.ts) and undoing through the checked write, as the
// writer does it: every change is recorded, the latest is undone first, a notice's Undo undoes its
// own change, and a line is only put back if it is still exactly what Tasklines wrote.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkedWrite, toggleCompute, type NoteIO } from '../src/checked-write.ts';
import type { EditOptions, TaskEdit } from '../src/edit.ts';
import { afterWrite, describeUndo, editLabel, recordAdd, recordEdit, recordToggle, toggleLabel, undoFrom, UndoHistory, UNDO_LIMIT, type UndoEntry, type UndoStep } from '../src/undo-history.ts';
import { editInContent, insertTaskInContent, replaceLineInContent, splitLines } from '../src/writeback.ts';

const OPTS: EditOptions = { today: '2026-11-20', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };

/** A vault in memory, with the writer's flow over it: the checked write, then the same recording functions TaskWriter calls. */
class Session {
	notes = new Map<string, string>();
	history = new UndoHistory();
	pending = new Set<string>();

	constructor(notes: Record<string, string>) {
		for (const [p, c] of Object.entries(notes)) this.notes.set(p, c);
	}

	note(path: string): NoteIO | null {
		if (!this.notes.has(path)) return null;
		return {
			read: async () => this.notes.get(path) ?? '',
			process: async (fn) => {
				const next = fn(this.notes.get(path) ?? '');
				this.notes.set(path, next);
				return next;
			},
		};
	}

	line(path: string, n: number): string {
		return splitLines(this.notes.get(path) ?? '')[n]?.text ?? '';
	}

	/** As TaskWriter.editLine. */
	async edit(path: string, n: number, edit: TaskEdit): Promise<UndoEntry | null> {
		const target = { path, line: n, raw: this.line(path, n) };
		const r = await checkedWrite(this.note(path), target, this.pending, (d) => editInContent(d, target, edit, OPTS));
		afterWrite(this.history, target, r);
		return recordEdit(this.history, target, r, editLabel(edit, target.raw));
	}

	/** As TaskWriter.toggle; `tasks` stands in for the Tasks plugin's toggle. */
	async toggle(path: string, n: number, tasks?: (line: string) => string) {
		const target = { path, line: n, raw: this.line(path, n) };
		const r = await checkedWrite(this.note(path), target, this.pending, toggleCompute(target, false, tasks, undefined, OPTS));
		afterWrite(this.history, target, r);
		recordToggle(this.history, target, r);
		return r;
	}

	async completeRecurring(path: string, n: number, next: string): Promise<void> {
		assert.equal((await this.toggle(path, n, () => next)).status, 'written');
	}

	/** As TaskWriter.add: insert after the anchor, then move recorded lines below it. */
	async add(path: string, anchorLine: number, text: string): Promise<void> {
		const anchor = { path, line: anchorLine, raw: this.line(path, anchorLine) };
		let at = -1;
		const r = await checkedWrite(this.note(path), anchor, this.pending, (d) => {
			const res = insertTaskInContent(d, anchor, { text }, OPTS);
			if (res.ok) at = res.line;
			return res;
		});
		assert.equal(r.status, 'written');
		recordAdd(this.history, path, at);
	}

	undo(entry?: UndoEntry) {
		return undoFrom(this.history, entry, (s: UndoStep) => {
			const target = { path: s.path, line: s.line, raw: s.written };
			return checkedWrite(this.note(s.path), target, this.pending, (d) => replaceLineInContent(d, target, s.original));
		});
	}
}

const NOTE = '# Tasks\n- [ ] Fix gate 📅 2026-11-18\n- [ ] Paint shed ⏫\n- [ ] Water plants 🔁 every week 📅 2026-11-20\n- [ ] Call Sam\n';
const due = (value: string): TaskEdit => ({ kind: 'date', field: 'due', value });

// ---- Positive ----

test('undo puts the last change back, byte for byte, and empties the history', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.edit('A.md', 1, due('2026-12-01'));
	assert.equal(s.line('A.md', 1), '- [ ] Fix gate 📅 2026-12-01');
	const out = await s.undo();
	assert.equal(describeUndo(out), 'Undid the due date change on “Fix gate”.');
	assert.equal(s.notes.get('A.md'), NOTE);
	assert.equal(s.history.size, 0);
	assert.equal(describeUndo(await s.undo()), 'Nothing to undo.');
});

test('the latest change is undone first, then the one before', async () => {
	const s = new Session({ 'A.md': NOTE, 'B.md': NOTE });
	await s.edit('A.md', 1, due('2026-12-01'));
	await s.edit('B.md', 2, { kind: 'priority', value: 'low' });
	await s.undo();
	assert.equal(s.notes.get('B.md'), NOTE, 'B, the latest, first');
	assert.equal(s.line('A.md', 1), '- [ ] Fix gate 📅 2026-12-01', 'A not yet');
	await s.undo();
	assert.equal(s.notes.get('A.md'), NOTE);
});

test('two changes to the same task undo back to the original', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.edit('A.md', 1, due('2026-12-01'));
	await s.edit('A.md', 1, { kind: 'text', value: 'Fix the gate' });
	await s.undo();
	assert.equal(s.line('A.md', 1), '- [ ] Fix gate 📅 2026-12-01');
	await s.undo();
	assert.equal(s.notes.get('A.md'), NOTE);
});

test('a notice’s Undo undoes its own change, even when it is not the latest', async () => {
	const s = new Session({ 'A.md': NOTE });
	const first = await s.edit('A.md', 1, due('2026-12-01'));
	await s.edit('A.md', 2, { kind: 'priority', value: 'low' });
	assert.ok(first);
	await s.undo(first);
	assert.equal(s.line('A.md', 1), '- [ ] Fix gate 📅 2026-11-18');
	assert.equal(s.line('A.md', 2), '- [ ] Paint shed 🔽', 'the later change stays');
	assert.equal(s.history.latest()?.label, 'priority change on “Paint shed”');
});

test('a bulk change undoes as one, last line first', async () => {
	const s = new Session({ 'A.md': NOTE });
	const steps: UndoStep[] = [];
	for (const n of [1, 2, 4]) {
		const raw = s.line('A.md', n);
		const target = { path: 'A.md', line: n, raw };
		const r = await checkedWrite(s.note('A.md'), target, s.pending, (d) => editInContent(d, target, due('2026-12-24'), OPTS));
		assert.ok(r.status === 'written');
		steps.push({ path: 'A.md', line: n, written: r.lines[0] ?? '', original: raw });
	}
	s.history.push('change', steps);
	assert.equal(describeUndo(await s.undo()), 'Undid 3 of 3 changes.');
	assert.equal(s.notes.get('A.md'), NOTE);
});

test('a tick is recorded and undone, completion date and all', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.toggle('A.md', 2);
	assert.equal(s.line('A.md', 2), '- [x] Paint shed ⏫ ✅ 2026-11-20');
	assert.equal(s.history.latest()?.label, 'completion on “Paint shed”');
	await s.undo();
	assert.equal(s.notes.get('A.md'), NOTE);
	const done = '# Done\n- [x] Old ✅ 2026-11-01\n';
	const d = new Session({ 'D.md': done });
	await d.toggle('D.md', 1);
	assert.equal(d.line('D.md', 1), '- [ ] Old');
	assert.equal(d.history.latest()?.label, 'reopening on “Old”');
	await d.undo();
	assert.equal(d.notes.get('D.md'), done);
});

test('a recurring completion through Tasks is not recorded (it adds a line), and a refused tick records nothing', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.completeRecurring('A.md', 3, '- [ ] Water plants 🔁 every week 📅 2026-11-27\n- [x] Water plants 🔁 every week 📅 2026-11-20 ✅ 2026-11-20');
	assert.equal(s.history.size, 0);
	const t = new Session({ 'A.md': NOTE });
	const r = await t.toggle('A.md', 3); // a recurring task with no Tasks plugin: refused
	assert.equal(r.status, 'refused');
	assert.equal(t.history.size, 0);
	assert.equal(t.notes.get('A.md'), NOTE);
});

test('a recurring completion above adds a line, and an older change below is still undone', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.edit('A.md', 4, { kind: 'text', value: 'Call Sam back' });
	const next = '- [ ] Water plants 🔁 every week 📅 2026-11-27\n- [x] Water plants 🔁 every week 📅 2026-11-20 ✅ 2026-11-20';
	await s.completeRecurring('A.md', 3, next);
	assert.equal(s.line('A.md', 5), '- [ ] Call Sam back', 'moved down one');
	await s.undo();
	assert.equal(s.line('A.md', 5), '- [ ] Call Sam');
});

test('a task added above moves recorded lines down with it', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.edit('A.md', 4, { kind: 'text', value: 'Call Sam back' });
	await s.add('A.md', 1, 'New first');
	assert.equal(s.line('A.md', 2), '- [ ] New first');
	await s.undo();
	assert.equal(s.line('A.md', 5), '- [ ] Call Sam');
	assert.equal(s.line('A.md', 2), '- [ ] New first', 'adding a task is not itself undone');
});

test('a task added just below a changed task leaves that change in place', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.edit('A.md', 1, due('2026-12-01'));
	await s.add('A.md', 1, 'Right after Fix gate');
	assert.equal(s.line('A.md', 2), '- [ ] Right after Fix gate');
	await s.undo();
	assert.equal(s.line('A.md', 1), '- [ ] Fix gate 📅 2026-11-18');
});

test('a renamed note, or a note in a renamed folder, is followed', async () => {
	const s = new Session({ 'Projects/A.md': NOTE });
	await s.edit('Projects/A.md', 1, due('2026-12-01'));
	s.notes.set('Work/A.md', s.notes.get('Projects/A.md') ?? '');
	s.notes.delete('Projects/A.md');
	s.history.rename('Projects', 'Work');
	await s.undo();
	assert.equal(s.notes.get('Work/A.md'), NOTE);

	const h = new UndoHistory();
	h.push('x', [{ path: 'A.md', line: 0, written: 'w', original: 'o' }, { path: 'Abc.md', line: 0, written: 'w', original: 'o' }]);
	h.rename('A.md', 'B.md');
	assert.deepEqual(h.latest()?.steps.map((st) => st.path), ['B.md', 'Abc.md'], 'only that note, not one whose name starts the same');
	const f = new UndoHistory();
	f.push('x', [{ path: 'Proj/a.md', line: 0, written: 'w', original: 'o' }, { path: 'Projects/a.md', line: 0, written: 'w', original: 'o' }]);
	f.rename('Proj', 'Work');
	assert.deepEqual(f.latest()?.steps.map((st) => st.path), ['Work/a.md', 'Projects/a.md'], 'a folder rename stops at the folder name');
});

test('the history keeps the last 20 changes', () => {
	const h = new UndoHistory();
	for (let i = 0; i < UNDO_LIMIT + 5; i++) h.push(`change ${i}`, [{ path: 'A.md', line: i, written: 'w', original: 'o' }]);
	assert.equal(h.size, UNDO_LIMIT);
	assert.equal(h.latest()?.label, `change ${UNDO_LIMIT + 4}`);
});

test('labels name the change and the task', () => {
	assert.equal(editLabel(due('2026-12-01'), '- [ ] Fix gate 📅 2026-11-18'), 'due date change on “Fix gate”');
	assert.equal(editLabel({ kind: 'date', field: 'scheduled', value: null }, '- [ ] A'), 'scheduled date change on “A”');
	assert.equal(editLabel({ kind: 'status', value: '/' }, '- [ ] A'), 'status change on “A”');
	assert.equal(editLabel({ kind: 'priority', value: 'high' }, '- [ ] A'), 'priority change on “A”');
	assert.equal(editLabel({ kind: 'text', value: 'B' }, '- [ ] A ⏫'), 'text change on “A”');
	assert.equal(toggleLabel('- [ ] A', true), 'completion on “A”');
	assert.equal(toggleLabel('- [x] A', false), 'reopening on “A”');
	assert.equal(editLabel(due('2026-12-01'), `- [ ] ${'x'.repeat(60)}`), `due date change on “${'x'.repeat(39)}…”`);
	assert.equal(editLabel(due('2026-12-01'), '- [ ] 📅 2026-11-18'), 'due date change', 'no empty quotes');
});

// ---- Negative: refused, nothing written ----

test('a line changed since Tasklines wrote it is not put back', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.edit('A.md', 1, due('2026-12-01'));
	const edited = (s.notes.get('A.md') ?? '').replace('Fix gate 📅 2026-12-01', 'Fix gate today 📅 2026-12-01');
	s.notes.set('A.md', edited);
	const out = await s.undo();
	assert.match(describeUndo(out), /^Couldn’t undo the due date change on “Fix gate”: The line has changed since then\. Nothing was changed\.$/);
	assert.equal(s.notes.get('A.md'), edited, 'your change wins');
	assert.equal(s.history.size, 0, 'and it is not offered again');
});

test('a line moved by an edit in the note is refused, never written elsewhere', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.edit('A.md', 2, { kind: 'priority', value: 'low' });
	const moved = (s.notes.get('A.md') ?? '').replace('# Tasks\n', '# Tasks\nA new paragraph\n');
	s.notes.set('A.md', moved);
	const out = await s.undo();
	assert.equal(out?.restored, 0);
	assert.equal(s.notes.get('A.md'), moved);
});

test('an undone change cannot be undone again', async () => {
	const s = new Session({ 'A.md': NOTE });
	const e = await s.edit('A.md', 1, due('2026-12-01'));
	assert.ok(e);
	await s.undo();
	assert.equal(s.history.has(e), false);
	assert.equal(await s.undo(e), null, 'its notice’s Undo now does nothing');
	assert.equal(s.notes.get('A.md'), NOTE);
});

test('a deleted note is reported', async () => {
	const s = new Session({ 'A.md': NOTE });
	await s.edit('A.md', 1, due('2026-12-01'));
	s.notes.delete('A.md');
	assert.match(describeUndo(await s.undo()), /^Couldn’t undo .*The note was moved or deleted\./);
});

test('a bulk change partly undone says how much', async () => {
	const s = new Session({ 'A.md': NOTE });
	const steps: UndoStep[] = [];
	for (const n of [1, 2]) {
		const raw = s.line('A.md', n);
		const target = { path: 'A.md', line: n, raw };
		const r = await checkedWrite(s.note('A.md'), target, s.pending, (d) => editInContent(d, target, { kind: 'priority', value: 'lowest' }, OPTS));
		assert.ok(r.status === 'written');
		steps.push({ path: 'A.md', line: n, written: r.lines[0] ?? '', original: raw });
	}
	s.history.push('change', steps);
	s.notes.set('A.md', (s.notes.get('A.md') ?? '').replace('Paint shed', 'Paint the shed'));
	assert.equal(describeUndo(await s.undo()), 'Undid 1 of 2 changes. 1 could not be put back: The line has changed since then.');
	assert.equal(s.line('A.md', 1), '- [ ] Fix gate 📅 2026-11-18');
});

test('nothing is recorded for a change that wrote nothing', async () => {
	const s = new Session({ 'A.md': NOTE });
	assert.equal(await s.edit('A.md', 1, due('2026-11-18')), null, 'same date: unchanged');
	assert.equal(s.history.push('x', []), null);
	assert.equal(s.history.size, 0);
});

// ---- Notes with Windows line endings (CRLF): every undo path keeps them ----

test('CRLF note: edits, ticks, an added task and a bulk change all undo byte for byte', async () => {
	const crlf = NOTE.replace(/\n/g, '\r\n');
	const s = new Session({ 'W.md': crlf });
	await s.edit('W.md', 1, due('2026-12-01'));
	await s.toggle('W.md', 2);
	await s.edit('W.md', 4, { kind: 'text', value: 'Call Sam back' });
	await s.add('W.md', 1, 'Inserted');
	assert.ok(!/[^\r]\n/.test(s.notes.get('W.md') ?? ''), 'every write kept CRLF');
	// A bulk change on top, then undo everything.
	const steps: UndoStep[] = [];
	for (const n of [1, 4]) {
		const raw = s.line('W.md', n);
		const target = { path: 'W.md', line: n, raw };
		const r = await checkedWrite(s.note('W.md'), target, s.pending, (d) => editInContent(d, target, { kind: 'priority', value: 'high' }, OPTS));
		assert.ok(r.status === 'written');
		steps.push({ path: 'W.md', line: n, written: r.lines[0] ?? '', original: raw });
	}
	s.history.push('change', steps);
	while (s.history.size) await s.undo();
	// Only the added task remains, which isn't undone; with it removed the note is as it started.
	const now = s.notes.get('W.md') ?? '';
	assert.ok(!/[^\r]\n/.test(now), 'still CRLF after every undo');
	assert.equal(now.replace('- [ ] Inserted\r\n', ''), crlf);
});

test('undo labels use the words shown, not the Markdown', () => {
	const label = editLabel({ kind: 'priority', value: 'high' }, '- [ ] **Call** [[Jim Smith|Jim]] about [the doc](https://example.com/a/very/long/address/that/would/be/cut)');
	assert.match(label, /Call Jim about the doc/);
	assert.doesNotMatch(label, /\[|\*|https/);
});
