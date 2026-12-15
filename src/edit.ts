// Pure single-line task edits: status, dates, priority, the description text, tags and the repeat rule. Each edit keeps the line's
// existing metadata style (Tasks emoji or Dataview fields) and changes nothing else.

import { fieldValue } from './fields.ts';
import { FIELD_VALUE_BODY, maskInline, parseTaskLine, statusKind, type ParsedTask, type Priority } from './parser.ts';
import { t } from './i18n.ts';

export type FieldFormat = 'tasks-emoji' | 'dataview';

/** A refusal whose message is already in the user's language, for showing as it is. */
export class EditRefusal extends Error {}
export type DateField = 'due' | 'scheduled' | 'start';

export type TaskEdit =
	| { kind: 'status'; value: string }
	| { kind: 'date'; field: DateField; value: string | null }
	| { kind: 'priority'; value: Priority }
	| { kind: 'text'; value: string }
	/** Tags to add (at the end of the line) and to take off (every copy). Compared without case, as Obsidian does. */
	| { kind: 'tags'; add: string[]; remove: string[] }
	/** The repeat rule (`🔁 every week` or `[repeat:: every week]`); null removes it. */
	| { kind: 'recurrence'; value: string | null }
	/** Several dates set in one write (moving a whole timeline bar): all land, or nothing is written. */
	| { kind: 'dates'; changes: Array<{ field: DateField; value: string }> }
	/** A Dataview inline field's value (key lower case, as the parser reads it). '' keeps the field, empty. */
	| { kind: 'field'; key: string; value: string };

export interface EditOptions {
	/** YYYY-MM-DD used for completion dates. */
	today: string;
	completionDate: 'auto' | 'off';
	/** Whether a plain task gets a Tasks-style ✅ completion date (true when Tasks is installed). */
	plainGetsEmojiDate: boolean;
	/** Style for a field added to a line that has no metadata yet. */
	newFieldFormat: FieldFormat;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DATE_EMOJI: Record<DateField, string> = { due: '📅', scheduled: '⏳', start: '🛫' };
const DATE_EMOJI_RE: Record<DateField, RegExp> = {
	due: /\s*(?:📅|📆|🗓)️?\s*\d{4}-\d{2}-\d{2}/u,
	scheduled: /\s*(?:⏳|⌛)️?\s*\d{4}-\d{2}-\d{2}/u,
	start: /\s*🛫️?\s*\d{4}-\d{2}-\d{2}/u,
};
const PRIORITY_EMOJI: Record<Priority, string> = { highest: '🔺', high: '⏫', medium: '🔼', none: '', low: '🔽', lowest: '⏬' };
const PRIORITY_EMOJI_RE = /\s*(?:🔺|⏫|🔼|🔽|⏬)️?/u;
const DONE_EMOJI_RE = /\s*✅️?\s*\d{4}-\d{2}-\d{2}/u;
const CANCELLED_EMOJI_RE = /\s*❌️?\s*\d{4}-\d{2}-\d{2}/u;
const BLOCK_ID_TAIL = /\s+\^[\w-]+\s*$/u;

// The value as the parser reads it (wikilinks and Markdown links may hold brackets).
const fieldRe = (key: string): RegExp => new RegExp(`\\s*[[(]${key}::\\s*${FIELD_VALUE_BODY}[\\])]`, 'iu');

/**
 * First match of `re` outside inline code and outside the `- [ ]` prefix. Tasks emoji (`emoji`)
 * are also never matched inside a link or comment; Dataview fields may hold links.
 */
function find(line: string, re: RegExp, emoji = false): { index: number; text: string } | null {
	const m = maskInline(line, emoji);
	const bodyStart = m.indexOf(']') + 1;
	const hit = re.exec(m.slice(bodyStart));
	if (!hit) return null;
	const index = bodyStart + hit.index;
	return { index, text: line.slice(index, index + hit[0].length) };
}

/** Remove every match of `re` (outside inline code) that starts at or after `from`. */
function removeAllFrom(line: string, re: RegExp, from: number, emoji = false): string {
	let head = line.slice(0, from);
	let rest = line.slice(from);
	// find() looks after the first ']', so give the tail a stand-in prefix.
	for (let hit = find(' ]' + rest, re, emoji); hit; hit = find(' ]' + rest, re, emoji)) rest = replaceAt(' ]' + rest, hit, '').slice(2);
	return head + rest;
}

function replaceAt(line: string, hit: { index: number; text: string }, replacement: string): string {
	return line.slice(0, hit.index) + replacement + line.slice(hit.index + hit.text.length);
}

/** Append a metadata token at the end of the line, before a trailing ^block-id. */
export function insertToken(line: string, token: string): string {
	const tail = BLOCK_ID_TAIL.exec(maskInline(line));
	if (tail) {
		const body = line.slice(0, tail.index).replace(/\s+$/, '');
		return `${body} ${token}${line.slice(tail.index)}`;
	}
	return `${line.replace(/\s+$/, '')} ${token}`;
}

function styleFor(task: ParsedTask, opts: EditOptions): FieldFormat {
	if (task.format === 'dataview') return 'dataview';
	if (task.format === 'tasks-emoji' || task.format === 'mixed') return 'tasks-emoji';
	return opts.newFieldFormat;
}

/**
 * A Dataview date field (`[due:: …]` or `(due:: …)`) set to `value`. Dataview and the parser read
 * the date from the start of the value, so when it starts with one only those ten characters
 * change: a time after it (`2026-12-09T10:30`, `2026-12-09 10:30`) and the field's own spacing stay.
 * Any other value (not a date yet, or a date run into other characters) is replaced whole, as before.
 */
function setDvDate(field: string, value: string): string {
	// The date must end there (a time, a space or the field's end follows), as in `2026-12-09T10:30`.
	const dated = /(::\s*)\d{4}-\d{2}-\d{2}(?=[\sT\])])/u;
	return dated.test(field) ? field.replace(dated, `$1${value}`) : field.replace(/::\s*[^\])]*/u, `:: ${value}`);
}

