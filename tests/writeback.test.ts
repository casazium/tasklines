import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTaskLine } from '../src/parser.ts';
import { toggleInContent, splitLines, type ToggleOptions } from '../src/writeback.ts';
import { fixtureLines } from './fixture-lines.ts';

const OPTS: ToggleOptions = { today: '2026-11-20', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };
const fixtures = fixtureLines;

function toggle(line: string, opts: Partial<ToggleOptions> = {}): string {
	const r = toggleInContent(line, { line: 0, raw: line }, { ...OPTS, ...opts });
	assert.ok(r.ok, `toggle failed: ${r.ok ? '' : r.detail}`);
	return r.content;
}

// MVP acceptance check: no fixture toggle changes any character outside the target line.
const LAYOUTS: Array<[string, (l: string) => { doc: string; line: number }]> = [
	['LF, middle', (l) => ({ doc: `---\nk: v\n---\n# H\n${l}\n- [ ] after\n`, line: 4 })],
	['CRLF, middle', (l) => ({ doc: `# H\r\n- plain\r\n${l}\r\nprose 📅 2026-01-01\r\n`, line: 2 })],
	['first line', (l) => ({ doc: `${l}\nnext\n`, line: 0 })],
	['last line, no final newline', (l) => ({ doc: `before\n\n${l}`, line: 2 })],
	['mixed endings', (l) => ({ doc: `a\r\nb\n${l}\r\nc\nd`, line: 2 })],
];

for (const f of fixtures) {
	if (!parseTaskLine(f.line)) continue;
	for (const [layout, make] of LAYOUTS) {
		test(`byte safety: ${f.name} (${layout})`, () => {
			const { doc, line } = make(f.line);
			const r = toggleInContent(doc, { line, raw: f.line }, { ...OPTS, plainGetsEmojiDate: true });
			if (!r.ok) {
				assert.equal(r.reason, 'recurring-needs-tasks', r.detail);
				return;
			}
			const before = splitLines(doc);
			const after = splitLines(r.content);
			assert.equal(after.length, before.length, 'line count unchanged');
			before.forEach((b, i) => {
				if (i === line) {
					assert.equal(after[i]?.eol, b.eol, 'target line ending kept');
					assert.notEqual(after[i]?.text, b.text, 'target line changed');
					const p = parseTaskLine(after[i]?.text ?? '');
					assert.ok(p, 'still a task');
					assert.equal(p.indent + p.marker, parseTaskLine(b.text)?.indent + (parseTaskLine(b.text)?.marker ?? ''), 'indent and marker kept');
				} else {
					assert.deepEqual(after[i], b, `line ${i} untouched`);
				}
			});
		});
	}
}

test('round trip: tick then untick restores the original line', () => {
	for (const f of fixtures) {
		const t = parseTaskLine(f.line);
		if (!t || t.status !== ' ' || t.recurrence || t.done) continue;
		for (const plain of [true, false]) {
			const once = toggle(f.line, { plainGetsEmojiDate: plain });
			const twice = toggle(once, { plainGetsEmojiDate: plain });
			// Adding a date trims trailing spaces first; with no date added the line is restored byte for byte.
			const expected = once.includes('2026-11-20') ? f.line.replace(/\s+$/, '') : f.line;
			assert.equal(twice, expected, `${f.name} (plainGetsEmojiDate=${plain})`);
		}
	}
});

test('Tasks emoji format gets ✅ date at the end, before a block id', () => {
	assert.equal(toggle('- [ ] Ship 📅 2026-11-25'), '- [x] Ship 📅 2026-11-25 ✅ 2026-11-20');
	assert.equal(toggle('- [ ] Ship 🔼 ^blk-1'), '- [x] Ship 🔼 ✅ 2026-11-20 ^blk-1');
});

test('Dataview format gets [completion:: date]', () => {
	assert.equal(toggle('- [ ] Draft [due:: 2026-12-01]'), '- [x] Draft [due:: 2026-12-01] [completion:: 2026-11-20]');
	assert.equal(toggle('- [x] Draft [completion:: 2026-11-19] [due:: 2026-12-01]'), '- [ ] Draft [due:: 2026-12-01]');
});

