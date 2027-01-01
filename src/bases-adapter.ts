// The only module that touches the Obsidian Bases API (BasesView, BasesEntry,
// BasesViewConfig, Value, registerBasesView). If the Bases API changes, change this file.

import {
	BasesAllOptions,
	BasesEntry,
	BasesPropertyId,
	BasesView,
	BasesViewConfig,
	debounce,
	DurationValue,
	getLinkpath,
	ListValue,
	type HoverPopover,
	Menu,
	Modal,
	moment,
	Notice,
	Platform,
	NullValue,
	NumberValue,
	Plugin,
	QueryController,
	Scope,
	setIcon,
	TFile,
	WorkspaceLeaf,
	type Value,
} from 'obsidian';
import { AddTaskModal } from './add-task-modal.ts';
import { BOARD_FIELD_LABELS, BOARD_FIELDS, boardColumns, moveFor, normalizeBoardField, type BoardColumn, type BoardMove } from './board.ts';
import { TaskBoard, type MenuChoice } from './board-view.ts';
import { CALENDAR_DATE_LABELS, CALENDAR_DATES, CALENDAR_LAYOUT_CHOICES, CALENDAR_LAYOUT_LABELS, isMovable, isRealDate, monthCutsDays, moveToDate, type CalendarField, type CalendarLayout, normalizeCalendarDate, normalizeCalendarField, normalizeCalendarLayout } from './calendar.ts';
import { TaskCalendar } from './calendar-view.ts';
import { collapseAll, normalizeCollapsed, savedCollapsed, toggleGroup, visibleRows, type Collapsed } from './collapse.ts';
import { normalizeZoom, screenOrder, TIMELINE_ZOOM_LABELS, TIMELINE_ZOOMS, type TimelineZoom } from './timeline.ts';
import { TaskTimeline } from './timeline-view.ts';
import { currentLanguage, t, tn } from './i18n.ts';
import { confirmVerb, copyText, describePlan, describeSummary, orderForWrite, planBulk, rangeKeys, shiftRecords, summarize as summarizeBatch, type BulkAction, type CopyMode, type StepOutcome, type UndoRecord } from './bulk.ts';
import { refreshGroupSelects, SelectionBar, type SelectionHooks } from './selection-bar.ts';
import { fieldChoices, fieldValues, type FieldChoice } from './fields.ts';
import { columnOptionKey, fieldColumn, fieldKeys, fieldOptionKey, propertyTotalOptionKey, TASK_COLUMNS, totalOptionKey, type ColumnContext } from './columns.ts';
import { idIndex, taskDeps, taskId, unresolvedIds, waitingLabel, waitingOn, type DepTask } from './blocked.ts';
import { keepGlobalFilter, normalizeTag, textEditProblem, textEditWarning, type TaskEdit } from './edit.ts';
import type { IndexedTask } from './extract.ts';
import { ALL_PATHS, type TaskIndex } from './indexer.ts';
import { describeUndo, type UndoEntry, type UndoOutcome } from './undo-history.ts';
import { parseTaskLine } from './parser.ts';
import { canTotal, type TotalValue } from './totals.ts';
import type { TaskWriter } from './writer.ts';
import { COLOR_BY, COLOR_BY_LABELS, normalizeColorBy, tintFor, type Tint } from './tint.ts';
import { addDays, applyQuery, normalizeQuery, summarize, type ShownText, type TaskQuery } from './query.ts';
import { refreshLinks, type LinkHooks } from './task-text.ts';
import { TaskToolbar, type PropChoice } from './toolbar.ts';
import { isEditTextKey, localDate, renderRows, type RowSource, type ViewRow } from './view.ts';
import { wrapsRows } from './row-layout.ts';
import { ROW_HEIGHT, TOUCH_ROW_HEIGHT, VirtualList } from './virtual-list.ts';

export const VIEW_TYPE = 'tasklines';
export const BOARD_VIEW_TYPE = 'tasklines-board';
export const CALENDAR_VIEW_TYPE = 'tasklines-calendar';
export const TIMELINE_VIEW_TYPE = 'tasklines-timeline';
const TIMELINE_ZOOM_KEY = 'timelineZoom';
const QUERY_KEY = 'taskQuery';
const BOARD_FIELD_KEY = 'boardField';
const CALENDAR_FIELD_KEY = 'calendarField';
const CALENDAR_LAYOUT_KEY = 'calendarLayout';
const CALENDAR_SHOW_ALL_KEY = 'calendarShowAll';
/** The list view's collapsed groups (see collapse.ts). */
const COLLAPSED_KEY = 'collapsedGroups';
const COLOR_BY_KEY = 'colorBy';
const COLOR_PROPERTY_KEY = 'colorProperty';

/** Every view's option to show task text without its tags (they can have their own column). */
const HIDE_TAGS_KEY = 'hideTags';
/** Names these views in the Page preview plugin's settings. */
const HOVER_SOURCE = 'tasklines';

function hideTagsOption(): BasesAllOptions {
	return { type: 'toggle', key: HIDE_TAGS_KEY, displayName: t('option.hideTags'), default: false };
}

/** The Color options, the same in every view. */
function colorOptions(): BasesAllOptions[] {
	return [
		{ type: 'dropdown', key: COLOR_BY_KEY, displayName: t('option.color'), default: 'none', options: Object.fromEntries(COLOR_BY.map((c) => [c, COLOR_BY_LABELS[c]])) },
		{ type: 'property', key: COLOR_PROPERTY_KEY, displayName: t('option.colorProperty'), placeholder: t('option.colorPropertyHint') },
	];
}

/** Registers the list and board views; false if Bases is not available. */
export function registerTasklinesView(plugin: Plugin, index: TaskIndex, writer: TaskWriter): boolean {
	const list = plugin.registerBasesView(VIEW_TYPE, {
		name: t('viewName.list'),
		icon: 'lucide-list-checks',
		factory: (controller, containerEl) => new TasklinesView(controller, containerEl, index, writer),
		options: (config) => {
			const view = viewFields.get(config);
			return viewOptions(view?.fieldChoices ?? [], view?.summableProperties() ?? []);
		},
	});
	if (!list) return false;
	// Page preview for links in task text, with Cmd/Ctrl held unless its settings say otherwise.
	plugin.registerHoverLinkSource(HOVER_SOURCE, { display: 'Tasklines', defaultMod: true });
	plugin.registerBasesView(BOARD_VIEW_TYPE, {
		name: t('viewName.board'),
		icon: 'lucide-kanban',
		factory: (controller, containerEl) => new TaskBoardView(controller, containerEl, index, writer),
		options: () => boardOptions(),
	});
	// The timeline changes dates by dragging a bar or its ends, or from a row's ⋯ menu; its rows offer
	// the same Edit text (⋯ menu, F2), New task and select mode as the other views.
	plugin.registerBasesView(TIMELINE_VIEW_TYPE, {
		name: t('viewName.timeline'),
		icon: 'lucide-gantt-chart',
		factory: (controller, containerEl) => new TaskTimelineView(controller, containerEl, index, writer),
		options: () => timelineOptions(),
	});
	plugin.registerBasesView(CALENDAR_VIEW_TYPE, {
		name: t('viewName.calendar'),
		icon: 'lucide-calendar-days',
		factory: (controller, containerEl) => new TaskCalendarView(controller, containerEl, index, writer),
		options: (config) => calendarOptions(config),
	});
	return true;
}

/**
 * Reopens tabs that show a base with an error: base files, and notes with a base embedded
 * in them. A base drawn before these views were registered (Tasklines just installed or
 * turned on, or a vault's plugins trusted on first open) keeps showing "Unknown view type"
 * until its tab is reopened; Bases does not redraw it when the view type appears. Reopening
 * is the only public way to redraw it.
 */
export async function reopenBasesShowingErrors(plugin: Plugin): Promise<void> {
	// Every base has a .bases-error element; it is hidden and empty unless there is an error. Look
	// at the element itself, not whether it's on screen: a base in a background tab is hidden with
	// its tab, and still needs redrawing.
	const showsError = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>('.bases-error')).some((e) => e.style.display !== 'none' && !!e.textContent?.trim());
	const leaves: WorkspaceLeaf[] = [];
	plugin.app.workspace.iterateAllLeaves((leaf) => {
		if (showsError(leaf.view.containerEl)) leaves.push(leaf);
	});
	for (const leaf of leaves) {
		const state = leaf.getViewState();
		await leaf.setViewState({ type: 'empty' });
		await leaf.setViewState(state);
	}
}