function setDate(line: string, task: ParsedTask, field: DateField, value: string | null, opts: EditOptions): string {
	if (value !== null && !ISO.test(value)) throw new Error(`invalid date: ${value}`);
	// Edit the field where it already is, in whichever style it uses.
	// A line can carry the same date more than once (both styles, or repeated); the edit makes
	// the line read back as the value that was set.
	const dv = find(line, fieldRe(field));
	const emoji = find(line, DATE_EMOJI_RE[field], true);
	const first = dv && emoji ? (dv.index < emoji.index ? dv : emoji) : (dv ?? emoji);
	if (first) {
		const isDv = first === dv;
		const kept = value === null ? '' : isDv ? setDvDate(first.text, value) : first.text.replace(/\d{4}-\d{2}-\d{2}/, value);
		const out = replaceAt(line, first, kept);
		const from = first.index + kept.length;
		// Clearing removes every copy (a later one would otherwise become the date). Setting
		// removes copies in the other style, which compete with it; a repeated copy in the same
		// style reads as plain text and is left alone.
		if (value === null) return removeAllFrom(removeAllFrom(out, fieldRe(field), from), DATE_EMOJI_RE[field], from, true);
		return removeAllFrom(out, isDv ? DATE_EMOJI_RE[field] : fieldRe(field), from, isDv);
	}
	if (value === null) return line;
	return insertToken(line, styleFor(task, opts) === 'dataview' ? `[${field}:: ${value}]` : `${DATE_EMOJI[field]} ${value}`);
}

function setPriority(line: string, task: ParsedTask, value: Priority, opts: EditOptions): string {
	const dv = find(line, fieldRe('priority'));
	if (dv) return value === 'none' ? replaceAt(line, dv, '') : replaceAt(line, dv, dv.text.replace(/::\s*[^\])]*/u, `:: ${value}`));
	const emoji = find(line, PRIORITY_EMOJI_RE, true);
	if (emoji) return value === 'none' ? replaceAt(line, emoji, '') : replaceAt(line, emoji, emoji.text.replace(/(?:🔺|⏫|🔼|🔽|⏬)️?/u, PRIORITY_EMOJI[value]));
	if (value === 'none') return line;
	return insertToken(line, styleFor(task, opts) === 'dataview' ? `[priority:: ${value}]` : PRIORITY_EMOJI[value]);
}

