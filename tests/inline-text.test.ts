import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInline, shownPieces, shownWords, wordsOf, type Inline } from '../src/inline-text.ts';
import { parseTaskLine } from '../src/parser.ts';
import { fixtureLines } from './fixture-lines.ts';

// Pieces written compactly: <strong>…</strong>, <code>…</code>, <note:Path>…</>, <url:address>…</>.
const show = (pieces: Inline[]): string =>
	pieces
		.map((p) => {
			if (p.kind === 'text') return p.text;
			if (p.kind === 'code') return `<code>${p.text}</code>`;
			if (p.kind === 'mark') return `<${p.mark}>${show(p.children)}</${p.mark}>`;
			return `<${p.to.kind === 'note' ? `note:${p.to.path}` : `url:${p.to.href}`}>${show(p.children)}</>`;
		})
		.join('');
const cases = (table: Array<[text: string, expected: string]>) => {
	for (const [text, expected] of table) assert.equal(show(parseInline(text)), expected, JSON.stringify(text));
};
/** Texts that must come out exactly as written, as one plain piece. */
const literal = (texts: string[]) => {
	for (const text of texts) assert.deepEqual(parseInline(text), text ? [{ kind: 'text', text }] : [], JSON.stringify(text));
};

test('inline text: the task from discussion #61', () => {
	cases([
		[
			'#task New **important** test task, talk to [[Jim Smith]] and review the [very large doc](http://example.com/343423423452435245234523)',
			'#task New <strong>important</strong> test task, talk to <note:Jim Smith>Jim Smith</> and review the <url:http://example.com/343423423452435245234523>very large doc</>',
		],
	]);
});

test('inline text: wikilinks', () => {
	cases([
		['[[Note]]', '<note:Note>Note</>'],
		['[[Note|the note]]', '<note:Note>the note</>'],
		['[[Note|]]', '<note:Note>Note</>'],
		['[[Folder/Note]]', '<note:Folder/Note>Folder/Note</>'],
		['[[Note#Head]]', '<note:Note#Head>Note > Head</>'],
		['[[Note#Head#Sub]]', '<note:Note#Head#Sub>Note > Head > Sub</>'],
		['[[#]]', '<note:#>#</>'],
		['[[#Head]]', '<note:#Head>Head</>'],
		['[[Note#^abc]]', '<note:Note#^abc>Note > ^abc</>'],
		['[[A]][[B]]', '<note:A>A</><note:B>B</>'],
		['([[A]]), [[B]].', '(<note:A>A</>), <note:B>B</>.'],
		['[[2 * 3 * 4]] and [[my_note_name]]', '<note:2 * 3 * 4>2 * 3 * 4</> and <note:my_note_name>my_note_name</>'],
		['[[日本語 🚀]]', '<note:日本語 🚀>日本語 🚀</>'],
	]);
});

test('inline text: embeds are links, never images', () => {
	cases([
		['![[Plan.png]]', '<note:Plan.png>Plan.png</>'],
		['![[Plan.png|300]]', '<note:Plan.png>Plan.png</>'],
		['![[Plan.png|300x200]]', '<note:Plan.png>Plan.png</>'],
		['![[Plan.png|the plan]]', '<note:Plan.png>the plan</>'],
		['[[Year|2026]]', '<note:Year>2026</>'], // a number is a size only in an embed
		['![photo](https://e.com/a.png)', '<url:https://e.com/a.png>photo</>'],
		['![photo|300](https://e.com/a.png)', '<url:https://e.com/a.png>photo</>'],
		['![300](https://e.com/a.png)', '<url:https://e.com/a.png>https://e.com/a.png</>'],
		['![Party 2026](a.png)', '<note:a.png>Party 2026</>'],
		['![](a.png)', '<note:a.png>a.png</>'],
		['Wow![doc](https://e.com)', 'Wow<url:https://e.com>doc</>'],
	]);
});