function timelineOptions(): BasesAllOptions[] {
	return [
		{ type: 'toggle', key: 'showToolbar', displayName: t('option.showToolbar'), default: true },
		{ type: 'dropdown', key: TIMELINE_ZOOM_KEY, displayName: t('option.zoom'), default: 'week', options: Object.fromEntries(TIMELINE_ZOOMS.map((z) => [z, TIMELINE_ZOOM_LABELS[z]])) },
		hideTagsOption(),
		...colorOptions(),
	];
}

/** The calendar's layout, with Automatic worked out for this device. */
function calendarLayout(config: BasesViewConfig): CalendarLayout {
	return normalizeCalendarLayout(config.get(CALENDAR_LAYOUT_KEY), Platform.isPhone ? 'agenda' : 'month');
}

function calendarOptions(config: BasesViewConfig): BasesAllOptions[] {
	return [
		{ type: 'toggle', key: 'showToolbar', displayName: t('option.showToolbar'), default: true },
		{ type: 'dropdown', key: CALENDAR_FIELD_KEY, displayName: t('option.date'), default: 'due', options: Object.fromEntries(CALENDAR_DATES.map((f) => [f, CALENDAR_DATE_LABELS[f]])) },
		// Automatic by default, so one .base file gives phones the agenda and other devices the month.
		{ type: 'dropdown', key: CALENDAR_LAYOUT_KEY, displayName: t('option.layout'), default: 'auto', options: Object.fromEntries(CALENDAR_LAYOUT_CHOICES.map((l) => [l, CALENDAR_LAYOUT_LABELS[l]])) },
		{ type: 'toggle', key: CALENDAR_SHOW_ALL_KEY, displayName: t('option.calendarShowAll'), default: false, shouldHide: () => !monthCutsDays(calendarLayout(config), Platform.isPhone) },
		hideTagsOption(),
		...colorOptions(),
	];
}

function boardOptions(): BasesAllOptions[] {
	return [
		{ type: 'toggle', key: 'showToolbar', displayName: t('option.showToolbar'), default: true },
		{
			type: 'dropdown',
			key: BOARD_FIELD_KEY,
			displayName: t('option.columns'),
			default: 'status',
			options: Object.fromEntries(BOARD_FIELDS.map((f) => [f, BOARD_FIELD_LABELS[f]])),
		},
		hideTagsOption(),
		...colorOptions(),
	];
}

/** The table view's option to let long tasks wrap onto more lines. */
const WRAP_ROWS_KEY = 'wrapRows';

/**
 * Each open view by its config. Bases builds a view's options each time its Configure view menu
 * opens, passing the same config object the view holds, so the menu can list the fields found on
 * that view's tasks and the properties of their notes.
 */
const viewFields = new WeakMap<BasesViewConfig, { readonly fieldChoices: FieldChoice[]; summableProperties(): PropChoice[] }>();

function viewOptions(fields: FieldChoice[], properties: PropChoice[]): BasesAllOptions[] {
	const summable = fields.filter((f) => canTotal(f.values));
	return [
		{ type: 'toggle', key: 'showToolbar', displayName: t('option.showToolbar'), default: true },
		// The default depends on the device, so the switch shows what the list does when nothing is saved.
		{ type: 'toggle', key: WRAP_ROWS_KEY, displayName: t('option.wrapRows'), default: wrapsRows(undefined, Platform.isPhone) },
		hideTagsOption(),
		{
			type: 'group',
			displayName: t('option.taskColumns'),
			items: TASK_COLUMNS.map((c) => ({
				type: 'toggle' as const,
				key: columnOptionKey(c.key),
				displayName: c.label,
				default: c.defaultOn,
			})),
		},
		// Only fields some task in the view has; a field's choice is kept while it isn't found.
		...(fields.length
			? [
					{
						type: 'group' as const,
						displayName: t('option.fieldColumns'),
						items: fields.map((f) => ({ type: 'toggle' as const, key: fieldOptionKey(f.key), displayName: f.label, default: false })),
					},
				]
			: []),
		// Fields with something to add up: their totals go in the group headings and above the table.
		...(summable.length
			? [
					{
						type: 'group' as const,
						displayName: t('option.fieldTotals'),
						items: summable.map((f) => ({ type: 'toggle' as const, key: totalOptionKey(f.key), displayName: f.label, default: false })),
					},
				]
			: []),
		...(properties.length
			? [
					{
						type: 'group' as const,
						displayName: t('option.propertyTotals'),
						items: properties.map((p) => ({ type: 'toggle' as const, key: propertyTotalOptionKey(p.id), displayName: p.label, default: false })),
					},
				]
			: []),
		...colorOptions(),
	];
}

interface NoteSnapshot {
	entry: RowSource;
	noteIndex: number;
	baseGroup: string;
	baseGroupIndex: number;
}

/** What the list and the board share: snapshots of the base, the toolbar, refreshes and writes. */
abstract class TaskViewBase extends BasesView {
	protected index: TaskIndex;
	protected writer: TaskWriter;
	protected rootEl: HTMLElement;
	protected toolbar: TaskToolbar;
	protected statsEl: HTMLElement;
	protected query: TaskQuery = normalizeQuery(null);
	protected notes: NoteSnapshot[] = [];
	protected paths = new Set<string>();
	private renderToken = 0;
	private unsubscribe: (() => void) | null = null;
	private stopRelinking: (() => void) | null = null;
	private lastToday = localDate(new Date());
	/** Select mode for bulk actions, and the selection: task key → the line as selected. */
	protected selecting = false;
	private selected = new Map<string, string>();
	/** Every task in the base (before task filters), from the last render. */
	private allRows: ViewRow[] = [];
	/** The tasks the view shows (after filters), for "Select all". Set by each view's draw. */
	protected shownRows: ViewRow[] = [];
	/** The shown tasks in the order they appear on screen, for Shift-click ranges and copying. Set by each view's draw. */
	protected screenRows: ViewRow[] = [];
	/** The rows a Shift-click range covers: `screenRows` without those in collapsed groups. */
	protected rangeRows(): ViewRow[] {
		return this.screenRows;
	}
	/** The last task ticked, where a Shift-click range starts. */
	private anchorKey: string | null = null;
	private selectionBar: SelectionBar;
	/** A batch being written. Redraws wait until it ends. */
	private batch: { cancel: boolean; done: number; total: number } | null = null;
	private refreshAfterBatch = false;
	/** The last bulk change, as recorded in the writer's undo history. */
	private lastUndo: UndoEntry | null = null;
	/** The batch's notice, closed when Undo is pressed in the bar so its own Undo isn't left doing nothing. */
	private undoNotice: Notice | null = null;
	private dayTimer: number;
	private rerenderSoon = debounce(
		() => {
			// `this.data` is still the current result (no onDataUpdated since), so re-reading it is safe.
			this.snapshot();
			this.render();
		},
		300,
		true,
	);

