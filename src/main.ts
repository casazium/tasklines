import { getLanguage, Notice, Plugin, TAbstractFile } from 'obsidian';
import { registerTasklinesView, reopenBasesShowingErrors } from './bases-adapter.ts';
import { TaskIndex } from './indexer.ts';
import { registerDebugCommand } from './debug-command.ts';
import { registerFolderBaseCommand } from './folder-base-command.ts';
import { registerMigrateCommand } from './migrate-command.ts';
import { applyStatusSetting, DEFAULT_SETTINGS, excludedFolders, TasklinesSettingTab, type TasklinesSettings } from './settings.ts';
import { describeUndo } from './undo-history.ts';
import { TaskWriter } from './writer.ts';
import { languageFor, setLanguage, t } from './i18n.ts';

export default class TasklinesPlugin extends Plugin {
	private index!: TaskIndex;
	private taskSettings: TasklinesSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		const saved = (await this.loadData()) as Partial<TasklinesSettings> | null;
		Object.assign(this.taskSettings, saved ?? {});
		// Before anything shows words: view names, commands and settings are read in this language.
		setLanguage(languageFor(this.taskSettings.language, getLanguage()));
		applyStatusSetting(this.taskSettings);
		this.index = new TaskIndex(this.app, () => excludedFolders(this.taskSettings));
		this.addSettingTab(
			new TasklinesSettingTab(this.app, this, this.taskSettings, async () => {
				await this.saveData(this.taskSettings);
				this.index.refreshAll(); // statuses or exclusions may change what views show
			}),
		);

		const writer = new TaskWriter(this.app, this.index, this.taskSettings);

		// Drop cached tasks when files change. Bases itself calls onDataUpdated afterwards,
		// which re-indexes only the invalidated files (others hit the mtime cache).
		// Use metadataCache 'changed' rather than vault 'modify': on 'modify' the list-item
		// positions may still be stale, and we would cache them under the new mtime.
		const drop = (file: TAbstractFile, oldPath?: string) => this.index.invalidate(file, oldPath);
		this.registerEvent(this.app.metadataCache.on('changed', (f) => drop(f)));
		this.registerEvent(this.app.vault.on('delete', (f) => drop(f)));
		this.registerEvent(
			this.app.vault.on('rename', (f, oldPath) => {
				drop(f, oldPath);
				writer.history.rename(oldPath, f.path);
			}),
		);

		// Undo from anywhere, with a hotkey of the user's choosing: the notice's Undo button closes
		// after a few seconds, which keyboard and screen-reader users can't always reach in time.
		this.addCommand({
			id: 'undo-last-change',
			name: t('command.undo'),
			callback: () => {
				void writer.undo().then((outcome) => new Notice(`Tasklines: ${describeUndo(outcome)}`, 8000));
			},
		});

		registerMigrateCommand(this);
		registerFolderBaseCommand(this);
		registerDebugCommand(this, this.taskSettings);

		if (!registerTasklinesView(this, this.index, writer)) {
			new Notice(t('notice.needsBases'));
		} else if (this.app.workspace.layoutReady) {
			// Turned on after startup: bases already open may show "Unknown view type".
			// Redraw them once onload has returned and the views are in place.
			window.setTimeout(() => {
				reopenBasesShowingErrors(this).catch((e: unknown) => console.error('Tasklines: could not redraw open bases', e));
			}, 0);
		}
	}
}
