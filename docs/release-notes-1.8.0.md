### New

**Tasklines in your language.** Menus, buttons, notices and commands now follow Obsidian's language (Settings → General → Language). Simplified Chinese is the first translation; any language without one stays in English. Dates on the calendar and timeline follow your language too. To improve a translation or add a language, see [Translating](https://github.com/casazium/tasklines/blob/1.8.0/CONTRIBUTING.md#translating).

- Priorities now read "High" and "No priority" (they were "high" and "(none)") in cells, group headings and the toolbar.
- Default status names (To do, Done, …) are translated; names you typed yourself stay as written.
- Text written into your notes and into new `.base` files stays as it is.

**Edit tags and repeat rules in the view.** Turn on the **Tags** or **Recurrence** column in the view's config menu, then click a cell to type into it. Enter or clicking away saves; Escape cancels.

- **Tags:** type the tags with spaces or commas between them. Tags you take out come off the line; new ones go at the end, before any `^block-id`. Tags inside links, field values and inline code are never touched.
- **Repeat:** a rule starts with "every", as in `every week` or `every month on the 1st`. It's written as `🔁 every week` or `[repeat:: every week]`, in the line's own style. An empty cell removes the rule.
- **In select mode,** a **Tags** menu has **Add tag…** and **Remove tag…** (under **More** on phones). The dialog suggests tags already in the view. Tasks that already have the tag, or don't, are skipped.
- **The Tasks plugin's global filter always stays.** If you use one (such as `#task`), Tasklines won't take it off a line, so the task never drops out of Tasks. The notice says why.
- A change that wouldn't read back exactly as typed is refused, with the reason, and the note is left alone. **Undo** is in the notice and in **Undo last change**.

**This note's tasks in the sidebar.** A new command, **Show this note's tasks in the sidebar**, opens a list in the right sidebar that follows the note you have open. The first time, it creates `Tasks in this note.base` at the top of your vault; after that it reopens the same file, with any changes you made. Its **Open tasks** view has no toolbar so it fits the sidebar; **All tasks** has the toolbar and **New task**.

**Wrap long tasks.** A new option in the table's config menu lets rows grow to show a long task's whole text instead of cutting it off. Only the task text wraps, and short tasks keep their usual height. It's off by default.

**Select mode on the timeline.** **Select** now works on the timeline as it does in the other views: tick rows (Shift-click for a range) or a group's box, then use the same bar to complete, reopen, change status, priority or dates, copy, or undo.

### Fixed

- The plugin's description in Obsidian's plugin browser now mentions the timeline.

New features were tested on macOS (including Arabic, right to left), Windows (with CRLF notes), Android and iPhone. Details are in [VERIFY.md](https://github.com/casazium/tasklines/blob/1.8.0/VERIFY.md#release-180).
