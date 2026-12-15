# Inline field columns: design

Draft, 2026-12-15. Not built yet. Asked for in [discussion #61](https://github.com/casazium/tasklines/discussions/61) by kontrastjinn, backed by noellecdv0. Their answers (15 Dec) are the brief below; three follow-up questions were posted the same day and are listed under [Waiting on](#waiting-on).

## The brief

- Columns for any Dataview inline field on a task (`[estimate:: 2h]`, `(context:: 🏠)`), **turned on per view**, like the date columns.
- **Edit** a field's value in its column.
- **Filter and group matter more than sort.** Their fields: estimate, length and cost (sort, group, filter); emotions such as joy or fear, scored 0–3, and links (group, filter); context, a string of emoji (filter, maybe group).
- Their own conventions (a `𐘫` prefix for non-task lines, custom statuses, serial ids, `held::` / `archived::` dates) are explanation, not requests. They should work as ordinary columns and filters; Tasklines doesn't decode them.

Rules this has to keep (AGENTS.md): no new task syntax, the Bases API only in `bases-adapter.ts`, edits through `Vault.process` one line at a time and refused when the line no longer matches, each line keeps its format, every string in the string table, nothing that breaks on mobile.

## What exists

- `parseTaskLine` already reads every `[key:: value]` and `(key:: value)` into `task.fields`, keys lower-cased, and the value with any links in it. A key that appears twice keeps the **last** value.
- The keys Tasklines already understands are mapped to built-in columns: `due`, `scheduled`, `start`, `created`, `completion`, `cancelled`, `priority`, `repeat`, plus `id` and `dependsOn` for blocked tasks.
- Sorting and grouping keys are a fixed list in `query.ts`, plus `prop:<id>` for note properties, which is the pattern to copy. The text collator is already `numeric: true`, so `2` sorts before `10` and `$5` before `$10`. `2h` vs `30m` does not sort as durations.
- Tag grouping already puts one task under several groups.
- Filters are a fixed set (`TaskQuery`: statuses, due, priorities, tags, text, recently done). There's nothing for arbitrary fields.
- `edit.ts` already finds and rewrites Dataview fields for dates (`fieldRe`), with read-back checks.
- Task columns are toggles declared in `viewOptions()`, keyed `taskCol_<key>`.

## Design

### 1. Which fields can be columns

A field can be a column when some task in the view has it and Tasklines doesn't already show it in a built-in column. So no `due`, `scheduled`, `start`, `created`, `completion`, `cancelled`, `priority` or `repeat` (`FIELDS_WITH_OWN_COLUMNS` in `fields.ts`). `id`, `dependsOn` and `blockedBy` *are* field columns: the blocked-task feature only uses ids made of letters, digits, `-` and `_`, and never reads `blockedBy`, so for ids like `'YYWW𐖶00n'` (#61) a column is the only place they show. (PR 1 left them out; fixed after PR 3.)

Field names are shown as the parser stores them: lower case, so `[Estimate:: 2]` is the `estimate` column. Matching is case-insensitive. (Dataview also treats `Time Spent` and `time-spent` as one field; Tasklines keeps them apart for now.)

### 2. Turning them on: two options

The registration's `options` callback receives the view's `BasesViewConfig` (`options?: (config) => BasesAllOptions[]`). That opens two routes:

**A. A group of toggles for the fields found** (what they asked for). If Bases calls `options(config)` each time the config menu opens, `bases-adapter.ts` can look up the live view for that config and list one toggle per field its tasks have, keyed `taskField_<key>`.

**B. A list option, "Field columns"** (`type: 'multitext'`, saved as a list of names). It works whether or not Bases re-reads the options, but you type the names.

**Checked in Obsidian 1.10 (2026-12-15): A works.** Bases calls `options(config)` every time the Configure view page opens (not when a toggle changes), and the config it passes is the same object as the view's own `this.config`. So `bases-adapter.ts` keeps a `WeakMap` from config to view, and the menu lists one toggle per field the view's tasks have, under **Field columns**. Built in PR 1.

There's no way to list a config's keys, so a field that no task in the view has any more drops out of the menu and its column is hidden. Its toggle stays saved in the `.base` file and comes back with the field.

### 3. Showing values

- A column `field:<key>` shows the value as written. Links in it render as links, the way the task text does.
- **Duplicate keys** (`[link:: [[A]]] [link:: [[B]]]`): Dataview reads these as a list. Change the parser to keep every value. `task.fields` stays the last value, so nothing that reads it changes, and a new `task.fieldValues: Record<string, string[]>` holds them all. The cell shows them joined with `, `.
- Fields on the task line only. Fields on a subtask's line belong to the subtask.

### 4. Sort

Sort key `field:<key>`, on the same 3-key sort menu as now. Comparison per pair of values:

1. **Number** when both read as numbers: optional sign, an optional single currency symbol (`$ € £ ¥`), digits with optional `,` thousands separators and one `.` decimal point. `1,5` (decimal comma) stays text, because it's ambiguous.
2. **Duration** when both read as durations (`90m`, `1h30m`, `1.5h`, `2d`), compared in minutes. *Waiting on their sample lines;* left out if their estimates are plain numbers.
3. Otherwise the existing collator.

Empty values sort last in both directions, as everywhere else.

### 5. Group

Group key `field:<key>`, at either level.

- Labels: the value. A value that is only a list of links (`[[A]], [[B]]`, or duplicate keys) puts the task under **each** link, like tags. Other values are never split on commas, because `1,000` and free text would break.
- Order: numeric when every label is a number, otherwise alphabetical; "no value" last, labelled `No <field>` (new string).

### 6. Filter

Add to `TaskQuery`:

```ts
fields: Array<
	| { key: string; op: 'any'; values: string[] }   // value is one of these (any-of, like tags)
	| { key: string; op: 'has' | 'missing' }
	| { key: string; op: 'contains'; text: string }  // case-insensitive substring: context emoji
	| { key: string; op: 'range'; min?: number; max?: number } // number fields
>;
```

Filters on different fields combine with AND; the values inside one filter with OR, as tags do now. `normalizeQuery` validates it like the rest. Each filter counts once in `activeQueryCount`.

**Toolbar:** a **Field** button opens a menu of the fields found → pick one → its values found in the view as checkboxes (capped at, say, 30, most common first), plus *Has a value*, *No value*, *Contains…* and, when every value is a number, *Between…*. Active field filters show as removable chips after the tag chips. Board, calendar and timeline share the toolbar and the query, so they get field filters for free.

### 7. Edit

*As built in PR 3; this replaces the earlier draft.*

A new edit, `{ kind: 'field'; key: string; value: string }`, in `edit.ts` (pure), through the checked write like the others.

- **Change:** finds the one `[key:: …]` or `(key:: …)` on the line the way the parser does (key trimmed and compared without case, both bracket styles, outside inline code), and replaces only the value. The key's spelling, the bracket style and the spacing stay as written; an empty `[key::]` gets one space before a new value.
- **Clear** (empty input): keeps the field as a placeholder, `[key:: ]`. There's no Remove in this version.
- **Add** to a task without the field: appends `[key:: value]` (key in lower case) before a trailing `^block-id`, on plain and Dataview lines. **Refused on lines with Tasks emoji** (see the review section).
- **Refused** rather than guessed:
  - the key appears more than once on the line;
  - the current value holds inline code (never touched; the parser now puts code back into field values, so the cell shows it as written);
  - the new value has a line break, `::`, `%%`, a backtick, or brackets or parentheses outside a wikilink or Markdown link;
  - the result doesn't read back with this field equal to the new value, exactly one copy of the key, and every other field, date, priority, status, block id and the description unchanged.
- Keys with their own edits (dates, priority, repeat, ids) never reach this edit.
- The cell editor is a text box: Enter or leaving the box saves, Esc cancels.
- Undo history: "{field} change". Bulk "set field" in select mode isn't in this version.
- Known and left as the parser reads them: a field inside a `%%comment%%` or inside a link's alias or address is read, and so edited, like any other field.

### 8. `done::`

Their lines use `[done:: date]`; Tasklines reads only Dataview's `[completion:: date]`, so their dates don't reach the Done column, the calendar's Done mode or "recently done". *Waiting on their answer.* If they need it, read `done::` as a completion date (one line in `DATAVIEW_DATE_KEYS`), but **never write** `done::`: ticking keeps writing `completion::` on Dataview lines. A line with both keeps `completion::`. That's reading an alias, not new syntax.

## Changes after the independent review (2026-12-15)

An independent review of this design and one of PR 1's code found the following. The decisions below replace anything above that disagrees.

- **Sorting (fixed in PR 1):** values are ranked first, numbers before text, then compared within the rank. Comparing mixed pairs as text made the order depend on the input order (`1,200`, `300`, `1,250 approx`). Lookups use the task's own fields only, so a field named `constructor` can't read Object's.
- **Saved field keys stay in the menus (fixed in PR 1 for sort):** a sort, group or filter on a field no task has now keeps its label.
- **Finding a field to edit:** the edit finds fields exactly as the parser does: the same pattern, the key trimmed and lower-cased, and both bracket styles. Otherwise `[estimate :: 2]` would be missed and a second copy appended. The value is replaced using the parser's `FIELD_VALUE` pattern, never `[^\])]*`, which would cut a link value at its first `]`. (The existing due, priority and repeat edits keep `[^\])]*` on purpose: a link value there, such as a daily-note link as a due date, can't be replaced whole, so the read-back refuses the edit and the link is kept. Covered by `edit-dataview-time.test.ts`.) The read-back also requires exactly one copy of the key afterwards.
- **Adding a field:** allowed on plain and Dataview-style lines (appended before a block id). **Refused on lines with Tasks emoji:** the Tasks plugin reads its emoji only at the end of the line, so a field after them would hide the dates from Tasks, and inserting it in the middle is a guess. Only changing an existing field works there.
- **Empty values:** `[hype:: ]` counts as no value everywhere (columns, *No value*, `No <field>` group). Clearing a cell keeps the field as a placeholder (`[hype:: ]`). Removing a field isn't offered in the first version.
- **Refusals** also cover `[`, `(` or a backtick in the new value outside a wikilink.
- **Filter matching:**
  - *any* matches the whole value, or each link when the value is a list of links.
  - *contains* ignores case and the emoji variation selector (U+FE0F), so `🏠` matches `🏠️`.
  - Links compare by target, so `[[A|x]]` and `[[A]]` are the same, for filters and groups alike.
  - *range* is for numbers only; date ranges for fields like `held::` can come later.
