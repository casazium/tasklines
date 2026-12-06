import { App, normalizePath, PluginSettingTab, type Plugin, type Setting, type SettingDefinitionItem, type TextAreaComponent } from 'obsidian';
import type { FieldFormat } from './edit.ts';
import { configureStatuses, DEFAULT_STATUSES, formatStatusSetting, parseStatusSetting } from './parser.ts';
import type { CompletionDate } from './writeback.ts';
import { t, type LanguageSetting } from './i18n.ts';

export interface TasklinesSettings {
	completionDate: CompletionDate;
	useTasksPlugin: boolean;
	/** Style for dates or priority added to a task line that has no metadata yet. */
	newFieldFormat: FieldFormat;
	/** One status per line: `char | name | kind`. */
	statuses: string;
	/** Folders whose notes are never indexed, one per line. */
	excludeFolders: string;
	/** 'auto' follows Obsidian's language; 'en' always shows English. Read once, when the plugin loads. */
	language: LanguageSetting;
}

export const DEFAULT_SETTINGS: TasklinesSettings = {
	completionDate: 'auto',
	useTasksPlugin: true,
	newFieldFormat: 'tasks-emoji',
	statuses: formatStatusSetting(DEFAULT_STATUSES),
	excludeFolders: '',
	language: 'auto',
};

/** Apply settings that affect parsing. Call on load and after each change. */
export function applyStatusSetting(settings: TasklinesSettings): string[] {
	const { defs, errors } = parseStatusSetting(settings.statuses);
	configureStatuses(defs.length ? defs : DEFAULT_STATUSES);
	return errors;
}

export function excludedFolders(settings: TasklinesSettings): string[] {
	return settings.excludeFolders
		.split(/\r?\n/)
		.map((f) => (f.trim() ? normalizePath(f.trim()) : ''))
		.filter(Boolean);
}

export class TasklinesSettingTab extends PluginSettingTab {
	private settings: TasklinesSettings;
	private save: () => Promise<void>;

	constructor(app: App, plugin: Plugin, settings: TasklinesSettings, save: () => Promise<void>) {
		super(app, plugin);
		this.settings = settings;
		this.save = save;
	}

	// Declarative settings (Obsidian 1.13+): Obsidian renders them and indexes them for settings search.
	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				type: 'group',
				heading: t('settings.completing'),
				items: [
					{
						name: t('settings.completionDate'),
						desc: t('settings.completionDateDesc'),
						control: { type: 'toggle', key: 'completionDate' },
					},
					{
						name: t('settings.useTasks'),
						desc: t('settings.useTasksDesc'),
						control: { type: 'toggle', key: 'useTasksPlugin' },
					},
				],
			},
			{
				type: 'group',
				heading: t('settings.editing'),
				items: [
					{
						name: t('settings.fieldStyle'),
						desc: t('settings.fieldStyleDesc'),
						control: { type: 'dropdown', key: 'newFieldFormat', options: { 'tasks-emoji': t('settings.fieldStyle.emoji'), dataview: t('settings.fieldStyle.dataview') } },
					},
					{
						name: t('settings.statuses'),
						desc: t('settings.statusesDesc'),
						aliases: ['custom statuses', 'checkbox characters'],
						render: (setting) => this.renderStatuses(setting),
					},
				],
			},
			{
				type: 'group',
				heading: t('settings.indexing'),
				items: [
					{
						name: t('settings.excluded'),
						desc: t('settings.excludedDesc'),
						control: { type: 'textarea', key: 'excludeFolders', rows: 4, placeholder: 'Templates\narchive/2024' },
					},
				],
			},
			{
				type: 'group',
				heading: t('settings.languageGroup'),
				items: [
					{
						name: t('settings.language'),
						desc: t('settings.languageDesc'),
						control: { type: 'dropdown', key: 'language', options: { auto: t('settings.language.auto'), en: t('settings.language.en') } },
					},
				],
			},
		];
	}

	getControlValue(key: string): unknown {
		// The completion date is stored as 'auto' | 'off' but shown as a toggle.
		if (key === 'completionDate') return this.settings.completionDate === 'auto';
		return this.settings[key as keyof TasklinesSettings];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === 'completionDate') this.settings.completionDate = value ? 'auto' : 'off';
		else if (key === 'useTasksPlugin') this.settings.useTasksPlugin = Boolean(value);
		else if (key === 'newFieldFormat') this.settings.newFieldFormat = value as FieldFormat;
		else if (key === 'language') this.settings.language = value === 'en' ? 'en' : 'auto';
		else if (key === 'excludeFolders') this.settings.excludeFolders = typeof value === 'string' ? value : '';
		await this.save();
	}

	/** The statuses box: a tall text area, problems shown as you type, and a reset button. */
	private renderStatuses(setting: Setting): void {
		setting.setClass('tasklines-setting-stacked');
		const errorsEl = setting.descEl.createDiv({ cls: 'mod-warning' });
		const showErrors = (errors: string[]) => errorsEl.setText(errors.join(' '));
		let area: TextAreaComponent | null = null;
		setting.addTextArea((box) => {
			area = box;
			box.inputEl.rows = 10;
			box.inputEl.addClass('tasklines-status-setting');
			box.setValue(this.settings.statuses).onChange(async (v) => {
				this.settings.statuses = v;
				showErrors(applyStatusSetting(this.settings));
				await this.save();
			});
		});
		setting.addExtraButton((b) =>
			b
				.setIcon('reset')
				.setTooltip(t('settings.restoreDefaults'))
				.onClick(async () => {
					this.settings.statuses = DEFAULT_SETTINGS.statuses;
					showErrors(applyStatusSetting(this.settings));
					area?.setValue(this.settings.statuses);
					await this.save();
				}),
		);
		showErrors(parseStatusSetting(this.settings.statuses).errors);
	}
}
