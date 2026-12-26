// Property tests: random task lines and notes, checked against the rules write-back must always
// keep. Seeded, so a failure can be replayed exactly:
//   FUZZ_SEED=123 FUZZ_CASES=200000 node --test tests/fuzz.test.ts
// Every failure found here becomes a fixture in tests/fixtures/task-lines.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskInline, parseTaskLine, statusKind, textWithoutTags, type Priority } from '../src/parser.ts';
import { editInContent, insertTaskInContent, splitLines, toggleInContent, type ToggleOptions } from '../src/writeback.ts';
import { textSpan, type TaskEdit } from '../src/edit.ts';
import { shownWords } from '../src/inline-text.ts';
import { addDays } from '../src/query.ts';

const CASES = Number(process.env.FUZZ_CASES ?? 3000);
const SEED = Number(process.env.FUZZ_SEED ?? 20261120);

function rng(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

type R = () => number;
const pick = <T>(r: R, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
const chance = (r: R, p: number) => r() < p;

const INDENTS = ['', '', '', '  ', '    ', '\t', '\t\t', ' \t', '> ', '>', '> > ', '>  ', '  > '];
const MARKERS = ['-', '-', '-', '*', '+', '1.', '12)', '3.'];
const STATUSES = [' ', ' ', ' ', 'x', 'X', '/', '-', '>', '<', '?', '!', 'é', '🔥'];
const WORDS = [
	'Ship', 'the', 'report', 'naïve', '日本語', '🚀', 'émoji', 'a|b', 'C++', '$x$', '**bold**', '_it_', '(paren)', '::', 'x::y',
	'[link](https://example.com/📅)', '[[Note]]', '[[Note|alias]]', '[[Note#Head]]', '#tag', '#tag/sub', '#2026', 'http://x.y/?a=b&c=d',
	'%%comment%%', '<br>', ' ', '​', '—', '“quoted”', "it's", '[ ]', '[x]', '- [ ]', '\\', '\\[', '^not-id', 'end^', '1.', '#',
	'`code`', '`📅 2026-01-01`', '`[due:: 2026-01-01]`', '``a ` b``', '`🔁 every day`', 'x'.repeat(120), '2026-11-25', '📅', '✅', '🔁',
	'[[📅 2026-05-05 meeting]]', '[x](https://e.com/⏫)', '[y](https://e.com/📅2026-02-02)', '%% ⏳ 2026-01-02 %%', '``📅 2026-01-01``', '```⏫```', '\\`',
];
const EMOJI_FIELDS = [
	'📅 2026-11-25', '📅 2026-12-31', '📆 2026-11-25', '📅️ 2026-11-25', '⏳ 2026-11-19', '⌛ 2026-11-19', '🛫 2026-11-18', '➕ 2026-11-01',
	'🔺', '⏫', '🔼', '🔽', '⏬', '🔁 every week', '🔁 every 2 days when done', '🔁 every month on the 1st', '🆔 abc123', '⛔ abc123,def456',
	'🏁 delete', '🏁 keep',
];
const DONE_EMOJI = ['✅ 2026-11-19', '❌ 2026-11-19'];
const DV_FIELDS = [
	'[due:: 2026-11-25]', '[scheduled:: 2026-11-19]', '[start:: 2026-11-18]', '[created:: 2026-11-01]', '(priority:: high)', '[priority:: low]',
	'[repeat:: every week]', '[owner:: Bob]', '(area:: home)', '[id:: abc]', '[dependsOn:: abc]',
];
const DV_DONE = ['[completion:: 2026-11-19]', '[cancelled:: 2026-11-19]'];
const SPACES = [' ', ' ', ' ', '  ', '\t'];

function genLine(r: R): string {
	const style = pick(r, ['emoji', 'emoji', 'dataview', 'plain', 'mixed'] as const);
	const status = pick(r, STATUSES);
	const tokens: string[] = [];
	const nWords = 1 + Math.floor(r() * 5);
	for (let i = 0; i < nWords; i++) tokens.push(pick(r, WORDS));
	const nFields = Math.floor(r() * 4);
	for (let i = 0; i < nFields; i++) {
		if (style === 'emoji' || (style === 'mixed' && chance(r, 0.5))) tokens.push(pick(r, EMOJI_FIELDS));
		if (style === 'dataview' || (style === 'mixed' && chance(r, 0.5))) tokens.push(pick(r, DV_FIELDS));
	}
	if (statusKind(status) === 'done' && chance(r, 0.6)) tokens.push(style === 'dataview' ? DV_DONE[0] as string : DONE_EMOJI[0] as string);
	if (statusKind(status) === 'cancelled' && chance(r, 0.6)) tokens.push(style === 'dataview' ? DV_DONE[1] as string : DONE_EMOJI[1] as string);
	// Words sometimes come after the fields too.
	if (chance(r, 0.3)) tokens.push(pick(r, WORDS));
	let body = tokens.map((t, i) => (i ? pick(r, SPACES) : '') + t).join('');
	if (chance(r, 0.2)) body += ` ^blk-${Math.floor(r() * 100)}`;
	if (chance(r, 0.15)) body += pick(r, [' ', '  ', '\t']);
	return `${pick(r, INDENTS)}${pick(r, MARKERS)} [${status}] ${body}`;
}

function genDoc(r: R, target: string): { doc: string; line: number } {
	const before = Math.floor(r() * 4);
	const after = Math.floor(r() * 4);
	const filler = () => pick(r, ['', '# Heading', 'Some prose 📅 2026-01-01.', '- plain bullet', '  - nested bullet', '- [ ] Other task 📅 2026-11-30', '> quote', '```', '---', '| a | b |']);
	const lines = [...Array.from({ length: before }, filler), target, ...Array.from({ length: after }, filler)];
	// LF and CRLF may mix; a lone CR only appears in files that use it throughout (CR then an
	// empty LF line would read as one CRLF).
	const allCr = chance(r, 0.05);
	const eol = () => (allCr ? '\r' : pick(r, ['\n', '\n', '\r\n', '\r\n']));
	const lastHasEol = chance(r, 0.7);
	const doc = lines.map((l, i) => l + (i < lines.length - 1 || lastHasEol ? eol() : '')).join('');
	return { doc, line: before };
}

// Words of a description, ignoring emoji, dates and spacing: a stray bare 🔁 can move between
// text and metadata, and clearing a date also removes a repeated copy of it.
const wordsOf = (s: string) => s.replace(/[\p{Extended_Pictographic}\uFE0F]/gu, ' ').replace(/\d{4}-\d{2}-\d{2}/g, ' ').replace(/\s+/g, ' ').trim();
// Inline code as the parser reads it (runs of backticks, CommonMark rules).
// Note names and link addresses: an edit must never change them.
const linkSpans = (l: string) => maskInline(l).match(/\[\[[^\]]*\]\]|\]\([^)]*\)/g) ?? [];
const codeSpans = (l: string) => { const m = maskInline(l); return [...m.matchAll(/\uE000+/g)].map((x) => l.slice(x.index, x.index + x[0].length)); };

