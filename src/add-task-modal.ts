import { App, Modal, Setting } from 'obsidian';
import { PRIORITY_LABELS, PRIORITY_ORDER } from './query.ts';
import type { Priority } from './parser.ts';
import type { NewTask } from './writeback.ts';
import { t } from './i18n.ts';

export interface NoteChoice {
	path: string;
	label: string;
}

/** Small form: task text, target note, optional due date and priority. */
export class AddTaskModal extends Modal {
	private task: NewTask = { text: '' };
	private path: string;

	constructor(
		app: App,
		private notes: NoteChoice[],
		defaultPath: string,
		private onSubmit: (path: string, task: NewTask) => void,
	) {
		super(app);
		this.path = defaultPath;
	}

	onOpen(): void {
		const { contentEl } = this;
		this.setTitle(t('addTask.title'));

		const submit = () => {
			if (!this.task.text.trim()) return;
			this.close();
			this.onSubmit(this.path, this.task);
		};

		new Setting(contentEl).setName(t('addTask.task')).addText((field) => {
			field.setPlaceholder(t('addTask.placeholder')).onChange((v) => (this.task.text = v));
			// The phone keyboard's action key then says Done and adds the task, which the
			// keyboard would otherwise hide.
			field.inputEl.setAttr('enterkeyhint', 'done');
			field.inputEl.addEventListener('keydown', (ev) => {
				if (ev.key === 'Enter') {
					ev.preventDefault();
					submit();
				}
			});
			window.setTimeout(() => field.inputEl.focus(), 0);
		});
		new Setting(contentEl)
			.setName(t('addTask.note'))
			.setDesc(t('addTask.noteHint'))
			.addDropdown((d) => {
				for (const n of this.notes) d.addOption(n.path, n.label);
				d.setValue(this.path).onChange((v) => (this.path = v));
			});
		new Setting(contentEl).setName(t('addTask.due')).addText((field) => {
			field.inputEl.type = 'date';
			field.onChange((v) => (this.task.due = v || undefined));
		});
		new Setting(contentEl).setName(t('addTask.priority')).addDropdown((d) => {
			for (const p of PRIORITY_ORDER) d.addOption(p, PRIORITY_LABELS[p]);
			d.setValue('none').onChange((v) => (this.task.priority = v as Priority));
		});
		new Setting(contentEl).addButton((b) => b.setButtonText(t('addTask.add')).setCta().onClick(submit));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
