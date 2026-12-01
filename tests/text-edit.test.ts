// Editing a task's description. The rule this guards: only the description changes. Every field,
// the indent, the marker, the line ending and every other line stay byte for byte, and a line
// whose description can't be found as one piece is refused rather than guessed at.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdit, textEditProblem, textEditWarning, textSpan, type EditOptions } from '../src/edit.ts';
import { parseTaskLine, type ParsedTask } from '../src/parser.ts';
import { editInContent, splitLines } from '../src/writeback.ts';
import { fixtureLines } from './fixture-lines.ts';

const OPTS: EditOptions = { today: '2026-11-20', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };

function parse(line: string): ParsedTask {
	const t = parseTaskLine(line);
	assert.ok(t, `not a task: ${line}`);
	return t;
}
const setText = (line: string, value: string) => applyEdit(line, parse(line), { kind: 'text', value }, OPTS);

/** Everything but the description and what is read from it. */
function fieldsOf(t: ParsedTask): Record<string, unknown> {
	const { raw: _r, text: _t, tags: _g, links: _l, ...rest } = t;
	return rest;
}

// ---- Positive: exact output for the shapes people write ----

const CHANGES: Array<[string, string, string, string]> = [
	['plain', '- [ ] Buy milk', 'Buy oat milk', '- [ ] Buy oat milk'],
	['Tasks emoji fields stay put', '- [ ] Buy milk 📅 2026-01-01 ⏫', 'Buy oat milk', '- [ ] Buy oat milk 📅 2026-01-01 ⏫'],
	['Dataview fields stay put', '- [ ] Buy milk [due:: 2026-01-01] (owner:: Bob)', 'Buy bread', '- [ ] Buy bread [due:: 2026-01-01] (owner:: Bob)'],
	['mixed styles', '- [ ] Buy milk ⏫ [due:: 2026-01-01]', 'Buy bread', '- [ ] Buy bread ⏫ [due:: 2026-01-01]'],
	['done task keeps its completion date', '- [x] Buy milk ✅ 2026-11-01', 'Buy bread', '- [x] Buy bread ✅ 2026-11-01'],
	['custom status', '- [/] Write report', 'Write the report', '- [/] Write the report'],
	['indent, numbered list', '    3. [ ] Step three', 'Step 3', '    3. [ ] Step 3'],
	['tab indent', '\t- [ ] Tabbed', 'Still tabbed', '\t- [ ] Still tabbed'],
	['callout', '> - [ ] In a callout 📅 2026-01-01', 'Moved', '> - [ ] Moved 📅 2026-01-01'],
	['nested blockquote', '> > * [ ] Deep', 'Deeper', '> > * [ ] Deeper'],
	['block id kept at the end', '- [ ] Linked task ^abc-1', 'Renamed', '- [ ] Renamed ^abc-1'],
	['repeat rule kept', '- [ ] Water plants 🔁 every week 📅 2026-01-01', 'Water the plants', '- [ ] Water the plants 🔁 every week 📅 2026-01-01'],
	['dependencies kept', '- [ ] Second 🆔 b2 ⛔ a1', 'Second step', '- [ ] Second step 🆔 b2 ⛔ a1'],
	['tags in the text may change', '- [ ] Call #work 📅 2026-01-01', 'Call #home', '- [ ] Call #home 📅 2026-01-01'],
	['links in the text may change', '- [ ] See [[Old note]]', 'See [[New note|it]]', '- [ ] See [[New note|it]]'],
	['inline code in the text', '- [ ] Run `npm  test` ⏫', 'Run `npm run build`', '- [ ] Run `npm run build` ⏫'],
	['inline code may hold field-like text', '- [ ] A', 'Type `📅 2026-01-01` here', '- [ ] Type `📅 2026-01-01` here'],
	['collapsed spaces in the old text', '- [ ] Buy   milk  📅 2026-01-01', 'Milk', '- [ ] Milk  📅 2026-01-01'],
	['new text is trimmed', '- [ ] A ⏫', '  B  ', '- [ ] B ⏫'],
	['spacing inside the new text is kept', '- [ ] A', 'B  C', '- [ ] B  C'],
	['only fields: text goes first', '- [ ] 📅 2026-01-01 ⏫', 'New', '- [ ] New 📅 2026-01-01 ⏫'],
	['only Dataview fields', '- [ ] [due:: 2026-01-01]', 'New', '- [ ] New [due:: 2026-01-01]'],
	['empty task', '- [ ]', 'New', '- [ ] New'],
	['empty task with a space', '- [ ] ', 'New', '- [ ] New'],
	['field value equal to the text is not touched', '- [ ] a [owner:: a]', 'b', '- [ ] b [owner:: a]'],
	['text equal to a word in the repeat rule', '- [ ] week 🔁 every week', 'month', '- [ ] month 🔁 every week'],
	['text that starts with an emoji', '- [ ] 🚀 launch 📅 2026-01-01', 'Land', '- [ ] Land 📅 2026-01-01'],
	['text that is only an emoji', '- [ ] 🚀', '🛬', '- [ ] 🛬'],
	['unicode', '- [ ] Café 日本語 🚀', 'Thé', '- [ ] Thé'],
	['an unclosed backtick is plain text', '- [ ] A 📅 2026-01-01', 'B `', '- [ ] B ` 📅 2026-01-01'],
	['^id before the fields is plain text, not a block id', '- [ ] A 📅 2026-01-01', 'B ^id', '- [ ] B ^id 📅 2026-01-01'],
	['a bare repeat emoji is plain text', '- [ ] A ⏫', 'B 🔁', '- [ ] B 🔁 ⏫'],
	['tag after the fields stays put', '- [ ] Buy milk 📅 2026-12-01 #shop', 'Buy oat milk #shop', '- [ ] Buy oat milk 📅 2026-12-01 #shop'],
	['two tags after the fields', '- [ ] Buy milk 📅 2026-12-01 #shop #errand', 'Get milk #shop #errand', '- [ ] Get milk 📅 2026-12-01 #shop #errand'],
	['tags before the fields may change, tags after stay', '- [ ] Buy milk #home ⏫ 📅 2026-12-01 #shop', 'Get milk #work #shop', '- [ ] Get milk #work ⏫ 📅 2026-12-01 #shop'],
	['Dataview field before a trailing tag', '- [/] Draft spec [priority:: high] #spec', 'Draft the spec #spec', '- [/] Draft the spec [priority:: high] #spec'],
	['trailing tag before a block id', '- [ ] Buy milk 📅 2026-12-01 #shop ^blk', 'Buy bread #shop', '- [ ] Buy bread 📅 2026-12-01 #shop ^blk'],
	['repeat rule before a trailing tag', '- [ ] Water 🔁 every day 📅 2026-12-01 #garden', 'Water plants #garden', '- [ ] Water plants 🔁 every day 📅 2026-12-01 #garden'],
	['extra spaces before the trailing tag are fine', '- [ ] Buy milk 📅 2026-12-01 #shop', 'Buy bread    #shop', '- [ ] Buy bread 📅 2026-12-01 #shop'],
	['nested tag after the fields', '- [ ] Call 📅 2026-12-01 #work/calls', 'Call Sam #work/calls', '- [ ] Call Sam 📅 2026-12-01 #work/calls'],
	['trailing spaces kept', '- [ ] A 📅 2026-01-01  ', 'B', '- [ ] B 📅 2026-01-01  '],
];

