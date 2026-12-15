// Editing a Dataview inline field's value from its column: change in place, add, refuse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, EditRefusal, fieldValueProblem, type EditOptions } from '../src/edit.ts';
import { parseTaskLine } from '../src/parser.ts';
import { editInContent, splitLines } from '../src/writeback.ts';
import { editLabel } from '../src/undo-history.ts';
import { FIELDS_WITH_OWN_COLUMNS } from '../src/fields.ts';
import { fixtureLines } from './fixture-lines.ts';

const OPTS: EditOptions = { today: '2026-12-15', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };
const set = (line: string, key: string, value: string): string => {
	const task = parseTaskLine(line);
	assert.ok(task, line);
	return applyEdit(line, task, { kind: 'field', key, value }, OPTS);
};

test('a field changes in place, keeping its key spelling, brackets and spacing', () => {
	const cases: Array<[string, string, string, string]> = [
		['- [ ] a [estimate:: 2] [cost:: 5]', 'estimate', '3', '- [ ] a [estimate:: 3] [cost:: 5]'],
		['- [ ] a [Estimate :: 2] b', 'estimate', '4h', '- [ ] a [Estimate :: 4h] b'],
		['- [ ] a (context:: 🏠) ^b1', 'context', '💻 desk', '- [ ] a (context:: 💻 desk) ^b1'],
		['- [ ] a [hype:: ] [joy:: 1]', 'hype', '2', '- [ ] a [hype:: 2] [joy:: 1]'],
		['- [ ] a [hype::] [joy:: 1]', 'hype', '2', '- [ ] a [hype:: 2] [joy:: 1]'],
		['- [ ] a [time spent::   1h  ] x', 'time spent', '2h', '- [ ] a [time spent::   2h  ] x'],
		['- [ ] a [k::old] x', 'k', 'new', '- [ ] a [k::new] x'],
		['- [ ] a [link:: [[A]]]', 'link', '[[B|b]], [doc](https://e.com)', '- [ ] a [link:: [[B|b]], [doc](https://e.com)]'],
		['- [ ] a [joy:: 1]', 'joy', '  5  ', '- [ ] a [joy:: 5]'],
		['- [ ] a `[joy:: 1]` [joy:: 2]', 'joy', '3', '- [ ] a `[joy:: 1]` [joy:: 3]'],
		['- [ ] emoji 📅 2026-12-20 [estimate:: 1]', 'estimate', '2', '- [ ] emoji 📅 2026-12-20 [estimate:: 2]'],
	];
	for (const [line, key, value, want] of cases) assert.equal(set(line, key, value), want, line);
});

test('clearing a value keeps the field as a placeholder', () => {
	assert.equal(set('- [ ] a [joy:: 1] b', 'joy', ''), '- [ ] a [joy:: ] b');
	assert.equal(set('- [ ] a (joy:: 1)', 'joy', '   '), '- [ ] a (joy:: )');
	assert.equal(set('- [ ] a', 'joy', ''), '- [ ] a', 'nothing to add');
});

test('a missing field is added on plain and Dataview lines, before a block id', () => {
	assert.equal(set('- [ ] plain task', 'estimate', '2'), '- [ ] plain task [estimate:: 2]');
	assert.equal(set('- [ ] plain task ^id1', 'estimate', '2'), '- [ ] plain task [estimate:: 2] ^id1');
	assert.equal(set('- [ ] dv [due:: 2026-12-20]', 'time spent', '1h'), '- [ ] dv [due:: 2026-12-20] [time spent:: 1h]');
});

