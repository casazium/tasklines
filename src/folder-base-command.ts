import { normalizePath, Notice, TFile, TFolder, type Plugin } from 'obsidian';
import { folderBaseContent, folderBasePath } from './folder-base.ts';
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