test('plain tasks get a date only when Tasks is installed; off means no date', () => {
	assert.equal(toggle('- [ ] Plain'), '- [x] Plain');
	assert.equal(toggle('- [ ] Plain', { plainGetsEmojiDate: true }), '- [x] Plain ✅ 2026-11-20');
	assert.equal(toggle('- [ ] Ship 📅 2026-11-25', { completionDate: 'off' }), '- [x] Ship 📅 2026-11-25');
});

test('statuses: in-progress completes; done and cancelled reopen; existing done date kept', () => {
	assert.equal(toggle('- [/] Doing'), '- [x] Doing');
	assert.equal(toggle('- [-] Dropped'), '- [ ] Dropped');
	assert.equal(toggle('- [X] Shout ✅ 2026-01-01'), '- [ ] Shout');
	assert.equal(toggle('- [>] Forwarded ✅ 2026-01-01'), '- [x] Forwarded ✅ 2026-01-01');
});

test('un-ticking never touches a ✅ inside inline code', () => {
	assert.equal(toggle('- [x] Note `✅ 2026-01-01`'), '- [ ] Note `✅ 2026-01-01`');
});

test('refuses when the line changed, vanished or is not a task', () => {
	const doc = '# H\n- [ ] edited elsewhere\n';
	const changed = toggleInContent(doc, { line: 1, raw: '- [ ] original' }, OPTS);
	assert.equal(changed.ok ? '' : changed.reason, 'line-changed');
	const missing = toggleInContent(doc, { line: 9, raw: '- [ ] x' }, OPTS);
	assert.equal(missing.ok ? '' : missing.reason, 'line-missing');
	const notTask = toggleInContent('- [ ] a\nprose\n', { line: 1, raw: 'prose' }, OPTS);
	assert.equal(notTask.ok ? '' : notTask.reason, 'not-a-task');
});

test('recurring task: refused without Tasks, handled by Tasks when present', () => {
	const line = '- [ ] Water 🔁 every week 📅 2026-11-20';
	const doc = `a\n${line}\nb\n`;
	const alone = toggleInContent(doc, { line: 1, raw: line }, OPTS);
	assert.equal(alone.ok ? '' : alone.reason, 'recurring-needs-tasks');

	const external = (l: string) => `${l.replace('📅 2026-11-20', '📅 2026-11-27')}\n${l.replace('[ ]', '[x]')} ✅ 2026-11-20`;
	const r = toggleInContent(doc, { line: 1, raw: line }, { ...OPTS, external });
	assert.ok(r.ok);
	assert.equal(r.via, 'tasks-plugin');
	assert.equal(r.content, `a\n- [ ] Water 🔁 every week 📅 2026-11-27\n- [x] Water 🔁 every week 📅 2026-11-20 ✅ 2026-11-20\nb\n`);
	// Un-ticking a recurring task needs no Tasks plugin.
	assert.equal(toggle('- [x] Water 🔁 every week ✅ 2026-11-20'), '- [ ] Water 🔁 every week');
});

test('Tasks output: CRLF kept for both lines; unchanged output falls back; junk refused', () => {
	const line = '\t- [ ] Sub 🔁 every day';
	const two = (l: string) => `${l}\n${l.replace('[ ]', '[x]')}`;
	const r = toggleInContent(`x\r\n${line}\r\ny`, { line: 1, raw: line }, { ...OPTS, external: two });
	assert.ok(r.ok);
	assert.equal(r.content, `x\r\n${line}\r\n${line.replace('[ ]', '[x]')}\r\ny`);

	const same = toggleInContent('- [ ] Plain', { line: 0, raw: '- [ ] Plain' }, { ...OPTS, external: (l) => l });
	assert.ok(same.ok && same.via === 'built-in' && same.content === '- [x] Plain');

	for (const junk of ['', 'not a task', '- [x] a\n- [ ] b\n- [ ] c', '  - [x] wrong indent']) {
		const bad = toggleInContent('- [ ] Ship ⏫', { line: 0, raw: '- [ ] Ship ⏫' }, { ...OPTS, external: () => junk });
		assert.equal(bad.ok ? '' : bad.reason, 'bad-external-output', JSON.stringify(junk));
	}
});

