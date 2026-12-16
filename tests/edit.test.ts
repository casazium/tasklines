import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, type EditOptions, type TaskEdit } from '../src/edit.ts';
import { parseTaskLine, statusKind, type ParsedTask } from '../src/parser.ts';
import { editInContent, splitLines } from '../src/writeback.ts';
import { fixtureLines } from './fixture-lines.ts';

const OPTS: EditOptions = { today: '2026-11-20', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };
const fixtures = fixtureLines;

function edit(line: string, e: TaskEdit, opts: Partial<EditOptions> = {}): string {
	const t = parseTaskLine(line);
	assert.ok(t);
	return applyEdit(line, t, e, { ...OPTS, ...opts });
}

// Fields an edit of `kind` may change; everything else must parse identically afterwards.
const ALLOWED: Record<string, Array<keyof ParsedTask>> = {
	due: ['due', 'fields', 'fieldNames', 'format'],
	scheduled: ['scheduled', 'fields', 'fieldNames', 'format'],
	priority: ['priority', 'fields', 'fieldNames', 'format'],
	status: ['status', 'done', 'cancelled', 'fields', 'fieldNames', 'format'],
	dates: ['start', 'due', 'fields', 'fieldNames', 'format'],
};
// The Dataview fields each edit may touch. Every other field keeps its value exactly, and a date field
// that is set (not cleared) keeps whatever follows its date, such as a time (`2026-12-09T10:30`).
const EDITED_FIELDS: Record<string, string[]> = {
	due: ['due'],
	scheduled: ['scheduled'],
	priority: ['priority'],
	status: ['completion', 'cancelled'],
	dates: ['start', 'due'],
};
function fieldsKept(kind: string, before: ParsedTask, after: ParsedTask): void {
	const edited = new Set(EDITED_FIELDS[kind] ?? []);
	for (const [key, was] of Object.entries(before.fields)) {
		const now = after.fields[key];
		if (!edited.has(key)) {
			assert.equal(now, was, `field ${key} must not change`);
			continue;
		}
		const dated = /^\d{4}-\d{2}-\d{2}(?=[\sT]|$)/u;
		if (now !== undefined && dated.test(was) && dated.test(now)) assert.equal(now.slice(10), was.slice(10), `what follows the ${key} date must stay`);
	}
}

/** How many times a Dataview key is on the line (the parser keeps every value of a repeated key). */
const fieldCount = (t: ParsedTask, key: string): number => t.fieldLists?.[key]?.length ?? (Object.prototype.hasOwnProperty.call(t.fields, key) ? 1 : 0);

const EDITS: Array<[string, TaskEdit, (t: ParsedTask) => void]> = [
	['due', { kind: 'date', field: 'due', value: '2030-01-02' }, (t) => assert.equal(t.due, '2030-01-02')],
	['due', { kind: 'date', field: 'due', value: null }, (t) => assert.equal(t.due, undefined)],
	['scheduled', { kind: 'date', field: 'scheduled', value: '2030-02-03' }, (t) => assert.equal(t.scheduled, '2030-02-03')],
	['priority', { kind: 'priority', value: 'lowest' }, (t) => assert.equal(t.priority, 'lowest')],
	['priority', { kind: 'priority', value: 'none' }, (t) => assert.equal(t.priority, 'none')],
	['status', { kind: 'status', value: '/' }, (t) => assert.equal(t.status, '/')],
	['dates', { kind: 'dates', changes: [{ field: 'start', value: '2030-03-04' }, { field: 'due', value: '2030-03-11' }] }, (t) => assert.deepEqual([t.start, t.due], ['2030-03-04', '2030-03-11'])],
];

