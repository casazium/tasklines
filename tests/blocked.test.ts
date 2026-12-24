// Blocked tasks (src/blocked.ts): which tasks wait on others, from the Tasks plugin's `🆔` / `⛔`
// fields or Dataview's `[id:: …]` / `[dependsOn:: …]`, following the Tasks plugin's rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idIndex, taskDeps, taskId, unresolvedIds, waitingLabel, waitingOn, type DepTask } from '../src/blocked.ts';
import { configureStatuses, DEFAULT_STATUSES, parseTaskLine } from '../src/parser.ts';

let lineNo = 0;
/** A task as the index would have it, from a real line. */
function task(line: string, path = 'A.md'): DepTask {
	const t = parseTaskLine(line);
	assert.ok(t, line);
	return { ...t, path, line: lineNo++ };
}
const waiting = (t: DepTask, all: DepTask[]) => waitingOn(t, idIndex(all));
const names = (w: { on: DepTask[] } | null) => w?.on.map((x) => x.text) ?? null;

// ---- Reading ids and dependencies, both formats ----

test('ids and dependencies from Tasks emoji and Dataview fields', () => {
	assert.equal(taskId(task('- [ ] A 🆔 a1')), 'a1');
	assert.equal(taskId(task('- [ ] A [id:: a1]')), 'a1');
	assert.equal(taskId(task('- [ ] A (id:: a1)')), 'a1');
	assert.deepEqual(taskDeps(task('- [ ] B ⛔ a1,c3')), ['a1', 'c3']);
	assert.deepEqual(taskDeps(task('- [ ] B [dependsOn:: a1, c3]')), ['a1', 'c3']);
	assert.deepEqual(taskDeps(task('- [ ] B [dependson:: a1]')), ['a1'], 'Dataview keys are case-insensitive');
	assert.deepEqual(taskDeps(task('- [ ] B ⛔ a1,a1,b2')), ['a1', 'b2'], 'repeats once');
	assert.equal(taskId(task('- [ ] Plain')), undefined);
	assert.deepEqual(taskDeps(task('- [ ] Plain')), []);
});

test('ids inside code, or that are not Tasks ids, are ignored', () => {
	assert.equal(taskId(task('- [ ] A `🆔 a1`')), undefined, 'inside inline code: text, not a field');
	assert.deepEqual(taskDeps(task('- [ ] B `⛔ a1`')), []);
	assert.equal(taskId(task('- [ ] A [id:: has space]')), undefined, 'not a valid id');
	assert.deepEqual(taskDeps(task('- [ ] B [dependsOn:: ok-1, not ok, , ]')), ['ok-1']);
});

// ---- Positive: waiting ----

test('a task waits on an open task it depends on', () => {
	const a = task('- [ ] Draft the spec 🆔 spec');
	const b = task('- [ ] Review ⛔ spec');
	assert.deepEqual(names(waiting(b, [a, b])), ['Draft the spec']);
	assert.equal(waitingLabel(waiting(b, [a, b])!), 'waiting on Draft the spec');
});

test('in progress and custom open statuses still block', () => {
	for (const s of ['/', '?', '!', '>']) {
		const a = task(`- [${s}] Upstream 🆔 up`);
		const b = task('- [ ] Downstream ⛔ up');
		assert.ok(waiting(b, [a, b]), `status [${s}]`);
	}
});

test('the two formats work together, across notes', () => {
	const a = task('- [ ] Emoji upstream 🆔 e1', 'Projects/A.md');
	const b = task('- [ ] Dataview upstream [id:: d1]', 'Other/B.md');
	const c = task('- [ ] Waits on both [dependsOn:: e1, d1]', 'C.md');
	const d = task('- [ ] Also waits ⛔ d1', 'D.md');
	assert.deepEqual(names(waiting(c, [a, b, c, d])), ['Emoji upstream', 'Dataview upstream'], 'in the order named');
	assert.deepEqual(names(waiting(d, [a, b, c, d])), ['Dataview upstream']);
});

test('labels name at most two, then count', () => {
	const ups = ['One', 'Two', 'Three', 'Four'].map((n, i) => task(`- [ ] ${n} 🆔 u${i}`));
	const down = task('- [ ] Down ⛔ u0,u1,u2,u3');
	assert.equal(waitingLabel(waiting(down, [...ups, down])!), 'waiting on One, Two and 2 more');
	const two = task('- [ ] Down ⛔ u0,u1');
	assert.equal(waitingLabel(waiting(two, [...ups, two])!), 'waiting on One, Two');
	const empty = task('- [ ] 🆔 blank');
	const onEmpty = task('- [ ] X ⛔ blank');
	assert.equal(waitingLabel(waiting(onEmpty, [empty, onEmpty])!), 'waiting on (empty)');
});

// ---- Negative: not waiting ----

