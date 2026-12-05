// A ready-made .base file for one folder's tasks: a list, two boards and a calendar.
// Pure: no Obsidian runtime, so tests can check the file it writes.

/**
 * Where the new base goes: inside the folder, named after it, never over an existing file.
 * `exists` should ignore case: on macOS and Windows `a.base` and `A.base` are one file.
 */
export function folderBasePath(folder: string, exists: (path: string) => boolean): string {
	const dir = folder === '/' ? '' : folder.replace(/\/+$/, '');
	const name = dir ? (dir.split('/').pop() ?? dir).trim() : '';
	const stem = `${dir ? `${dir}/` : ''}${name ? `${name} tasks` : 'Tasks'}`;
	let path = `${stem}.base`;
	for (let n = 2; exists(path); n++) path = `${stem} ${n}.base`;
	return path;
}

/** The .base file for `folder` ('' or '/' for the whole vault). */
export function folderBaseContent(folder: string): string {
	const dir = folder === '/' ? '' : folder.replace(/\/+$/, '');
	const y = (s: string) => JSON.stringify(s);
	const out: string[] = [`# Created by Tasklines for ${dir ? `the folder ${y(dir)} and its subfolders` : 'the whole vault'}.`];
	if (dir) out.push('filters:', '  and:', `    - ${y(`file.inFolder(${y(dir)})`)}`);
	out.push(
		'views:',
		'  - type: tasklines',
		'    name: Open tasks',
		'    order:',
		'      - file.name',
		'    taskQuery:',
		'      statuses: [todo, in-progress, other]',
		'      sort:',
		'        - key: due',
		'          desc: false',
		'      group: note',
		'  - type: tasklines-board',
		'    name: Board',
		'    boardField: status',
		'    taskQuery:',
		'      doneWithinDays: 14',
		'  - type: tasklines-board',
		'    name: Urgent and important',
		'    boardField: eisenhower',
		'    taskQuery:',
		'      statuses: [todo, in-progress, other]',
		'  - type: tasklines-calendar',
		'    name: Calendar',
		'    calendarField: due',
	);
	return out.join('\n') + '\n';
}

/** Where "Show this note's tasks in the sidebar" keeps its base. Reused, never numbered. */
export const NOTE_BASE_PATH = 'Tasks in this note.base';

/**
 * The base for the current note's tasks. Bases reads `this` as the note that has the base
 * embedded or, in a sidebar, the active note, so one file follows whichever note is open.
 * The first view drops the toolbar to fit a narrow sidebar; the second keeps it for New task.
 */
export function noteBaseContent(): string {
	return [
		'# Created by Tasklines: the tasks of the note you have open. Show it in the sidebar,',
		'# or embed it in a note (or a template) to list that note\'s tasks.',
		'filters:',
		'  and:',
		'    - file.path == this.file.path',
		'views:',
		'  - type: tasklines',
		'    name: Open tasks',
		'    showToolbar: false',
		'    taskQuery:',
		'      statuses: [todo, in-progress, other]',
		'      group: none',
		'  - type: tasklines',
		'    name: All tasks',
		'    taskQuery:',
		'      group: none',
		'',
	].join('\n');
}