for (const f of fixtures) {
	const before = parseTaskLine(f.line);
	if (!before) continue;
	for (const [kind, e, check] of EDITS) {
		test(`edit ${kind}=${JSON.stringify('value' in e ? e.value : '')}: ${f.name}`, () => {
			const doc = `# H\r\n${f.line}\r\ntail`;
			const r = editInContent(doc, { line: 1, raw: f.line }, e, OPTS);
			assert.ok(r.ok, r.ok ? '' : r.detail);
			const lines = splitLines(r.content);
			assert.deepEqual(lines[0], { text: '# H', eol: '\r\n' });
			assert.deepEqual(lines[2], { text: 'tail', eol: '' });
			assert.equal(lines[1]?.eol, '\r\n');
			const after = parseTaskLine(lines[1]?.text ?? '');
			assert.ok(after);
			check(after);
			fieldsKept(kind, before, after);
			// An edit changes a field where it is, or adds one: it never leaves a second copy beside the first.
			for (const key of Object.keys(after.fields)) assert.ok(fieldCount(after, key) <= Math.max(fieldCount(before, key), 1), `${key} written twice: ${lines[1]?.text}`);
			// Leaving done or cancelled takes that date off, whichever way it is written.
			if (kind === 'status' && statusKind(before.status) === 'done') assert.equal(after.done, undefined, `done date left on: ${lines[1]?.text}`);
			if (kind === 'status' && statusKind(before.status) === 'cancelled') assert.equal(after.cancelled, undefined, `cancelled date left on: ${lines[1]?.text}`);
			// A removed field takes its spelling with it; every key still there keeps its spelling.
			for (const [key, name] of Object.entries(after.fieldNames ?? {})) assert.equal(name, before.fieldNames?.[key], `${key} keeps its spelling`);
			for (const key of Object.keys(before) as Array<keyof ParsedTask>) {
				if (key === 'raw' || ALLOWED[kind]?.includes(key)) continue;
				assert.deepEqual(after[key], before[key], `${key} must not change`);
			}
		});
	}
}