test('inline text: Markdown links', () => {
	cases([
		['[doc](https://e.com)', '<url:https://e.com>doc</>'],
		['[doc](<https://e.com/a b>)', '<url:https://e.com/a b>doc</>'],
		['[doc](https://e.com "A title")', '<url:https://e.com>doc</>'],
		["[doc]( https://e.com 'A title' )", '<url:https://e.com>doc</>'],
		['[wiki](https://e.com/A_(b))', '<url:https://e.com/A_(b)>wiki</>'],
		['[a\\]b](https://e.com/\\(x)', '<url:https://e.com/(x>a]b</>'],
		['[note](My%20Note.md)', '<note:My Note.md>note</>'],
		['[note](100%.md)', '<note:100%.md>note</>'],
		['[](https://e.com)', '<url:https://e.com>https://e.com</>'],
		['[**big** `code` doc](https://e.com)', '<url:https://e.com><strong>big</strong> <code>code</code> doc</>'],
		['**see [doc](https://e.com)**', '<strong>see <url:https://e.com>doc</></strong>'],
		['[a [b] c](https://e.com)', '<url:https://e.com>a [b] c</>'],
		['[ ] [doc](https://e.com)', '[ ] <url:https://e.com>doc</>'],
		['[x [doc](https://e.com)', '[x <url:https://e.com>doc</>'],
		['[mail](mailto:a@b.co) [z](zotero://select/1) [o](obsidian://open?vault=x)', '<url:mailto:a@b.co>mail</> <url:zotero://select/1>z</> <url:obsidian://open?vault=x>o</>'],
		['[up](HTTPS://E.com)', '<url:HTTPS://E.com>up</>'],
	]);
});

test('inline text: a link inside a link is only its words', () => {
	cases([
		['[![badge](https://e.com/b.svg)](https://e.com)', '<url:https://e.com>badge</>'],
		['[see [[Note]] at https://x.y](https://e.com)', '<url:https://e.com>see Note at https://x.y</>'],
	]);
});

test('inline text: bare web addresses, without the punctuation around them', () => {
	cases([
		['https://e.com', '<url:https://e.com>https://e.com</>'],
		['See https://e.com/a_b_c?x=1&y=2#z.', 'See <url:https://e.com/a_b_c?x=1&y=2#z>https://e.com/a_b_c?x=1&y=2#z</>.'],
		['(https://e.com)', '(<url:https://e.com>https://e.com</>)'],
		['(see https://e.com/A_(b)).', '(see <url:https://e.com/A_(b)>https://e.com/A_(b)</>).'],
		['**https://e.com**', '<strong><url:https://e.com>https://e.com</></strong>'],
		['<https://e.com>', '<url:https://e.com>https://e.com</>'],
		['<mailto:a@b.co>', '<url:mailto:a@b.co>mailto:a@b.co</>'],
		['https://e.com/`x`', '<url:https://e.com/>https://e.com/</><code>x</code>'],
	]);
	literal(['http://', 'https://...', 'xhttps://e.com', 'www.e.com', 'hello', 'http']);
});

test('inline text: a bare address ends where an open mark closes, and only there', () => {
	const url = '<url:https://e.com>https://e.com</>';
	cases([
		['==https://e.com==', `<highlight>${url}</highlight>`],
		['==see https://e.com== b', `<highlight>see ${url}</highlight> b`],
		['~~https://e.com~~', `<del>${url}</del>`],
		['_https://e.com_ *https://e.com*', `<em>${url}</em> <em>${url}</em>`],
		['**https://e.com.**', `<strong>${url}.</strong>`],
		['_https://e.com/a_b_', '<em><url:https://e.com/a_b>https://e.com/a_b</></em>'],
		['https://e.com?q=a==', '<url:https://e.com?q=a==>https://e.com?q=a==</>'],
		['==a== https://e.com?q=a==', '<highlight>a</highlight> <url:https://e.com?q=a==>https://e.com?q=a==</>'],
		['https://e.com/a_', '<url:https://e.com/a_>https://e.com/a_</>'],
		['**a** https://e.com/a_', '<strong>a</strong> <url:https://e.com/a_>https://e.com/a_</>'],
	]);
});