function setStatus(line: string, task: ParsedTask, value: string, opts: EditOptions): string {
	if ([...value].length !== 1 || value === '\n' || value === ']') throw new Error(`invalid status: ${JSON.stringify(value)}`);
	const pos = line.indexOf('[') + 1;
	let out = line.slice(0, pos) + value + line.slice(pos + task.status.length); // a status may be two UTF-16 units
	const was = statusKind(task.status);
	const now = statusKind(value);
	// A finishing date belongs to the status that set it: drop it when leaving that status.
	if (now !== 'done' && was === 'done' && task.done !== undefined) out = removeFirst(out, fieldRe('completion'), DONE_EMOJI_RE);
	if (now !== 'cancelled' && was === 'cancelled' && task.cancelled !== undefined) out = removeFirst(out, fieldRe('cancelled'), CANCELLED_EMOJI_RE);
	if (now === 'done' && was !== 'done') return addFinishDate(out, task, 'done', opts);
	if (now === 'cancelled' && was !== 'cancelled') return addFinishDate(out, task, 'cancelled', opts);
	return out;
}

/** Remove the Dataview field if present, otherwise the emoji token. */
function removeFirst(line: string, dvRe: RegExp, emojiRe: RegExp): string {
	const hit = find(line, dvRe) ?? find(line, emojiRe, true);
	return hit ? replaceAt(line, hit, '') : line;
}

/** Add a ✅ completion or ❌ cancelled date in the line's style, as the Tasks plugin does. */
function addFinishDate(line: string, task: ParsedTask, kind: 'done' | 'cancelled', opts: EditOptions): string {
	if (opts.completionDate === 'off' || task[kind] !== undefined) return line;
	const dvKey = kind === 'done' ? 'completion' : 'cancelled';
	const emoji = kind === 'done' ? '✅' : '❌';
	if (task.format === 'dataview') return insertToken(line, `[${dvKey}:: ${opts.today}]`);
	if (task.format === 'tasks-emoji' || task.format === 'mixed' || opts.plainGetsEmojiDate) return insertToken(line, `${emoji} ${opts.today}`);
	return line;
}

// The list marker and checkbox; the description starts after it.
const TASK_HEAD = /^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[.\]\s?/u;
// Stands in for the new text while working out where the description is.
const PROBE = 'Tasklinesprobe';

/** Everything a text edit must leave as it was: all parsed fields except the text and what is read from it. */
function metadataOf(t: ParsedTask): string {
	const { raw: _raw, text: _text, tags: _tags, links: _links, ...rest } = t;
	// Sorted by key so the order fields were found in doesn't matter (a replacer list would also
	// filter the keys inside `fields`, so sort the entries instead).
	return JSON.stringify(Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1)));
}

function splice(line: string, span: { start: number; end: number }, text: string): string {
	let before = line.slice(0, span.start);
	let after = line.slice(span.end);
	// `- [ ]` with nothing after it has no space before the description yet.
	if (before.endsWith(']') && TASK_HEAD.exec(line)?.[0] === before) before += ' ';
	// Text added to a line that had only fields goes before them, with a space between.
	if (after && !/^\s/.test(after)) after = ' ' + after;
	return before + text + after;
}

// A whole word that the parser reads as a tag (the same rule as its TAG pattern).
const TAG_WORD = /^#(?![\d/]+$)[\p{L}\p{N}_/-]+$/u;
const sameText = (a: string) => a.replace(/[ \t]+/g, ' ').trim();
const escapeRe = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where the description can be edited. `tail` is set when tags after the fields belong to it too. */
export interface TextSpan {
	start: number;
	end: number;
	/** Tags after the task's fields that end the description, e.g. `#shop` in `Buy milk 📅 … #shop`. */
	tail?: string;
}

/** Every place in the line, after the checkbox, where these words appear in order with only spaces or tabs between. */
function spansOf(line: string, words: string[], from: number): Array<{ start: number; end: number }> {
	const re = new RegExp(words.map(escapeRe).join('[ \\t]+'), 'gu');
	const out: Array<{ start: number; end: number }> = [];
	for (re.lastIndex = from; ; ) {
		const hit = re.exec(line);
		if (!hit) break;
		out.push({ start: hit.index, end: hit.index + hit[0].length });
		// Overlapping copies are candidates too. Step a whole character: a Unicode regex
		// started inside an emoji's surrogate pair backs up to it and would match it again forever.
		re.lastIndex = hit.index + ((line.codePointAt(hit.index) ?? 0) > 0xffff ? 2 : 1);
	}
	return out;
}

/**
 * The one span where putting other text changes the description to that text (followed by
 * `tail`) and nothing else, or null when there is none or more than one.
 */