for (const [name, line, value, want] of CHANGES) {
	test(`text edit: ${name}`, () => {
		const out = setText(line, value);
		assert.equal(out, want);
		const before = parse(line);
		const after = parse(out);
		assert.deepEqual(fieldsOf(after), fieldsOf(before), 'fields unchanged');
		assert.equal(textEditProblem(line, before, value), null);
	});
}

test('text edit: a round trip restores the line', () => {
	for (const line of ['- [ ] Buy milk 📅 2026-01-01 ⏫', '> 1. [x] Done thing [completion:: 2026-11-01] ^id', '- [ ] Run `x` now 🔁 every day']) {
		const there = setText(line, 'Something else');
		assert.equal(setText(there, parse(line).text), line);
	}
});

test('text edit: setting the same text leaves a tidy line unchanged', () => {
	for (const line of ['- [ ] Buy milk', '- [ ] Buy milk 📅 2026-01-01 ⏫', '  * [/] Doing [due:: 2026-01-01]']) {
		const r = editInContent(line, { line: 0, raw: line }, { kind: 'text', value: parse(line).text }, OPTS);
		assert.ok(r.ok);
		assert.equal(r.changed, false);
	}
});

test('text edit: only the target line changes, line endings kept', () => {
	const line = '- [ ] B 📅 2026-01-01';
	const doc = `# H\r\n- [ ] A\r\n${line}\r\n- [ ] B\n`;
	const r = editInContent(doc, { line: 2, raw: line }, { kind: 'text', value: 'C' }, OPTS);
	assert.ok(r.ok);
	assert.equal(r.content, '# H\r\n- [ ] A\r\n- [ ] C 📅 2026-01-01\r\n- [ ] B\n');
});

// ---- Negative: refused, with a reason, and nothing written ----