test('inline text: a bare address ends before quotes, brackets, full-width punctuation and comments', () => {
	const url = '<url:https://e.com>https://e.com</>';
	cases([
		['见https://e.com', '见https://e.com'], // no word boundary before it
		['看 https://e.com。次', `看 ${url}。次`],
		['“https://e.com” {https://e.com} [https://e.com]', `“${url}” {${url}} [${url}]`],
		['（https://e.com）', `（${url}）`],
		['https://e.com%%c%%', `${url}%%c%%`],
		['https://e.com/%20a', '<url:https://e.com/%20a>https://e.com/%20a</>'],
		['https://e.com/{id}', '<url:https://e.com/{id}>https://e.com/{id}</>'],
	]);
});

test('inline text: marks', () => {
	cases([
		['**a** __b__ *c* _d_ ~~e~~ ==f==', '<strong>a</strong> <strong>b</strong> <em>c</em> <em>d</em> <del>e</del> <highlight>f</highlight>'],
		['***a***', '<em><strong>a</strong></em>'],
		['**a *b* c**', '<strong>a <em>b</em> c</strong>'],
		['*a **b** c*', '<em>a <strong>b</strong> c</em>'],
		['*a**', '<em>a</em>*'],
		['**a*', '*<em>a</em>'],
		['==**a** b==', '<highlight><strong>a</strong> b</highlight>'],
		['*a**b*', '<em>a**b</em>'],
		['**bold**text', '<strong>bold</strong>text'],
		['**a** and **b**', '<strong>a</strong> and <strong>b</strong>'],
		['*a _b* c_', '<em>a _b</em> c_'],
		['**[[Note]]**', '<strong><note:Note>Note</></strong>'],
		['🚀**a**🚀', '🚀<strong>a</strong>🚀'],
	]);
});

test('inline text: what only looks like a mark stays as written', () => {
	literal([
		'', 'Plain words', '2 * 3 * 4', 'a * b', '**', '****', '* a *', '** a **', 'snake_case_name', '__init', 'a == b', 'a = b = c', 'x === y === z',
		'~5 minutes~', '~~~a~~~', '**open', 'close**', '*a _b', 'C++ and C#', '#my_tag_name', '#tag/sub_a_b', 'a|b', '^not-id', '<br>', 'a < b > c', ':: x::y',
	]);
});

test('inline text: broken or empty links stay as written', () => {
	literal([
		'[[', ']]', '[[]]', '[[ ]]', '[[Note', '[[Note]', '[Note]]', '[[|alias]]', '![[', '!', '[', ']', '[]', '[x]', '[ ]', '![x]', '[doc]', '[doc](',
		'[doc]()', '[doc](<>)', '[doc] (https', '[doc](two words)', '[doc](a "b)', '](x)',
	]);
	// The address in a broken link still opens by itself.
	cases([['[doc](https://e.com', '[doc](<url:https://e.com>https://e.com</>']]);
});

test('inline text: only known kinds of address open', () => {
	literal([
		'[x](javascript:alert(1))', '[x](JavaScript:alert)', '[x](<javascript:alert(1) //>)', '[x](data:text/html,hi)', '[x](vbscript:x)', '[x](blob:abc)',
		'[x](C:\\file)', '![x](javascript:a)', '<javascript:alert>', '<foo:bar>',
	]);
	// Nor do addresses with no place to go, a scheme hidden by encoding, or invisible characters.
	literal([
		'[x](https://)', '[x](http:)', '[x](javascript%3Aalert(1))', '[x](%6aavascript:a)', '[x](%0Ajavascript:a)', '[x](note%00.md)', '[x](https://e.com/\u202egpj.exe)',
		'<https://e.com/\u0000>', 'https://e.com/\u202eabc',
	]);
	cases([['[x](file:///tmp/a.pdf)', '<url:file:///tmp/a.pdf>x</>']]);
	const urls = (pieces: Inline[]): string[] => pieces.flatMap((p) => ('children' in p ? [...(p.kind === 'link' && p.to.kind === 'url' ? [p.to.href] : []), ...urls(p.children)] : []));
	for (const text of ['[x](java\\script:a)', '[x](javascript%3Aalert)', '[x](<\u0001javascript:a>)', '[[javascript:alert]]', '[x](&#106;avascript:a)', '[javascript:a](javascript:a)']) {
		assert.deepEqual(urls(parseInline(text)), [], JSON.stringify(text));
	}
});

