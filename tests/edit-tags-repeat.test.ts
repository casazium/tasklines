// Editing tags and the repeat rule: what changes on the line, what is refused, and that every
// fixture either takes the edit with nothing else changed or refuses it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, normalizeTag, tagsEdit, type EditOptions, type TaskEdit } from '../src/edit.ts';
import { parseTaskLine, type ParsedTask } from '../src/parser.ts';
import { editInContent, splitLines } from '../src/writeback.ts';
import { fixtureLines } from './fixture-lines.ts';

const OPTS: EditOptions = { today: '2026-11-20', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };

function edit(line: string, e: TaskEdit, opts: Partial<EditOptions> = {}): string {
	const t = parseTaskLine(line);
	assert.ok(t);
	return applyEdit(line, t, e, { ...OPTS, ...opts });
}
const tags = (line: string, add: string[], remove: string[] = []) => edit(line, { kind: 'tags', add, remove });
const repeat = (line: string, value: string | null, opts: Partial<EditOptions> = {}) => edit(line, { kind: 'recurrence', value }, opts);

test('a tag is typed with or without #, and must be one the parser reads', () => {
	assert.equal(normalizeTag('work'), '#work');
	assert.equal(normalizeTag(' #a/b-c_1 '), '#a/b-c_1');
	assert.equal(normalizeTag('#日本'), '#日本');
	for (const bad of ['', '#', '123', '#2026', 'two words', 'a.b', '#a#b']) assert.equal(normalizeTag(bad), null, bad);
	assert.throws(() => tags('- [ ] A', ['123']), /can’t be a tag/);
});

test('tags: added at the end, before a block id, never twice', () => {
	assert.equal(tags('- [ ] Buy milk', ['shop']), '- [ ] Buy milk #shop');
	assert.equal(tags('- [ ] Buy milk 📅 2026-12-01', ['#shop']), '- [ ] Buy milk 📅 2026-12-01 #shop');
	assert.equal(tags('- [ ] A [due:: 2026-12-01] ^blk', ['x']), '- [ ] A [due:: 2026-12-01] #x ^blk');
	assert.equal(tags('- [ ] A #Shop', ['shop']), '- [ ] A #Shop', 'already there, in another case');
	assert.equal(tags('- [ ] A 🔁 every week', ['x']), '- [ ] A 🔁 every week #x', 'the rule ends before the tag');
	assert.equal(parseTaskLine(tags('- [ ] A 🔁 every week', ['x']))?.recurrence, 'every week');
});

test('tags: removed wherever they are, with the space before them, in any case', () => {
	assert.equal(tags('- [ ] Buy #shop milk', [], ['shop']), '- [ ] Buy milk');
	assert.equal(tags('- [ ] #shop Buy milk', [], ['#SHOP']), '- [ ] Buy milk');
	assert.equal(tags('- [ ] Buy milk 📅 2026-12-01 #shop', [], ['shop']), '- [ ] Buy milk 📅 2026-12-01');
	assert.equal(tags('- [ ] A #x B #x', [], ['x']), '- [ ] A B');
	assert.equal(tags('- [ ] A #x/y #x', [], ['x']), '- [ ] A #x/y', 'a nested tag is another tag');
	assert.equal(tags('- [ ] A #old', ['new'], ['old']), '- [ ] A #new');
	assert.equal(tags('- [ ] A', [], ['absent']), '- [ ] A');
});

test('tags: code, links and field values are not tags and stay', () => {
	assert.equal(tags('- [ ] A `#x` #x', [], ['x']), '- [ ] A `#x`');
	assert.equal(tags('- [ ] See [[Note#x]] #x', [], ['x']), '- [ ] See [[Note#x]]');
	assert.equal(tags('- [ ] A [topic:: #x] #x', [], ['x']), '- [ ] A [topic:: #x]');
	// The parser counts a tag in a comment, but comments are never edited: refuse rather than leave it half done.
	assert.throws(() => tags('- [ ] A %% #x %% #x', [], ['x']), /remove it in the note/);
});

test('a Tags cell: words gone come off, new words go on, case and # ignored', () => {
	assert.equal(tagsEdit(['#a', '#b'], '#a #b'), null);
	assert.equal(tagsEdit(['#a', '#B'], 'A b'), null);
	assert.deepEqual(tagsEdit(['#a', '#b'], '#a c'), { kind: 'tags', add: ['c'], remove: ['#b'] });
	assert.deepEqual(tagsEdit(['#a'], ''), { kind: 'tags', add: [], remove: ['#a'] });
	assert.deepEqual(tagsEdit([], '#x x  #y'), { kind: 'tags', add: ['#x', '#y'], remove: [] });
	assert.equal(tags('- [ ] A #a #b', ['c'], ['#b']), '- [ ] A #a #c');
});