test('Dataview-format lines go to Tasks; output in Tasks\u2019 own Dataview format is accepted', () => {
	const line = '- [ ] Water [repeat:: every week] [due:: 2026-11-20]';
	// Tasks in Dataview mode: next occurrence above, completed line below, both in Dataview style.
	const external = (l: string) => `${l.replace('2026-11-20', '2026-11-27')}\n${l.replace('[ ]', '[x]')} [completion:: 2026-11-20]`;
	const r = toggleInContent(`${line}\n`, { line: 0, raw: line }, { ...OPTS, external });
	assert.ok(r.ok && r.via === 'tasks-plugin');
	assert.equal(r.newLines.length, 2);
});

test('Tasks set to the other format: recurring refused, non-recurring falls back to built-in', () => {
	// Tasks in emoji mode does not see [repeat::] and just appends its own ✅ date.
	const emojiMode = (l: string) => `${l.replace('[ ]', '[x]')} ✅ 2026-11-20`;
	const rec = '- [ ] Water [repeat:: every week] [due:: 2026-11-20]';
	const refused = toggleInContent(rec, { line: 0, raw: rec }, { ...OPTS, external: emojiMode });
	assert.equal(refused.ok ? '' : refused.reason, 'tasks-format-mismatch');

	const once = '- [ ] Call [due:: 2026-11-20]';
	const fallback = toggleInContent(once, { line: 0, raw: once }, { ...OPTS, external: emojiMode });
	assert.ok(fallback.ok && fallback.via === 'built-in');
	assert.equal(fallback.content, '- [ ] Call [due:: 2026-11-20]'.replace('[ ]', '[x]') + ' [completion:: 2026-11-20]');

	// And the reverse: Tasks in Dataview mode given an emoji line.
	const dvMode = (l: string) => `${l.replace('[ ]', '[x]')} [completion:: 2026-11-20]`;
	const emojiRec = '- [ ] Water 🔁 every week 📅 2026-11-20';
	const r2 = toggleInContent(emojiRec, { line: 0, raw: emojiRec }, { ...OPTS, external: dvMode });
	assert.equal(r2.ok ? '' : r2.reason, 'tasks-format-mismatch');
});

test('Tasks set to the other format: reopening falls back to built-in, so the done date goes', () => {
	// Tasks in emoji mode reopens a Dataview line by flipping the box only, leaving [completion:: …].
	// Seen with Tasks 8.6.0 on desktop.
	const flipOnly = (l: string) => l.replace(/\[[xX-]\]/u, '[ ]');
	for (const [line, want] of [
		['- [x] File taxes [completion:: 2026-11-10] [due:: 2026-11-20]', '- [ ] File taxes [due:: 2026-11-20]'],
		['- [x] File taxes [ completion :: 2026-11-10]', '- [ ] File taxes'],
		['- [-] Old plan (cancelled:: 2026-11-10)', '- [ ] Old plan'],
		// The reverse: Tasks in Dataview mode leaves an emoji line's ✅.
		['- [x] Ship 📅 2026-11-20 ✅ 2026-11-19', '- [ ] Ship 📅 2026-11-20'],
	] as const) {
		const r = toggleInContent(line, { line: 0, raw: line }, { ...OPTS, external: flipOnly });
		assert.ok(r.ok && r.via === 'built-in', line);
		assert.equal(r.content, want);
	}
	// When Tasks removes the date itself, its result is kept.
	const both = (l: string) => l.replace('[x]', '[ ]').replace(/ ✅ \d{4}-\d{2}-\d{2}/u, '');
	const kept = toggleInContent('- [x] Ship ✅ 2026-11-19', { line: 0, raw: '- [x] Ship ✅ 2026-11-19' }, { ...OPTS, external: both });
	assert.ok(kept.ok && kept.via === 'tasks-plugin');
	assert.equal(kept.content, '- [ ] Ship');
	// A done task with no date: nothing to keep or drop, Tasks' result stands.
	const bare = toggleInContent('- [x] Plain', { line: 0, raw: '- [x] Plain' }, { ...OPTS, external: flipOnly });
	assert.ok(bare.ok && bare.via === 'tasks-plugin');
});