	constructor(controller: QueryController, parentEl: HTMLElement, index: TaskIndex, writer: TaskWriter, toolbar: { showGroup: boolean }) {
		super(controller);
		this.index = index;
		this.writer = writer;
		this.rootEl = parentEl.createDiv({ cls: 'tasklines-view' });
		this.watchEditKey();
		this.toolbar = new TaskToolbar(this.rootEl, this.query, (q) => this.onQueryChange(q), () => this.openAddTask(), {
			collapsible: Platform.isMobile,
			showGroup: toolbar.showGroup,
			onSelect: () => this.setSelecting(!this.selecting),
		});
		this.statsEl = this.rootEl.createDiv({ cls: 'tasklines-stats' });
		this.selectionBar = new SelectionBar(this.rootEl, this.statsEl, {
			run: (action) => void this.runBulk(action),
			selectAll: () => this.selectAll(),
			clear: () => {
				this.selected.clear();
				this.anchorKey = null;
				this.render();
			},
			undo: () => {
				this.undoNotice?.hide();
				void this.runUndo();
			},
			cancel: () => {
				if (this.batch) this.batch.cancel = true;
			},
			exit: () => this.setSelecting(false),
			copy: (mode) => void this.copySelected(mode),
		});
		this.rootEl.addEventListener('keydown', (ev) => {
			if (ev.key !== 'Escape' || !this.selecting || this.batch) return;
			const t = ev.target as HTMLElement | null;
			if (t?.closest('input:not([type="checkbox"]), select, textarea')) return;
			ev.preventDefault();
			this.setSelecting(false);
		});
		this.rootEl.toggleClass('tasklines-touch', Platform.isMobile);
		// Bases may not call onDataUpdated when only a note's body changes (no property
		// changed), so re-render ourselves when a note in the current result set changes.
		// Subscribed here rather than in onload() because the docs do not say whether
		// Bases loads the view as a child component.
		this.unsubscribe = this.index.onInvalidate((paths) => {
			// If the view was torn down without onunload, stop listening instead of leaking.
			if (!this.rootEl.isConnected && this.notes.length) return this.onunload();
			// Notes outside the base that hold tasks this one waits on count too: finishing one there clears a marker here.
			if (!paths.some((p) => p === ALL_PATHS || this.paths.has(p) || this.depPaths.has(p))) return;
			// During a batch every write changes a note; redraw once at the end instead.
			if (this.batch) this.refreshAfterBatch = true;
			else this.rerenderSoon();
		});
		// A link in task text shows whether its note exists, and that note may be outside the base.
		const relink = debounce(() => refreshLinks(this.rootEl, this.links), 200);
		const { vault } = this.app;
		const refs = [vault.on('create', relink), vault.on('delete', relink), vault.on('rename', relink)];
		this.stopRelinking = () => {
			relink.cancel();
			refs.forEach((ref) => vault.offref(ref));
		};
		// "Today", "Overdue" and due-date columns change at midnight even if no note does.
		this.dayTimer = window.setInterval(() => {
			const today = localDate(new Date());
			if (today === this.lastToday) return;
			this.lastToday = today;
			if (this.rootEl.isConnected) this.render();
		}, 60_000);
	}

	onunload(): void {
		this.dropEditKeyScope();
		this.unsubscribe?.();
		this.unsubscribe = null;
		this.stopRelinking?.();
		this.stopRelinking = null;
		window.clearInterval(this.dayTimer);
		this.rerenderSoon.cancel();
		this.notes = [];
	}

	onDataUpdated(): void {
		viewFields.set(this.config, this);
		this.query = normalizeQuery(this.config.get(QUERY_KEY));
		this.rootEl.toggleClass('tasklines-no-toolbar', this.config.get('showToolbar') === false);
		this.toolbar.update(this.query, this.propChoices(), this.fieldChoices);
		this.snapshot();
		this.render();
	}

	protected onQueryChange(q: TaskQuery): void {
		this.query = q;
		// Saved in the .base file so each view keeps its own preset.
		this.config.set(QUERY_KEY, q);
		// A new sort or group key may need property values we did not resolve yet.
		this.snapshot();
		this.render();
	}

	/** The property chosen for "Color: Note property", if Color is set to it. */
	private colorProperty(): BasesPropertyId | null {
		if (normalizeColorBy(this.config.get(COLOR_BY_KEY)) !== 'property') return null;
		return this.config.getAsPropertyId(COLOR_PROPERTY_KEY);
	}

	/** The view's Hide tags option, for searching and sorting the text as shown. */
	protected shownText(): ShownText {
		return { hideTags: this.config.get(HIDE_TAGS_KEY) === true };
	}

	/** The view's Color option as a function of a row, or undefined when it is off. */
	protected tint(today: string): ((row: ViewRow) => Tint | null) | undefined {
		const by = normalizeColorBy(this.config.get(COLOR_BY_KEY));
		if (by === 'none') return undefined;
		const id = this.colorProperty();
		const property = id ? { id, name: this.config.getDisplayName(id) } : null;
		return (row) => tintFor(row, by, today, property);
	}

	/** The query actually applied; the board ignores the saved grouping. */
	protected effectiveQuery(): TaskQuery {
		return this.query;
	}

	/**
	 * Copy what we need from `this.data` now. It and its entries are replaced on every
	 * update, so no entry objects are kept across updates.
	 */
	private snapshot(): void {
		const q = this.effectiveQuery();
		const props = new Set<BasesPropertyId>(this.config.getOrder());
		for (const key of [...q.sort.map((s) => s.key), q.group, q.subgroup]) {
			if (key.startsWith('prop:')) props.add(key.slice(5) as BasesPropertyId);
		}
		const colorProp = this.colorProperty();
		if (colorProp) props.add(colorProp);
		for (const p of this.totaledProperties()) props.add(p.id as BasesPropertyId);
		const notes: NoteSnapshot[] = [];
		// Every note in the base, including task-free ones, so a note that gains its
		// first task in a body edit still triggers a refresh.
		const paths = new Set<string>();
		let noteIndex = 0;
		this.data.groupedData.forEach((g, baseGroupIndex) => {
			const baseGroup = g.hasKey() ? valueText(g.key) : '';
			for (const e of g.entries) {
				const i = noteIndex++;
				paths.add(e.file.path);
				// Known to have no tasks: skip resolving its properties.
				if (this.index.peek(e.file)?.length === 0) continue;
				notes.push({ entry: snapshotEntry(e, props), noteIndex: i, baseGroup, baseGroupIndex });
			}
		});
		this.notes = notes;
		this.paths = paths;
	}

	protected render(): void {
		void this.renderAsync();
	}

	private async renderAsync(): Promise<void> {
		if (this.batch) {
			this.refreshAfterBatch = true;
			return;
		}
		const notes = this.notes;
		const token = ++this.renderToken;
		const tasksByPath = await this.index.tasksFor(notes.map((n) => n.entry.file));
		if (token !== this.renderToken) return; // superseded by a newer render
		await this.resolveWaiting(tasksByPath);
		if (token !== this.renderToken) return;
		const rows: ViewRow[] = [];
		for (const n of notes) {
			const tasks = tasksByPath.get(n.entry.file.path);
			if (!tasks?.length) continue;
			const props = new Map<string, string>();
			for (const [id, v] of n.entry.values) props.set(id, valueText(v));
			for (const task of tasks) {
				rows.push({ task, entry: n.entry, noteIndex: n.noteIndex, noteName: n.entry.file.basename, baseGroup: n.baseGroup, baseGroupIndex: n.baseGroupIndex, props });
			}
		}
		this.lastToday = localDate(new Date());
		this.allRows = rows;
		const tasks = rows.map((r) => r.task);
		this.foundFields = fieldKeys(tasks);
		this.fieldChoices = fieldChoices(tasks, this.foundFields);
		this.toolbar.update(this.query, this.propChoices(), this.fieldChoices);
		// Keep only selections that still point at the same line: a key is a line number, and a
		// line inserted above would otherwise make it point at a different task.
		if (this.selected.size) {
			const raws = new Map(rows.map((r) => [taskKey(r.task), r.task.raw]));
			for (const [key, raw] of this.selected) if (raws.get(key) !== raw) this.selected.delete(key);
		}
		this.draw(rows, tasksByPath, this.lastToday);
		this.updateBar();
	}

	/** Inline field keys on the view's tasks, for field columns and sort keys. */
	foundFields: string[] = [];
	/** The found fields with their common values, for the toolbar. */
	/** The fields on the view's tasks, with their labels and common values (field columns, toggles, toolbar). */
	fieldChoices: FieldChoice[] = [];

	/** Notes outside the base holding tasks that tasks in the base wait on. */
	private depPaths = new Set<string>();
	/** "waiting on …" for a task in the base, or null (see blocked.ts). */
	protected waitingFor: (task: IndexedTask) => string | null = () => null;

	/**
	 * Work out which tasks wait on others. Ids are vault-wide, as in the Tasks plugin, so ids not
	 * found in the base are looked up across the vault, but only when some task names one.
	 */
	private async resolveWaiting(tasksByPath: Map<string, IndexedTask[]>): Promise<void> {
		const inBase: DepTask[] = [...tasksByPath.values()].flat();
		let ids = idIndex(inBase);
		const missing = new Set(unresolvedIds(inBase.filter((t) => taskDeps(t).length > 0), ids));
		this.depPaths.clear();
		if (missing.size) {
			const all = await this.index.tasksFor(this.app.vault.getMarkdownFiles(), false);
			const outside = [...all.values()].flat().filter((t) => {
				const id = taskId(t);
				return id !== undefined && missing.has(id) && !tasksByPath.has(t.path);
			});
			for (const t of outside) this.depPaths.add(t.path);
			ids = idIndex([...inBase, ...outside]);
		}
		this.waitingFor = (task) => {
			const w = waitingOn(task, ids);
			return w ? waitingLabel(w) : null;
		};
	}