test('inline text: code, escapes, comments and math are not read as Markdown', () => {
	cases([
		['`**a** [[b]]`', '<code>**a** [[b]]</code>'],
		['``a ` b``', '<code>a ` b</code>'],
		['`` `a` ``', '<code>`a`</code>'],
		['` `', '<code> </code>'],
		['*a `b*` c*', '<em>a <code>b*</code> c</em>'],
		['[a `]` b](https://e.com)', '<url:https://e.com>a <code>]</code> b</>'],
		['\\*a\\* \\[[b]] \\`c`', '*a* [[b]] `c`'],
		['a\\b \\', 'a\\b \\'],
		['\\\\*a*', '\\<em>a</em>'],
		['%%*a* [[b]]%% *c*', '%%*a* [[b]]%% <em>c</em>'],
		['%% *a*', '%% <em>a</em>'],
		['50% *a*', '50% <em>a</em>'],
		['$a*b*c$ *d*', '$a*b*c$ <em>d</em>'],
		['$5 and **b** $6', '$5 and <strong>b</strong> $6'],
	]);
	literal(['`open', '$x$', '$', '%%']);
	// Code comes first, so a link can't end inside it.
	cases([
		['[a](x`y)z`', '[a](x<code>y)z</code>'],
		['[[a`b]]c`', '[[a<code>b]]c</code>'],
		['[a](x`y`z)', '<note:x`y`z>a</>'],
	]);
});

test('shown pieces: tags hidden when asked, and never blank', () => {
	assert.equal(show(shownPieces('Call [[Sam]] #phone')), 'Call <note:Sam>Sam</> #phone');
	assert.equal(show(shownPieces('Call [[Sam]] #phone', true)), 'Call <note:Sam>Sam</>');
	assert.equal(show(shownPieces('#a #b', true)), '#a #b');
	assert.equal(show(shownPieces('Plain')), 'Plain');
	assert.deepEqual(shownPieces('` `'), [{ kind: 'text', text: '` `' }]);
	assert.deepEqual(shownPieces(''), []);
});

test('shown words: the text without its Markdown', () => {
	assert.equal(shownWords('Talk to [[Jim Smith|Jim]] about **the** [doc](https://e.com)'), 'Talk to Jim about the doc');
	assert.equal(shownWords('Plain'), 'Plain');
	assert.equal(shownWords(''), '');
	assert.equal(shownWords('` `'), '` `', 'never empty');
	assert.equal(shownWords('Call [[Sam]] #phone'), 'Call Sam #phone');
	assert.equal(shownWords('Call [[Sam]] #phone', true), 'Call Sam');
	assert.equal(shownWords('Plan #home **trip**', true), 'Plan home trip');
	assert.equal(shownWords('See [[My #Note]] #x', true), 'See My > Note', 'the # in a link is a heading, not a tag');
});

test('shown words: on every fixture line, never empty and nothing added but the > of a heading link', () => {
	for (const c of fixtureLines) {
		const task = parseTaskLine(c.line);
		if (!task?.text) continue;
		const words = shownWords(task.text);
		assert.ok(words.trim(), c.name);
		assert.ok(words.replace(/ > /g, '#').length <= task.text.length, c.name);
	}
});

test('inline text: long runs of openers stay fast', () => {
	parseInline('**warm** [[up]] `x` https://e.com $a$ [a](b)');
	for (const unit of ['[', '[[', '![', '[[a|', '[a](', '*', '*a ', '**a', '_a ', '*a_ ', 'a** ', '`', '%%', '$a ', '<a:', '~~a', '==', '(', 'https://', 'https://e.com/(', '\\', '[a](b (', '***a* ']) {
		const text = unit.repeat(Math.ceil(5000 / unit.length));
		const t0 = performance.now();
		wordsOf(parseInline(text));
		const ms = performance.now() - t0;
		assert.ok(ms < 500, `${JSON.stringify(unit)} took ${Math.round(ms)} ms`);
	}
});