test('plain lines accept whichever style Tasks uses', () => {
	const r = toggleInContent('- [ ] Plain', { line: 0, raw: '- [ ] Plain' }, { ...OPTS, external: (l) => `${l.replace('[ ]', '[x]')} [completion:: 2026-11-20]` });
	assert.ok(r.ok && r.via === 'tasks-plugin');
});

test('a recurring task outside the Tasks global filter is refused, untouched', () => {
	// Tasks treats a line without its global filter as a plain checkbox: it would tick it and
	// drop the next occurrence. Found with Tasks 8.6.0 and global filter #task.
	const plainToggle = (l: string) => l.replace('[ ]', '[x]');
	const rec = '- [ ] Water plants 🔁 every week 📅 2026-11-20';
	const r = toggleInContent(rec, { line: 0, raw: rec }, { ...OPTS, external: plainToggle, tasksGlobalFilter: '#task' });
	assert.equal(r.ok ? '' : r.reason, 'recurring-outside-global-filter');

	// With the filter on the line, Tasks handles it as usual.
	const tagged = '- [ ] Water plants #task 🔁 every week 📅 2026-11-20';
	const next = '- [ ] Water plants #task 🔁 every week 📅 2026-11-27\n- [x] Water plants #task 🔁 every week 📅 2026-11-20 ✅ 2026-11-20';
	const ok = toggleInContent(tagged, { line: 0, raw: tagged }, { ...OPTS, external: () => next, tasksGlobalFilter: '#task' });
	assert.ok(ok.ok && ok.content === next);

	// One-off tasks outside the filter still toggle the way Tasks toggles them in the editor.
	const once = '- [ ] Fix gate 📅 2026-11-25';
	const one = toggleInContent(once, { line: 0, raw: once }, { ...OPTS, external: plainToggle, tasksGlobalFilter: '#task' });
	assert.ok(one.ok && one.content === '- [x] Fix gate 📅 2026-11-25');

	// Reopening a done recurring task is not affected.
	const done = '- [x] Water plants 🔁 every week 📅 2026-11-20 ✅ 2026-11-20';
	const reopen = toggleInContent(done, { line: 0, raw: done }, { ...OPTS, external: (l) => l.replace('[x]', '[ ]').replace(' ✅ 2026-11-20', ''), tasksGlobalFilter: '#task' });
	assert.ok(reopen.ok);
});

test('a line the Tasks plugin wrote with non-ASCII date digits is never accepted', () => {
	const arabic = (line: string) => line.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)] ?? d).replace('[ ]', '[x]') + ' ✅ ٢٠٢٦-١١-٢٠';
	const plain = '- [ ] Tick me 📅 2026-11-29';
	const r = toggleInContent(plain, { line: 0, raw: plain }, { ...OPTS, external: arabic });
	assert.ok(r.ok);
	assert.equal(r.via, 'built-in', 'falls back to the built-in toggle');
	assert.equal(r.newLines[0]?.includes('📅 2026-11-29'), true, 'the due date keeps its digits');
	assert.doesNotMatch(r.content, /[٠-٩]/);

	const repeat = '- [ ] Repeat 🔁 every week 📅 2026-11-29';
	const refused = toggleInContent(repeat, { line: 0, raw: repeat }, { ...OPTS, external: arabic });
	assert.equal(refused.ok, false, 'a recurring task needs Tasks for its next occurrence, so it is refused');
	assert.equal(!refused.ok && refused.reason, 'tasks-localized-dates');
});

test('a line that already had non-ASCII date digits can still be toggled by Tasks', () => {
	const line = '- [ ] Old 📅 ٢٠٢٦-١١-٢٩';
	const r = toggleInContent(line, { line: 0, raw: line }, { ...OPTS, external: (l) => l.replace('[ ]', '[x]') });
	assert.ok(r.ok);
	assert.equal(r.via, 'tasks-plugin');
});