	/** What the views need to draw select mode. */
	protected selectionHooks(): SelectionHooks | undefined {
		if (!this.selecting) return undefined;
		return {
			active: true,
			has: (t) => this.selected.get(taskKey(t)) === t.raw,
			toggle: (t, on, range) => {
				const key = taskKey(t);
				const keys = range && this.anchorKey ? rangeKeys(this.rangeRows().map((r) => taskKey(r.task)), this.anchorKey, key) : null;
				this.anchorKey = key;
				if (keys) {
					const raws = new Map(this.screenRows.map((r) => [taskKey(r.task), r.task.raw]));
					for (const k of keys) {
						const raw = raws.get(k);
						if (on && raw !== undefined) this.selected.set(k, raw);
						else this.selected.delete(k);
					}
					this.render();
					return;
				}
				if (on) this.selected.set(key, t.raw);
				else this.selected.delete(key);
				this.selectionBar.setCount(this.selected.size);
				// Group, column and day checkboxes show all, some or none; updated in place, since a
				// redraw of a large calendar takes a noticeable moment on every tick.
				refreshGroupSelects(this.rootEl, (task) => this.selected.get(taskKey(task)) === task.raw);
			},
			setMany: (tasks, on) => {
				for (const t of tasks) {
					if (on) this.selected.set(taskKey(t), t.raw);
					else this.selected.delete(taskKey(t));
				}
				this.anchorKey = null;
				this.render();
			},
		};
	}

	/** The date field date actions change. */
	protected bulkDateField(): CalendarField {
		return 'due';
	}

	private updateBar(): void {
		this.selectionBar.render({
			active: this.selecting,
			selected: this.selected.size,
			shown: this.shownRows.length,
			dateField: this.bulkDateField(),
			busy: this.batch ? { done: this.batch.done, total: this.batch.total } : null,
			// Gone once undone, by the bar, its notice or the Undo last change command.
			undoLabel: this.lastUndo && this.writer.history.has(this.lastUndo) ? tn('task', this.lastUndo.steps.length) : null,
			compact: Platform.isPhone,
		});
	}

	private setSelecting(on: boolean): void {
		if (this.batch) return;
		this.selecting = on;
		// F2 doesn't edit in select mode.
		if (on) this.dropEditKeyScope();
		if (!on) this.selected.clear();
		this.anchorKey = null;
		this.toolbar.setSelecting(on);
		this.rootEl.toggleClass('is-selecting', on);
		void this.renderAsync().then(() => (on ? this.selectionBar.focus() : this.toolbar.focusSelect()));
	}

	private selectAll(): void {
		for (const r of this.shownRows) this.selected.set(taskKey(r.task), r.task.raw);
		this.render();
	}

	/** Copy the selected tasks, in the order they appear on screen, to the clipboard. */
	private async copySelected(mode: CopyMode): Promise<void> {
		const seen = new Set<string>();
		const tasks: IndexedTask[] = [];
		// On-screen order first; then any selected task the filters now hide.
		for (const r of [...this.screenRows, ...this.allRows]) {
			const key = taskKey(r.task);
			if (seen.has(key) || this.selected.get(key) !== r.task.raw) continue;
			seen.add(key);
			tasks.push(r.task);
		}
		if (!tasks.length) return;
		const text = copyText(tasks, mode, (t) => {
			const file = this.app.vault.getAbstractFileByPath(t.path);
			if (!(file instanceof TFile)) return t.path;
			return this.app.fileManager.generateMarkdownLink(file, '', t.blockId ? `#^${t.blockId}` : undefined);
		});
		const n = tasks.length;
		try {
			await navigator.clipboard.writeText(text);
			new Notice(`Tasklines: ${tn(mode === 'lines' ? 'notice.copiedLines' : 'notice.copied', n)}`);
		} catch {
			new Notice(`Tasklines: ${t('notice.copyFailed')}`);
		}
	}

	/** Run one action on every selected task: planned, confirmed, then written one line at a time. */
	private async runBulk(choice: BulkAction | { kind: 'pick-date'; field: CalendarField } | { kind: 'pick-tag'; mode: 'add' | 'remove' }): Promise<void> {
		if (this.batch) return;
		let action: BulkAction;
		if (choice.kind === 'pick-date') {
			const picked = await new Promise<string | undefined>((resolve) => new DatePickModal(this.app, undefined, resolve).open());
			if (picked === undefined) return;
			action = { kind: 'set-date', field: choice.field, value: picked };
		} else if (choice.kind === 'pick-tag') {
			// Offer the tags already there: on the selected tasks to remove, on every shown task to add.
			const from = choice.mode === 'remove' ? this.allRows.filter((r) => this.selected.get(taskKey(r.task)) === r.task.raw) : this.allRows;
			const known = [...new Map(from.flatMap((r) => r.task.tags).map((x) => [x.toLowerCase(), x])).values()].sort((a, b) => a.localeCompare(b));
			const picked = await new Promise<string | undefined>((resolve) => new TagPickModal(this.app, choice.mode, known, resolve).open());
			if (picked === undefined) return;
			action = { kind: choice.mode === 'add' ? 'add-tag' : 'remove-tag', tag: picked };
		} else action = choice;
		// As picked, for the report: Today stays "today" there.
		const chosen = action;
		const ctx = await this.writer.batchContext();
		// Today and Tomorrow mean the day the batch runs.
		if (action.kind === 'set-date' && (action.value === 'today' || action.value === 'tomorrow')) {
			action = { ...action, value: action.value === 'today' ? ctx.today : addDays(ctx.today, 1) };
		}
		// The tasks as selected: same key and same line text as when they were ticked.
		const tasks: IndexedTask[] = [];
		const seen = new Set<string>();
		for (const r of this.allRows) {
			const key = taskKey(r.task);
			if (seen.has(key) || this.selected.get(key) !== r.task.raw) continue;
			seen.add(key);
			tasks.push(r.task);
		}
		if (!tasks.length) return;
		const plan = planBulk(tasks, action, ctx.today, action.kind === 'remove-tag' ? await this.writer.tasksGlobalFilter() : undefined);
		const desc = describePlan(action, plan);
		const outcomes: Array<{ outcome: StepOutcome; reason?: string; toggle?: boolean }> = [];
		for (const s of plan) {
			if (s.op.kind === 'skip') outcomes.push({ outcome: 'skipped', reason: s.op.reason });
			if (s.op.kind === 'refuse') outcomes.push({ outcome: 'refused', reason: s.op.reason });
		}
		if (desc.writes === 0) {
			new Notice(`Tasklines: ${describeSummary(chosen, tasks.length, summarizeBatch(outcomes))}`, 8000);
			return;
		}
		// Large batches, and any that can't be fully undone, ask first.
		if ((desc.writes > 20 || desc.toggles > 0) && !(await confirmModal(this.app, desc.text, confirmVerb(action)))) return;

		const steps = orderForWrite(plan.filter((s) => s.op.kind === 'edit' || s.op.kind === 'toggle'));
		const batch = { cancel: false, done: 0, total: steps.length };
		this.batch = batch;
		this.lastUndo = null;
		this.updateBar();
		const records: UndoRecord[] = [];
		const touched = new Set<string>();
		try {
			for (const step of steps) {
				const { task, op } = step;
				if (batch.cancel) {
					outcomes.push({ outcome: 'skipped', reason: t('bulk.skip.cancelled') });
					continue;
				}
				if (op.kind !== 'edit' && op.kind !== 'toggle') continue;
				const target = { path: task.path, line: task.line, raw: task.raw };
				const res = await this.writer.applyStep(target, op.kind === 'toggle' ? { kind: 'toggle' } : { kind: 'edit', edit: op.edit }, ctx);
				if (res.status === 'written') {
					touched.add(task.path);
					outcomes.push({ outcome: 'written', toggle: op.kind === 'toggle' });
					if (op.kind === 'toggle') shiftRecords(records, task.path, task.line, res.lines.length);
					else if (res.lines[0] !== undefined) records.push({ path: task.path, line: task.line, written: res.lines[0], original: task.raw });
				} else if (res.status === 'unchanged') outcomes.push({ outcome: 'skipped', reason: t('bulk.skip.nothingToChange') });
				else if (res.status === 'refused') {
					touched.add(task.path);
					outcomes.push({ outcome: 'refused', reason: res.message });
				} else outcomes.push({ outcome: 'failed', reason: res.message });
				batch.done++;
				this.updateBar();
			}
		} finally {
			this.batch = null;
			this.writer.refresh(touched);
			this.selected.clear();
			this.anchorKey = null;
			this.lastUndo = this.writer.history.push('change', records);
			this.refreshAfterBatch = false;
			await this.renderAsync();
			this.selectionBar.focus();
		}
		this.reportBatch(describeSummary(chosen, tasks.length, summarizeBatch(outcomes)), records.length > 0);
	}