test('finished dependencies do not block', () => {
	for (const s of ['x', 'X', '-']) {
		const a = task(`- [${s}] Done upstream 🆔 up`);
		const b = task('- [ ] Downstream ⛔ up');
		assert.equal(waiting(b, [a, b]), null, `status [${s}]`);
	}
});

test('only the open ones are listed when some dependencies are finished', () => {
	const done = task('- [x] Done 🆔 d');
	const open = task('- [ ] Open 🆔 o');
	const b = task('- [ ] Down ⛔ d,o');
	assert.deepEqual(names(waiting(b, [done, open, b])), ['Open']);
});

test('a finished task is never shown as waiting', () => {
	const a = task('- [ ] Upstream 🆔 up');
	for (const s of ['x', '-']) assert.equal(waiting(task(`- [${s}] Down ⛔ up`), [a]), null);
});

test('unknown ids, self-dependency and no dependencies do not block', () => {
	assert.equal(waiting(task('- [ ] Down ⛔ nobody'), []), null, 'unknown id');
	const self = task('- [ ] Loner 🆔 me ⛔ me');
	assert.equal(waiting(self, [self]), null, 'depends on itself');
	assert.equal(waiting(task('- [ ] Free'), []), null);
});

test('a shared id: waiting while any task with it is open, each listed once', () => {
	const a1 = task('- [x] Twin done 🆔 twin');
	const a2 = task('- [ ] Twin open 🆔 twin');
	const b = task('- [ ] Down ⛔ twin,twin');
	assert.deepEqual(names(waiting(b, [a1, a2, b])), ['Twin open']);
});

test('a dependency loop: both wait on each other, nothing breaks', () => {
	const a = task('- [ ] A 🆔 a ⛔ b');
	const b = task('- [ ] B 🆔 b ⛔ a');
	assert.deepEqual(names(waiting(a, [a, b])), ['B']);
	assert.deepEqual(names(waiting(b, [a, b])), ['A']);
});

test('a status set up as a done kind counts as finished', () => {
	configureStatuses([...DEFAULT_STATUSES, { char: 'd', name: 'Delivered', kind: 'done' }]);
	try {
		const a = task('- [d] Delivered upstream 🆔 up');
		assert.equal(waiting(task('- [ ] Down ⛔ up'), [a]), null);
	} finally {
		configureStatuses(DEFAULT_STATUSES);
	}
});

// ---- Looking beyond the base ----

test('ids that need looking up beyond the base', () => {
	const inBase = [task('- [ ] A 🆔 a'), task('- [ ] B ⛔ a,far1'), task('- [ ] C [dependsOn:: far2, a]')];
	assert.deepEqual(unresolvedIds(inBase, idIndex(inBase)).sort(), ['far1', 'far2']);
	assert.deepEqual(unresolvedIds([], new Map()), []);
	assert.deepEqual(unresolvedIds([task('- [ ] No deps')], new Map()), []);
});

// ---- Property: random dependency graphs ----

test('random graphs: waiting exactly when an open, other task has a named id', () => {
	let seed = 3;
	const r = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
	const pick = <X>(xs: X[]): X => xs[Math.floor(r() * xs.length)] as X;
	const ids = ['a', 'b', 'c', 'd', 'e', 'ghost'];
	for (let n = 0; n < 1500; n++) {
		const all: DepTask[] = Array.from({ length: Math.floor(r() * 10) }, (_, i) => {
			const status = pick([' ', ' ', '/', 'x', '-', '?']);
			const id = r() < 0.6 ? pick(ids.slice(0, 5)) : undefined;
			const deps = Array.from({ length: Math.floor(r() * 3) }, () => pick(ids));
			const dv = r() < 0.4;
			const line = `- [${status}] T${i}${id ? (dv ? ` [id:: ${id}]` : ` 🆔 ${id}`) : ''}${deps.length ? (dv ? ` [dependsOn:: ${deps.join(', ')}]` : ` ⛔ ${deps.join(',')}`) : ''}`;
			return task(line, pick(['A.md', 'B.md']));
		});
		const index = idIndex(all);
		for (const t of all) {
			const w = waitingOn(t, index);
			const open = (x: DepTask) => !['x', 'X', '-'].includes(x.status);
			const expected = open(t) ? all.filter((x) => x !== t && open(x) && taskId(x) !== undefined && taskDeps(t).includes(taskId(x)!)) : [];
			assert.deepEqual(new Set(w?.on ?? []), new Set(expected), JSON.stringify({ t: t.text, status: t.status, all: all.map((x) => [x.text, x.status, taskId(x), taskDeps(x)]) }));
			if (w) assert.ok(!w.on.includes(t), 'never waits on itself');
		}
	}
});

test('waiting words: the words shown, not the Markdown', () => {
	const on = [task('- [ ] **Ask** [[Jim Smith|Jim]] 🆔 a1')];
	const words = waitingLabel({ on });
	assert.match(words, /Ask Jim/);
	assert.doesNotMatch(words, /\*|\[/);
});