test('repeat: set, change and remove in the line’s own style', () => {
	assert.equal(repeat('- [ ] A 📅 2026-12-01', 'every week'), '- [ ] A 📅 2026-12-01 🔁 every week');
	assert.equal(repeat('- [ ] A 🔁 every day 📅 2026-12-01', 'every 2 weeks'), '- [ ] A 🔁 every 2 weeks 📅 2026-12-01');
	assert.equal(repeat('- [ ] A 🔁 every day 📅 2026-12-01', null), '- [ ] A 📅 2026-12-01');
	assert.equal(repeat('- [ ] A [due:: 2026-12-01]', 'every month'), '- [ ] A [due:: 2026-12-01] [repeat:: every month]');
	assert.equal(repeat('- [ ] A [repeat:: every day] (due:: 2026-12-01)', 'Every Monday'), '- [ ] A [repeat:: Every Monday] (due:: 2026-12-01)');
	assert.equal(repeat('- [ ] A (repeat:: every day)', null), '- [ ] A');
	assert.equal(repeat('- [ ] Plain', 'every week', { newFieldFormat: 'dataview' }), '- [ ] Plain [repeat:: every week]');
	assert.equal(repeat('- [ ] A ^blk', 'every   week'), '- [ ] A 🔁 every week ^blk');
	assert.equal(repeat('- [ ] A', null), '- [ ] A');
});

test('repeat: a rule starts with every, is one line, and must read back', () => {
	assert.throws(() => repeat('- [ ] A', 'weekly'), /starts with “every”/);
	assert.throws(() => repeat('- [ ] A', 'every week\nx'), /starts with “every”/);
	assert.throws(() => repeat('- [ ] A', 'every week 📅 2026-01-01'), /would not read back/);
	assert.throws(() => repeat('- [ ] A', 'every week #x'), /would not read back/);
	assert.throws(() => repeat('- [ ] A [due:: 2026-12-01]', 'every week [x:: y]'), /would not read back/);
});

const strip = (t: ParsedTask, keys: Array<keyof ParsedTask>) => {
	const out: Partial<ParsedTask> = { ...t };
	for (const k of ['raw', ...keys] as Array<keyof ParsedTask>) delete out[k];
	return out;
};
const lower = (list: string[]) => list.map((x) => x.toLowerCase());
const wordsBesidesTags = (text: string) => text.split(/\s+/).filter((w) => w && !w.startsWith('#')).join(' ');

for (const f of fixtureLines) {
	const before = parseTaskLine(f.line);
	if (!before) continue;
	const edits: Array<Extract<TaskEdit, { kind: 'tags' | 'recurrence' }>> = [
		{ kind: 'tags', add: ['#added'], remove: before.tags.slice(0, 1) },
		{ kind: 'recurrence', value: 'every 3 days' },
		{ kind: 'recurrence', value: null },
	];
	for (const e of edits) {
		test(`edit ${e.kind} ${JSON.stringify(e)}: ${f.name}`, () => {
			const doc = `# H\r\n${f.line}\r\ntail`;
			const r = editInContent(doc, { line: 1, raw: f.line }, e, OPTS);
			if (!r.ok) {
				assert.ok(r.reason === 'invalid-edit' || r.reason === 'edit-refused', r.reason);
				return;
			}
			const lines = splitLines(r.content);
			assert.deepEqual([lines[0], lines[2], lines[1]?.eol], [{ text: '# H', eol: '\r\n' }, { text: 'tail', eol: '' }, '\r\n']);
			const after = parseTaskLine(lines[1]?.text ?? '');
			assert.ok(after);
			if (e.kind === 'tags') {
				const want = lower(before.tags).filter((x) => !lower(e.remove).includes(x));
				assert.ok(lower(after.tags).includes('#added'));
				for (const x of want) assert.ok(lower(after.tags).includes(x), `kept ${x}`);
				for (const x of lower(e.remove)) assert.ok(!lower(after.tags).includes(x), `removed ${x}`);
				assert.equal(wordsBesidesTags(after.text), wordsBesidesTags(before.text));
				assert.deepEqual(strip(after, ['text', 'tags']), strip(before, ['text', 'tags']));
			} else {
				assert.equal(after.recurrence, e.value ?? undefined);
				assert.equal(after.text, before.text);
				const { repeat: _a, ...fa } = after.fields;
				const { repeat: _b, ...fb } = before.fields;
				assert.deepEqual(fa, fb);
				assert.deepEqual(strip(after, ['recurrence', 'fields', 'format']), strip(before, ['recurrence', 'fields', 'format']));
			}
		});
	}
}

test('a refusal worded for the user reaches the writer as edit-refused, with its words', () => {
	const r = editInContent('- [ ] A', { line: 0, raw: '- [ ] A' }, { kind: 'recurrence', value: 'weekly' }, OPTS);
	assert.ok(!r.ok);
	assert.equal(r.reason, 'edit-refused');
	assert.match(r.detail, /starts with “every”/);
});