	private reportBatch(text: string, undoable: boolean): void {
		const message = new DocumentFragment();
		message.createDiv({ text: `Tasklines: ${text}` });
		if (undoable) {
			const undo = message.createEl('button', { text: t('common.undo'), cls: 'tasklines-notice-btn' });
			const notice = new Notice(message, 15000);
			this.undoNotice = notice;
			undo.addEventListener('click', () => {
				notice.hide();
				void this.runUndo();
			});
		} else new Notice(message, 10000);
	}

	/** Put back every line the last batch wrote, each only if it is still what the batch wrote. */
	private async runUndo(): Promise<void> {
		const last = this.lastUndo;
		if (!last || this.batch) return;
		this.lastUndo = null;
		const batch = { cancel: false, done: 0, total: last.steps.length };
		this.batch = batch;
		this.updateBar();
		let outcome: UndoOutcome | null = null;
		try {
			outcome = await this.writer.undo(last, () => {
				batch.done++;
				this.updateBar();
			});
		} finally {
			this.batch = null;
			this.refreshAfterBatch = false;
			await this.renderAsync();
		}
		new Notice(`Tasklines: ${describeUndo(outcome)}`, 10000);
	}

	protected abstract draw(rows: ViewRow[], tasksByPath: Map<string, IndexedTask[]>, today: string): void;

	/** All notes the base selects, and how many have at least one task. */
	protected noteCounts(tasksByPath: Map<string, IndexedTask[]>): { total: number; withTasks: number } {
		// Notes known to have no tasks are skipped before indexing, so count from all paths.
		return { total: this.paths.size, withTasks: [...tasksByPath.values()].filter((t) => t.length > 0).length };
	}

	private lastAddPath: string | null = null;

	private openAddTask(): void {
		const notes = [...this.paths]
			.filter((p) => p.endsWith('.md'))
			.map((path) => ({ path, label: path.replace(/\.md$/, '') }))
			.sort((a, b) => a.label.localeCompare(b.label));
		if (!notes.length) {
			new Notice(`Tasklines: ${t('notice.noNotes')}`);
			return;
		}
		const fallback = this.notes[0]?.entry.file.path ?? notes[0]?.path ?? '';
		const initial = this.lastAddPath && this.paths.has(this.lastAddPath) ? this.lastAddPath : fallback;
		new AddTaskModal(this.app, notes, initial, (path, task) => {
			this.lastAddPath = path;
			void this.writer.add(path, task);
		}).open();
	}

	private propChoices(): PropChoice[] {
		return this.allProperties.map((id) => ({ id, label: this.config.getDisplayName(id) }));
	}

	/** Note properties and formulas. Not file details: a file's size isn't its tasks'. */
	private ownProperties(): PropChoice[] {
		return this.propChoices().filter((p) => !p.id.startsWith('file.'));
	}

	/** The properties turned on under Property totals (only the list has that option). */
	protected totaledProperties(): PropChoice[] {
		return this.ownProperties().filter((p) => this.config.get(propertyTotalOptionKey(p.id)) === true);
	}

	/**
	 * Properties with something to add up on some note with tasks, for the config menu. Worked out
	 * only when the menu opens: it can read every property of every note.
	 */
	summableProperties(): PropChoice[] {
		const withTasks = new Set(this.allRows.map((r) => r.task.path));
		const entries = (this.data?.data ?? []).filter((e) => withTasks.has(e.file.path));
		return this.ownProperties().filter((p) => entries.some((e) => canTotal(totalValues(e.getValue(p.id as BasesPropertyId)))));
	}

	/** Holds F2 while focus is in this view; see watchEditKey. */
	private editKeyScope: Scope | null = null;

	/**
	 * F2 on a focused task opens Edit text. Obsidian binds F2 to renaming the file, and its hotkeys
	 * run before a key reaches the page, so a key listener on the row never sees it. A scope runs
	 * first, but it also swallows the key, so it is held only while focus is on a task: anywhere
	 * else (the toolbar, a search box, outside the view) F2 renames as usual.
	 */
	private watchEditKey(): void {
		this.registerDomEvent(this.rootEl, 'focusin', () => {
			if (this.focusedTask()) this.holdEditKeyScope();
			else this.dropEditKeyScope();
		});
		this.registerDomEvent(this.rootEl, 'focusout', (ev) => {
			// relatedTarget is a node (or null) for focus events; .instanceOf also works in a separate window.
			const next = ev.relatedTarget as Node | null;
			if (next?.instanceOf(Node) && this.rootEl.contains(next)) return;
			this.dropEditKeyScope();
		});
	}

	private holdEditKeyScope(): void {
		if (this.editKeyScope) return;
		const scope = new Scope(this.app.scope);
		scope.register([], 'F2', () => this.onEditKey());
		this.app.keymap.pushScope(scope);
		this.editKeyScope = scope;
	}

	private dropEditKeyScope(): void {
		if (this.editKeyScope) this.app.keymap.popScope(this.editKeyScope);
		this.editKeyScope = null;
	}

	/** The task focus is on, if F2 there means Edit text (not in select mode, not in a text field or dropdown). */
	private focusedTask(): IndexedTask | undefined {
		const el = this.rootEl.ownerDocument.activeElement;
		if (!el?.instanceOf(HTMLElement) || !this.rootEl.contains(el) || this.selecting) return undefined;
		const press = { key: 'F2', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, tag: el.tagName, type: el.instanceOf(HTMLInputElement) ? el.type : undefined };
		if (!isEditTextKey(press)) return undefined;
		const key = el.closest<HTMLElement>('[data-key]')?.dataset.key;
		return key ? this.shownRows.find((r) => taskKey(r.task) === key)?.task : undefined;
	}

	/**
	 * F2 while the scope is held. Focus can leave a task without a focus event (a redraw removes the
	 * row): then the scope is let go, and this one F2 does nothing rather than open the wrong task.
	 */
	private onEditKey(): false {
		const task = this.focusedTask();
		if (task) this.editText(task);
		else this.dropEditKeyScope();
		return false;
	}

	/** Ask for new text for a task, check it against the line, and write it with an Undo. */
	protected editText(task: IndexedTask): void {
		void this.writer.tasksGlobalFilter().then((filter) => {
			new TextEditModal(this.app, task, filter, (value) => void editWithUndo(this.writer, task, { kind: 'text', value }, t('notice.textChanged'))).open();
		});
	}

	/** Where Obsidian keeps the page preview open for this view. */
	hoverPopover: HoverPopover | null = null;

	/** Links in task text go where they would from the task's note. */
	protected readonly links: LinkHooks = {
		open: (path, source, newTab) => void this.app.workspace.openLinkText(path, source, newTab ? 'tab' : false),
		hover: (event, targetEl, linktext, sourcePath) => this.app.workspace.trigger('hover-link', { event, source: HOVER_SOURCE, hoverParent: this, targetEl, linktext, sourcePath }),
		exists: (path, source) => {
			const note = getLinkpath(path);
			return !note || this.app.metadataCache.getFirstLinkpathDest(note, source) !== null;
		},
		openIcon: (el) => setIcon(el, 'file-text'),
	};

	protected openTask(path: string, line: number, newTab: boolean): void {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return;
		void this.app.workspace.getLeaf(newTab ? 'tab' : false).openFile(file, { eState: { line } });
	}
}