function sameOutside(doc: string, out: string, line: number, label: string): void {
	const a = splitLines(doc);
	const b = splitLines(out);
	assert.equal(b.length, a.length, `${label}: line count`);
	a.forEach((x, i) => {
		if (i === line) assert.equal(b[i]?.eol, x.eol, `${label}: target line ending`);
		else assert.deepEqual(b[i], x, `${label}: line ${i} untouched`);
	});
}

function keepsFormat(before: string, after: string, label: string): void {
	const p = parseTaskLine(before);
	if (!p) return;
	if (p.format === 'dataview') assert.ok(!/[✅❌📅⏳🛫➕🔺⏫🔼🔽⏬🔁]/u.test(after.replace(before, '')) || /[✅❌📅⏳🛫➕🔺⏫🔼🔽⏬🔁]/u.test(before), `${label}: Dataview line got emoji`);
	if (p.format === 'tasks-emoji') assert.ok(!/\[(completion|cancelled|due|scheduled|start|priority)::/.test(after) || /\[(completion|cancelled|due|scheduled|start|priority)::/.test(before), `${label}: emoji line got a Dataview field`);
}

const BASE: ToggleOptions = { today: '2026-11-20', completionDate: 'auto', plainGetsEmojiDate: false, newFieldFormat: 'tasks-emoji' };
const PRIORITY_VALUES: Priority[] = ['highest', 'high', 'medium', 'none', 'low', 'lowest'];

test(`fuzz: ${CASES} random task lines (seed ${SEED})`, () => {
	const r = rng(SEED);
	const stats = { parsed: 0, toggled: 0, refused: 0, toggleRefused: 0, edited: 0, editRefused: 0, inserted: 0, roundTrips: 0, textEdited: 0, textRefused: 0, textUnsplit: 0, textTailEdited: 0, datesMoved: 0, datesRefused: 0, tagsEdited: 0, tagsRefused: 0, repeatEdited: 0, repeatRefused: 0, tagsHidden: 0 };
	// Two-date moves (a whole timeline bar) draw from their own stream too.
	const rd = rng(SEED ^ 0xba5e);
	// Text edits draw from their own stream, so the other checks see the same lines as before.
	const rt = rng(SEED ^ 0x7e57);
	const rg = rng(SEED ^ 0x7a65);
	// The parser's first calls compile its Unicode patterns, which can take over 50 ms while the
	// other test files run at the same time. Warm it up so the time limit measures parsing only.
	// These lines draw nothing from the random streams, so the cases stay the same.
	for (let i = 0; i < 3; i++) parseTaskLine('- [ ] Warm up `code` [[Note#H]] #tag ⏫ 🔁 every week 📅 2026-01-01 [owner:: Bob] (priority:: high) ^id');
	for (let n = 0; n < CASES; n++) {
		const raw = genLine(r);
		const label = `case ${n}: ${JSON.stringify(raw)}`;

		// 1. The parser never throws and is fast.
		let t0 = performance.now();
		const task = parseTaskLine(raw);
		let ms = performance.now() - t0;
		// On a busy computer the process can be paused in the middle of a parse. A line that is
		// really slow is slow every time, so time it again before failing.
		for (let i = 0; i < 5 && ms >= 50; i++) {
			t0 = performance.now();
			parseTaskLine(raw);
			ms = Math.min(ms, performance.now() - t0);
		}
		assert.ok(ms < 50, `${label}: parse took too long (${ms.toFixed(0)} ms at best)`);
		if (!task) continue;
		stats.parsed++;
		assert.equal(task.raw, raw, `${label}: raw kept`);

		// 1b. Hide tags (display only): never empties the text, never adds to it, and showing it twice changes nothing more.
		const shown = textWithoutTags(task.text);
		if (task.text.trim()) assert.ok(shown.trim(), `${label}: hiding tags left no text`);
		assert.ok(shown.length <= task.text.length, `${label}: hiding tags added text`);
		assert.equal(textWithoutTags(shown), shown, `${label}: hiding tags twice changed more`);
		if (shown !== task.text) {
			stats.tagsHidden++;
			// Whatever the text as shown still reads as a tag was already one, in a place where tags stay.
			const left = parseTaskLine(`- [ ] ${shown}`)?.tags ?? [];
			assert.ok(left.every((x) => task.tags.includes(x)), `${label}: hiding tags made a new tag: ${JSON.stringify(left)}`);
		}

		// 1c. The words shown (display only): never empty, no word added or out of order, and none lost
		// outside a link, whose address or note may give way to its own words.
		const letters = (s: string) => [...s.replace(/[^\p{L}\p{N}]/gu, '')];
		const asShown = shownWords(task.text);
		if (task.text.trim()) assert.ok(asShown.trim(), `${label}: no words shown`);
		const written = letters(task.text);
		let from = 0;
		for (const ch of letters(asShown)) {
			while (from < written.length && written[from] !== ch) from++;
			assert.ok(from++ < written.length, `${label}: words shown that aren't written: ${JSON.stringify(asShown)}`);
		}
		if (!/\]\(|\[\[/.test(task.text)) assert.deepEqual(letters(asShown), written, `${label}: words lost: ${JSON.stringify(asShown)}`);

		const opts: ToggleOptions = { ...BASE, plainGetsEmojiDate: chance(r, 0.5), completionDate: chance(r, 0.85) ? 'auto' : 'off', newFieldFormat: chance(r, 0.5) ? 'tasks-emoji' : 'dataview' };
		const { doc, line } = genDoc(r, raw);
		const ref = { line, raw };

		// 2. Toggle (built-in): only the target line changes, and it stays a task in its own format.
		const t = toggleInContent(doc, ref, opts);
		if (!t.ok) {
			stats.refused++;
			if (t.reason === 'invalid-edit') {
				stats.toggleRefused++;
				if (process.env.FUZZ_SHOW) console.log('toggle refused', JSON.stringify(raw), t.detail);
			} else {
				assert.equal(t.reason, 'recurring-needs-tasks', `${label}: unexpected refusal ${t.reason}: ${t.detail}`);
				assert.ok(task.recurrence && !['done', 'cancelled'].includes(statusKind(task.status)), `${label}: refused a non-recurring task`);
			}
		} else {
			stats.toggled++;
			sameOutside(doc, t.content, line, label);
			const outLine = splitLines(t.content)[line]?.text ?? '';
			const p = parseTaskLine(outLine);
			assert.ok(p, `${label}: toggled line is still a task: ${JSON.stringify(outLine)}`);
			assert.equal(p.indent + p.marker, task.indent + task.marker, `${label}: indent and marker kept`);
			const wasOpen = !['done', 'cancelled'].includes(statusKind(task.status));
			assert.equal(['done', 'cancelled'].includes(statusKind(p.status)), wasOpen, `${label}: status flipped`);
			assert.deepEqual(codeSpans(outLine), codeSpans(raw), `${label}: inline code untouched`);
			assert.deepEqual(linkSpans(outLine), linkSpans(raw), `${label}: links untouched`);
			keepsFormat(raw, outLine, label);

			// 3. Round trip: tick then untick restores an open task (minus trailing spaces trimmed before a date).
			if (task.status === ' ' && !task.recurrence && !task.done && !task.cancelled) {
				const back = toggleInContent(t.content, { line, raw: outLine }, opts);
				assert.ok(back.ok, `${label}: untick refused`);
				const backLine = splitLines(back.content)[line]?.text;
				// Exact, or (when a date was appended at the end) minus trailing spaces trimmed first.
				const ok = backLine === raw || (outLine.includes('2026-11-20') && backLine === raw.replace(/\s+$/, ''));
				assert.ok(ok, `${label}: round trip gave ${JSON.stringify(backLine)}`);
				sameOutside(doc, back.content, line, `${label}: round trip`);
				stats.roundTrips++;
			}
		}

		// 4. Edits: only the target line changes, the value lands, and the format is kept.
		const edit: TaskEdit = pick(r, [
			() => ({ kind: 'date', field: pick(r, ['due', 'scheduled', 'start'] as const), value: chance(r, 0.25) ? null : pick(r, ['2026-12-01', '2027-01-31']) }),
			() => ({ kind: 'priority', value: pick(r, PRIORITY_VALUES) }),
			() => ({ kind: 'status', value: pick(r, [' ', 'x', '/', '-', '?']) }),
		])() as TaskEdit;
		const e = editInContent(doc, ref, edit, opts);
		if (!e.ok) {
			stats.editRefused++;
			assert.equal(e.reason, 'invalid-edit', `${label}: unexpected edit refusal ${e.reason}`);
			if (process.env.FUZZ_SHOW) console.log('edit refused', JSON.stringify(raw), JSON.stringify(edit), e.detail);
		} else {
			stats.edited++;
			sameOutside(doc, e.content, line, `${label} edit ${JSON.stringify(edit)}`);
			const outLine = splitLines(e.content)[line]?.text ?? '';
			const p = parseTaskLine(outLine);
			assert.ok(p, `${label}: edited line is a task`);
			assert.equal(p.indent + p.marker, task.indent + task.marker, `${label}: indent and marker kept after edit`);
			if (edit.kind === 'date') assert.equal(p[edit.field], edit.value ?? undefined, `${label}: ${edit.field} set to ${edit.value} → ${JSON.stringify(outLine)}`);
			if (edit.kind === 'priority') assert.equal(p.priority, edit.value, `${label}: priority ${edit.value} → ${JSON.stringify(outLine)}`);
			if (edit.kind === 'status') assert.equal(p.status, edit.value, `${label}: status ${JSON.stringify(edit.value)}`);
			assert.deepEqual(codeSpans(outLine), codeSpans(raw), `${label}: inline code untouched by edit`);
			assert.deepEqual(linkSpans(outLine), linkSpans(raw), `${label}: links untouched by edit`);
			assert.equal(wordsOf(p.text), wordsOf(task.text), `${label}: description kept by ${JSON.stringify(edit)} → ${JSON.stringify(outLine)}`);
			keepsFormat(raw, outLine, `${label} edit`);
		}

		// 4b. Text edits: either only the description changes, or a refusal that writes nothing.
		// Some new texts are plain words; some try to smuggle in fields, block ids or line breaks.
		const hostile = chance(rt, 0.3);
		const span = textSpan(raw, task);
		const plain = Array.from({ length: 1 + Math.floor(rt() * 4) }, () => pick(rt, WORDS)).join(' ');
		// With tags after the fields, usually keep them, as a user would; sometimes drop them.
		const newText = hostile
			? `${pick(rt, WORDS)} ${pick(rt, [...EMOJI_FIELDS, ...DV_FIELDS, ...DONE_EMOJI, '^blk', '\nsecond', '`', '``', '%%', '[['])} ${pick(rt, WORDS)}`
			: span?.tail && chance(rt, 0.8)
				? `${plain} ${span.tail}`
				: plain;
		if (span) stats.textUnsplit++;
		const te = editInContent(doc, ref, { kind: 'text', value: newText }, opts);
		if (!te.ok) {
			stats.textRefused++;
			assert.equal(te.reason, 'invalid-edit', `${label}: unexpected text refusal ${te.reason}`);
			if (process.env.FUZZ_SHOW) console.log('text refused', JSON.stringify(raw), JSON.stringify(newText), te.detail);
		} else {
			stats.textEdited++;
			assert.ok(span, `${label}: text edit accepted without a clear description`);
			sameOutside(doc, te.content, line, `${label} text ${JSON.stringify(newText)}`);
			const outLine = splitLines(te.content)[line]?.text ?? '';
			const p = parseTaskLine(outLine);
			assert.ok(p, `${label}: text-edited line is a task`);
			const strip = (t: typeof p) => {
				const { raw: _r, text: _t, tags: _g, links: _l, ...rest } = t;
				return rest;
			};
			assert.deepEqual(strip(p), strip(task), `${label}: fields unchanged by text ${JSON.stringify(newText)} → ${JSON.stringify(outLine)}`);
			assert.equal(wordsOf(p.text), wordsOf(newText), `${label}: text set → ${JSON.stringify(outLine)}`);
			assert.equal(outLine.slice(outLine.length - (raw.length - span.end)), raw.slice(span.end), `${label}: bytes after the text kept`);
			if (span.tail) stats.textTailEdited++;
			// The format is in the fields compared above; the new text may hold emoji of its own.
			const head = raw.slice(0, span.start);
			assert.ok(outLine.startsWith(head) || (head === raw && outLine.startsWith(`${head} `)), `${label}: bytes before the text kept`);
		}

		// 4c. Two dates in one write (moving a whole timeline bar): both land, nothing else moves.
		{
			const startField = pick(rd, ['start', 'scheduled'] as const);
			const shift = Math.floor((rd() - 0.5) * 60);
			const base = pick(rd, ['2026-12-02', '2027-02-27', '2028-02-28']);
			const changes = [
				{ field: startField, value: addDays(base, shift) },
				{ field: 'due' as const, value: addDays(base, shift + Math.floor(rd() * 20)) },
			];
			const de = editInContent(doc, ref, { kind: 'dates', changes }, opts);
			if (!de.ok) {
				stats.datesRefused++;
				assert.equal(de.reason, 'invalid-edit', `${label}: unexpected dates refusal ${de.reason}`);
				if (process.env.FUZZ_SHOW) console.log('dates refused', JSON.stringify(raw), JSON.stringify(changes), de.detail);
			} else {
				stats.datesMoved++;
				sameOutside(doc, de.content, line, `${label} dates`);
				const outLine = splitLines(de.content)[line]?.text ?? '';
				const p = parseTaskLine(outLine);
				assert.ok(p, `${label}: dates-edited line is a task`);
				assert.equal(p.indent + p.marker, task.indent + task.marker);
				for (const c of changes) assert.equal(p[c.field], c.value, `${label}: ${c.field} → ${JSON.stringify(outLine)}`);
				for (const f of ['start', 'scheduled', 'due', 'created', 'done', 'cancelled'] as const) if (!changes.some((c) => c.field === f)) assert.equal(p[f], task[f], `${label}: ${f} untouched by a two-date move`);
				assert.equal(p.status, task.status);
				assert.equal(p.priority, task.priority);
				assert.deepEqual(codeSpans(outLine), codeSpans(raw), `${label}: inline code untouched by dates`);
				assert.deepEqual(linkSpans(outLine), linkSpans(raw), `${label}: links untouched by dates`);
				assert.equal(wordsOf(p.text), wordsOf(task.text), `${label}: description kept by dates → ${JSON.stringify(outLine)}`);
				keepsFormat(raw, outLine, `${label} dates`);
			}
		}

		// 4d. Tags and the repeat rule: either the asked change and nothing else, or a refusal.
		{
			const lower = (l: string[]) => l.map((x) => x.toLowerCase());
			const remove = task.tags.length && chance(rg, 0.6) ? [pick(rg, task.tags)] : [];
			const add = chance(rg, 0.7) ? [pick(rg, ['#new', '#a/b', '#日本', ...task.tags])] : [];
			const te2 = editInContent(doc, ref, { kind: 'tags', add, remove }, opts);
			if (!te2.ok) {
				stats.tagsRefused++;
				assert.ok(te2.reason === 'invalid-edit' || te2.reason === 'edit-refused', `${label}: unexpected tags refusal ${te2.reason}`);
				if (process.env.FUZZ_SHOW) console.log('tags refused', JSON.stringify(raw), JSON.stringify({ add, remove }), te2.detail);
			} else {
				stats.tagsEdited++;
				sameOutside(doc, te2.content, line, `${label} tags`);
				const outLine = splitLines(te2.content)[line]?.text ?? '';
				const p = parseTaskLine(outLine);
				assert.ok(p, `${label}: tag-edited line is a task`);
				for (const x of lower(remove)) assert.ok(!lower(p.tags).includes(x), `${label}: ${x} removed → ${JSON.stringify(outLine)}`);
				for (const x of lower(add)) if (!lower(remove).includes(x)) assert.ok(lower(p.tags).includes(x), `${label}: ${x} added → ${JSON.stringify(outLine)}`);
				const { raw: _r1, text: _t1, tags: _g1, links: _l1, ...restAfter } = p;
				const { raw: _r2, text: _t2, tags: _g2, links: _l2, ...restBefore } = task;
				assert.deepEqual(restAfter, restBefore, `${label}: fields unchanged by tags → ${JSON.stringify(outLine)}`);
				assert.deepEqual(codeSpans(outLine), codeSpans(raw), `${label}: inline code untouched by tags`);
				assert.deepEqual(linkSpans(outLine), linkSpans(raw), `${label}: links untouched by tags`);
				keepsFormat(raw, outLine, `${label} tags`);
			}
			const rule = chance(rg, 0.3) ? null : pick(rg, ['every week', 'every 2 days', 'every month on the 1st when done']);
			const re2 = editInContent(doc, ref, { kind: 'recurrence', value: rule }, opts);
			if (!re2.ok) {
				stats.repeatRefused++;
				assert.ok(re2.reason === 'invalid-edit' || re2.reason === 'edit-refused', `${label}: unexpected repeat refusal ${re2.reason}`);
				if (process.env.FUZZ_SHOW) console.log('repeat refused', JSON.stringify(raw), rule, re2.detail);
			} else {
				stats.repeatEdited++;
				sameOutside(doc, re2.content, line, `${label} repeat`);
				const outLine = splitLines(re2.content)[line]?.text ?? '';
				const p = parseTaskLine(outLine);
				assert.ok(p, `${label}: repeat-edited line is a task`);
				assert.equal(p.recurrence, rule ?? undefined, `${label}: rule ${rule} → ${JSON.stringify(outLine)}`);
				assert.equal(wordsOf(p.text), wordsOf(task.text), `${label}: description kept by repeat → ${JSON.stringify(outLine)}`);
				for (const f of ['start', 'scheduled', 'due', 'created', 'done', 'cancelled', 'status', 'priority'] as const) assert.equal(p[f], task[f], `${label}: ${f} untouched by repeat`);
				assert.deepEqual(codeSpans(outLine), codeSpans(raw), `${label}: inline code untouched by repeat`);
				assert.deepEqual(linkSpans(outLine), linkSpans(raw), `${label}: links untouched by repeat`);
			}
		}

		// 5. Insert after this task: exactly one line is added and every existing line is kept.
		const words = Array.from({ length: 1 + Math.floor(r() * 4) }, () => pick(r, WORDS)).join(' ');
		const newTask = { text: chance(r, 0.1) ? `${words}\nsecond line` : words, due: chance(r, 0.4) ? '2026-12-24' : undefined, priority: chance(r, 0.3) ? pick(r, PRIORITY_VALUES) : undefined };
		const ins = insertTaskInContent(doc, ref, newTask, opts);
		if (ins.ok) {
			stats.inserted++;
			const a = splitLines(doc).map((l) => l.text);
			const b = splitLines(ins.content).map((l) => l.text);
			assert.equal(b.length, a.length + 1, `${label}: insert adds one line`);
			assert.deepEqual([...b.slice(0, ins.line), ...b.slice(ins.line + 1)], a, `${label}: insert keeps every line`);
			const p = parseTaskLine(ins.newLine);
			assert.ok(p, `${label}: inserted line is a task`);
			assert.equal(p.status, ' ', `${label}: new task is open`);
			if (newTask.due) assert.equal(p.due, newTask.due, `${label}: new task due → ${JSON.stringify(ins.newLine)}`);
		}
	}
	// Enough of the generated lines must exercise each path for the run to mean anything.
	assert.ok(stats.parsed > CASES * 0.8, `parsed ${stats.parsed}`);
	assert.ok(stats.tagsHidden > CASES * 0.05, `tags hidden on only ${stats.tagsHidden} lines`);
	assert.ok(stats.toggled > CASES * 0.5 && stats.edited > CASES * 0.5 && stats.inserted > CASES * 0.5 && stats.roundTrips > CASES * 0.05, JSON.stringify(stats));
	// Refusing is safe but should stay rare: these are only the oddest generated lines.
	assert.ok(stats.toggleRefused < stats.parsed * 0.02 && stats.editRefused < stats.parsed * 0.05, JSON.stringify(stats));
	// Text edits must actually happen on generated lines, not be refused wholesale.
	assert.ok(stats.textEdited > stats.parsed * 0.2, JSON.stringify(stats));
	// Two-date moves must mostly succeed: refusing is safe but should stay rare.
	assert.ok(stats.datesMoved > stats.parsed * 0.9 && stats.datesRefused < stats.parsed * 0.05, JSON.stringify(stats));
	// Tag and repeat edits must mostly land too.
	assert.ok(stats.tagsEdited > stats.parsed * 0.8 && stats.repeatEdited > stats.parsed * 0.8, JSON.stringify(stats));
	if (process.env.FUZZ_CASES) console.log('fuzz stats', stats);
});

// Dataview dates with a time or odd spacing (`[due:: 2026-11-25T09:30]`, `(start::2026-11-18 08:00 )`, `[due :: …]`).
// Its own stream and test, so the lines above stay the same for every seed. Every date change, single
// or two at once, must keep what follows each date and leave every other field exactly as it was.
const TIMES = ['', '', 'T09:30', 'T23:59:59', 'T10:30:00Z', 'T08:00+02:00', ' 14:15', ' 7:05'];
const DV_DATE_KEYS = ['due', 'scheduled', 'start', 'created'] as const;
function genTimedLine(r: R): string {
	const tokens: string[] = [];
	const nWords = 1 + Math.floor(r() * 3);
	for (let i = 0; i < nWords; i++) tokens.push(pick(r, WORDS));
	const keys = DV_DATE_KEYS.filter(() => chance(r, 0.6));
	for (const key of keys) {
		const [open, close] = pick(r, [['[', ']'], ['[', ']'], ['(', ')']] as const);
		const gap = pick(r, [' ', ' ', '', '  ', '\t']);
		const tail = pick(r, ['', '', ' ']);
		const k = chance(r, 0.15) ? key[0]!.toUpperCase() + key.slice(1) : key;
		// Spaces around the key, which the parser trims (`[due :: …]`, `( start:: …)`).
		const [before, after] = pick(r, [['', ''], ['', ''], ['', ''], ['', ' '], [' ', ''], [' ', '  ']] as const);
		tokens.push(`${open}${before}${k}${after}::${gap}${addDays('2026-11-20', Math.floor((r() - 0.5) * 40))}${pick(r, TIMES)}${tail}${close}`);
	}
	if (chance(r, 0.5)) tokens.push(pick(r, DV_FIELDS));
	if (chance(r, 0.3)) tokens.push(pick(r, WORDS));
	let body = tokens.map((t, i) => (i ? pick(r, SPACES) : '') + t).join('');
	if (chance(r, 0.2)) body += ` ^blk-${Math.floor(r() * 100)}`;
	return `${pick(r, INDENTS)}${pick(r, MARKERS)} [${pick(r, [' ', ' ', '/', 'x'])}] ${body}`;
}

test(`fuzz: ${CASES} Dataview lines with timed dates (seed ${SEED})`, () => {
	const r = rng(SEED ^ 0x71e5);
	const stats = { lines: 0, changed: 0, refused: 0, timesKept: 0 };
	const dated = /^\d{4}-\d{2}-\d{2}(?=[\sT]|$)/u;
	for (let n = 0; n < CASES; n++) {
		const raw = genTimedLine(r);
		const task = parseTaskLine(raw);
		if (!task) continue;
		stats.lines++;
		const { doc, line } = genDoc(r, raw);
		const ref = { line, raw };
		const shift = Math.floor((r() - 0.5) * 30);
		const edit: TaskEdit = chance(r, 0.5)
			? { kind: 'date', field: pick(r, ['due', 'scheduled', 'start'] as const), value: addDays('2026-12-01', shift) }
			: { kind: 'dates', changes: [{ field: pick(r, ['start', 'scheduled'] as const), value: addDays('2026-12-01', shift) }, { field: 'due', value: addDays('2026-12-01', shift + Math.floor(r() * 10)) }] };
		const label = `timed case ${n}: ${JSON.stringify(raw)} ${JSON.stringify(edit)}`;
		const res = editInContent(doc, ref, edit, BASE);
		if (!res.ok) {
			stats.refused++;
			assert.equal(res.reason, 'invalid-edit', `${label}: unexpected refusal ${res.reason}`);
			if (process.env.FUZZ_SHOW) console.log('timed refused', JSON.stringify(raw), JSON.stringify(edit), res.detail);
			continue;
		}
		stats.changed++;
		sameOutside(doc, res.content, line, label);
		const outLine = splitLines(res.content)[line]?.text ?? '';
		const p = parseTaskLine(outLine);
		assert.ok(p, `${label}: still a task`);
		const set = edit.kind === 'date' ? [{ field: edit.field, value: edit.value! }] : edit.kind === 'dates' ? edit.changes : [];
		for (const c of set) assert.equal(p[c.field], c.value, `${label}: ${c.field} → ${JSON.stringify(outLine)}`);
		const touched = new Set<string>(set.map((c) => c.field));
		const fieldsAfter: Record<string, string> = p.fields;
		for (const [key, was] of Object.entries(task.fields)) {
			const now: string | undefined = fieldsAfter[key];
			if (!touched.has(key)) assert.equal(now, was, `${label}: field ${key} must not change → ${JSON.stringify(outLine)}`);
			else if (now !== undefined && dated.test(was) && dated.test(now)) {
				assert.equal(now.slice(10), was.slice(10), `${label}: what follows the ${key} date must stay → ${JSON.stringify(outLine)}`);
				if (was.length > 10) stats.timesKept++;
			}
		}
		// A date is changed where it is, never added beside a copy the parser already reads.
		for (const key of Object.keys(p.fields)) {
			const count = (t: typeof p) => t.fieldLists?.[key]?.length ?? (key in t.fields ? 1 : 0);
			assert.ok(count(p) <= Math.max(count(task), 1), `${label}: ${key} written twice → ${JSON.stringify(outLine)}`);
		}
		assert.equal(p.status, task.status);
		assert.equal(wordsOf(p.text), wordsOf(task.text), `${label}: description kept`);
		keepsFormat(raw, outLine, label);
	}
	assert.ok(stats.lines > CASES * 0.9 && stats.changed > stats.lines * 0.9 && stats.timesKept > CASES * 0.2, JSON.stringify(stats));
	if (process.env.FUZZ_CASES) console.log('timed fuzz stats', stats);
});

// Dataview inline field edits (a field column's cell), on lines that mix custom fields with
// everything above. Their own stream and test, so the lines above stay the same for every seed.
// A field edit either refuses or changes only that field's value (or adds the field on a line
// without Tasks emoji), leaving every other byte, field, date and the description as they were.
const CUSTOM_FIELDS = [
	'[estimate:: 2]', '[estimate :: 10]', '(Estimate:: 1,000)', '[cost:: $5]', '(context:: 🏠)', '[context:: 💻️ desk]', '[hype:: ]', '[hype::]',
	'[link:: [[A]]]', '[link:: [[A|a]], [[B#h]]]', '[link:: [doc](https://e.com/x_y)]', '(link:: [[A]] [b](https://e.com))', '[joy:: 1]', '[joy:: 3]',
	'[time spent:: 1h]', '`[joy:: 9]`', '[owner:: Bob]', '[k:: a `x` b]', '[context::💻]', '%% [joy:: 2] %%',
];
const FIELD_KEYS = ['estimate', 'cost', 'context', 'hype', 'link', 'joy', 'time spent', 'owner', 'k', 'fresh'];
const FIELD_VALUES = ['3', '', '  7  ', '💻', '[[C]]', '[[C|c]], [d](https://e.com)', 'two words', '$1,200', 'x]y', 'a::b', '(p)', '`c`', '%%n%%', '📅 2026-01-01', '#tag', '^blk', '[[open'];

function genFieldLine(r: R): string {
	const base = genLine(r);
	const extra = Array.from({ length: Math.floor(r() * 4) }, () => pick(r, CUSTOM_FIELDS));
	if (!extra.length) return base;
	// Fields go before a trailing block id, as they would in a note.
	const m = /(\s+\^[\w-]+\s*)$/u.exec(base);
	const head = m ? base.slice(0, m.index) : base;
	return `${head} ${extra.join(pick(r, [' ', '  ']))}${m ? m[1] : ''}`;
}

test(`fuzz: ${CASES} inline field edits (seed ${SEED})`, () => {
	const r = rng(SEED ^ 0xf1e1d);
	const stats = { parsed: 0, edited: 0, added: 0, refused: 0 };
	for (let n = 0; n < CASES; n++) {
		const raw = genFieldLine(r);
		const task = parseTaskLine(raw);
		const key = pick(r, FIELD_KEYS);
		// Often the cell's own path: the value as shown, changed a little.
		const shownValue = task?.fields[key];
		const value = shownValue !== undefined && chance(r, 0.4) ? `${shownValue} ${pick(r, ['x', '2', '[[D]]'])}` : pick(r, FIELD_VALUES);
		const { doc, line } = genDoc(r, raw);
		if (!task) continue;
		stats.parsed++;
		const label = `case ${n}: ${JSON.stringify(raw)} ${key}=${JSON.stringify(value)}`;
		const res = editInContent(doc, { line, raw }, { kind: 'field', key, value }, BASE);
		if (!res.ok) {
			stats.refused++;
			assert.ok(res.reason === 'edit-refused', `${label}: unexpected refusal ${res.reason} ${res.detail}`);
			continue;
		}
		sameOutside(doc, res.content, line, label);
		const out = splitLines(res.content)[line]?.text ?? '';
		const p = parseTaskLine(out);
		assert.ok(p, `${label}: still a task → ${JSON.stringify(out)}`);
		const had = Object.prototype.hasOwnProperty.call(task.fields, key);
		if (out === raw) continue;
		if (had) stats.edited++;
		else stats.added++;
		assert.equal(p.fields[key], value.trim(), `${label}: value → ${JSON.stringify(out)}`);
		assert.equal(p.fieldLists?.[key], undefined, `${label}: one copy → ${JSON.stringify(out)}`);
		// Every other field, and everything else the parser reads, is as it was.
		const others = (t: typeof task) => Object.fromEntries(Object.entries(t.fields).filter(([k]) => k !== key));
		assert.deepEqual(others(p), others(task), `${label}: other fields → ${JSON.stringify(out)}`);
		const { raw: _r1, fields: _f1, fieldLists: _fl1, format: fmt1, text: t1, ...restAfter } = p;
		const { raw: _r2, fields: _f2, fieldLists: _fl2, format: fmt2, text: t2, ...restBefore } = task;
		assert.deepEqual(restAfter, restBefore, `${label}: dates, status, tags and links kept → ${JSON.stringify(out)}`);
		assert.equal(t1.replace(/\s+/g, ' ').trim(), t2.replace(/\s+/g, ' ').trim(), `${label}: description kept → ${JSON.stringify(out)}`);
		assert.ok(fmt1 === fmt2 || (fmt2 === 'plain' && fmt1 === 'dataview'), `${label}: format ${fmt2} → ${fmt1}`);
		if (!had) assert.ok(fmt2 === 'plain' || fmt2 === 'dataview', `${label}: field added to a ${fmt2} line → ${JSON.stringify(out)}`);
		assert.deepEqual(codeSpans(out), codeSpans(raw), `${label}: inline code untouched`);
		// Only one stretch of the line changed, no longer than the old value.
		let pre = 0;
		while (pre < raw.length && raw[pre] === out[pre]) pre++;
		let suf = 0;
		while (suf < raw.length - pre && raw[raw.length - 1 - suf] === out[out.length - 1 - suf]) suf++;
		const removed = raw.slice(pre, raw.length - suf);
		// Adding trims trailing spaces before the new field, as adding a date does.
		assert.ok(had ? removed.length <= (task.fields[key] ?? '').length : /^\s*$/u.test(removed), `${label}: removed ${JSON.stringify(removed)} → ${JSON.stringify(out)}`);
	}
	assert.ok(stats.parsed > CASES * 0.8, JSON.stringify(stats));
	// Most cases must actually write: refusing everything would pass the checks above.
	assert.ok(stats.edited > CASES * 0.05 && stats.added > CASES * 0.05, JSON.stringify(stats));
	if (process.env.FUZZ_CASES) console.log('field fuzz stats', stats);
});
