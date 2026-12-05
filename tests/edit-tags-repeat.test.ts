// Editing tags and the repeat rule: what changes on the line, what is refused, and that every
// fixture either takes the edit with nothing else changed or refuses it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, keepGlobalFilter, normalizeTag, tagsEdit, tagsHoldingFilter, type EditOptions, type TaskEdit } from '../src/edit.ts';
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
	// A tag in a comment counts (Obsidian reads it as one too), but comments are never edited: refuse rather than leave it half done.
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

// Counted so a run where every edit is quietly refused can't pass.
const landed = { fixtures: 0, tags: 0, recurrence: 0 };
for (const f of fixtureLines) {
	const before = parseTaskLine(f.line);
	if (!before) continue;
	landed.fixtures++;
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
			if (e.kind === 'tags' || e.value !== null) landed[e.kind]++;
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

test('fixtures: tag and repeat edits land on nearly every line', () => {
	assert.ok(landed.fixtures > 50, JSON.stringify(landed));
	assert.ok(landed.tags > landed.fixtures * 0.9 && landed.recurrence > landed.fixtures * 0.9, JSON.stringify(landed));
});

test('a refusal worded for the user reaches the writer as edit-refused, with its words', () => {
	const r = editInContent('- [ ] A', { line: 0, raw: '- [ ] A' }, { kind: 'recurrence', value: 'weekly' }, OPTS);
	assert.ok(!r.ok);
	assert.equal(r.reason, 'edit-refused');
	assert.match(r.detail, /starts with “every”/);
});

const guard = (line: string, remove: string[], filter: string | undefined, add: string[] = []) => keepGlobalFilter(line, { kind: 'tags', add, remove }, filter);

test('global filter: a cell never takes it off; the other tags still go', () => {
	const line = '- [ ] A #task #work #home';
	assert.deepEqual(guard(line, ['#task', '#work'], '#task'), { edit: { kind: 'tags', add: [], remove: ['#work'] }, kept: ['#task'] });
	assert.deepEqual(guard(line, ['#task'], '#task'), { edit: null, kept: ['#task'] }, 'nothing left to do');
	assert.deepEqual(guard(line, ['#task'], '#task', ['#new']), { edit: { kind: 'tags', add: ['#new'], remove: [] }, kept: ['#task'] }, 'an addition still happens');
	assert.deepEqual(guard(line, ['#work'], '#task').kept, [], 'other tags are free to go');
	assert.deepEqual(guard(line, ['#task'], undefined).kept, [], 'no filter');
	assert.deepEqual(guard('- [ ] A #work', ['#work'], '#task').kept, [], 'a line without the filter');
});

test('global filter: matched as text, like Tasks, whatever it is', () => {
	// Removing #tasks would take "#task" off the line too.
	assert.deepEqual(tagsHoldingFilter('- [ ] A #tasks', ['#tasks'], '#task'), ['#tasks']);
	// A filter that isn't a tag: TODO stays in the text, so the tag can go.
	assert.deepEqual(tagsHoldingFilter('- [ ] TODO A #todo', ['#todo'], 'TODO'), []);
	// Case matters, as in Tasks: #TODO holds TODO, #todo doesn't.
	assert.deepEqual(tagsHoldingFilter('- [ ] A #TODO #todo', ['#TODO'], 'TODO'), ['#TODO']);
	// Removing a tag in any case removes both copies, so the guard sees both go.
	assert.deepEqual(guard('- [ ] A #Task #task', ['#task'], '#task').kept, ['#task']);
	// A refused removal can't take anything off.
	assert.deepEqual(tagsHoldingFilter('- [ ] A %% #task %% #task', ['#task'], '#task'), []);
});

test('global filter: two tags that only together hold it are both kept', () => {
	// The filter is two words; each tag alone leaves one, together they leave none.
	const line = '- [ ] A #x #y';
	assert.deepEqual(guard(line, ['#x', '#y'], '#x #y').kept.sort(), ['#x', '#y']);
	assert.deepEqual(guard('- [ ] A #x #y #z', ['#z'], '#x #y').kept, []);
	// Each alone leaves "#a" on the line (in the other tag); both together don't, so both stay.
	assert.deepEqual(guard('- [ ] A #ab #ac', ['#ab', '#ac'], '#a'), { edit: null, kept: ['#ab', '#ac'] });
	assert.deepEqual(guard('- [ ] A #ab #ac', ['#ab', '#ac'], '#a', ['#new']).edit, { kind: 'tags', add: ['#new'], remove: [] });
});

test('edge cases: tags', () => {
	// Never leave a task with no words, as a text edit wouldn't.
	assert.throws(() => tags('- [ ] #a', [], ['#a']), /no text/);
	assert.throws(() => tags('- [ ] #a 📅 2026-01-01', [], ['#a']), /no text/);
	assert.equal(tags('- [ ] #a', ['#b'], ['#a']), '- [ ] #b', 'replacing the only tag keeps a word');
	assert.equal(tags('- [ ]', ['#a']), '- [ ] #a', 'an empty task can still get a tag');
	// Punctuation after a tag stays with the text.
	assert.equal(tags('- [ ] Buy #shop, milk', [], ['shop']), '- [ ] Buy, milk');
	assert.equal(tags('- [ ] Ask (#bob) today', [], ['bob']), '- [ ] Ask (#bob) today', 'not a tag after a bracket');
	// A tag joined to the next (#x#y) isn't taken out: that would glue the text together.
	assert.throws(() => tags('- [ ] A #x#y', [], ['x']), /remove it in the note/);
	// Adding and removing the same tag in one edit: removing wins.
	assert.equal(tags('- [ ] A #x', ['#x'], ['#x']), '- [ ] A');
	assert.equal(tags('- [ ] A', ['#x'], ['#x']), '- [ ] A');
	// Other scripts and the parser's own tag rules.
	assert.equal(tags('- [ ] 买牛奶 #购物', [], ['#购物']), '- [ ] 买牛奶');
	assert.equal(tags('- [ ] A', ['#2026-plan']), '- [ ] A #2026-plan', 'digits with letters are a tag');
	assert.throws(() => tags('- [ ] A', ['#2026/12']), /can’t be a tag/, 'only digits and slashes is not');
	// Block ids, callouts and indentation stay as they are.
	assert.equal(tags('> - [ ] A #x ^blk', [], ['#x']), '> - [ ] A ^blk');
	assert.equal(tags('\t- [ ] A', ['#x']), '\t- [ ] A #x');
});

test('edge cases: the Tags cell', () => {
	// Commas separate tags, as people often type them.
	assert.deepEqual(tagsEdit(['#a'], '#a, #b'), { kind: 'tags', add: ['#b'], remove: [] });
	assert.deepEqual(tagsEdit(['#a', '#b'], '#a,#b,'), null);
	assert.deepEqual(tagsEdit(['#a'], '  '), { kind: 'tags', add: [], remove: ['#a'] });
	// A word that can't be a tag reaches the edit, which refuses it with the reason.
	const e = tagsEdit([], '#ok 123');
	assert.ok(e);
	assert.throws(() => edit('- [ ] A', e), /“123” can’t be a tag/);
	// Duplicated tags on the line come off together.
	assert.deepEqual(tagsEdit(['#a', '#a'], ''), { kind: 'tags', add: [], remove: ['#a', '#a'] });
	assert.equal(edit('- [ ] A #a B #a', { kind: 'tags', add: [], remove: ['#a', '#a'] }), '- [ ] A B');
});

test('edge cases: repeat rules', () => {
	assert.throws(() => repeat('- [ ] A', 'every'), /starts with “every”/, 'every needs a period');
	assert.throws(() => repeat('- [ ] A', '  '), /starts with “every”/, 'spaces are not a rule (an empty cell sends null)');
	assert.throws(() => repeat('- [ ] A [due:: 2026-01-01]', 'every week (x)'), /would not read back/, 'brackets end a Dataview field');
	// The emoji with a variant selector is found and rewritten plainly.
	assert.equal(repeat('- [ ] A 🔁️ every day 📅 2026-01-01', 'every week'), '- [ ] A 🔁 every week 📅 2026-01-01');
	// A done task can lose its rule; its completion date stays.
	assert.equal(repeat('- [x] A 🔁 every day ✅ 2026-01-01', null), '- [x] A ✅ 2026-01-01');
	// A rule ends before a tag; changing it keeps the tag.
	assert.equal(repeat('- [ ] A 🔁 every day #x', 'every week'), '- [ ] A 🔁 every week #x');
	// A rule in inline code is text: the real rule is added after it.
	assert.equal(repeat('- [ ] A `🔁 every day`', 'every week'), '- [ ] A `🔁 every day` 🔁 every week');
	// Both styles on one line: removing the emoji rule would expose the field's, so it's refused.
	assert.throws(() => repeat('- [ ] A [repeat:: every day] 🔁 every week', null), /would not read back/);
	// Two emoji rules: the second would take over, so it's refused too.
	assert.throws(() => repeat('- [ ] A 🔁 every day 🔁 every week', null), /would not read back/);
});
