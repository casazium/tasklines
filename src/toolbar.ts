// In-view toolbar for task-level filter, sort and group. The query it edits is saved
// in the .base view config by the adapter, so each view keeps its own preset.

import { labels, t } from './i18n.ts';
import { FIELD_FILTER_OPS, type FieldChoice, type FieldFilter } from './fields.ts';
import { activeQueryCount, DEFAULT_QUERY, normalizeTagFilter, PRIORITY_LABELS, PRIORITY_ORDER, STATUS_KINDS, STATUS_LABELS, TASK_GROUP_KEYS, TASK_SORT_KEYS, type DuePreset, type TaskQuery } from './query.ts';

export interface PropChoice {
	id: string;
	label: string;
}

const DUE_LABELS = labels<DuePreset>({
	any: 'toolbar.due.any',
	overdue: 'toolbar.due.overdue',
	today: 'toolbar.due.today',
	next7: 'toolbar.due.next7',
	next30: 'toolbar.due.next30',
	has: 'toolbar.due.has',
	none: 'toolbar.due.none',
	range: 'toolbar.due.range',
});
const SORT_LABELS: Record<string, string> = labels({
	due: 'toolbar.sort.due',
	scheduled: 'toolbar.sort.scheduled',
	start: 'toolbar.sort.start',
	created: 'toolbar.sort.created',
	done: 'toolbar.sort.done',
	priority: 'toolbar.sort.priority',
	status: 'toolbar.sort.status',
	text: 'toolbar.sort.text',
	note: 'toolbar.sort.note',
	position: 'toolbar.sort.position',
});
const GROUP_LABELS: Record<string, string> = labels({
	bases: 'toolbar.group.bases',
	none: 'toolbar.group.none',
	note: 'toolbar.group.note',
	section: 'toolbar.group.section',
	status: 'toolbar.group.status',
	due: 'toolbar.group.due',
	priority: 'toolbar.group.priority',
	tag: 'toolbar.group.tag',
});

const FIELD_OP_LABELS = labels<FieldFilter['op']>({
	any: 'toolbar.fieldOp.any',
	has: 'toolbar.fieldOp.has',
	missing: 'toolbar.fieldOp.missing',
	contains: 'toolbar.fieldOp.contains',
	range: 'toolbar.fieldOp.range',
});

/** A new filter on a field, not filled in yet. */
function emptyFilter(key: string, op: FieldFilter['op']): FieldFilter {
	switch (op) {
		case 'any':
			return { key, op, values: [] };
		case 'contains':
			return { key, op, text: '' };
		case 'range':
			return { key, op, min: null, max: null };
		default:
			return { key, op };
	}
}

export class TaskToolbar {
	private el: HTMLElement;
	private onChange: (q: TaskQuery) => void;
	private onAdd: () => void;
	private query: TaskQuery;
	private props: PropChoice[] = [];
	/** Inline fields on the view's tasks and their common values, for sorting, grouping and filtering. */
	private fields: FieldChoice[] = [];
	private textTimer: number | undefined;
	private fieldTextTimer: number | undefined;
	/** A field filter's "contains" text typed but not saved yet, by the filter's place in the list. */
	private pendingFieldText: { index: number; save: () => void } | null = null;
	/** Phones and tablets: a header row with the fold button, Select and New task stays above the controls. */
	private compact: boolean;
	/** The controls are shown, not folded behind one button. */
	private expanded: boolean;
	/** Saves a fold or unfold, where the view remembers it. */
	private onFold: ((folded: boolean) => void) | undefined;
	/** The button that folds and unfolds the controls. Folded, it counts the settings in use. */
	private toggle: HTMLElement | null = null;
	/** The board's columns take the place of grouping, so it has no group control. */
	private showGroup: boolean;
	/** Starts select mode for bulk actions, if the view has it. */
	private onSelect: (() => void) | undefined;
	/** Select mode is on: the Select button shows as pressed, and pressing it again leaves. */
	private selecting = false;