class TasklinesView extends TaskViewBase {
	readonly type = VIEW_TYPE;
	private list: VirtualList;
	/** The rows under expanded headings, in screen order. */
	private openRows: ViewRow[] = [];

	constructor(controller: QueryController, parentEl: HTMLElement, index: TaskIndex, writer: TaskWriter) {
		super(controller, parentEl, index, writer, { showGroup: true });
		this.list = new VirtualList(this.rootEl, Platform.isMobile ? TOUCH_ROW_HEIGHT : ROW_HEIGHT);
	}

	onunload(): void {
		super.onunload();
		this.list.destroy();
	}

	protected rangeRows(): ViewRow[] {
		return this.openRows;
	}

	protected draw(rows: ViewRow[], tasksByPath: Map<string, IndexedTask[]>, today: string): void {
		const columns = this.config.getOrder().filter((p) => p !== 'file.name');
		const groups = applyQuery(rows, this.query, today, this.shownText());
		// A task can appear in several tag groups; select it once.
		this.shownRows = [...new Map(groups.flatMap((g) => g.rows).map((r) => [taskKey(r.task), r])).values()];
		// Subgroups reorder rows inside their group; ranges follow what is on screen.
		const onScreen = groups.flatMap((g) => (g.subgroups ? g.subgroups.flatMap((s) => s.rows) : g.rows));
		this.screenRows = [...new Map(onScreen.map((r) => [taskKey(r.task), r])).values()];
		this.list.setWrap(wrapsRows(this.config.get(WRAP_ROWS_KEY), Platform.isPhone));
		const collapsed = normalizeCollapsed(this.config.get(COLLAPSED_KEY), this.query);
		this.openRows = [...new Map(visibleRows(groups, collapsed).map((r) => [taskKey(r.task), r])).values()];
		const collapse = (next: Collapsed) => {
			// Saved in the .base file, like the toolbar's settings, so each view keeps its own.
			this.config.set(COLLAPSED_KEY, savedCollapsed(next));
			this.render();
		};
		renderRows(this.statsEl, this.list, {
			collapsed,
			toggleGroup: (path) => collapse(toggleGroup(collapsed, path)),
			collapseAll: (all) => collapse(collapseAll(collapsed, all)),
			selection: this.selectionHooks(),
			tint: this.tint(today),
			hideTags: this.config.get(HIDE_TAGS_KEY) === true,
			waiting: this.waitingFor,
			groups,
			context: columnContext(tasksByPath, today),
			total: rows.length,
			columns,
			columnNames: columns.map((p) => this.config.getDisplayName(p)),
			taskColumns: [
				...TASK_COLUMNS.filter((c) => {
					const v = this.config.get(columnOptionKey(c.key));
					return typeof v === 'boolean' ? v : c.defaultOn;
				}),
				...this.fieldChoices.filter((f) => this.config.get(fieldOptionKey(f.key)) === true).map((f) => fieldColumn(f.key, f.label)),
			],
			totals: [
				...this.fieldChoices
					.filter((f) => this.config.get(totalOptionKey(f.key)) === true)
					.map((f) => ({ label: f.label, values: (r: ViewRow) => fieldValues(r.task, f.key) })),
				...this.totaledProperties().map((p) => ({ label: p.label, values: (r: ViewRow) => totalValues(r.entry.values.get(p.id)) })),
			],
			stats: this.index.lastStats,
			notes: this.noteCounts(tasksByPath),
			openTask: (path, line, newTab) => this.openTask(path, line, newTab),
			links: this.links,
			toggleTask: (task) => this.writer.toggle({ path: task.path, line: task.line, raw: task.raw }),
			tasksPluginAvailable: this.writer.tasksPluginAvailable(),
			touch: Platform.isMobile,
			editTask: async (task, edit) => {
				const filter = edit.kind === 'tags' ? await this.writer.tasksGlobalFilter() : undefined;
				const guarded = keepGlobalFilter(task.raw, edit, filter);
				if (guarded.kept.length) new Notice(`Tasklines: ${t('tagEdit.globalFilter', { tag: guarded.kept.join(' '), filter: filter ?? '' })}`, 8000);
				return guarded.edit ? this.writer.edit({ path: task.path, line: task.line, raw: task.raw }, guarded.edit) : false;
			},
			editText: (task) => this.editText(task),
			renderValue: (el, entry, prop) => {
				const value = entry.values.get(prop);
				if (value && !(value instanceof NullValue)) value.renderTo(el, this.app.renderContext);
			},
		});
	}
}

class TaskBoardView extends TaskViewBase {
	readonly type = BOARD_VIEW_TYPE;
	private board: TaskBoard;

	constructor(controller: QueryController, parentEl: HTMLElement, index: TaskIndex, writer: TaskWriter) {
		super(controller, parentEl, index, writer, { showGroup: false });
		this.board = new TaskBoard(this.rootEl, this.statsEl);
		this.rootEl.addClass('tasklines-board-view');
	}

	onunload(): void {
		super.onunload();
		this.board.destroy();
	}

	protected onQueryChange(q: TaskQuery): void {
		this.board.resetLimits();
		super.onQueryChange(q);
	}

	protected effectiveQuery(): TaskQuery {
		// Columns take the place of groups; a group saved from a list view must not apply.
		return { ...this.query, group: 'none', subgroup: 'none' };
	}

	protected draw(rows: ViewRow[], tasksByPath: Map<string, IndexedTask[]>, today: string): void {
		const field = normalizeBoardField(this.config.get(BOARD_FIELD_KEY));
		const sorted = applyQuery(rows, this.effectiveQuery(), today, this.shownText()).flatMap((g) => g.rows);
		this.shownRows = sorted;
		const columns = boardColumns(sorted, field, today);
		this.screenRows = [...new Map(columns.flatMap((c) => c.rows).map((r) => [taskKey(r.task), r])).values()];
		this.board.render({
			selection: this.selectionHooks(),
			tint: this.tint(today),
			hideTags: this.config.get(HIDE_TAGS_KEY) === true,
			waiting: this.waitingFor,
			columns,
			total: rows.length,
			today,
			field,
			stats: this.index.lastStats,
			notes: this.noteCounts(tasksByPath),
			openTask: (path, line, newTab) => this.openTask(path, line, newTab),
			links: this.links,
			toggleTask: (task) => this.writer.toggle({ path: task.path, line: task.line, raw: task.raw }),
			editText: (task) => this.editText(task),
			// Worked out when the move happens, so "Today" is today even after midnight.
			moveFor: (task, column) => moveFor(task, column, localDate(new Date())),
			move: (task, move, column) => this.move(task, move, column),
			showMenu: (anchor, ev, choices) => showMenu(anchor, ev, choices),
			tasksPluginAvailable: this.writer.tasksPluginAvailable(),
			touch: Platform.isMobile,
		});
	}

	private async move(task: IndexedTask, move: BoardMove, column: BoardColumn): Promise<boolean> {
		const target = { path: task.path, line: task.line, raw: task.raw };
		if (move.kind === 'blocked') {
			new Notice(`Tasklines: ${move.reason} ${t('notice.nothingChanged')}`);
			return false;
		}
		// Completing a recurring task may add its next occurrence, so it is not undoable here.
		if (move.kind === 'toggle') return this.writer.toggle(target, true);
		return editWithUndo(this.writer, task, move.edit, t('notice.movedTo', { place: column.label }));
	}
}

/** Make one edit and offer Undo in the notice (the same change "Undo last change" would undo). */
async function editWithUndo(writer: TaskWriter, task: IndexedTask, edit: TaskEdit, said: string, label?: string): Promise<boolean> {
	const entry = await writer.editLine({ path: task.path, line: task.line, raw: task.raw }, edit, label);
	if (entry === null) return false;
	const message = new DocumentFragment();
	message.createSpan({ text: `${said} ` });
	const undo = message.createEl('button', { text: t('common.undo'), cls: 'tasklines-notice-btn' });
	// Long enough to reach Undo on a phone.
	const notice = new Notice(message, 8000);
	undo.addEventListener('click', () => {
		notice.hide();
		void writer.undo(entry).then((outcome) => {
			if (!outcome) new Notice(`Tasklines: ${t('notice.alreadyUndone')}`, 8000);
			else if (outcome.restored < outcome.total) new Notice(`Tasklines: ${describeUndo(outcome)}`, 8000);
		});
	});
	return true;
}

