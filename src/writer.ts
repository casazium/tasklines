// Writes task changes back to notes. The only code that modifies existing lines, and
// only through Vault.process (atomic read-modify-write). What to write is decided by the
// pure functions in writeback.ts and edit.ts; this file adds Obsidian I/O and notices.

import { Notice, TFile, type App } from 'obsidian';
import { checkedWrite, FAILURE_TEXT, toggleCompute, type Compute, type TaskTarget, type TasksToggle, type WriteResult } from './checked-write.ts';
import type { TaskEdit } from './edit.ts';
import type { TaskIndex } from './indexer.ts';
import type { TasklinesSettings } from './settings.ts';
import { localDate } from './view.ts';
import { editInContent, insertTaskInContent, replaceLineInContent, type NewTask, type ToggleOptions } from './writeback.ts';

export type { TaskTarget, WriteResult } from './checked-write.ts';

type TasksApi = { executeToggleTaskDoneCommand?: TasksToggle };

/** Settings read once per batch, so each task in it does not re-read them. */
export interface BatchContext {
	today: string;
	tasksGlobalFilter: string | undefined;
}

/** One step of a batch: an edit, or the checkbox's toggle (which must end done). */
export type BatchOp = { kind: 'edit'; edit: TaskEdit } | { kind: 'toggle' };

export class TaskWriter {
	private pending = new Set<string>();

	constructor(
		private app: App,
		private index: TaskIndex,
		private settings: TasklinesSettings,
	) {}

	/** The Tasks plugin's toggle function, if Tasks is enabled, new enough and allowed. */
	private tasksToggle(): TasksApi['executeToggleTaskDoneCommand'] | undefined {
		if (!this.settings.useTasksPlugin) return undefined;
		// `app.plugins` is not in the public typings; Tasks documents this access path.
		const plugins = (this.app as unknown as { plugins?: { plugins?: Record<string, { apiV1?: TasksApi } | undefined> } }).plugins;
		const fn = plugins?.plugins?.['obsidian-tasks-plugin']?.apiV1?.executeToggleTaskDoneCommand;
		return typeof fn === 'function' ? fn : undefined;
	}

	/** The Tasks plugin's global filter (from its saved settings), or undefined if none. */
	private async tasksGlobalFilter(): Promise<string | undefined> {
		const plugins = (this.app as unknown as { plugins?: { plugins?: Record<string, { loadData?: () => Promise<unknown> } | undefined> } }).plugins;
		try {
			const data = (await plugins?.plugins?.['obsidian-tasks-plugin']?.loadData?.()) as { globalFilter?: unknown } | null | undefined;
			const filter = typeof data?.globalFilter === 'string' ? data.globalFilter.trim() : '';
			return filter || undefined;
		} catch {
			return undefined;
		}
	}

	tasksPluginAvailable(): boolean {
		return this.tasksToggle() !== undefined;
	}

	private options(): ToggleOptions {
		const tasks = this.tasksToggle();
		return {
			today: localDate(new Date()),
			completionDate: this.settings.completionDate,
			plainGetsEmojiDate: tasks !== undefined,
			newFieldFormat: this.settings.newFieldFormat,
		};
	}

	/** Toggle one task done/open. Returns true if the note was changed. */
	async toggle(target: TaskTarget, expectDone = false): Promise<boolean> {
		const tasks = this.tasksToggle();
		const tasksGlobalFilter = tasks ? await this.tasksGlobalFilter() : undefined;
		return (await this.runDetailed(target, toggleCompute(target, expectDone, tasks, tasksGlobalFilter, this.options()), false)).status === 'written';
	}

	/** Read once before a batch: today's date and the Tasks global filter. */
	async batchContext(): Promise<BatchContext> {
		return { today: localDate(new Date()), tasksGlobalFilter: this.tasksToggle() ? await this.tasksGlobalFilter() : undefined };
	}

	/**
	 * One step of a batch, quietly: no notice and no re-index on refusal (the caller reports the
	 * whole batch and refreshes the notes it touched). Same checks as any single write.
	 */
	async applyStep(target: TaskTarget, op: BatchOp, ctx: BatchContext): Promise<WriteResult> {
		const opts: ToggleOptions = { ...this.options(), today: ctx.today };
		if (op.kind === 'toggle') return this.runDetailed(target, toggleCompute(target, true, this.tasksToggle(), ctx.tasksGlobalFilter, opts), true);
		return this.runDetailed(target, (data) => editInContent(data, target, op.edit, opts), true);
	}

