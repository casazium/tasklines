// DOM rendering for task rows. Uses only types from Obsidian; all Bases API calls
// are made in bases-adapter.ts and passed in as callbacks.

import type { BasesPropertyId, TFile, Value } from 'obsidian';
import { isCollapsed, type Collapsed, type GroupPath } from './collapse.ts';
import type { ColumnContext, TaskColumn } from './columns.ts';
import { tagsEdit, type TaskEdit } from './edit.ts';
import { fieldValue } from './fields.ts';
import { shownStatusName, statusDefs, statusKind, statusName } from './parser.ts';
import { t } from './i18n.ts';
import { formatSummary, PRIORITY_LABELS, PRIORITY_ORDER, summarize, type QueryRow, type RowGroup } from './query.ts';
import { addTotals, type TotalSource } from './totals.ts';
import { isOverdue, tintAlreadySaid, type Tint } from './tint.ts';
import { drawOpenButton, drawTaskText, taskWords, type LinkHooks } from './task-text.ts';
import type { VirtualList } from './virtual-list.ts';
import { drawGroupSelect, drawSelectBox, type SelectionHooks } from './selection-bar.ts';

export interface RowSource {
	file: TFile;
	values: Map<string, Value | null>;
}

export interface ViewRow extends QueryRow {
	entry: RowSource;
}

export interface RenderInput {
	groups: RowGroup<ViewRow>[];
	/** Which groups show only their heading. */
	collapsed: Collapsed;
	/** Collapse or expand one group. */
	toggleGroup: (path: GroupPath) => void;
	/** Collapse or expand every group. */
	collapseAll: (collapse: boolean) => void;
	/** Total tasks before task-level filters, for the "N filtered out" count. */
	total: number;
	columns: BasesPropertyId[];
	/** Inline fields and note properties to add up in the group headings and above the table. */
	totals: Array<TotalSource<ViewRow>>;
	columnNames: string[];
	taskColumns: TaskColumn[];
	context: ColumnContext;
	openTask: (path: string, line: number, newTab: boolean) => void;
	/** Toggle a task in its note; resolves true if the note changed. */
	toggleTask: (task: QueryRow['task']) => Promise<boolean>;
	/** Change one field of a task in its note. */
	editTask: (task: QueryRow['task'], edit: TaskEdit) => Promise<boolean>;
	/** Open the text editor for a task. */
	editText: (task: QueryRow['task']) => void;
	renderValue: (el: HTMLElement, entry: RowSource, prop: BasesPropertyId) => void;
	/** Whether the Tasks plugin can complete recurring tasks right now. */
	tasksPluginAvailable: boolean;
	/** Phone or tablet: open pickers on the first tap and save a date as soon as it is picked. */
	touch: boolean;
	/** Select mode for bulk actions. */
	selection?: SelectionHooks;
	/** The view's Color option: a tint for each task, or null. */
	tint?: (row: ViewRow) => Tint | null;
	/** The view's Hide tags option: show each task's text without its tags. */
	hideTags?: boolean;
	/** Following links in task text. */
	links: LinkHooks;
	/** Words for a task waiting on others ("waiting on …"), or null. */
	waiting?: (task: QueryRow['task']) => string | null;
}

/**
 * Tint a row, card or chip: a bar on its leading edge and a faint wash, in a theme colour.
 * The words go to screen readers unless the element already says them (`said`).
 */
export function drawTint(el: HTMLElement, srParent: HTMLElement, tint: Tint | null | undefined, said = false): void {
	if (!tint) return;
	el.addClasses(['tasklines-tinted', `tasklines-tint-${tint.tone}`]);
	if (!said) srParent.createSpan({ cls: 'tasklines-sr-only', text: ` (${tint.label})` });
}

/** What a key press needs, to decide whether it opens Edit text. */
export interface EditKeyPress {
	key: string;
	altKey: boolean;
	ctrlKey: boolean;
	metaKey: boolean;
	shiftKey: boolean;
	/** The focused element's tag and type, e.g. 'INPUT' and 'checkbox'. */
	tag: string;
	type?: string;
}

/**
 * F2 on a focused task opens Edit text, as F2 renames in a file list. Not with a modifier (those
 * belong to the user's hotkeys), and not while typing in a field or choosing in a dropdown, where
 * the key belongs to that control. A checkbox or button in the task still counts as the task.
 */