function onlyFit(line: string, task: ParsedTask, candidates: Array<{ start: number; end: number }>, tail: string): { start: number; end: number } | null {
	const meta = metadataOf(task);
	const want = sameText(tail ? `${PROBE} ${tail}` : PROBE);
	const fits = candidates.filter((span) => {
		const probe = parseTaskLine(splice(line, span, PROBE));
		return probe !== null && sameText(probe.text) === want && metadataOf(probe) === meta;
	});
	return fits.length === 1 ? (fits[0] ?? null) : null;
}

/**
 * Where the description sits in the line, or null when it can't be edited safely. Usually it is
 * one unbroken run of text. Tags after the fields (`Buy milk 📅 2026-12-01 #shop`) are allowed
 * too: the text before the fields is what changes, and the tags stay where they are. Any other
 * split (`Buy 📅 2026-01-01 milk`), or a description that could be in more than one place, is
 * left to the note: editing never moves text from one place in the line to another.
 */
export function textSpan(line: string, task: ParsedTask): TextSpan | null {
	const head = TASK_HEAD.exec(line);
	if (!head) return null;
	const bodyStart = head[0].length;
	if (task.text === '') return onlyFit(line, task, [{ start: bodyStart, end: bodyStart }], '');
	// The parser joins runs of spaces and tabs; match them back as any run.
	const words = task.text.split(/[ \t]+/);
	const whole = onlyFit(line, task, spansOf(line, words, bodyStart), '');
	if (whole) return whole;
	// Tags at the end of the description that sit after the fields: try the shortest tail first.
	for (let k = words.length - 1; k >= 1 && TAG_WORD.test(words[k] ?? ''); k--) {
		const tail = words.slice(k).join(' ');
		const span = onlyFit(line, task, spansOf(line, words.slice(0, k), bodyStart), tail);
		if (span) return { ...span, tail };
	}
	return null;
}

/** Why `value` can't become the task's text on this line, in plain words, or null if it can. */
export function textEditProblem(line: string, task: ParsedTask, value: string): string | null {
	try {
		setText(line, task, value);
		return null;
	} catch (err) {
		return err instanceof Error ? err.message : String(err);
	}
}

/**
 * A warning (not a refusal) for a text edit that takes the Tasks plugin's global filter off the
 * line: the task would then drop out of Tasks' own queries, and Tasks would stop treating it as a
 * task. Matched as Tasklines does elsewhere, as plain text anywhere on the line. Null if the edit
 * keeps the filter, the line never had it, there is no filter, or the edit would be refused anyway.
 */
export function textEditWarning(line: string, task: ParsedTask, value: string, globalFilter: string | undefined): string | null {
	if (!globalFilter || !line.includes(globalFilter)) return null;
	let out: string;
	try {
		out = setText(line, task, value);
	} catch {
		return null;
	}
	return out.includes(globalFilter) ? null : t('textEdit.loseGlobalFilter', { filter: globalFilter });
}

/** Replace the description, keeping every field, tag position outside it, and byte around it. */
function setText(line: string, task: ParsedTask, value: string): string {
	if (/[\r\n]/.test(value)) throw new Error(t('textEdit.oneLine'));
	const text = value.trim();
	if (!text) throw new Error(t('textEdit.empty'));
	const span = textSpan(line, task);
	if (!span) throw new Error(t('textEdit.split'));
	// With tags after the fields, the new text must still end with them; only what comes before changes.
	let head = text;
	if (span.tail) {
		const ending = new RegExp(`(?:^|[ \\t]+)${span.tail.split(' ').map(escapeRe).join('[ \\t]+')}$`, 'u').exec(text);
		if (!ending) throw new Error(t('textEdit.keepTags', { tags: span.tail }));
		head = text.slice(0, ending.index).trimEnd();
		if (!head) throw new Error(t('textEdit.keepText', { tags: span.tail }));
	}
	const out = splice(line, span, head);
	const after = parseTaskLine(out);
	if (!after || after.indent !== task.indent || after.marker !== task.marker || metadataOf(after) !== metadataOf(task) || sameText(after.text) !== sameText(text)) {
		throw new Error(t('textEdit.readAsField'));
	}
	return out;
}

/** A tag as written in a note (`#work`), from what someone typed (`work` or `#work`), or null if it can't be one. */
export function normalizeTag(word: string): string | null {
	const w = word.trim();
	const tag = w.startsWith('#') ? w : `#${w}`;
	return TAG_WORD.test(tag) ? tag : null;
}

