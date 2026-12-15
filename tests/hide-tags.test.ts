import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskLine, textWithoutTags } from '../src/parser.ts';
import { fixtureLines } from './fixture-lines.ts';

const shown = (line: string) => textWithoutTags(parseTaskLine(line)!.text);

test('Hide tags: tags at the start and end go, with their spaces', () => {
	assert.equal(shown('- [ ] Ship release #work ⏫ 📅 2026-11-20'), 'Ship release');
	assert.equal(shown('- [ ] #work Call Sam'), 'Call Sam');
	assert.equal(shown('- [ ] #work #today Call Sam #urgent #phone'), 'Call Sam');
	assert.equal(shown('- [ ] Buy milk #shop ^abc'), 'Buy milk');
});

test('Hide tags: a tag in the middle keeps its word without the #', () => {
	assert.equal(shown('- [ ] Plan #home trip'), 'Plan home trip');
	assert.equal(shown('- [ ] Plan #area/home trip #travel-2026'), 'Plan area/home trip');
	assert.equal(shown('- [ ] #work Plan #home trip #soon'), 'Plan home trip');
	assert.equal(shown('- [ ] Buy #shop, milk'), 'Buy shop, milk');
	assert.equal(shown('- [ ] Call mom #family!'), 'Call mom family!');
	// A tag before kept text (code, a link) is still in the middle.
	assert.equal(shown('- [ ] Fix #bug `parse()`'), 'Fix bug `parse()`');
});

test('Hide tags: what is not a tag stays', () => {
	assert.equal(shown('- [ ] Check [[Note#Heading]] and C# code'), 'Check [[Note#Heading]] and C# code');
	assert.equal(shown('- [ ] Escape `#nottag` here #x'), 'Escape `#nottag` here');
	assert.equal(shown('- [ ] See [[My #Note]] #x'), 'See [[My #Note]]');
	assert.equal(shown('- [ ] #x See [[My #Note]]'), 'See [[My #Note]]');
	assert.equal(shown('- [ ] Read [docs](https://example.com/ #frag) #x'), 'Read [docs](https://example.com/ #frag)');
	assert.equal(shown('- [ ] Issue #123 done'), 'Issue #123 done');
	assert.equal(shown('- [ ] Keep %% #hidden %% this'), 'Keep %% #hidden %% this');
	assert.equal(shown('- [ ] Joined #x#y'), 'Joined #x#y');
	assert.equal(shown('- [ ] Joined #xy#z'), 'Joined #xy#z');
});

test('Hide tags: a task that is only tags keeps its text', () => {
	assert.equal(shown('- [ ] #idea #later'), '#idea #later');
	assert.equal(textWithoutTags('Buy milk'), 'Buy milk');
	assert.equal(textWithoutTags(''), '');
});

test('Hide tags: on every fixture line the shown text has no tag left, unless the task is only tags', () => {
	for (const c of fixtureLines) {
		const task = parseTaskLine(c.line);
		if (!task) continue;
		const out = textWithoutTags(task.text);
		if (out === task.text) {
			// Unchanged: no tags, only tags, or tags only where they are kept (links, comments).
			continue;
		}
		assert.ok(out.length < task.text.length, c.name);
		// Links and comments are kept whole, so only lines without them must read back tag-free.
		if (/\]\(|%%|\[\[/.test(out)) continue;
		assert.deepEqual(parseTaskLine(`- [ ] ${out}`)?.tags, [], c.name);
	}
});