class TaskTimelineView extends TaskViewBase {
	readonly type = TIMELINE_VIEW_TYPE;
	private timeline: TaskTimeline;
	private zoom: TimelineZoom | null = null;

	constructor(controller: QueryController, parentEl: HTMLElement, index: TaskIndex, writer: TaskWriter) {
		super(controller, parentEl, index, writer, { showGroup: true });
		this.timeline = new TaskTimeline(this.rootEl, this.statsEl);
		this.rootEl.addClass('tasklines-timeline-view');
	}

	onunload(): void {
		super.onunload();
		this.timeline.destroy();
		this.timeline.el.remove();
	}

	protected onQueryChange(q: TaskQuery): void {
		this.timeline.resetLimit();
		super.onQueryChange(q);
	}

	protected draw(rows: ViewRow[], _tasksByPath: Map<string, IndexedTask[]>, today: string): void {
		const groups = applyQuery(rows, this.query, today, this.shownText());
		const flat = groups.flatMap((g) => (g.subgroups ? g.subgroups.flatMap((sg) => sg.rows) : g.rows));
		this.shownRows = [...new Map(flat.map((r) => [taskKey(r.task), r])).values()];
		const drawn = groups.flatMap((g) => (g.subgroups ? g.subgroups.map((sg) => ({ ...sg, label: `${g.label} › ${sg.label}` })) : [g]));
		// Shift-click ranges follow the rows as drawn: group by group, subtasks under their parents.
		this.screenRows = screenOrder(drawn);
		this.timeline.render({
			selection: this.selectionHooks(),
			groups: drawn,
			today,
			// The view option sets the starting zoom; the buttons change it for this session only, like
			// the calendar's month buttons, so zooming doesn't rewrite the .base file.
			zoom: this.zoom ?? normalizeZoom(this.config.get(TIMELINE_ZOOM_KEY)),
			weekStart: moment.localeData().firstDayOfWeek(),
			locale: moment.locale(),
			total: rows.length,
			setZoom: (z) => {
				this.zoom = z;
				this.render();
			},
			openTask: (path, line, newTab) => this.openTask(path, line, newTab),
			links: this.links,
			editText: (task) => this.editText(task),
			tint: this.tint(today),
			hideTags: this.config.get(HIDE_TAGS_KEY) === true,
			waiting: this.waitingFor,
			touch: Platform.isMobile,
			changeDate: (task, edit, said) => editWithUndo(this.writer, task, edit, said),
			showMenu: (anchor, ev, choices) => showMenu(anchor, ev, choices),
			pickDate: (current) => new Promise((resolve) => new DatePickModal(this.app, current, resolve).open()),
			notify: (message) => new Notice(`Tasklines: ${message} ${t('notice.nothingChanged')}`, 8000),
		});
	}
}

class TaskCalendarView extends TaskViewBase {
	readonly type = CALENDAR_VIEW_TYPE;
	private calendar: TaskCalendar;

	constructor(controller: QueryController, parentEl: HTMLElement, index: TaskIndex, writer: TaskWriter) {
		super(controller, parentEl, index, writer, { showGroup: false });
		this.calendar = new TaskCalendar(this.rootEl, this.statsEl);
		this.rootEl.addClass('tasklines-calendar-view');
	}

	onunload(): void {
		super.onunload();
		this.calendar.el.remove();
	}

	protected onQueryChange(q: TaskQuery): void {
		this.calendar.resetLimits();
		super.onQueryChange(q);
	}

	protected bulkDateField(): CalendarField {
		return normalizeCalendarField(this.config.get(CALENDAR_FIELD_KEY));
	}

	protected effectiveQuery(): TaskQuery {
		// Days take the place of groups; a group saved from a list view must not apply.
		return { ...this.query, group: 'none', subgroup: 'none' };
	}

	protected draw(rows: ViewRow[], tasksByPath: Map<string, IndexedTask[]>, today: string): void {
		const field = normalizeCalendarDate(this.config.get(CALENDAR_FIELD_KEY));
		this.shownRows = applyQuery(rows, this.effectiveQuery(), today, this.shownText()).flatMap((g) => g.rows);
		// Day by day, as the month and the agenda show them; tasks with no real date last.
		const day = (r: ViewRow) => {
			const d = r.task[field];
			return d && isRealDate(d) ? d : '9999';
		};
		this.screenRows = this.shownRows.map((r, i) => ({ r, i })).sort((a, b) => (day(a.r) < day(b.r) ? -1 : day(a.r) > day(b.r) ? 1 : a.i - b.i)).map((x) => x.r);
		this.calendar.render({
			selection: this.selectionHooks(),
			tint: this.tint(today),
			hideTags: this.config.get(HIDE_TAGS_KEY) === true,
			waiting: this.waitingFor,
			rows: this.shownRows,
			total: rows.length,
			today,
			field,
			layout: calendarLayout(this.config),
			showAll: this.config.get(CALENDAR_SHOW_ALL_KEY) === true,
			weekStart: moment.localeData().firstDayOfWeek(),
			// Month and day names in the words' language; English keeps the system's date style.
			locale: currentLanguage() === 'en' ? undefined : moment.locale(),
			stats: this.index.lastStats,
			notes: this.noteCounts(tasksByPath),
			openTask: (path, line, newTab) => this.openTask(path, line, newTab),
			links: this.links,
			toggleTask: (task) => this.writer.toggle({ path: task.path, line: task.line, raw: task.raw }),
			editText: (task) => this.editText(task),
			move: (task, date, label) => {
				const edit = isMovable(field) ? moveToDate(task, field, date) : null;
				return edit ? editWithUndo(this.writer, task, edit, t('notice.movedTo', { place: label })) : Promise.resolve(false);
			},
			showMenu: (anchor, ev, choices) => showMenu(anchor, ev, choices),
			pickDate: (current) => new Promise((resolve) => new DatePickModal(this.app, current, resolve).open()),
			tasksPluginAvailable: this.writer.tasksPluginAvailable(),
			touch: Platform.isMobile,
			phone: Platform.isPhone,
		});
	}
}

/**
 * "Edit text": the task's description in one field, with Save and Cancel. The text is checked
 * against the line as it is typed, so a change that would be refused says why before saving.
 */
class TextEditModal extends Modal {
	private task: IndexedTask;
	private globalFilter: string | undefined;
	private done: (text: string) => void;

	constructor(app: Plugin['app'], task: IndexedTask, globalFilter: string | undefined, done: (text: string) => void) {
		super(app);
		this.task = task;
		this.globalFilter = globalFilter;
		this.done = done;
	}