	constructor(
		parent: HTMLElement,
		query: TaskQuery,
		onChange: (q: TaskQuery) => void,
		onAdd: () => void,
		options: { compact?: boolean; showGroup?: boolean; onSelect?: () => void; onFold?: (folded: boolean) => void } = {},
	) {
		this.el = parent.createDiv({ cls: 'tasklines-toolbar' });
		this.query = query;
		this.onChange = onChange;
		this.onAdd = onAdd;
		this.compact = options.compact ?? false;
		this.expanded = !this.compact;
		this.onFold = options.onFold;
		this.showGroup = options.showGroup ?? true;
		this.onSelect = options.onSelect;
		this.build();
	}

	/** Sync from the saved config. Skipped while the user is typing in the toolbar. */
	update(query: TaskQuery, props: PropChoice[], fields: FieldChoice[]): void {
		const propsChanged =
			props.map((p) => p.id + p.label).join() !== this.props.map((p) => p.id + p.label).join() ||
			fields.map((f) => `${f.key}:${f.label}`).join('\n') !== this.fields.map((f) => `${f.key}:${f.label}`).join('\n');
		// New values for a field only matter to its value list: like a query change, they wait while you type.
		const queryChanged = JSON.stringify(query) !== JSON.stringify(this.query) || JSON.stringify(fields) !== JSON.stringify(this.fields);
		if (!propsChanged && !queryChanged) return;
		// The toolbar's own document: in a separate window, `document` is the main window's.
		if (this.inUse() && !propsChanged) return;
		this.props = props;
		this.fields = fields;
		this.query = query;
		this.build();
	}

	/** Fold or unfold to match the saved view. Skipped while the user is typing in the toolbar. */
	setFolded(folded: boolean): void {
		if (folded !== this.expanded || this.inUse()) return;
		this.expanded = !folded;
		this.build();
	}

	/** Focus is on a control a redraw would disturb. The fold button isn't one: it gets its focus back. */
	private inUse(): boolean {
		const active = this.el.doc.activeElement;
		return active !== this.toggle && this.el.contains(active);
	}

	/** Save "contains" text still waiting on its timer, before anything else changes the list. */
	private flushFieldText(): void {
		window.clearTimeout(this.fieldTextTimer);
		const pending = this.pendingFieldText;
		this.pendingFieldText = null;
		pending?.save();
	}

	private set(patch: Partial<TaskQuery>, rebuild = true): void {
		// A new field list replaces any text still waiting (filter actions save it first: see fieldFilters).
		if (patch.fields) {
			window.clearTimeout(this.fieldTextTimer);
			this.pendingFieldText = null;
		}
		this.query = { ...this.query, ...patch };
		if (rebuild) this.build();
		else this.showActiveCount();
		this.onChange(this.query);
	}

	private setLater(patch: Partial<TaskQuery>): void {
		window.clearTimeout(this.textTimer);
		this.textTimer = window.setTimeout(() => this.set(patch, false), 300);
	}

	/** Label the fold button with the settings in use, also while typing, when the toolbar isn't redrawn. */
	private showActiveCount(): void {
		if (!this.toggle) return;
		const q = this.query;
		const active = activeQueryCount(this.showGroup ? q : { ...q, group: DEFAULT_QUERY.group, subgroup: DEFAULT_QUERY.subgroup });
		this.toggle.toggleClass('is-active', active > 0);
		const name = `${this.showGroup ? t('toolbar.filterSortGroup') : t('toolbar.filterSort')}${active ? ` (${active})` : ''}`;
		// Beside the open controls the arrow is enough: they show what it folds, and the row has little room.
		this.toggle.empty();
		this.toggle.toggleClass('is-collapsed', !this.expanded);
		this.toggle.createSpan({ cls: 'tasklines-chevron', text: '▾', attr: { 'aria-hidden': 'true' } });
		if (this.expanded && !this.compact) this.toggle.setAttr('aria-label', name);
		else this.toggle.createSpan({ text: name });
	}

	private build(): void {
		const refocus = this.toggle !== null && this.el.doc.activeElement === this.toggle;
		this.draw();
		if (refocus) this.toggle?.focus();
	}