	/** Undo of one batch step, quietly; refuses unless the line is still what the batch wrote. */
	async restoreQuiet(target: TaskTarget, original: string): Promise<WriteResult> {
		return this.runDetailed(target, (data) => replaceLineInContent(data, target, original), true);
	}

	/** Re-index notes after a quiet batch, so views show what is really there. */
	refresh(paths: Iterable<string>): void {
		for (const path of new Set(paths)) {
			const file = this.app.vault.getAbstractFileByPath(path);
			if (file instanceof TFile) this.index.invalidate(file);
		}
	}

	/** Plain words for a refusal reason. */
	describe(reason: string): string {
		return FAILURE_TEXT[reason] ?? reason;
	}

	/** Change one field (status, date or priority) of one task. */
	async edit(target: TaskTarget, edit: TaskEdit): Promise<boolean> {
		return (await this.editLine(target, edit)) !== null;
	}

	/** Like edit(), but resolves to the line as written (for undo), or null if nothing changed. */
	async editLine(target: TaskTarget, edit: TaskEdit): Promise<string | null> {
		const opts = this.options();
		const r = await this.runDetailed(target, (data) => editInContent(data, target, edit, opts), false);
		return r.status === 'written' ? (r.lines[0] ?? null) : null;
	}

	/**
	 * Put a line back as it was (undo of a board move). Only if the line is still exactly what
	 * the move wrote; otherwise it refuses like any other change.
	 */
	async restore(target: TaskTarget, original: string): Promise<boolean> {
		return this.run(target, (data) => replaceLineInContent(data, target, original));
	}

	/**
	 * Add a task to a note, after its last task (so it joins that list) or at the end if the
	 * note has none. The anchor task is verified like any edit before the line is inserted.
	 */
	async add(path: string, task: NewTask): Promise<boolean> {
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			new Notice('Tasklines: that note no longer exists.');
			return false;
		}
		const tasks = (await this.index.tasksFor([file])).get(path) ?? [];
		const last = tasks.reduce<(typeof tasks)[number] | undefined>((a, t) => (!a || t.line > a.line ? t : a), undefined);
		const anchor = last ? { path, line: last.line, raw: last.raw } : null;
		const opts = this.options();
		const target = anchor ?? { path, line: -1, raw: '' };
		return this.run(target, (data) => insertTaskInContent(data, anchor, task, opts));
	}

	private async run(target: TaskTarget, compute: Compute): Promise<boolean> {
		return (await this.runDetailed(target, compute, false)).status === 'written';
	}

	/** One checked write (see checked-write.ts). Quiet: no notices and no re-index; the caller reports. */
	private async runDetailed(target: TaskTarget, compute: Compute, quiet: boolean): Promise<WriteResult> {
		const found = this.app.vault.getAbstractFileByPath(target.path);
		const file = found instanceof TFile ? found : null;
		const note = file && { read: () => this.app.vault.read(file), process: (fn: (data: string) => string) => this.app.vault.process(file, fn) };
		const result = await checkedWrite(note, target, this.pending, compute);
		if (quiet) return result;
		if (result.status === 'refused' && file) this.refuse(file, result.message, target.line);
		else if (result.status === 'missing' || result.status === 'error') new Notice(`Tasklines: ${result.message} Nothing was changed.`);
		return result;
	}

	private refuse(file: TFile, text: string, line: number): false {
		const message = new DocumentFragment();
		message.createDiv({ text: `Tasklines: ${text} Nothing was changed.` });
		// Offer the editor, where the Tasks plugin's own handling runs, one click away.
		if (line >= 0) {
			const open = message.createEl('button', { text: 'Open at line', cls: 'mod-cta tasklines-notice-btn' });
			open.addEventListener('click', () => {
				void this.app.workspace.getLeaf(false).openFile(file, { eState: { line } });
			});
		}
		new Notice(message, 10000);
		// Re-index the note so the view shows what is really there now.
		this.index.invalidate(file);
		return false;
	}
}