const hasTag = (tags: string[], tag: string) => tags.some((x) => x.toLowerCase() === tag.toLowerCase());
// The description with every tag (and the spaces before it) taken out, as the parser finds tags:
// after a space, ending at the first character a tag can't hold, so `Buy #shop, milk` is `Buy, milk`.
const TAG_IN_TEXT = /(^|[ \t]+)#(?![\d/]+(?:[ \t]|$))[\p{L}\p{N}_/-]+/gu;
const withoutTags = (text: string) => sameText(text.replace(TAG_IN_TEXT, ''));

/**
 * Take `tag` off the line wherever the parser reads it as a tag, in any case. Each copy goes with the
 * spaces before it. A copy inside a field value, link or code isn't a tag and stays.
 */
function removeTag(line: string, tag: string): string {
	const masked = maskInline(line, true);
	const bodyStart = masked.indexOf(']') + 1;
	// Not when another # follows straight on (`#x#y`): taking it out would join the text around it.
	const re = new RegExp(`[ \\t]+${escapeRe(tag)}(?![\\p{L}\\p{N}_/#-])`, 'giu');
	const hits = [...masked.slice(bodyStart).matchAll(re)].map((m) => ({ index: bodyStart + (m.index ?? 0), length: m[0].length }));
	let out = line;
	// From the right, so earlier positions stay put. Keep a removal only when it changes nothing else.
	for (const hit of hits.reverse()) {
		const before = parseTaskLine(out);
		const next = out.slice(0, hit.index) + out.slice(hit.index + hit.length);
		const after = parseTaskLine(next);
		if (before && after && metadataOf(after) === metadataOf(before) && after.links.join('\n') === before.links.join('\n')) out = next;
	}
	return out;
}

/** Add and take off tags, keeping the rest of the line. Refuses when the result wouldn't read back as asked. */
function setTags(line: string, task: ParsedTask, add: string[], remove: string[]): string {
	const norm = (list: string[]) =>
		list.map((w) => {
			const tag = normalizeTag(w);
			if (!tag) throw new EditRefusal(t('tagEdit.invalid', { tag: w.trim() }));
			return tag;
		});
	const adding = norm(add);
	const removing = norm(remove);
	let out = line;
	for (const tag of removing) if (hasTag(task.tags, tag)) out = removeTag(out, tag);
	for (const tag of adding) {
		const now = parseTaskLine(out);
		if (now && !hasTag(now.tags, tag) && !hasTag(removing, tag)) out = insertToken(out, tag);
	}
	const after = parseTaskLine(out);
	if (!after || after.indent !== task.indent || after.marker !== task.marker) throw new Error('the edit would break the task line');
	for (const tag of removing) if (hasTag(after.tags, tag)) throw new EditRefusal(t('tagEdit.cantRemove', { tag }));
	for (const tag of adding) if (!hasTag(removing, tag) && !hasTag(after.tags, tag)) throw new EditRefusal(t('tagEdit.wouldNotRead', { tag }));
	// Like a text edit, never leave a task that had words with none.
	if (task.text.trim() && !after.text.trim()) throw new EditRefusal(t('tagEdit.leavesEmpty'));
	if (metadataOf(after) !== metadataOf(task) || withoutTags(after.text) !== withoutTags(task.text)) throw new EditRefusal(t('tagEdit.wouldNotRead', { tag: [...adding, ...removing].join(' ') }));
	return out;
}

const RECURRENCE_EMOJI_RE = (rule: string) => new RegExp(`\\s*🔁️?\\s*${rule.split(/\s+/).map(escapeRe).join('[ \\t]+')}`, 'u');

/** Set, change or remove the repeat rule, in the style the line already uses. */
function setRecurrence(line: string, task: ParsedTask, value: string | null, opts: EditOptions): string {
	let rule: string | null = null;
	if (value !== null) {
		if (/[\r\n]/.test(value)) throw new EditRefusal(t('repeatEdit.every'));
		rule = value.trim().replace(/[ \t]+/g, ' ');
		if (!/^every\s+\S/i.test(rule)) throw new EditRefusal(t('repeatEdit.every'));
	}
	// The emoji rule wins when a line has both, as in the parser.
	const emoji = task.recurrence ? find(line, RECURRENCE_EMOJI_RE(task.recurrence), true) : null;
	if (emoji) return replaceAt(line, emoji, rule === null ? '' : `${/^\s*/u.exec(emoji.text)?.[0] ?? ''}🔁 ${rule}`);
	const dv = find(line, fieldRe('repeat'));
	if (dv) return rule === null ? replaceAt(line, dv, '') : replaceAt(line, dv, dv.text.replace(/::\s*[^\])]*/u, `:: ${rule}`));
	if (rule === null) return line;
	return insertToken(line, styleFor(task, opts) === 'dataview' ? `[repeat:: ${rule}]` : `🔁 ${rule}`);
}