- **Markdown links in values** (`[links:: [x](https://e.com)]`) aren't read as fields at all today; the field stays in the task text. To support them, PR 2 extends `FIELD_VALUE` to allow `[text](url)`, with fixtures and a fuzz run.
- **`done::` alias:** if it ships, `done` joins the keys that never get a field column.

## Build order (PRs, released together)

1. **Columns and sort** (branch `field-columns`): route A checked; field columns in the table; `field:<key>` sort keys with number sorting; `test-vault/Field columns.base` with `Field samples/`. Tests in `tests/field-columns.test.ts`.
2. **Group and filter** (branch `field-group-filter`, built as below except: repeated values are `fieldLists`, present only when a key repeats; empty groups reuse "(none)"; a filter not filled in yet is kept and lets every task through): parser `fieldValues` with fixtures (duplicate keys, link lists, emoji values, parentheses form); group keys, multi-link grouping, `TaskQuery.fields` with `normalizeQuery`, toolbar Field menu and chips, `activeQueryCount`. Check on Android (narrow toolbar).
3. **Edit** (branch `field-edit`; the `field` edit in `edit.ts`, refusals in `tests/field-edit.test.ts`, a field-edit fuzz stream in `tests/fuzz.test.ts`): the `field` edit with fixtures for every refusal; extend the fuzz test with random field edits (field edit leaves every other byte alone); cell editor; undo labels.
4. **Release pass:** `FUZZ_CASES=200000`, macOS + Android + iPhone, the pre-release self-review against search, sort and filters, docs (README section, release notes). zh strings marked for review.

## Waiting on

Asked in #61 on 2026-12-15:

1. Real sample lines: the format of estimate, length and cost values (decides duration sorting), and whether a links field holds several links.
2. `done::` vs `completion::`.
3. Whether typing field names (route B) is acceptable.

## Out of scope for now

- Unbracketed `key:: value` at the end of a task line.
- Field columns on board cards, calendar entries or timeline bars.
- Summaries (sum of estimates per group): worth asking for later, once columns exist.
- Typed fields (declaring a field as a number or a date in settings): values are read as text, with number and duration detection per comparison.
