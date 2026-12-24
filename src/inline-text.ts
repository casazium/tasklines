// A task's text as Obsidian shows it: links, bold and the like as pieces to draw, and the words
// alone for searching, sorting and labels. Pure, and display only: the note keeps its text.
// Not Obsidian's MarkdownRenderer: that is asynchronous (rows would change height after they are
// drawn) and loads embedded images, which can be a network request.

import { codeRanges, textWithoutTags } from './parser.ts';

export type Mark = 'strong' | 'em' | 'del' | 'highlight';

/** Where a link goes: a note in the vault (link text as Obsidian resolves it), or an address outside it. */
export type LinkTo = { kind: 'note'; path: string } | { kind: 'url'; href: string };

export type Inline =
	| { kind: 'text'; text: string }
	| { kind: 'code'; text: string }
	| { kind: 'mark'; mark: Mark; children: Inline[] }
	| { kind: 'link'; to: LinkTo; children: Inline[] };

// Only these open. Anything else (`javascript:`, `data:`) stays as written.
const SCHEMES = new Set(['http', 'https', 'mailto', 'tel', 'obsidian', 'file', 'zotero', 'message', 'things', 'onenote', 'vscode']);

const WIKI = /!?\[\[([^[\]|]+)(?:\|([^\]]*))?\]\]/y;
// `(address)` or `(<address>)`, with an optional title. An address may hold one level of parentheses.
const ADDRESS = /\(\s*(?:<([^<>]*)>|((?:[^\s()<>\\]|\\.|\([^\s()]*\))+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/y;
// Ends at quotes and full-width punctuation too, which sentences put straight after an address.
const BARE_URL = /https?:\/\/[^\s<>`“”‘’«»「」『』【】《》。、，；：！？]+/iy;
// Invisible characters that can disguise where an address goes.
const HIDDEN = /[\p{Cc}\p{Bidi_Control}]/u;
const ANGLE_URL = /<([a-z][a-z\d+.-]*:[^\s<>]+)>/iy;
// Math is left as written, so the `*` and `_` in it are not read as emphasis.
const MATH = /\$[^\s$](?:[^$]*[^\s$])?\$(?!\d)/y;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const BRACKETS = [['(', ')'], ['（', '）'], ['[', ']'], ['{', '}']] as const;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const IMAGE_SIZE = /^\d+(?:x\d+)?$/;
// Text with none of these reads the same as it is written.
const ANY_MARKUP = /[\\`*_~=[<]/;

/** A run of `*`, `_`, `~~` or `==` that may open or close a mark. */
interface Delimiter {
	kind: 'delimiter';
	char: string;
	count: number;
	size: number;
	opens: boolean;
	closes: boolean;
	seq: number;
}
type Item = Inline | Delimiter;

function matchAt(re: RegExp, text: string, at: number): RegExpExecArray | null {
	re.lastIndex = at;
	return re.exec(text);
}

/** The pieces of a task's text, in order. */
export function parseInline(text: string): Inline[] {
	return parse(text, false);
}

function parse(text: string, inLink: boolean): Inline[] {
	const items: Item[] = [];
	let plain = '';
	const flush = () => {
		if (plain) items.push({ kind: 'text', text: plain });
		plain = '';
	};
	// Inside a link, another link is only its words.
	const link = (to: LinkTo, children: Inline[]) => {
		flush();
		if (inLink) items.push(...children);
		else items.push({ kind: 'link', to, children });
	};
	const ranges = codeRanges(text);
	const code = new Map(ranges);
	// Code comes before links: a link can't end inside a code span that starts in it.
	const endsInCode = (from: number, to: number) => ranges.some(([start, end]) => start >= from && start < to && end > to);
	// Marks opened so far and not closed, by character: a bare address ends where one closes.
	const pending = new Map<string, number>();
	const closing = bracketPairs(text, code);
	let seq = 0;
	let i = 0;
	while (i < text.length) {
		const c = text[i] as string;
		const codeEnd = code.get(i);
		if (codeEnd !== undefined) {
			flush();
			items.push({ kind: 'code', text: codeText(text.slice(i, codeEnd)) });
			i = codeEnd;
			continue;
		}
		if (c === '\\' && ESCAPABLE.test(text[i + 1] ?? '')) {
			plain += text[i + 1];
			i += 2;
			continue;
		}
		if (c === '%' && text[i + 1] === '%') {
			// A comment is shown as written.
			const end = text.indexOf('%%', i + 2);
			const to = end < 0 ? i + 2 : end + 2;
			plain += text.slice(i, to);
			i = to;
			continue;
		}
		if (c === '$') {
			const math = matchAt(MATH, text, i);
			plain += math ? math[0] : c;
			i += math ? math[0].length : 1;
			continue;
		}
		if (c === '[' || (c === '!' && text[i + 1] === '[')) {
			const wiki = matchAt(WIKI, text, i);
			const path = wiki?.[1]?.trim();
			if (wiki && path && !endsInCode(i, i + wiki[0].length)) {
				link({ kind: 'note', path }, [{ kind: 'text', text: wikiWords(path, wiki[2]?.trim() ?? '', c === '!') }]);
				i += wiki[0].length;
				continue;
			}
			const open = c === '!' ? i + 1 : i;
			const close = closing.get(open);
			const address = close === undefined ? null : matchAt(ADDRESS, text, close + 1);
			if (close !== undefined && address && !endsInCode(close, close + 1 + address[0].length)) {
				const written = (address[1] ?? (address[2] ?? '').replace(/\\([!-/:-@[-`{-~])/g, '$1')).trim();
				const to = linkTo(written);
				if (to) {
					let label = text.slice(open + 1, close);
					// An image's size is not part of its words: `![Plan|300](plan.png)`.
					if (c === '!') label = label.replace(/\|?\d+(?:x\d+)?$/, (size) => (size.startsWith('|') || size === label ? '' : size));
					const children = parse(label, true);
					link(to, wordsOf(children).trim() ? children : [{ kind: 'text', text: written }]);
					i = close + 1 + address[0].length;
					continue;
				}
				// An address that can't be opened stays as written, all of it.
				const end = close + 1 + address[0].length;
				plain += text.slice(i, end);
				i = end;
				continue;
			}
			plain += c;
			i++;
			continue;
		}
		if (c === '<') {
			const angle = matchAt(ANGLE_URL, text, i);
			const to = angle ? linkTo(angle[1] ?? '') : null;
			if (angle && to) {
				link(to, [{ kind: 'text', text: angle[1] ?? '' }]);
				i += angle[0].length;
				continue;
			}
		}
		if ((c === 'h' || c === 'H') && !/[\p{L}\p{N}]/u.test(charBefore(text, i))) {
			const url = bareUrl(text, i, (mark) => (pending.get(mark) ?? 0) > 0);
			const to = url ? linkTo(url) : null;
			if (url && to) {
				link(to, [{ kind: 'text', text: url }]);
				i += url.length;
				continue;
			}
		}
		if (c === '*' || c === '_' || c === '~' || c === '=') {
			let end = i + 1;
			while (text[end] === c) end++;
			const count = end - i;
			const pairOnly = c === '~' || c === '=';
			if (pairOnly && count !== 2) plain += text.slice(i, end);
			else {
				flush();
				const sides = flanks(c, charBefore(text, i), charAt(text, end));
				items.push({ kind: 'delimiter', char: c, count, size: count, seq: ++seq, ...sides });
				const open = pending.get(c) ?? 0;
				if (sides.closes && open) pending.set(c, open - 1);
				else if (sides.opens) pending.set(c, open + 1);
			}
			i = end;
			continue;
		}
		plain += c;
		i++;
	}
	flush();
	return pairMarks(items);
}

/** Each `[` with its `]`, skipping code and escaped brackets. One pass, so a long run of `[` stays fast. */
function bracketPairs(text: string, code: Map<number, number>): Map<number, number> {
	const pairs = new Map<number, number>();
	const open: number[] = [];
	for (let i = 0; i < text.length; i++) {
		const codeEnd = code.get(i);
		if (codeEnd !== undefined) i = codeEnd - 1;
		else if (text[i] === '\\') i++;
		else if (text[i] === '[') open.push(i);
		else if (text[i] === ']') {
			const start = open.pop();
			if (start !== undefined) pairs.set(start, i);
		}
	}
	return pairs;
}

/** What inline code shows: no backticks, and one space off each end when both have one. */
function codeText(span: string): string {
	const inner = span.replace(/^`+|`+$/g, '');
	return inner.startsWith(' ') && inner.endsWith(' ') && inner.trim() ? inner.slice(1, -1) : inner;
}

/** A wikilink's words as Obsidian shows them: its alias, or `Note > Heading`. */
function wikiWords(path: string, alias: string, embed: boolean): string {
	// `![[plan.png|300]]`: a size, not an alias.
	if (alias && !(embed && IMAGE_SIZE.test(alias))) return alias;
	return path.split('#').map((s) => s.trim()).filter(Boolean).join(' > ') || path;
}

const schemeOf = (address: string) => /^([a-z][a-z\d+.-]*):/i.exec(address)?.[1]?.toLowerCase();

function linkTo(address: string): LinkTo | null {
	if (!address || HIDDEN.test(address)) return null;
	const scheme = schemeOf(address);
	if (scheme) return SCHEMES.has(scheme) && !/^https?:\/*$/i.test(address) ? { kind: 'url', href: address } : null;
	let path = address;
	try {
		path = decodeURIComponent(address);
	} catch {
		// A stray % in a file name: the path is as written.
	}
	// `javascript%3Aalert(1)` is no note either.
	return HIDDEN.test(path) || schemeOf(path) ? null : { kind: 'note', path };
}

/**
 * The web address starting here, without the punctuation of the sentence around it. `closes` says
 * whether a mark is open that a final `*`, `_`, `~` or `==` would close; if not, it is part of the address.
 */
function bareUrl(text: string, at: number, closes: (mark: string) => boolean): string | null {
	const found = matchAt(BARE_URL, text, at)?.[0];
	if (!found) return null;
	const url = found.replace(/%%.*$/, ''); // a comment starts
	const spare: Record<string, number> = {}; // closing brackets with no opening one in the address
	for (const [open, close] of BRACKETS) spare[close] = url.split(close).length - url.split(open).length;
	let end = url.length;
	for (; end > 0; end--) {
		const c = url[end - 1] as string;
		if ((spare[c] ?? 0) > 0) spare[c] = (spare[c] ?? 0) - 1;
		else if (c === '=' && url[end - 2] === '=' && closes('=')) end--;
		else if ('*_~'.includes(c) ? !closes(c) : !'.,;:!?\'"'.includes(c)) break;
	}
	return url.slice(0, end);
}

/** The whole character before or at a place, emoji included. Empty at the ends of the text. */
function charBefore(text: string, at: number): string {
	const c = text.slice(Math.max(0, at - 2), at);
	return /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(c) ? c : c.slice(-1);
}
function charAt(text: string, at: number): string {
	const point = text.codePointAt(at);
	return point === undefined ? '' : String.fromCodePoint(point);
}

/** Whether a run can open or close a mark, by CommonMark's rules (`_` never does inside a word). */
function flanks(char: string, before: string, after: string): { opens: boolean; closes: boolean } {
	const spaceBefore = !before || /\s/.test(before);
	const spaceAfter = !after || /\s/.test(after);
	if (char === '~' || char === '=') return { opens: !spaceAfter, closes: !spaceBefore };
	const punctBefore = PUNCTUATION.test(before);
	const punctAfter = PUNCTUATION.test(after);
	const left = !spaceAfter && (!punctAfter || spaceBefore || punctBefore);
	const right = !spaceBefore && (!punctBefore || spaceAfter || punctAfter);
	if (char === '*') return { opens: left, closes: right };
	return { opens: left && (!right || punctBefore), closes: right && (!left || punctAfter) };
}

/** Pair opening and closing runs into marks, by CommonMark's rules. A run with no partner stays as written. */
function pairMarks(items: Item[]): Inline[] {
	// For each kind of closer, the last run already known to have no opener before it.
	const noOpener = new Map<string, number>();
	for (let at = 0; at < items.length; at++) {
		const closer = items[at];
		if (closer?.kind !== 'delimiter' || !closer.closes) continue;
		const kind = `${closer.char}${closer.opens}${closer.size % 3}`;
		while (closer.count > 0) {
			let from = at - 1;
			let opener: Delimiter | undefined;
			for (; from >= 0; from--) {
				const o = items[from];
				if (o?.kind !== 'delimiter') continue;
				if (o.seq <= (noOpener.get(kind) ?? 0)) break;
				if (o.char !== closer.char || !o.opens || !o.count) continue;
				// `**a*b**`: runs that could be either don't pair when their sizes add up to a multiple of 3.
				if ((o.closes || closer.opens) && (o.size + closer.size) % 3 === 0 && (o.size % 3 !== 0 || closer.size % 3 !== 0)) continue;
				opener = o;
				break;
			}
			if (!opener) {
				noOpener.set(kind, closer.seq - 1);
				break;
			}
			const used = opener.count >= 2 && closer.count >= 2 ? 2 : 1;
			const mark: Mark = closer.char === '~' ? 'del' : closer.char === '=' ? 'highlight' : used === 2 ? 'strong' : 'em';
			const children = settle(items.slice(from + 1, at));
			opener.count -= used;
			closer.count -= used;
			items.splice(from + 1, at - from - 1, { kind: 'mark', mark, children });
			at = from + 2;
		}
	}
	return settle(items);
}

/** Runs left over become text, and neighbouring text joins up. */
function settle(items: Item[]): Inline[] {
	const out: Inline[] = [];
	for (const item of items) {
		const piece: Inline = item.kind === 'delimiter' ? { kind: 'text', text: item.char.repeat(item.count) } : item;
		const last = out[out.length - 1];
		if (piece.kind !== 'text') out.push(piece);
		else if (last?.kind === 'text') out[out.length - 1] = { kind: 'text', text: last.text + piece.text };
		else if (piece.text) out.push(piece);
	}
	return out;
}

/** The words of some pieces, without their marks and link addresses. */
export function wordsOf(pieces: Inline[]): string {
	return pieces.map((p) => ('children' in p ? wordsOf(p.children) : p.text)).join('');
}

/**
 * What a view draws for a task's text, with its tags hidden when the view hides them. Never blank:
 * text whose pieces have no words (an empty code span) is shown as written.
 */
export function shownPieces(text: string, hideTags = false): Inline[] {
	const shown = hideTags ? textWithoutTags(text) : text;
	const pieces = parseInline(shown);
	return wordsOf(pieces).trim() || !shown ? pieces : [{ kind: 'text', text: shown }];
}

/** The words of `shownPieces`, for search, sort and labels: `See [[Plan|the plan]]` is "See the plan". */
export function shownWords(text: string, hideTags = false): string {
	// Most tasks have no Markdown, and search runs on every keystroke.
	if (!ANY_MARKUP.test(text)) return hideTags ? textWithoutTags(text) : text;
	const words = wordsOf(shownPieces(text, hideTags));
	return words.trim() || words;
}