/** Everything but the repeat rule (and the Dataview field that can hold it). */
function metadataBesidesRecurrence(task: ParsedTask): string {
	const { repeat: _repeat, ...fields } = task.fields;
	// A repeated `repeat::` key lists every copy too; only the first copy is edited.
	const { repeat: _repeats, ...lists } = task.fieldLists ?? {};
	return metadataOf({ ...task, recurrence: undefined, fields, fieldLists: Object.keys(lists).length ? lists : undefined, format: 'plain' });
}

/**
 * The tags typed into a Tags cell (separated by spaces or commas), as an edit of the task's own: words gone are taken off, new
 * words are added. Compared without case, as Obsidian compares tags. Null when nothing changed.
 */
export function tagsEdit(current: string[], typed: string): TaskEdit | null {
	// Commas are never part of a tag, so `#a, #b` is two tags.
	const words = typed.split(/[\s,]+/).filter(Boolean);
	const key = (w: string) => (w.startsWith('#') ? w : `#${w}`).toLowerCase();
	const typedKeys = new Set(words.map(key));
	const currentKeys = new Set(current.map(key));
	const seen = new Set<string>();
	const add = words.filter((w) => !currentKeys.has(key(w)) && !seen.has(key(w)) && !!seen.add(key(w)));
	const remove = current.filter((tag) => !typedKeys.has(key(tag)));
	return add.length || remove.length ? { kind: 'tags', add, remove } : null;
}

/**
 * The tags in `remove` whose removal alone would take the Tasks plugin's global filter off this
 * line. Matched as Tasklines does elsewhere: as plain text anywhere on the line, so a filter that
 * isn't a tag (`TODO`) counts too. Without the filter, Tasks would stop treating the line as a task.
 */
export function tagsHoldingFilter(line: string, remove: string[], filter: string | undefined): string[] {
	if (!filter || !line.includes(filter)) return [];
	return remove.filter((tag) => !wouldKeep(line, [tag], filter));
}

/** Whether taking these tags off still leaves `filter` on the line (or the removal would be refused anyway). */
function wouldKeep(line: string, remove: string[], filter: string): boolean {
	// Parsed here, not taken from the caller: a view's task carries more than the parser gives,
	// and the edit compares the whole parse.
	const task = parseTaskLine(line);
	if (!task) return true;
	try {
		return setTags(line, task, [], remove).includes(filter);
	} catch {
		return true;
	}
}

/**
 * A tags edit that keeps the global filter: the tags holding it are dropped from what it takes
 * off (and returned, to say so). `edit` is null when nothing is left to do.
 */
export function keepGlobalFilter(line: string, edit: TaskEdit, filter: string | undefined): { edit: TaskEdit | null; kept: string[] } {
	if (edit.kind !== 'tags' || !edit.remove.length || !filter || !line.includes(filter)) return { edit, kept: [] };
	const kept = tagsHoldingFilter(line, edit.remove, filter);
	let remove = edit.remove.filter((x) => !kept.includes(x));
	// Taken off together, the rest might still remove it; then keep them all.
	if (remove.length && !wouldKeep(line, remove, filter)) {
		kept.push(...remove);
		remove = [];
	}
	if (!kept.length) return { edit, kept };
	return { edit: remove.length || edit.add.length ? { ...edit, remove } : null, kept };
}