export function isEditTextKey(ev: EditKeyPress): boolean {
	if (ev.key !== 'F2' || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return false;
	if (ev.tag === 'TEXTAREA' || ev.tag === 'SELECT') return false;
	return !(ev.tag === 'INPUT' && ev.type !== 'checkbox');
}

/** The "Waiting" marker for a task blocked by another (`label`: "waiting on Draft the spec"). */
export function drawWaiting(parent: HTMLElement, label: string | null | undefined): void {
	if (!label) return;
	const words = label.charAt(0).toUpperCase() + label.slice(1);
	parent.createSpan({ cls: 'tasklines-waiting', text: t('task.waiting'), attr: { title: words, 'aria-label': words } });
}

/** A group heading; a subgroup is a second-level heading inside `parent`. */
type Item = { kind: 'group'; path: GroupPath; collapsed: boolean; label: string; summary: string; rows: ViewRow[]; parent?: string } | { kind: 'row'; row: ViewRow };

export function renderRows(statsEl: HTMLElement, list: VirtualList, input: RenderInput): void {
	const today = input.context.today;
	const shownRows = input.groups.flatMap((g) => g.rows);
	const distinct = [...new Set(shownRows)]; // a task can appear in several tag groups
	const hidden = input.total - distinct.length;
	const totals = addTotals(distinct, input.totals);
	const headingSummary = (rows: ViewRow[]) => [formatSummary(summarize(rows, today)), ...totals.of(rows)].join(' · ');
	statsEl.empty();
	statsEl.createSpan({ cls: 'tasklines-summary', text: [formatSummary(summarize(distinct, today)), ...totals.overall].join(' · ') });
	if (hidden > 0) statsEl.createSpan({ text: ` · ${t('stats.filteredOut', { n: hidden })}` });

	const items: Item[] = [];
	for (const g of input.groups) {
		if (g.label !== null) {
			const path = [g.id];
			const collapsed = isCollapsed(input.collapsed, path);
			// A collapsed group keeps its heading, with the counts and totals of the tasks it hides.
			items.push({ kind: 'group', path, collapsed, label: g.label, summary: headingSummary(g.rows), rows: g.rows });
			if (collapsed) continue;
		}
		if (!g.subgroups) {
			for (const row of g.rows) items.push({ kind: 'row', row });
			continue;
		}
		for (const sub of g.subgroups) {
			const path = [g.id, sub.id];
			const collapsed = isCollapsed(input.collapsed, path);
			items.push({ kind: 'group', path, collapsed, label: sub.label ?? '', summary: headingSummary(sub.rows), rows: sub.rows, parent: g.label ?? '' });
			if (collapsed) continue;
			for (const row of sub.rows) items.push({ kind: 'row', row });
		}
	}

	// Columns: task text, chosen task columns, then the base's note-property columns.
	const colCount = 1 + input.taskColumns.length + input.columns.length;
	// rem, not em: the header and the rows use different font sizes but must line up.
	// The minimum width makes rows (and their tap targets) span every column when the
	// pane is narrower than the grid and scrolls sideways, as on a phone.
	list.scroller.setCssProps({
		'--tasklines-cols': `minmax(16rem, 3fr) repeat(${colCount - 1}, minmax(7rem, 1fr))`,
		'--tasklines-grid-min': `${16 + 7 * (colCount - 1)}rem`,
	});
	const active = list.header.ownerDocument.activeElement;
	const onCollapseAll = !!active?.instanceOf(HTMLElement) && list.header.contains(active);
	list.header.empty();
	if (items.length === 0) {
		list.header.createDiv({
			cls: 'tasklines-empty',
			text: input.total === 0 ? t('empty.noTasks') : t('empty.noMatch'),
		});
		list.setItems(0, () => {});
		return;
	}
	const head = list.header.createDiv({ cls: 'tasklines-grid tasklines-head', attr: { role: 'row', 'aria-rowindex': '1' } });
	const taskHead = head.createDiv({ attr: { role: 'columnheader' } });
	if (input.groups.some((g) => g.label !== null)) {
		// One button for every group: collapses them while any is open, then expands them.
		const anyOpen = input.groups.some((g) => !isCollapsed(input.collapsed, [g.id]));
		const all = taskHead.createEl('button', { cls: 'tasklines-group-toggle tasklines-collapse-all', attr: { 'aria-label': anyOpen ? t('group.collapseAll') : t('group.expandAll') } });
		drawChevron(all, !anyOpen);
		all.addEventListener('click', () => input.collapseAll(anyOpen));
		if (onCollapseAll) all.focus({ preventScroll: true });
	}
	taskHead.createSpan({ text: t('column.task') });
	for (const c of input.taskColumns) head.createDiv({ text: c.label, attr: { role: 'columnheader' } });
	for (const name of input.columnNames) head.createDiv({ text: name, attr: { role: 'columnheader' } });

	list.setItems(items.length, (i, el) => {
		const item = items[i];
		if (!item) return;
		if (item.kind === 'group') {
			const sub = item.parent !== undefined;
			el.addClass('tasklines-group');
			el.toggleClass('tasklines-subgroup', sub);
			el.setAttr('role', 'row');
			const label = item.label || t('common.none');
			// Lets the list put keyboard focus back on this heading after a redraw.
			el.dataset.key = groupKey(item);
			const heading = el.createSpan({ cls: 'tasklines-group-label', attr: { role: 'rowheader' } });
			const head = heading.createEl('button', { cls: 'tasklines-group-toggle', attr: { 'aria-expanded': String(!item.collapsed), 'data-focus-key': 'toggle-group' } });
			drawChevron(head, item.collapsed);
			head.createSpan({ cls: 'tasklines-group-name', text: label });
			head.addEventListener('click', () => input.toggleGroup(item.path));
			// Screen readers hear which group a subgroup belongs to; sighted users see the indent.
			if (sub) head.createSpan({ cls: 'tasklines-sr-only', text: t('group.inParentSr', { parent: item.parent || t('common.none') }) });
			el.createSpan({ cls: 'tasklines-group-summary', text: item.summary, attr: { role: 'cell' } });
			if (input.selection?.active) {
				if (sub) drawGroupSelect(el, item.rows.map((r) => r.task), input.selection, t('group.inParent', { group: label, parent: item.parent || t('common.none') }), `${item.parent}\n${item.label}`);
				else drawGroupSelect(el, item.rows.map((r) => r.task), input.selection, item.label);
			}
			return;
		}
		renderRow(el, item.row, input);
	}, (i) => {
		const item = items[i];
		if (!item) return String(i);
		// Matches the row's data-key; a heading's key can't collide with it (no line number).
		return item.kind === 'row' ? `${item.row.task.path}\n${item.row.task.line}` : groupKey(item);
	});
}

const groupKey = (item: { parent?: string; label: string }) => `group\n${item.parent ?? ''}\n${item.label}`;

/** The arrow on a heading; styles turn it sideways when collapsed. */
function drawChevron(button: HTMLElement, collapsed: boolean): void {
	button.toggleClass('is-collapsed', collapsed);
	button.createSpan({ cls: 'tasklines-chevron', text: '▾', attr: { 'aria-hidden': 'true' } });
}

function renderRow(el: HTMLElement, row: ViewRow, input: RenderInput): void {
	const { task } = row;
	const kind = statusKind(task.status);
	// Lets the list put keyboard focus back on this task after a redraw.
	el.dataset.key = `${task.path}\n${task.line}`;
	el.addClasses(['tasklines-grid', 'tasklines-row', `tasklines-status-${kind}`]);
	el.setAttr('role', 'row');
	const textCell = el.createDiv({ cls: 'tasklines-text', attr: { role: 'cell' } });
	textCell.setCssProps({ '--tasklines-depth': String(task.depth) });
	const selecting = input.selection?.active === true;
	if (selecting && input.selection) {
		drawSelectBox(textCell, el, task, input.selection, input.hideTags);
		if (task.recurrence) textCell.createSpan({ cls: 'tasklines-recurs', text: '🔁', attr: { role: 'img', title: t('task.repeats', { rule: task.recurrence }), 'aria-label': t('task.repeats', { rule: task.recurrence }) } });
		drawWaiting(textCell, input.waiting?.(task));
	} else {
		const box = textCell.createEl('input', {
			type: 'checkbox',
			cls: 'task-list-item-checkbox tasklines-checkbox',
			attr: { 'aria-label': kind === 'done' || kind === 'cancelled' ? t('task.reopen', { task: taskWords(task) }) : t('task.complete', { task: taskWords(task) }), 'data-task': task.status, 'data-focus-key': 'check' },
		});
		const open = kind !== 'done' && kind !== 'cancelled';
		if (task.recurrence && open && !input.tasksPluginAvailable) {
			box.addClass('tasklines-needs-tasks');
			box.setAttr('title', t('task.needsTasksPlugin'));
		}
		box.checked = kind !== 'todo';
		box.indeterminate = kind === 'in-progress';
		box.addEventListener('click', (ev) => {
			ev.preventDefault(); // the checkbox shows the note's state, which changes only after the write
			// Marked busy rather than disabled: disabling the focused checkbox drops keyboard focus.
			if (box.getAttr('aria-disabled') === 'true') return;
			box.setAttr('aria-disabled', 'true');
			void input.toggleTask(task).finally(() => box.removeAttribute('aria-disabled'));
		});
		drawTaskText(textCell, task, input);
		if (task.recurrence) {
			textCell.createSpan({ cls: 'tasklines-recurs', text: '🔁', attr: { role: 'img', title: t('task.repeats', { rule: task.recurrence }), 'aria-label': t('task.repeats', { rule: task.recurrence }) } });
		}
		drawWaiting(textCell, input.waiting?.(task));
		drawOpenButton(textCell, task, input);
		const editBtn = textCell.createEl('button', {
			cls: 'clickable-icon tasklines-edit-text',
			text: '✎',
			attr: { 'aria-label': t('task.editTextLabel', { task: taskWords(task) }), title: t('task.editText'), 'aria-keyshortcuts': 'F2', 'data-focus-key': 'edit-text' },
		});
		editBtn.addEventListener('click', (ev) => {
			ev.preventDefault();
			ev.stopPropagation();
			input.editText(task);
		});
	}
	for (const c of input.taskColumns) {
		// A field key may hold spaces, so field columns share one class.
		const cell = el.createDiv({ cls: c.key.startsWith('field:') ? 'tasklines-col-field' : `tasklines-col-${c.key}`, text: c.value(task, input.context), attr: { role: 'cell' } });
		const overdue = c.key === 'due' && isOverdue(task, input.context.today);
		cell.toggleClass('is-overdue', overdue);
		// An editable cell is read by its label, which says it; in select mode the cell's own text is read.
		if (c.editor && !selecting) makeEditable(cell, c, task, input, overdue);
		else if (overdue) cell.createSpan({ cls: 'tasklines-sr-only', text: ` (${t('tint.overdue')})` });
	}
	for (const prop of input.columns) input.renderValue(el.createDiv({ cls: 'tasklines-prop', attr: { role: 'cell' } }), row.entry, prop);
	const tint = input.tint?.(row);
	drawTint(el, textCell, tint, !!tint && tintAlreadySaid(tint, { view: 'list', priorityColumn: input.taskColumns.some((c) => c.key === 'priority'), dueColumn: input.taskColumns.some((c) => c.key === 'due') }));
}

/** Click (or Enter) on the cell swaps in an input. Dropdowns save on change; dates save on Enter or blur. Escape cancels. */
function makeEditable(cell: HTMLElement, column: TaskColumn, task: QueryRow['task'], input: RenderInput, overdue = false): void {
	cell.addClass('tasklines-editable');
	cell.setAttr('tabindex', '0');
	cell.dataset.focusKey = `col-${column.key}`;
	const value = column.value(task, input.context) || t('cell.empty');
	cell.setAttr('aria-label', t('cell.edit', { column: column.label, value: overdue ? `${value} (${t('tint.overdue')})` : value }));
	const open = () => {
		if (cell.querySelector('input, select')) return;
		const shown = cell.getText();
		cell.empty();
		cell.addClass('is-editing');
		let control: HTMLInputElement | HTMLSelectElement;
		let toEdit: () => TaskEdit | null;
		if (column.editor === 'date') {
			const field = column.key as 'due' | 'scheduled' | 'start';
			const inputEl = cell.createEl('input', { type: 'date', cls: 'tasklines-cell-input', attr: { 'aria-label': t('cell.for', { column: column.label, task: taskWords(task) }) } });
			inputEl.value = task[field] ?? '';
			control = inputEl;
			toEdit = () => (inputEl.value === (task[field] ?? '') ? null : { kind: 'date', field, value: inputEl.value || null });
		} else if (column.editor === 'field') {
			const key = column.key.slice('field:'.length);
			const current = fieldValue(task.fields, key) ?? '';
			const inputEl = cell.createEl('input', { type: 'text', cls: 'tasklines-cell-input', attr: { 'aria-label': t('cell.for', { column: column.label, task: taskWords(task) }), spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' } });
			inputEl.value = current;
			control = inputEl;
			// Clearing keeps the field, empty; a task without it gets nothing for an empty value.
			toEdit = () => (inputEl.value.trim() === current ? null : { kind: 'field', key, value: inputEl.value.trim() });
		} else if (column.editor === 'tags' || column.editor === 'recurrence') {
			const inputEl = cell.createEl('input', { type: 'text', cls: 'tasklines-cell-input', attr: { 'aria-label': t('cell.for', { column: column.label, task: taskWords(task) }), spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' } });
			inputEl.value = column.editor === 'tags' ? task.tags.join(' ') : (task.recurrence ?? '');
			if (column.editor === 'tags') inputEl.placeholder = '#tag';
			control = inputEl;
			toEdit = column.editor === 'tags' ? () => tagsEdit(task.tags, inputEl.value) : () => {
				const rule = inputEl.value.trim();
				return rule === (task.recurrence ?? '') ? null : { kind: 'recurrence', value: rule || null };
			};
		} else if (column.editor === 'priority') {
			const sel = cell.createEl('select', { cls: 'dropdown tasklines-cell-input', attr: { 'aria-label': t('cell.for', { column: column.label, task: taskWords(task) }) } });
			for (const p of PRIORITY_ORDER) sel.createEl('option', { value: p, text: PRIORITY_LABELS[p] });
			sel.value = task.priority;
			control = sel;
			toEdit = () => (sel.value === task.priority ? null : { kind: 'priority', value: sel.value as typeof task.priority });
		} else {
			const sel = cell.createEl('select', { cls: 'dropdown tasklines-cell-input', attr: { 'aria-label': t('cell.for', { column: column.label, task: taskWords(task) }) } });
			const defs = statusDefs();
			if (!defs.some((d) => d.char === task.status)) sel.createEl('option', { value: task.status, text: statusName(task.status) });
			for (const d of defs) sel.createEl('option', { value: d.char, text: `[${d.char}] ${shownStatusName(d.name)}` });
			sel.value = task.status;
			control = sel;
			toEdit = () => (sel.value === task.status ? null : { kind: 'status', value: sel.value });
		}
		let done = false;
		const close = (commit: boolean) => {
			if (done) return;
			done = true;
			const edit = commit ? toEdit() : null;
			const hadFocus = cell.contains(cell.ownerDocument.activeElement);
			cell.empty();
			cell.removeClass('is-editing');
			cell.setText(shown);
			// Keyboard users stay on the cell (the control they were in is gone).
			if (hadFocus) cell.focus({ preventScroll: true });
			if (edit) {
				cell.addClass('is-saving');
				void (async () => {
					try {
						await input.editTask(task, edit);
					} finally {
						cell.removeClass('is-saving');
					}
				})();
			}
		};
		if (column.editor === 'tags' || column.editor === 'recurrence' || column.editor === 'field') {
			// Typed text: save on Enter or when focus leaves the field.
			control.addEventListener('blur', () => close(true));
		} else if (column.editor === 'date') {
			// A date input reports a change after every typed segment ("1" of "12" already
			// makes a valid date), so save only on Enter or when focus leaves the field.
			// Phones set the whole date at once from their picker, so save on change there.
			control.addEventListener('blur', () => close(true));
			if (input.touch) control.addEventListener('change', () => close(true));
		} else {
			// Dropdowns report a change once, when an option is picked.
			control.addEventListener('change', () => close(true));
			control.addEventListener('blur', () => close(false));
		}
		control.addEventListener('keydown', (ev) => {
			const key = (ev as KeyboardEvent).key;
			if (key !== 'Escape' && key !== 'Enter') return;
			// Handled here: without this the key reaches the cell, which would reopen the editor
			// (Enter) or let Obsidian close the pane's focus (Escape).
			ev.preventDefault();
			ev.stopPropagation();
			close(key === 'Enter');
		});
		control.focus();
		// Android only shows the control on focus; open its picker straight away.
		// (iOS opens it on focus, and older engines lack showPicker.)
		if (input.touch) {
			try {
				control.showPicker();
			} catch {
				// Not supported for this control, or already open.
			}
		}
	};
	cell.addEventListener('click', open);
	cell.addEventListener('keydown', (ev) => {
		if (ev.key === 'Enter' || ev.key === ' ') {
			ev.preventDefault();
			open();
		}
	});
}

/** YYYY-MM-DD in local time; toISOString would use UTC and shift "today" near midnight. */
export function localDate(d: Date): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