	onOpen(): void {
		this.setTitle(t('modal.editText.title'));
		const parsed = parseTaskLine(this.task.raw);
		const input = this.contentEl.createEl('input', { type: 'text', cls: 'tasklines-text-edit', attr: { 'aria-label': t('modal.editText.field'), enterkeyhint: 'done' } });
		input.value = this.task.text;
		const error = this.contentEl.createDiv({ cls: 'tasklines-date-error', attr: { role: 'alert' } });
		// Saving is still allowed: dropping the filter may be what the user wants.
		const warning = this.contentEl.createDiv({ cls: 'tasklines-text-warning', attr: { role: 'status' } });
		this.contentEl.createDiv({ cls: 'setting-item-description', text: t('modal.editText.hint') });
		const buttons = this.contentEl.createDiv({ cls: 'modal-button-container' });
		const save = buttons.createEl('button', { text: t('common.save'), cls: 'mod-cta' });
		const cancel = buttons.createEl('button', { text: t('common.cancel') });
		const problem = () => (parsed ? textEditProblem(this.task.raw, parsed, input.value) : t('modal.editText.notATask'));
		// A line the text can't be edited on says so straight away, with nothing to type.
		const blocked = parsed ? textEditProblem(this.task.raw, parsed, this.task.text || 'x') : t('modal.editText.notATask');
		const check = () => {
			const why = blocked ?? problem();
			save.disabled = why !== null;
			error.setText(why ?? '');
			warning.setText(!why && parsed ? (textEditWarning(this.task.raw, parsed, input.value, this.globalFilter) ?? '') : '');
		};
		const commit = () => {
			if (blocked ?? problem()) return check();
			const value = input.value.trim();
			this.close();
			if (value !== this.task.text) this.done(value);
		};
		input.addEventListener('input', check);
		save.addEventListener('click', commit);
		cancel.addEventListener('click', () => this.close());
		input.addEventListener('keydown', (ev) => {
			if (ev.key === 'Enter') {
				ev.preventDefault();
				commit();
			}
		});
		if (blocked) input.disabled = true;
		check();
		window.setTimeout(() => {
			input.focus();
			input.select();
		}, 0);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** "Pick a date…": a date field with Save and Cancel. Resolves undefined when cancelled. */
class DatePickModal extends Modal {
	private value: string | undefined;
	private done: (date: string | undefined) => void;
	private result: string | undefined;

	constructor(app: Plugin['app'], value: string | undefined, done: (date: string | undefined) => void) {
		super(app);
		this.value = value;
		this.done = done;
	}

	onOpen(): void {
		this.setTitle(t('modal.pickDate.title'));
		const input = this.contentEl.createEl('input', { type: 'date', cls: 'tasklines-date-pick', attr: { 'aria-label': t('modal.pickDate.field'), min: '1000-01-01', max: '9999-12-31' } });
		input.value = this.value ?? '';
		const error = this.contentEl.createDiv({ cls: 'tasklines-date-error', attr: { role: 'alert' } });
		const buttons = this.contentEl.createDiv({ cls: 'modal-button-container' });
		const save = buttons.createEl('button', { text: t('common.save'), cls: 'mod-cta' });
		const cancel = buttons.createEl('button', { text: t('common.cancel') });
		const valid = () => isRealDate(input.value);
		const check = () => {
			save.disabled = !valid();
			error.setText(input.value && !valid() ? t('modal.pickDate.incomplete') : '');
		};
		const commit = () => {
			if (!valid()) {
				error.setText(t('modal.pickDate.incomplete'));
				return;
			}
			this.result = input.value;
			this.close();
		};
		input.addEventListener('input', check);
		input.addEventListener('change', check);
		save.addEventListener('click', commit);
		cancel.addEventListener('click', () => this.close());
		input.addEventListener('keydown', (ev) => {
			if (ev.key === 'Enter') {
				ev.preventDefault();
				commit();
			}
		});
		check();
		window.setTimeout(() => input.focus(), 0);
	}

	onClose(): void {
		this.contentEl.empty();
		this.done(this.result);
	}
}

/** "Add tag…" / "Remove tag…": one tag, with the known ones offered. Resolves the tag as written (`#tag`), or undefined. */
class TagPickModal extends Modal {
	private mode: 'add' | 'remove';
	private known: string[];
	private done: (tag: string | undefined) => void;
	private result: string | undefined;

	constructor(app: Plugin['app'], mode: 'add' | 'remove', known: string[], done: (tag: string | undefined) => void) {
		super(app);
		this.mode = mode;
		this.known = known;
		this.done = done;
	}

	onOpen(): void {
		this.setTitle(t(this.mode === 'add' ? 'modal.tag.addTitle' : 'modal.tag.removeTitle'));
		const listId = `tasklines-tags-${Date.now()}`;
		const input = this.contentEl.createEl('input', { type: 'text', cls: 'tasklines-tag-pick', attr: { 'aria-label': t('modal.tag.field'), placeholder: '#tag', list: listId, spellcheck: 'false', autocapitalize: 'off' } });
		const list = this.contentEl.createEl('datalist', { attr: { id: listId } });
		for (const tag of this.known) list.createEl('option', { value: tag });
		if (this.mode === 'remove' && this.known.length === 1) input.value = this.known[0] ?? '';
		const error = this.contentEl.createDiv({ cls: 'tasklines-date-error', attr: { role: 'alert' } });
		const buttons = this.contentEl.createDiv({ cls: 'modal-button-container' });
		const save = buttons.createEl('button', { text: t(this.mode === 'add' ? 'bulkBar.addTag' : 'bulkBar.removeTag').replace(/…$/, ''), cls: 'mod-cta' });
		const cancel = buttons.createEl('button', { text: t('common.cancel') });
		const check = () => {
			const ok = normalizeTag(input.value) !== null;
			save.disabled = !ok;
			error.setText(input.value.trim() && !ok ? t('tagEdit.invalid', { tag: input.value.trim() }) : '');
			return ok;
		};
		const commit = () => {
			if (!check()) return;
			this.result = normalizeTag(input.value) ?? undefined;
			this.close();
		};
		input.addEventListener('input', check);
		save.addEventListener('click', commit);
		cancel.addEventListener('click', () => this.close());
		input.addEventListener('keydown', (ev) => {
			if (ev.key === 'Enter') {
				ev.preventDefault();
				commit();
			}
		});
		check();
		window.setTimeout(() => input.focus(), 0);
	}

	onClose(): void {
		this.contentEl.empty();
		this.done(this.result);
	}
}

function showMenu(anchor: HTMLElement, ev: MouseEvent, choices: MenuChoice[]): void {
	const menu = new Menu();
	for (const c of choices) menu.addItem((item) => item.setTitle(c.label).setDisabled(c.disabled ?? false).onClick((e) => c.run(e)));
	// A keyboard "click" has no pointer position: open under the button instead.
	if (ev.detail > 0) return void menu.showAtMouseEvent(ev);
	const rect = anchor.getBoundingClientRect();
	menu.showAtPosition({ x: rect.left, y: rect.bottom }, anchor.ownerDocument);
}

/** Lookups for computed columns, built from all tasks in the base (before task filters). */
function columnContext(tasksByPath: Map<string, IndexedTask[]>, today: string): ColumnContext {
	const byLine = new Map<string, Map<number, IndexedTask>>();
	const progress = new Map<string, { done: number; total: number }>();
	for (const [path, tasks] of tasksByPath) {
		byLine.set(path, new Map(tasks.map((t) => [t.line, t])));
		const s = summarize(tasks.map((task) => ({ task })), today);
		progress.set(path, { done: s.done, total: s.open + s.done });
	}
	return {
		today,
		taskAt: (path, line) => byLine.get(path)?.get(line),
		noteProgress: (path) => progress.get(path) ?? { done: 0, total: 0 },
	};
}

function snapshotEntry(entry: BasesEntry, props: Iterable<BasesPropertyId>): RowSource {
	const values = new Map<string, Value | null>();
	for (const prop of props) values.set(prop, entry.getValue(prop));
	return { file: entry.file, values };
}

/** Display text for sorting and grouping; null and missing values become ''. */
function valueText(v: Value | null | undefined): string {
	if (!v || v instanceof NullValue) return '';
	return v.toString();
}

/** A property's value for totals: exact numbers and durations, else its text. A list's items count one by one, as a repeated field's do. */
function totalValues(v: Value | null | undefined): TotalValue[] {
	if (v instanceof ListValue) return Array.from({ length: v.length() }, (_, i) => totalValues(v.get(i))).flat();
	// A duration's own text is rounded for reading: 90 minutes say "2 hours".
	if (v instanceof DurationValue) return [{ seconds: v.getMilliseconds() / 1000 }];
	if (v instanceof NumberValue) return [Number(v.toString())];
	return [valueText(v)];
}

const taskKey = (t: { path: string; line: number }) => `${t.path}\n${t.line}`;

/** Ask before a large batch, or one that can't be fully undone. Resolves true to go ahead. */
function confirmModal(app: Plugin['app'], text: string, verb: string): Promise<boolean> {
	return new Promise((resolve) => {
		let answered = false;
		const modal = new (class extends Modal {
			onOpen(): void {
				this.setTitle(t('modal.confirmBulk.title'));
				this.contentEl.createEl('p', { text });
				const buttons = this.contentEl.createDiv({ cls: 'modal-button-container' });
				const go = buttons.createEl('button', { text: verb, cls: 'mod-cta' });
				const cancel = buttons.createEl('button', { text: t('common.cancel') });
				go.addEventListener('click', () => {
					answered = true;
					this.close();
				});
				cancel.addEventListener('click', () => this.close());
				window.setTimeout(() => go.focus(), 0);
			}
			onClose(): void {
				this.contentEl.empty();
				resolve(answered);
			}
		})(app);
		modal.open();
	});
}