test('refused: adding to a line with Tasks emoji, a repeated key, a value that would not read back', () => {
	const refused = (line: string, key: string, value: string) => assert.throws(() => set(line, key, value), EditRefusal, `${line} ${key}=${value}`);
	refused('- [ ] emoji task 📅 2026-12-20', 'estimate', '2');
	refused('- [ ] mixed ⏫ [owner:: Bob]', 'estimate', '2');
	refused('- [ ] a [joy:: 1] [joy:: 2]', 'joy', '3');
	refused('- [ ] a [joy:: 1] (Joy :: 2)', 'joy', '3');
	for (const bad of ['x]y', 'a::b', '(p)', '`c`', '%%n%%', '[[open', 'two\nlines']) refused('- [ ] a [joy:: 1]', 'joy', bad);
	// Inline code in the value is never touched: changing it, or keeping it, is refused.
	refused('- [ ] t [k:: a `x` b] c', 'k', 'z');
	refused('- [ ] t [k:: run `npm ci` first] c', 'k', 'run `npm ci` first today');
	refused('- [ ] t [k:: ok]', 'k', 'a \uE0000\uE000 b');
	assert.equal(set('- [ ] t `[k:: in code]` [k:: out]', 'k', 'new'), '- [ ] t `[k:: in code]` [k:: new]');
	// Read as a Tasks date once inside the field: the line would read differently.
	refused('- [ ] a [joy:: 1]', 'joy', '📅 2026-01-01');
});

test('ids and dependencies are ordinary fields; keys with their own columns never go through the field edit', () => {
	assert.equal(set("- [ ] a [id:: 'YYWW𐖶001'] [blockedBy:: x2]", 'id', "'YYWW𐖶002'"), "- [ ] a [id:: 'YYWW𐖶002'] [blockedBy:: x2]");
	assert.equal(set('- [ ] a [dependsOn:: x0]', 'dependson', 'x0, x1'), '- [ ] a [dependsOn:: x0, x1]');
	assert.equal(set('- [ ] a [owner:: Bob]', 'blockedby', 'x2'), '- [ ] a [owner:: Bob] [blockedby:: x2]');
	for (const key of ['due', 'scheduled', 'start', 'created', 'completion', 'cancelled', 'priority', 'repeat']) {
		assert.throws(() => set('- [ ] a [joy:: 1]', key, '2026-01-01'));
	}
});

test('fieldValueProblem explains values that can not go in a field', () => {
	assert.equal(fieldValueProblem('2h'), null);
	assert.equal(fieldValueProblem('[[A|b]], [c](https://e.com/x)'), null);
	assert.ok(fieldValueProblem('a\nb'));
	assert.ok(fieldValueProblem('a]'));
});

test('the undo label names the field', () => {
	assert.match(editLabel({ kind: 'field', key: 'estimate', value: '3' }, '- [ ] Book the venue [estimate:: 2]'), /estimate/);
});

// Every fixture line: set each of its own fields, and a new one. The write either refuses or changes
// only that field, in a note with CRLF endings around it.
for (const f of fixtureLines) {
	const before = parseTaskLine(f.line);
	if (!before) continue;
	const own = Object.keys(before.fields).filter((k) => !FIELDS_WITH_OWN_COLUMNS.has(k));
	for (const key of [...own, 'fresh field']) {
		test(`field ${key}: ${f.name}`, () => {
			const doc = `# H\r\n${f.line}\r\ntail`;
			const r = editInContent(doc, { line: 1, raw: f.line }, { kind: 'field', key, value: 'v9' }, OPTS);
			if (!r.ok) {
				assert.equal(r.reason, 'edit-refused', r.detail);
				return;
			}
			const lines = splitLines(r.content);
			assert.deepEqual(lines[0], { text: '# H', eol: '\r\n' });
			assert.deepEqual(lines[2], { text: 'tail', eol: '' });
			const after = parseTaskLine(lines[1]?.text ?? '');
			assert.ok(after);
			assert.equal(after.fields[key], 'v9');
			for (const [k, v] of Object.entries(before.fields)) if (k !== key) assert.equal(after.fields[k], v, `field ${k} kept`);
			for (const k of ['status', 'due', 'scheduled', 'start', 'created', 'done', 'cancelled', 'priority', 'recurrence', 'tags', 'links', 'blockId', 'id', 'dependsOn'] as const) {
				assert.deepEqual(after[k], before[k], `${k} kept`);
			}
			assert.equal(after.text.replace(/\s+/g, ' ').trim(), before.text.replace(/\s+/g, ' ').trim());
		});
	}
}
