import { FileView, normalizePath, Notice, TFile, TFolder, type Plugin, type WorkspaceLeaf } from 'obsidian';
import { folderBaseContent, folderBasePath, NOTE_BASE_PATH, noteBaseContent } from './folder-base.ts';
import { t } from './i18n.ts';

/** "New task base" for the current note's folder (command) or any folder (file menu). */
export function registerFolderBaseCommand(plugin: Plugin): void {
	const { app } = plugin;
	plugin.addCommand({
		id: 'create-folder-task-base',
		name: t('command.folderBase'),
		checkCallback: (checking: boolean) => {
			const folder = app.workspace.getActiveFile()?.parent;
			if (!folder) return false;
			if (!checking) void create(plugin, folder);
			return true;
		},
	});
	plugin.addCommand({
		id: 'show-note-tasks-in-sidebar',
		name: t('command.noteBase'),
		callback: () => void showNoteBase(plugin),
	});
	plugin.registerEvent(
		app.workspace.on('file-menu', (menu, file) => {
			if (!(file instanceof TFolder)) return;
			menu.addItem((item) =>
				item
					.setTitle(t('folderBase.menu'))
					.setIcon('list-checks')
					.setSection('action-primary')
					.onClick(() => void create(plugin, file)),
			);
		}),
	);
}

async function create(plugin: Plugin, folder: TFolder): Promise<void> {
	const { app } = plugin;
	const taken = new Set(app.vault.getAllLoadedFiles().map((f) => f.path.toLowerCase()));
	const path = normalizePath(folderBasePath(folder.path, (p) => taken.has(normalizePath(p).toLowerCase())));
	try {
		const file = await app.vault.create(path, folderBaseContent(folder.path));
		new Notice(`Tasklines: ${t('folderBase.created', { name: file.name })}`);
		if (file instanceof TFile) await app.workspace.getLeaf('tab').openFile(file);
	} catch (err) {
		new Notice(`Tasklines: ${t('notice.couldNotCreate', { path, error: err instanceof Error ? err.message : String(err) })}`);
	}
}

/** Opens the current note's tasks in the right sidebar, creating the base the first time. */
async function showNoteBase(plugin: Plugin): Promise<void> {
	const { app } = plugin;
	const path = normalizePath(NOTE_BASE_PATH);
	let shown: WorkspaceLeaf | null = null;
	app.workspace.iterateAllLeaves((leaf) => {
		if (!shown && leaf.view instanceof FileView && leaf.view.file?.path === path) shown = leaf;
	});
	if (shown) {
		await app.workspace.revealLeaf(shown);
		return;
	}
	let file = app.vault.getFileByPath(path);
	if (!file) {
		try {
			file = await app.vault.create(path, noteBaseContent());
			new Notice(`Tasklines: ${t('noteBase.created', { name: file.name })}`);
		} catch (err) {
			new Notice(`Tasklines: ${t('notice.couldNotCreate', { path, error: err instanceof Error ? err.message : String(err) })}`);
			return;
		}
	}
	const leaf = app.workspace.getRightLeaf(false);
	if (!leaf) return;
	await leaf.openFile(file);
	await app.workspace.revealLeaf(leaf);
}