const REFUSALS: Array<[string, string, string, RegExp]> = [
	['text split by a field', '- [ ] Buy 📅 2026-01-01 milk', 'Buy bread', /split up/],
	['tags after the fields left out', '- [ ] Buy milk 📅 2026-01-01 #shop', 'Buy bread', /#shop\) can only be changed in the note/],
	['tags after the fields changed', '- [ ] Buy milk 📅 2026-01-01 #shop', 'Buy bread #store', /#shop\) can only be changed in the note/],
	['one of two trailing tags dropped', '- [ ] Buy milk 📅 2026-01-01 #shop #errand', 'Buy bread #errand', /#shop #errand\) can only be changed/],
	['trailing tags reordered', '- [ ] Buy milk 📅 2026-01-01 #shop #errand', 'Buy bread #errand #shop', /can only be changed in the note/],
	['nothing left before the trailing tags', '- [ ] Buy milk 📅 2026-01-01 #shop', '#shop', /Keep some text before #shop/],
	['a field typed before the trailing tags', '- [ ] Buy milk 📅 2026-01-01 #shop', 'Buy bread ⏫ #shop', /task field/],
	['words, not just tags, after the fields', '- [ ] Buy milk 📅 2026-01-01 at #shop', 'Buy bread at #shop', /split up/],
	['text between two Dataview fields', '- [ ] [due:: 2026-01-01] Buy [owner:: me] milk', 'x', /split up/],
	['empty', '- [ ] A', '', /empty/],
	['only spaces', '- [ ] A', '  \t ', /empty/],
	['two lines', '- [ ] A', 'one\ntwo', /one line/],
	['carriage return', '- [ ] A', 'one\rtwo', /one line/],
	['a due date', '- [ ] A', 'B 📅 2026-02-02', /task field/],
	['a priority', '- [ ] A', 'B ⏫', /task field/],
	['a repeat rule', '- [ ] A', 'B 🔁 every day', /task field/],
	['a Dataview field', '- [ ] A', 'B [due:: 2026-02-02]', /task field/],
	['any inline field', '- [ ] A', 'B (owner:: me)', /task field/],
	['a block id', '- [ ] A', 'B ^newid', /block id/],
	['a second due date on a dated line', '- [ ] A 📅 2026-01-01', 'B 📅 2026-02-02', /task field/],
	['text that starts a repeat rule', '- [ ] A ⏫', 'B 🔁 every', /task field/],
	['a task id', '- [ ] A', 'B 🆔 x1', /task field/],
	['a completion date', '- [ ] A', 'B ✅ 2026-01-01', /task field/],
];

for (const [name, line, value, why] of REFUSALS) {
	test(`text edit refused: ${name}`, () => {
		const task = parse(line);
		assert.throws(() => applyEdit(line, task, { kind: 'text', value }, OPTS), why);
		assert.match(textEditProblem(line, task, value) ?? '', why);
		const doc = `x\n${line}\ny`;
		const r = editInContent(doc, { line: 1, raw: line }, { kind: 'text', value }, OPTS);
		assert.ok(!r.ok);
		assert.equal(r.reason, 'invalid-edit');
	});
}

test('text edit refused: the line changed since it was read', () => {
	const r = editInContent('- [ ] A edited elsewhere', { line: 0, raw: '- [ ] A' }, { kind: 'text', value: 'B' }, OPTS);
	assert.ok(!r.ok);
	assert.equal(r.reason, 'line-changed');
});

test('text edit refused: the line is gone', () => {
	const r = editInContent('- [ ] A', { line: 3, raw: '- [ ] A' }, { kind: 'text', value: 'B' }, OPTS);
	assert.ok(!r.ok);
	assert.equal(r.reason, 'line-missing');
});

test('textSpan reports tags after the fields as a tail', () => {
	const line = '- [ ] Buy milk 📅 2026-12-01 #shop #errand';
	assert.deepEqual(textSpan(line, parse(line)), { start: 6, end: 14, tail: '#shop #errand' });
	// The same text with its tag before the fields is one piece, with no tail.
	assert.deepEqual(textSpan('- [ ] Buy milk #shop 📅 2026-12-01', parse('- [ ] Buy milk #shop 📅 2026-12-01')), { start: 6, end: 20 });
});

test('text edit: a trailing-tag round trip restores the line', () => {
	const line = '- [ ] Buy milk ⏫ 📅 2026-12-01 #shop ^b1';
	const there = setText(line, 'Something else #shop');
	assert.equal(there, '- [ ] Something else ⏫ 📅 2026-12-01 #shop ^b1');
	assert.equal(setText(there, 'Buy milk #shop'), line);
});

test('textSpan finds exactly the description', () => {
	const line = '  - [ ] Buy  milk 📅 2026-01-01';
	assert.deepEqual(textSpan(line, parse(line)), { start: 8, end: 17 });
	assert.equal(textSpan('- [ ] Buy 📅 2026-01-01 milk', parse('- [ ] Buy 📅 2026-01-01 milk')), null);
});

// ---- Every fixture and sample-note line: either only the text changes, or a clean refusal ----

const NEW_TEXTS = ['Renamed task', 'Ünïcödé 日本 🚀 #tag [[Link]]', 'Run `code 📅 2026-01-01`'];
let accepted = 0;
let refused = 0;
for (const f of fixtureLines) {
	const before = parseTaskLine(f.line);
	if (!before) continue;
	for (const value of NEW_TEXTS) {
		test(`text edit ${JSON.stringify(value)}: ${f.name}`, () => {
			const doc = `# H\r\n${f.line}\r\ntail`;
			const r = editInContent(doc, { line: 1, raw: f.line }, { kind: 'text', value }, OPTS);
			if (!r.ok) {
				refused++;
				assert.equal(r.reason, 'invalid-edit', r.detail);
				// Only a line whose description isn't one piece, or whose tags after the fields the new
				// text leaves out, may be refused for these plain texts.
				const span = textSpan(f.line, before);
				assert.ok(span === null || (span.tail && !value.endsWith(span.tail)), `refused a line with a clear description: ${r.detail}`);
				return;
			}
			accepted++;
			const lines = splitLines(r.content);
			assert.deepEqual(lines[0], { text: '# H', eol: '\r\n' });
			assert.deepEqual(lines[2], { text: 'tail', eol: '' });
			assert.equal(lines[1]?.eol, '\r\n');
			const out = lines[1]?.text ?? '';
			const after = parse(out);
			assert.equal(after.text, value);
			assert.deepEqual(fieldsOf(after), fieldsOf(before), 'fields unchanged');
			// Bytes outside the description are untouched.
			const span = textSpan(f.line, before);
			assert.ok(span);
			assert.ok(out.startsWith(f.line.slice(0, span.start).replace(/\]$/, '] ').replace(/\] $/, '] ')), 'prefix kept');
			assert.ok(out.endsWith(f.line.slice(span.end).trimStart()), 'suffix kept');
		});
	}
}

test('text edit: most fixtures are editable (guards against refusing everything)', () => {
	assert.ok(accepted > refused * 4, `accepted ${accepted}, refused ${refused}`);
});

// ---- The Tasks global filter: a warning when an edit takes it off the line, never a refusal ----

const WARNINGS: Array<[string, string, string, string | undefined, boolean]> = [
	['removing the filter warns', '- [ ] #task Buy milk 📅 2026-01-01', 'Buy milk', '#task', true],
	['removing it from the end of the text warns', '- [ ] Buy milk #task ⏫', 'Buy milk', '#task', true],
	['keeping the filter is fine', '- [ ] #task Buy milk', '#task Buy bread', '#task', false],
	['moving the filter within the text is fine', '- [ ] #task Buy milk', 'Buy bread #task', '#task', false],
	['adding the filter is fine', '- [ ] Buy milk', '#task Buy milk', '#task', false],
	['a line without the filter never warns', '- [ ] Buy milk', 'Buy bread', '#task', false],
	['no filter set', '- [ ] #task Buy milk', 'Buy milk', undefined, false],
	['an empty filter', '- [ ] #task Buy milk', 'Buy milk', '', false],
	['filter outside the text stays', '- [ ] Buy milk [tag:: #task]', 'Buy bread', '#task', false],
	['an edit that would be refused anyway', '- [ ] #task Buy milk', 'B 📅 2026-02-02', '#task', false],
	['a longer tag containing the filter still counts as the filter (Tasks matches text)', '- [ ] #tasks Buy', 'Buy', '#task', true],
];

for (const [name, line, value, filter, warns] of WARNINGS) {
	test(`global filter: ${name}`, () => {
		const task = parse(line);
		const w = textEditWarning(line, task, value, filter);
		if (warns) assert.match(w ?? '', new RegExp(`Without ${filter}`));
		else assert.equal(w, null);
		// A warning never blocks the edit.
		if (warns) {
			assert.equal(textEditProblem(line, task, value), null);
			assert.ok(!applyEdit(line, task, { kind: 'text', value }, OPTS).includes(filter ?? '\0'));
		}
	});
}

// ---- Tags after the fields, on every fixture that has them: keeping the tags must work ----

for (const f of fixtureLines) {
	const before = parseTaskLine(f.line);
	const span = before && textSpan(f.line, before);
	if (!before || !span?.tail) continue;
	test(`text edit keeping trailing tags: ${f.name}`, () => {
		const value = `Renamed task ${span.tail}`;
		const r = editInContent(`a\n${f.line}\nb`, { line: 1, raw: f.line }, { kind: 'text', value }, OPTS);
		assert.ok(r.ok, r.ok ? '' : r.detail);
		const out = splitLines(r.content)[1]?.text ?? '';
		const after = parse(out);
		assert.equal(after.text, value);
		assert.deepEqual(fieldsOf(after), fieldsOf(before));
		assert.equal(out.slice(span.start + 'Renamed task'.length), f.line.slice(span.end), 'everything after the edited part is untouched');
	});
}