/** Apply one edit to a task line. Throws on invalid input; never touches text outside metadata. */
export function applyEdit(line: string, task: ParsedTask, edit: TaskEdit, opts: EditOptions): string {
	// A text edit checks itself: everything but the description must read back unchanged.
	if (edit.kind === 'text') return setText(line, task, edit.value);
	if (edit.kind === 'tags') return setTags(line, task, edit.add, edit.remove);
	if (edit.kind === 'field') return setField(line, task, edit.key, edit.value);
	if (edit.kind === 'recurrence') {
		const out = setRecurrence(line, task, edit.value, opts);
		const after = parseTaskLine(out);
		const want = edit.value === null ? '' : edit.value.trim().replace(/[ \t]+/g, ' ');
		if (!after || (after.recurrence ?? '') !== want || sameText(after.text) !== sameText(task.text) || metadataBesidesRecurrence(after) !== metadataBesidesRecurrence(task)) {
			throw new EditRefusal(t('repeatEdit.wouldNotRead'));
		}
		return out;
	}
	const out = editLine(line, task, edit, opts);
	// Refuse rather than guess: the edit must read back as asked, and leave the description and
	// repeat rule as they were. On unusual lines (duplicate fields, a free-text 🔁 rule that ends
	// at the field being changed) a change could otherwise shift how the rest of the line reads.
	const after = parseTaskLine(out);
	if (!after) throw new Error('the edit would break the task line');
	const same = (a?: string) => (a ?? '').replace(/\s+/g, ' ').trim();
	if (same(after.text) !== same(task.text) || same(after.recurrence) !== same(task.recurrence)) {
		throw new Error('the edit would change how the rest of the line reads');
	}
	if (edit.kind === 'date' && after[edit.field] !== (edit.value ?? undefined)) throw new Error(`the ${edit.field} date would not read back as set`);
	if (edit.kind === 'priority' && after.priority !== edit.value) throw new Error('the priority would not read back as set');
	if (edit.kind === 'status' && after.status !== edit.value) throw new Error('the status would not read back as set');
	if (edit.kind === 'dates') {
		// Every date asked for lands, and the dates not asked for stay exactly as they were.
		for (const c of edit.changes) if (after[c.field] !== c.value) throw new Error(`the ${c.field} date would not read back as set`);
		const changed = new Set(edit.changes.map((c) => c.field));
		for (const f of ['start', 'scheduled', 'due', 'created', 'done', 'cancelled'] as const) {
			if (!changed.has(f as DateField) && after[f] !== task[f]) throw new Error(`the ${f} date would change too`);
		}
	}
	return out;
}

/** Several dates in one write: each must be a real YYYY-MM-DD, each field at most once. */
function setDates(line: string, changes: Array<{ field: DateField; value: string }>, opts: EditOptions): string {
	if (!changes.length) throw new Error('no dates to set');
	if (new Set(changes.map((c) => c.field)).size !== changes.length) throw new Error('a date is set twice');
	let out = line;
	for (const c of changes) {
		// Each step works on the line as the previous one left it (so a new field follows its format).
		const current = parseTaskLine(out);
		if (!current) throw new Error('the edit would break the task line');
		out = setDate(out, current, c.field, c.value, opts);
	}
	return out;
}

/** The edits applyEdit checks with its general read-back (text, tags and the rule check themselves first). */
function editLine(line: string, task: ParsedTask, edit: Exclude<TaskEdit, { kind: 'text' | 'tags' | 'recurrence' | 'field' }>, opts: EditOptions): string {
	switch (edit.kind) {
		case 'status':
			return setStatus(line, task, edit.value, opts);
		case 'date':
			return setDate(line, task, edit.field, edit.value, opts);
		case 'dates':
			return setDates(line, edit.changes, opts);
		case 'priority':
			return setPriority(line, task, edit.value, opts);
	}
}

// ---- Dataview inline fields ----

/**
 * Keys Tasklines reads into its own columns and features; their edits are the date, priority and
 * repeat edits, never this one. (columns.ts leaves them out of field columns for the same reason.)
 */
export const FIELD_KEYS_WITH_OWN_EDITS = new Set(['due', 'scheduled', 'start', 'created', 'completion', 'cancelled', 'priority', 'repeat', 'id', 'dependson', 'blockedby']);

/**
 * Why a value can't be written into a field, or null when it can. A value must read back as
 * itself: one line, no `::`, and brackets, parentheses or backticks only inside a wikilink or a
 * Markdown link (anything else could end the field early or hide what follows).
 */
export function fieldValueProblem(value: string): string | null {
	if (/[\r\n]/u.test(value)) return t('fieldEdit.oneLine');
	if (value.includes('::') || value.includes('`') || value.includes('%%') || /[\uE000\uE001]/u.test(value) || !new RegExp(`^${FIELD_VALUE_BODY}$`, 'u').test(value)) return t('fieldEdit.badValue');
	return null;
}