test('dates: replace in place, keep the original emoji variant', () => {
	assert.equal(edit('- [ ] A 📆 2026-01-01 #x', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A 📆 2026-02-02 #x');
	assert.equal(edit('- [ ] A [due:: 2026-01-01] (who:: me)', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A [due:: 2026-02-02] (who:: me)');
	assert.equal(edit('- [ ] A (due:: 2026-01-01)', { kind: 'date', field: 'due', value: null }), '- [ ] A');
});

test('dates: added in the line’s own style, before a block id', () => {
	assert.equal(edit('- [ ] A ⏫', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A ⏫ 📅 2026-02-02');
	assert.equal(edit('- [ ] A [owner:: me]', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A [owner:: me] [due:: 2026-02-02]');
	assert.equal(edit('- [ ] A ^blk', { kind: 'date', field: 'start', value: '2026-02-02' }), '- [ ] A 🛫 2026-02-02 ^blk');
	assert.equal(edit('- [ ] Plain', { kind: 'date', field: 'due', value: '2026-02-02' }, { newFieldFormat: 'dataview' }), '- [ ] Plain [due:: 2026-02-02]');
});

test('dates in inline code are never edited', () => {
	assert.equal(edit('- [ ] A `📅 2026-01-01` 📅 2026-03-03', { kind: 'date', field: 'due', value: '2026-09-09' }), '- [ ] A `📅 2026-01-01` 📅 2026-09-09');
	assert.equal(edit('- [ ] A `📅 2026-01-01`', { kind: 'date', field: 'due', value: '2026-09-09' }), '- [ ] A `📅 2026-01-01` 📅 2026-09-09');
});

test('priority: swap emoji in place, Dataview field, remove', () => {
	assert.equal(edit('- [ ] A ⏫ 📅 2026-01-01', { kind: 'priority', value: 'low' }), '- [ ] A 🔽 📅 2026-01-01');
	assert.equal(edit('- [ ] A [priority:: high]', { kind: 'priority', value: 'medium' }), '- [ ] A [priority:: medium]');
	assert.equal(edit('- [ ] A 🔺 📅 2026-01-01', { kind: 'priority', value: 'none' }), '- [ ] A 📅 2026-01-01');
	assert.equal(edit('- [ ] A', { kind: 'priority', value: 'high' }), '- [ ] A ⏫');
});

test('status: done adds a completion date, leaving done removes it', () => {
	assert.equal(edit('- [/] A 📅 2026-01-01', { kind: 'status', value: 'x' }), '- [x] A 📅 2026-01-01 ✅ 2026-11-20');
	assert.equal(edit('- [x] A ✅ 2026-11-01', { kind: 'status', value: '/' }), '- [/] A');
	assert.equal(edit('- [ ] A', { kind: 'status', value: '?' }), '- [?] A');
	assert.equal(edit('- [x] A [completion:: 2026-11-01] [due:: 2026-01-01]', { kind: 'status', value: ' ' }), '- [ ] A [due:: 2026-01-01]');
});

test('invalid edits are refused, file unchanged', () => {
	const doc = '- [ ] A\n';
	for (const e of [{ kind: 'date', field: 'due', value: '31/12/2026' }, { kind: 'status', value: 'xx' }, { kind: 'status', value: ']' }] as TaskEdit[]) {
		const r = editInContent(doc, { line: 0, raw: '- [ ] A' }, e, OPTS);
		assert.equal(r.ok ? '' : r.reason, 'invalid-edit');
	}
	const stale = editInContent(doc, { line: 0, raw: '- [ ] B' }, { kind: 'priority', value: 'high' }, OPTS);
	assert.equal(stale.ok ? '' : stale.reason, 'line-changed');
});

test('a no-op edit reports changed: false', () => {
	const r = editInContent('- [ ] A ⏫', { line: 0, raw: '- [ ] A ⏫' }, { kind: 'priority', value: 'high' }, OPTS);
	assert.ok(r.ok && !r.changed);
});

test('fields with spaces around the key are changed where they are, never added twice', () => {
	// The parser trims the key, so `[due :: …]` is the due date; edits must find it too.
	assert.equal(edit('- [ ] A [due :: 2026-01-01]', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A [due :: 2026-02-02]');
	assert.equal(edit('- [ ] A [ due:: 2026-01-01] #x', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A [ due:: 2026-02-02] #x');
	assert.equal(edit('- [ ] A (Due  :: 2026-01-01)', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A (Due  :: 2026-02-02)');
	assert.equal(edit('- [ ] A [due :: 2026-01-01T10:30]', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A [due :: 2026-02-02T10:30]', 'the time stays');
	assert.equal(edit('- [ ] A [due :: 2026-01-01] [owner:: me]', { kind: 'date', field: 'due', value: null }), '- [ ] A [owner:: me]');
	assert.equal(edit('- [ ] A [scheduled :: 2026-01-01]', { kind: 'date', field: 'scheduled', value: '2026-02-02' }), '- [ ] A [scheduled :: 2026-02-02]');
	assert.equal(edit('- [ ] A [start :: 2026-01-01]', { kind: 'date', field: 'start', value: '2026-02-02' }), '- [ ] A [start :: 2026-02-02]');
	assert.equal(
		edit('- [ ] A [start :: 2026-01-01] [due :: 2026-01-08]', { kind: 'dates', changes: [{ field: 'start', value: '2026-02-01' }, { field: 'due', value: '2026-02-08' }] }),
		'- [ ] A [start :: 2026-02-01] [due :: 2026-02-08]',
	);
	assert.equal(edit('- [ ] A [priority :: high]', { kind: 'priority', value: 'low' }), '- [ ] A [priority :: low]');
	assert.equal(edit('- [ ] A [ priority:: high] [due:: 2026-01-01]', { kind: 'priority', value: 'none' }), '- [ ] A [due:: 2026-01-01]');
	assert.equal(edit('- [ ] A [repeat :: every week]', { kind: 'recurrence', value: 'every day' }), '- [ ] A [repeat :: every day]');
	assert.equal(edit('- [ ] A [repeat :: every week] [due:: 2026-01-01]', { kind: 'recurrence', value: null }), '- [ ] A [due:: 2026-01-01]');
	// Leaving done or cancelled takes the spaced date off; arriving adds the usual `key::` field.
	assert.equal(edit('- [x] A [completion :: 2026-11-01] [due:: 2026-01-01]', { kind: 'status', value: ' ' }), '- [ ] A [due:: 2026-01-01]');
	assert.equal(edit('- [-] A ( cancelled :: 2026-11-01)', { kind: 'status', value: ' ' }), '- [ ] A');
	assert.equal(edit('- [x] A [completion :: 2026-11-01] [due:: 2026-01-01]', { kind: 'status', value: '-' }), '- [-] A [due:: 2026-01-01] [cancelled:: 2026-11-20]');
	assert.equal(edit('- [ ] A [due :: 2026-01-01]', { kind: 'status', value: 'x' }), '- [x] A [due :: 2026-01-01] [completion:: 2026-11-20]');
	// A longer key that ends or starts with the same word is another field.
	assert.equal(edit('- [ ] A [overdue :: 2026-01-01]', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A [overdue :: 2026-01-01] [due:: 2026-02-02]');
	assert.equal(edit('- [ ] A [due date :: 2026-01-01]', { kind: 'date', field: 'due', value: '2026-02-02' }), '- [ ] A [due date :: 2026-01-01] [due:: 2026-02-02]');
});

test('status: cancelled dates follow the cancelled status, in the line’s style', () => {
	assert.equal(edit('- [ ] A 📅 2026-01-01', { kind: 'status', value: '-' }), '- [-] A 📅 2026-01-01 ❌ 2026-11-20');
	assert.equal(edit('- [ ] A [due:: 2026-01-01]', { kind: 'status', value: '-' }), '- [-] A [due:: 2026-01-01] [cancelled:: 2026-11-20]');
	assert.equal(edit('- [ ] Plain', { kind: 'status', value: '-' }), '- [-] Plain', 'plain lines get no date without Tasks');
	assert.equal(edit('- [ ] Plain', { kind: 'status', value: '-' }, { completionDate: 'off', plainGetsEmojiDate: true }), '- [-] Plain');
	assert.equal(edit('- [-] A ❌ 2026-11-01', { kind: 'status', value: ' ' }), '- [ ] A');
	assert.equal(edit('- [-] A ❌ 2026-11-01 📅 2026-01-01', { kind: 'status', value: 'x' }), '- [x] A 📅 2026-01-01 ✅ 2026-11-20', 'cancelled to done swaps the date');
	assert.equal(edit('- [-] A [cancelled:: 2026-11-01]', { kind: 'status', value: ' ' }), '- [ ] A');
	assert.equal(edit('- [x] A ✅ 2026-11-01', { kind: 'status', value: '-' }), '- [-] A ❌ 2026-11-20', 'done to cancelled swaps the date');
	assert.equal(edit('- [-] A `❌ 2026-11-01`', { kind: 'status', value: ' ' }), '- [ ] A `❌ 2026-11-01`', 'never inside inline code');
});

test('an edit never rewrites a date inside a link, a comment or inline code', () => {
	const due = { kind: 'date', field: 'due', value: '2030-01-02' } as const;
	assert.equal(edit('- [ ] [[📅 2026-05-05 meeting]] notes', due), '- [ ] [[📅 2026-05-05 meeting]] notes 📅 2030-01-02');
	assert.equal(edit('- [ ] [x](https://e.com/📅2026-02-02) 📅 2026-01-01', due), '- [ ] [x](https://e.com/📅2026-02-02) 📅 2030-01-02');
	assert.equal(edit('- [ ] %% 📅 2026-03-03 %% later', due), '- [ ] %% 📅 2026-03-03 %% later 📅 2030-01-02');
	assert.equal(edit('- [ ] ``a 📅 2026-01-01 ` b`` c', due), '- [ ] ``a 📅 2026-01-01 ` b`` c 📅 2030-01-02');
});

test('a status that is one emoji is replaced whole', () => {
	assert.equal(edit('- [🔥] Hot', { kind: 'status', value: '/' }), '- [/] Hot');
	assert.equal(edit('- [/] Hot', { kind: 'status', value: '🔥' }), '- [🔥] Hot');
});

test('a due, priority or repeat value holding a link is refused, not overwritten; a repeated repeat:: rule edits its first copy', () => {
	const opts = { today: '2026-12-15', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'dataview' } as const;
	const run = (line: string, edit: Parameters<typeof applyEdit>[2]) => {
		const task = parseTaskLine(line);
		assert.ok(task);
		return applyEdit(line, task, edit, opts);
	};
	// A link may be a daily note or a page the value stands for: the line is left as it is.
	assert.throws(() => run('- [ ] a [due:: [x](https://e.com)] b', { kind: 'date', field: 'due', value: '2026-12-25' }));
	assert.throws(() => run('- [ ] a [priority:: [[High]]]', { kind: 'priority', value: 'low' }));
	assert.throws(() => run('- [ ] a (repeat:: [x](y)) [cost:: 5]', { kind: 'recurrence', value: 'every day' }));
	assert.equal(run('- [ ] a [repeat:: every day] [repeat:: every week]', { kind: 'recurrence', value: 'every month' }), '- [ ] a [repeat:: every month] [repeat:: every week]');
});