	private foldButton(parent: HTMLElement): void {
		this.toggle = parent.createEl('button', { cls: 'tasklines-btn tasklines-filter-toggle', attr: { 'aria-expanded': String(this.expanded) } });
		this.showActiveCount();
		this.toggle.addEventListener('click', () => {
			this.expanded = !this.expanded;
			this.build();
			this.onFold?.(!this.expanded);
		});
	}

	private newTaskButton(parent: HTMLElement): void {
		const add = parent.createEl('button', { cls: 'tasklines-btn mod-cta tasklines-add', text: t('toolbar.newTask'), attr: { 'aria-label': t('toolbar.newTaskLabel') } });
		add.addEventListener('click', () => this.onAdd());
	}

	private draw(): void {
		const q = this.query;
		this.el.empty();
		this.toggle = null;
		this.el.toggleClass('is-collapsed', !this.expanded);

		if (this.compact) {
			// Compact header: one button for all controls, plus New task.
			const header = this.el.createDiv({ cls: 'tasklines-toolbar-row tasklines-toolbar-header' });
			this.foldButton(header);
			this.selectButton(header);
			this.newTaskButton(header);
			if (!this.expanded) return;
		}

		// Row 1: status and priority chips, after the fold button. Folded, the button, New task and Select are all there is.
		const chips = this.el.createDiv({ cls: 'tasklines-toolbar-row' });
		if (!this.compact) {
			this.foldButton(chips);
			if (!this.expanded) {
				this.newTaskButton(chips);
				this.selectButton(chips);
				return;
			}
		}
		this.chipSet(chips, t('toolbar.status'), STATUS_KINDS, q.statuses, (s) => STATUS_LABELS[s] ?? s, (v) => this.set({ statuses: v }));
		this.chipSet(chips, t('toolbar.priority'), PRIORITY_ORDER, q.priorities, (p) => PRIORITY_LABELS[p], (v) => this.set({ priorities: v }));

		// Row 2: due, tags, text.
		const filters = this.el.createDiv({ cls: 'tasklines-toolbar-row' });
		const due = this.select(filters, t('toolbar.due'), Object.entries(DUE_LABELS), q.due);
		due.addEventListener('change', () => this.set({ due: due.value as DuePreset }));
		if (q.due === 'range') {
			for (const key of ['dueFrom', 'dueTo'] as const) {
				const input = filters.createEl('input', { type: 'date', cls: 'tasklines-date', attr: { 'aria-label': key === 'dueFrom' ? t('toolbar.dueFrom') : t('toolbar.dueTo') } });
				input.value = q[key];
				input.addEventListener('change', () => this.set({ [key]: input.value }, false));
			}
		}
		const doneChoices: Array<[string, string]> = [
			['all', t('toolbar.done.all')],
			['0', t('toolbar.done.today')],
			['7', t('toolbar.done.7')],
			['30', t('toolbar.done.30')],
		];
		const doneValue = q.doneWithinDays === null ? 'all' : String(q.doneWithinDays);
		const doneSel = this.select(filters, t('toolbar.completedTasks'), doneChoices, doneValue);
		doneSel.addEventListener('change', () => this.set({ doneWithinDays: doneSel.value === 'all' ? null : Number(doneSel.value) }));
		const tags = filters.createEl('input', { type: 'text', cls: 'tasklines-input', attr: { placeholder: t('toolbar.tagsPlaceholder'), 'aria-label': t('toolbar.tagsLabel'), spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' } });
		tags.value = q.tags.join(' ');
		tags.addEventListener('input', () => this.setLater({ tags: tags.value.split(/[\s,]+/).map(normalizeTagFilter).filter(Boolean) }));
		const text = filters.createEl('input', { type: 'search', cls: 'tasklines-input', attr: { placeholder: t('toolbar.search'), 'aria-label': t('toolbar.search') } });
		text.value = q.text;
		text.addEventListener('input', () => this.setLater({ text: text.value }));

		if (this.fields.length && q.fields.length < 10) this.addFieldFilter(filters);

		// Row 2b: the inline field filters in use.
		if (q.fields.length) this.fieldFilters(q);

		// Row 3: sort keys and group.
		const order = this.el.createDiv({ cls: 'tasklines-toolbar-row' });
		order.createSpan({ cls: 'tasklines-label', text: t('toolbar.sort') });
		const sortChoices: Array<[string, string]> = [
			...TASK_SORT_KEYS.map((k): [string, string] => [k, SORT_LABELS[k] ?? k]),
			...this.props.map((p): [string, string] => [`prop:${p.id}`, p.label]),
			...this.fieldKeyChoices(q.sort.map((s) => s.key)),
		];
		q.sort.forEach((s, i) => {
			const wrap = order.createSpan({ cls: 'tasklines-sort-key' });
			const sel = this.select(wrap, t('toolbar.sortKey', { n: i + 1 }), sortChoices, s.key);
			sel.addEventListener('change', () => this.set({ sort: q.sort.map((x, j) => (j === i ? { ...x, key: sel.value } : x)) }));
			const dir = wrap.createEl('button', { cls: 'tasklines-btn', text: s.desc ? '↓' : '↑', attr: { 'aria-label': s.desc ? t('toolbar.descending') : t('toolbar.ascending') } });
			dir.addEventListener('click', () => this.set({ sort: q.sort.map((x, j) => (j === i ? { ...x, desc: !x.desc } : x)) }));
			const rm = wrap.createEl('button', { cls: 'tasklines-btn', text: '×', attr: { 'aria-label': t('toolbar.removeSortKey') } });
			rm.addEventListener('click', () => this.set({ sort: q.sort.filter((_, j) => j !== i) }));
		});
		if (q.sort.length < 3) {
			const add = order.createEl('button', { cls: 'tasklines-btn', text: q.sort.length ? t('toolbar.thenBy') : t('toolbar.addSort') });
			add.addEventListener('click', () => this.set({ sort: [...q.sort, { key: q.sort.length ? 'priority' : 'due', desc: false }] }));
		}

		if (this.showGroup) {
			// Label and dropdown stay together when the row wraps.
			const groupWrap = order.createSpan({ cls: 'tasklines-control' });
			groupWrap.createSpan({ cls: 'tasklines-label', text: t('toolbar.group') });
			const groupChoices: Array<[string, string]> = [
				...TASK_GROUP_KEYS.map((k): [string, string] => [k, GROUP_LABELS[k] ?? k]),
				...this.props.map((p): [string, string] => [`prop:${p.id}`, p.label]),
				...this.fieldKeyChoices([q.group, q.subgroup]),
			];
			const group = this.select(groupWrap, t('toolbar.groupBy'), groupChoices, q.group);
			// A second level that the new group makes meaningless ("No grouping", or the same key) is cleared, so it can't come back unseen.
			group.addEventListener('change', () => this.set(group.value === 'none' || group.value === q.subgroup ? { group: group.value, subgroup: 'none' } : { group: group.value }));
			// A second level, inside each group. Hidden while there are no groups to split.
			if (q.group !== 'none') {
				const thenWrap = order.createSpan({ cls: 'tasklines-control' });
				thenWrap.createSpan({ cls: 'tasklines-label', text: t('toolbar.thenByLabel') });
				const thenChoices: Array<[string, string]> = [['none', t('toolbar.nothing')], ...groupChoices.filter(([k]) => k !== 'none' && k !== q.group)];
				const then = this.select(thenWrap, t('toolbar.thenGroupBy'), thenChoices, q.subgroup === q.group ? 'none' : q.subgroup);
				then.addEventListener('change', () => this.set({ subgroup: then.value }));
			}
		}

		if (!this.compact) {
			this.newTaskButton(order);
			this.selectButton(order);
		}
		const reset = order.createEl('button', { cls: 'tasklines-btn tasklines-reset', text: t('toolbar.reset') });
		reset.addEventListener('click', () =>
			this.set({ statuses: [], priorities: [], due: 'any', dueFrom: '', dueTo: '', tags: [], text: '', fields: [], doneWithinDays: null, sort: [], group: 'bases', subgroup: 'none' }),
		);
	}

	/** `field:<key>` choices: the fields on the view's tasks, and any saved key whose field no task has now. */
	private fieldKeyChoices(saved: string[]): Array<[string, string]> {
		const keys = new Set([...this.fields.map((f) => `field:${f.key}`), ...saved.filter((k) => k.startsWith('field:'))]);
		return [...keys].map((k): [string, string] => [k, t('toolbar.sort.field', { field: this.fieldLabel(k.slice('field:'.length)) })]);
	}

	/** A field key as the notes spell it, or the key itself when no task has it now. */
	private fieldLabel(key: string): string {
		return this.fields.find((c) => c.key === key)?.label ?? key;
	}

	/** One control per field filter. */
	private fieldFilters(q: TaskQuery): void {
		const row = this.el.createDiv({ cls: 'tasklines-toolbar-row tasklines-field-filters' });
		// Text and number boxes save without redrawing, so each change starts from the query as it is now.
		const replace = (i: number, change: (f: FieldFilter) => FieldFilter | null, rebuild = true) => {
			// Text typed in a contains box and not saved yet lands first, while the list still has its place.
			if (this.pendingFieldText) this.flushFieldText();
			const now = this.query.fields;
			const old = now[i];
			if (!old) return;
			const next = change(old);
			this.set({ fields: next ? now.map((x, j) => (j === i ? next : x)) : now.filter((_, j) => j !== i) }, rebuild);
		};
		q.fields.forEach((f, i) => {
			const name = this.fieldLabel(f.key);
			const box = row.createSpan({ cls: 'tasklines-field-filter', attr: { role: 'group', 'aria-label': t('toolbar.fieldFilterLabel', { field: name }) } });
			box.createSpan({ cls: 'tasklines-label', text: name });
			const opChoices = FIELD_FILTER_OPS.map((op): [string, string] => [op, FIELD_OP_LABELS[op] ?? op]);
			const op = this.select(box, t('toolbar.fieldOpLabel', { field: name }), opChoices, f.op);
			op.addEventListener('change', () => replace(i, () => emptyFilter(f.key, op.value as FieldFilter['op'])));
			if (f.op === 'any') {
				for (const v of f.values) {
					const chip = box.createEl('button', { cls: 'tasklines-chip is-active', text: v, attr: { 'aria-label': t('toolbar.fieldRemoveValue', { value: v }) } });
					chip.addEventListener('click', () => replace(i, (cur) => (cur.op === 'any' ? { ...cur, values: cur.values.filter((x) => x !== v) } : cur)));
				}
				const known = this.fields.find((c) => c.key === f.key)?.values ?? [];
				const left = known.filter((v) => !f.values.includes(v));
				if (left.length) {
					const add = box.createEl('select', { cls: 'dropdown tasklines-select', attr: { 'aria-label': t('toolbar.fieldAddValue', { field: name }) } });
					add.createEl('option', { value: '', text: t('toolbar.fieldAddValue', { field: name }) });
					for (const v of left) add.createEl('option', { value: v, text: v });
					add.addEventListener('change', () => {
						const v = add.value;
						if (v) replace(i, (cur) => (cur.op === 'any' ? { ...cur, values: [...cur.values, v] } : cur));
					});
				}
			} else if (f.op === 'contains') {
				const input = box.createEl('input', { type: 'text', cls: 'tasklines-input', attr: { placeholder: t('toolbar.fieldContainsPlaceholder'), 'aria-label': t('toolbar.fieldContainsLabel', { field: name }) } });
				input.value = f.text;
				input.addEventListener('input', () => {
					// Text waiting in another box is saved now rather than dropped.
					if (this.pendingFieldText && this.pendingFieldText.index !== i) this.flushFieldText();
					window.clearTimeout(this.fieldTextTimer);
					const value = input.value;
					const save = () => {
						const now = this.query.fields;
						const cur = now[i];
						if (cur?.op === 'contains') this.set({ fields: now.map((x, j) => (j === i ? { ...cur, text: value } : x)) }, false);
					};
					this.pendingFieldText = { index: i, save };
					this.fieldTextTimer = window.setTimeout(() => this.flushFieldText(), 300);
				});
			} else if (f.op === 'range') {
				for (const end of ['min', 'max'] as const) {
					const input = box.createEl('input', {
						type: 'number',
						cls: 'tasklines-input tasklines-number',
						attr: { 'aria-label': t(end === 'min' ? 'toolbar.fieldMin' : 'toolbar.fieldMax', { field: name }), placeholder: t(end === 'min' ? 'toolbar.fieldMinShort' : 'toolbar.fieldMaxShort'), step: 'any' },
					});
					input.value = f[end] === null ? '' : String(f[end]);
					input.addEventListener('change', () => {
						const n = input.value.trim() === '' ? null : Number(input.value);
						replace(i, (cur) => (cur.op === 'range' ? { ...cur, [end]: n !== null && Number.isFinite(n) ? n : null } : cur), false);
					});
				}
			}
			const rm = box.createEl('button', { cls: 'tasklines-btn', text: '×', attr: { 'aria-label': t('toolbar.removeFieldFilter', { field: name }) } });
			rm.addEventListener('click', () => replace(i, () => null));
		});
	}

	/** The menu that adds a field filter, beside the other filters. */
	private addFieldFilter(row: HTMLElement): void {
		const add = row.createEl('select', { cls: 'dropdown tasklines-select tasklines-add-field-filter', attr: { 'aria-label': t('toolbar.fieldFilter') } });
		add.createEl('option', { value: '', text: t('toolbar.fieldFilter') });
		for (const f of this.fields) add.createEl('option', { value: f.key, text: f.label });
		add.addEventListener('change', () => {
			if (!add.value) return;
			if (this.pendingFieldText) this.flushFieldText();
			this.set({ fields: [...this.query.fields, emptyFilter(add.value, 'any')] });
		});
	}

	private selectButton(parent: HTMLElement): void {
		if (!this.onSelect) return;
		const b = parent.createEl('button', { cls: 'tasklines-btn tasklines-select-mode', text: t('toolbar.select'), attr: { 'data-focus-key': 'select' } });
		this.showSelecting(b);
		b.addEventListener('click', () => this.onSelect?.());
	}

	/** Show whether select mode is on, on the Select button. */
	setSelecting(on: boolean): void {
		this.selecting = on;
		this.el.querySelectorAll<HTMLElement>('.tasklines-select-mode').forEach((b) => this.showSelecting(b));
	}

	private showSelecting(b: HTMLElement): void {
		b.toggleClass('is-active', this.selecting);
		b.setAttr('aria-pressed', String(this.selecting));
		b.setAttr('aria-label', this.selecting ? t('toolbar.leaveSelect') : t('toolbar.startSelect'));
	}

	/** Put keyboard focus back on Select (after leaving select mode). */
	focusSelect(): void {
		this.el.querySelector<HTMLElement>('.tasklines-select-mode')?.focus();
	}

	private chipSet<T extends string>(parent: HTMLElement, label: string, all: readonly T[], selected: T[], name: (v: T) => string, apply: (v: T[]) => void): void {
		const set = parent.createSpan({ cls: 'tasklines-chips', attr: { role: 'group', 'aria-label': label } });
		set.createSpan({ cls: 'tasklines-label', text: label });
		for (const v of all) {
			const on = selected.includes(v);
			const chip = set.createEl('button', { cls: `tasklines-chip${on ? ' is-active' : ''}`, text: name(v), attr: { 'aria-pressed': String(on) } });
			chip.addEventListener('click', () => apply(on ? selected.filter((s) => s !== v) : [...selected, v]));
		}
	}

	private select(parent: HTMLElement, label: string, choices: Array<[string, string]>, value: string): HTMLSelectElement {
		const sel = parent.createEl('select', { cls: 'dropdown tasklines-select', attr: { 'aria-label': label } });
		for (const [v, text] of choices) sel.createEl('option', { value: v, text });
		// Keep a saved value visible even if its property is not in this base any more.
		if (!choices.some(([v]) => v === value)) sel.createEl('option', { value, text: t('toolbar.missing', { value }) });
		sel.value = value;
		return sel;
	}
}