/** Every `[key:: …]` / `(key:: …)` on the line outside inline code, read as the parser reads keys (trimmed, without case). */
function findFields(line: string, key: string): Array<{ index: number; text: string; value: { start: number; end: number }; hasCode: boolean }> {
	const masked = maskInline(line);
	const bodyStart = masked.indexOf(']') + 1;
	const re = new RegExp(`\\[([\\p{L}\\p{N}_ -]+?)::(\\s*)(${FIELD_VALUE_BODY})\\]|\\(([\\p{L}\\p{N}_ -]+?)::(\\s*)(${FIELD_VALUE_BODY})\\)`, 'gu');
	re.lastIndex = bodyStart;
	const hits: Array<{ index: number; text: string; value: { start: number; end: number }; hasCode: boolean }> = [];
	for (let m = re.exec(masked); m; m = re.exec(masked)) {
		const k = (m[1] ?? m[4] ?? '').trim().toLowerCase();
		if (k !== key) continue;
		const keyPart = m[1] ?? m[4] ?? '';
		const space = m[2] ?? m[5] ?? '';
		const raw = m[3] ?? m[6] ?? '';
		const start = m.index + 1 + keyPart.length + 2 + space.length;
		// The value keeps no trailing spaces of its own (the parser trims them): replace up to the last non-space.
		const end = start + raw.replace(/\s+$/u, '').length;
		hits.push({ index: m.index, text: line.slice(m.index, m.index + m[0].length), value: { start, end }, hasCode: masked.slice(start, end).includes('\uE000') });
	}
	return hits;
}

/**
 * Set a Dataview field's value: change it where it is (keeping the key's spelling and the bracket
 * style), or add `[key:: value]` when the task has none. Refuses rather than guesses: a key written
 * twice, a value that wouldn't read back, or adding to a line with Tasks emoji (the Tasks plugin
 * reads its emoji only at the end of the line, so a field after them would hide its dates).
 */
function setField(line: string, task: ParsedTask, key: string, value: string): string {
	if (FIELD_KEYS_WITH_OWN_EDITS.has(key)) throw new Error(`${key} has its own edit`);
	const v = value.trim();
	const hits = findFields(line, key);
	if (hits.length > 1) throw new EditRefusal(t('fieldEdit.repeated', { field: key }));
	const hit = hits[0];
	// Inline code in the value is never touched, so a value holding some is changed in the note.
	if (hit?.hasCode) throw new EditRefusal(t('fieldEdit.hasCode', { field: key }));
	const problem = fieldValueProblem(v);
	if (problem) throw new EditRefusal(problem);
	let out: string;
	if (hit) {
		// An empty `[key::]` gets one space before a new value; otherwise the spacing stays as written.
		const before = line.slice(0, hit.value.start);
		const glue = v && hit.value.start === hit.value.end && !/\s$/u.test(before) ? ' ' : '';
		out = before + glue + v + line.slice(hit.value.end);
	} else {
		if (!v) return line;
		if (task.format === 'tasks-emoji' || task.format === 'mixed') throw new EditRefusal(t('fieldEdit.emojiLine', { field: key }));
		out = insertToken(line, `[${key}:: ${v}]`);
	}
	// Read back: this field holds the value once, and nothing else on the line reads differently.
	const after = parseTaskLine(out);
	if (!after || fieldValue(after.fields, key) !== v || after.fieldLists?.[key] || metadataBesidesField(after, key) !== metadataBesidesField(task, key) || after.text.replace(/\s+/g, ' ').trim() !== task.text.replace(/\s+/g, ' ').trim()) {
		throw new EditRefusal(t('fieldEdit.wouldNotRead', { field: key }));
	}
	return out;
}

function metadataBesidesField(task: ParsedTask, key: string): string {
	const fields = Object.fromEntries(Object.entries(task.fields).filter(([k]) => k !== key));
	const lists = Object.fromEntries(Object.entries(task.fieldLists ?? {}).filter(([k]) => k !== key));
	// Adding the first field turns a plain line into a Dataview one; that's the only format change allowed.
	const format = task.format === 'plain' ? 'dataview' : task.format;
	return metadataOf({ ...task, fields, fieldLists: Object.keys(lists).length ? lists : undefined, format });
}
