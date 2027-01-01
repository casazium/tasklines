# Tasklines

**Your inline tasks as rows in Obsidian Bases.** Tasklines adds a view to Bases with one row per checkbox task in the notes a base selects, a task board with the same tasks as cards (by status, priority, due date, or as an urgent-and-important matrix), a task calendar, and a Gantt-style task timeline. Each row carries its note's properties as columns. Filter, sort and group by task or note fields, then tick, edit and add tasks without leaving the view.

- **Works on the tasks you already write.** Each `- [ ]` line in your daily notes, meeting notes and project notes is a task. You don't need one note per task, and you don't need a new syntax.
- **Leaves your notes as they are.** Tasklines reads and writes Tasks plugin emoji and Dataview fields, and keeps each line in the format it already uses. An edit changes only that one line, and if the line has changed since Tasklines read it, the edit is refused rather than guessed.
- **Free, with no limits and no account.** Every feature is in the plugin, with no cap on tasks. It never goes online, and it works on desktop and mobile.

**[Watch the 2-minute demo](https://youtu.be/m_K92XXVw_E)** (captions, no sound):

[![Video thumbnail: Plan the tasks in your notes, beside a Tasklines timeline of tasks from several notes](docs/screenshots/demo-video.jpg)](https://youtu.be/m_K92XXVw_E)

![Tasks from four notes in a Tasklines view, grouped by area, with overdue tasks tinted red, today's orange, links in two tasks' text, and cost, estimate and the note's owner as columns](docs/screenshots/overview.png)

![A due date being edited in place, in a view grouped by owner](docs/screenshots/editing.png)

Please report problems on the [issue tracker](https://github.com/casazium/tasklines/issues). For ideas, feature requests and questions, use [Discussions](https://github.com/casazium/tasklines/discussions).

## Install

**Community plugins:** search for "Tasklines" in **Settings → Community plugins → Browse**, then install and enable it.

**Beta versions, with BRAT:** install and enable the **BRAT** community plugin, choose **Add beta plugin** in its settings, enter `casazium/tasklines`, and enable **Tasklines** in **Settings → Community plugins**.

**Manually:** download `main.js`, `manifest.json` and `styles.css` from a [release](https://github.com/casazium/tasklines/releases) into `<vault>/.obsidian/plugins/tasklines/`, then enable the plugin.

Requires Obsidian 1.13 or newer with the **Bases** core plugin turned on. Works on desktop and mobile. On Obsidian 1.10 to 1.12 you'll get Tasklines 1.0.2, the last version that runs there: the list view only, without the task board, the calendar, the timeline, bulk changes, Color or a second grouping level. Update Obsidian to get the current version.

<img src="docs/screenshots/mobile.png" alt="The Tasklines view on a phone, grouped by area, with overdue tasks tinted red, today's orange, and the toolbar folded" width="270">

## Quick start

**Fastest:** right-click a folder and choose **New task base**, or run **New task base for the current note's folder** from the command palette. Tasklines creates `<folder> tasks.base` inside the folder and opens it, with four views of the tasks in that folder and its subfolders: open tasks grouped by note, a status board, an urgent-and-important board and a calendar. It never replaces an existing file; a second one is numbered.

**One note's tasks in the sidebar:** run **Show this note's tasks in the sidebar**. The first time, Tasklines creates `Tasks in this note.base` at the top of your vault; after that it reopens the same file, along with any changes you made to it. The base opens in the right sidebar and follows the note you have open. It has two views: **Open tasks**, without the toolbar so it fits the sidebar, and **All tasks**, with the toolbar and **New task**. Its filter is `file.path == this.file.path`. Bases reads `this` as the note that has the base embedded, so the same filter in a `base` code block lists the tasks of the note it sits in, and you can put it in a template.

**By hand:**

1. Create a base (**New base**), or open an existing one.
2. Use the base's **Filters** to pick the notes whose tasks you want, for example notes in your `Projects` folder.
3. Add a view and choose **Tasklines** as its layout.
4. In the base's **Properties** menu, pick the note properties to show as columns (for example `status` or `owner`).
5. Use the task toolbar to filter, sort and group the tasks.

A `.base` file with a Tasklines view looks like this:

```yaml
filters:
  and:
    - file.inFolder("Projects")
views:
  - type: tasklines
    name: Open tasks
    order: [file.name, note.owner]
    taskQuery:
      statuses: [todo, in-progress]
      due: next30
      sort:
        - key: due
          desc: false
      group: prop:note.owner
```

## Using the view

- **Notes vs tasks:** the base's own filters, sort and **Group by** work on notes. The task toolbar works on tasks:
  - **Filter** by status, priority, due date (overdue, today, next 7 or 30 days, has or has no due date, or a date range), completion window (completed today, in the last 7 or 30 days), tags and task text. In the tags box, `#work` shows only tasks with that tag, and `-#work` (or `!#work`) hides them: `-#template` keeps a daily note's template checkboxes out of the view. With several tags, a task needs any one of the plain ones and none of the `-` ones. `#area` also covers `#area/home`.
  - **Sort** by up to three keys, each ascending or descending: any task date, priority, status, text, note name, base order, or any note property. Tasks with no value always sort last.
  - **Group** by the base's grouping, note, section (nearest heading), status, due bucket, priority, tag, or any note property. Notes that share a name are shown with their folder. **Then by** adds a second level inside each group, for example note then section, or due bucket then owner. Each second-level heading has its own counts, and in select mode its own checkbox. The board and the calendar use one level: their columns and days are the grouping.
  - **Collapse a group** by clicking its heading. The arrow beside **Task**, at the top of the table, collapses every group, or expands them when all are collapsed.
    - A collapsed heading keeps its counts and totals, so a collapsed table reads as a summary.
    - Each view remembers its collapsed groups in the `.base` file. After you collapse all, new groups start collapsed too. Choosing other groups starts with everything expanded.
    - Filters still count collapsed tasks, and a group with no matches has no heading. In select mode, **Select all** and a heading's checkbox include collapsed tasks; a Shift-click range skips them.
- **Fold the toolbar** with the arrow at its start, to leave more room for tasks. It becomes one **Filter, sort, group** button, which shows how many settings are active, next to **New task** and **Select**. Each view remembers this in the `.base` file. On phones and tablets the toolbar always starts folded.
- **Each view is a saved preset:** the toolbar's settings are stored in the `.base` file, so each view keeps its own. **Reset** clears them.
- **Columns:** note properties come from the base's **Properties** menu. Task columns (Status, Priority, Recurrence, Tags, Section, Line, Note, and the dates Due, Scheduled, Start, Created and Done, the date a task was completed) and computed columns (Overdue, Days until due, Age, Subtasks, Note progress) are switched on in the view's config menu, which also has **Show task toolbar** (turn it off for embedded bases) and **Wrap long tasks** (rows grow to show a long task's whole text instead of cutting it off; on by default on phones).
- **Field columns:** any Dataview inline field on your tasks, such as `[estimate:: 2]`, `(context:: 💻)` or `[link:: [[Plan]]]`, can be a column. Turn fields on under **Field columns** in the view's config menu, which lists the fields found on the view's tasks (dates, priority and repeat rules have their own columns). Then:
  - **Sort** by a field: numbers sort as numbers, including money such as `$1,200`. Durations sort by length, whether written the ISO way (`PT1H30M`, `P1DT6H`, `P2W`) or Dataview's (`2h`, `1h 30m`, `2 days`). Numbers come first, then durations, then text. Tasks without the field go last.
  - **Group** by a field at either level. A field holding several links, such as `[link:: [[Plan]], [[Budget]]]`, puts the task under each link, the way tags do.
  - **Filter by field** with **is any of** (pick values found on your tasks), **has a value**, **has no value**, **contains** (ignores case and emoji variants), or **is between** for numbers. Several field filters all apply.
  - Fields aren't part of the task text search: use **contains** instead.

  ![Tasks from three notes grouped by their context field and sorted by estimate, with context, cost and estimate as columns](docs/screenshots/field-columns.png)

- **Counts:** group headers and the line above the table show open, overdue and done counts.
- **Field totals:** add up a field such as `[estimate:: 2]`, `[cost:: $120]` or `[duration:: 1h 30m]` in every group header and in the line above the table. Turn fields on under **Field totals** in the list view's config menu, which lists the fields that hold numbers or durations.
  - Totals cover every task shown, finished ones and subtasks included, so use the filters to leave some out (for example **Status** To do for the work that's left).
  - A task under several tags counts in each of those headers, but once in the line above the table.
  - Durations are shown in hours and minutes. A day counts as 24 hours, a month as 30 days and a year as 365 days.
  - Values that don't fit together are never mixed. If a field holds both numbers and durations, or more than one currency, the most common kind is added, and the line above the table says how many values weren't. If a field uses one currency, plain numbers count with it.
- **Property totals:** add up a note property the same way, such as `runtime` in a note per show with a task per episode. Turn properties on under **Property totals** in the list view's config menu, which lists the note properties and formulas that hold numbers or durations.
  - The note's value counts once for every task shown: five episodes of a show whose `runtime` is 10 come to 50. So it suits a value that applies to each task, not one for the whole note such as a project's budget.
  - Each item of a list property is added. A duration formula can be negative (such as the time since a due date), and Obsidian counts its months as 31 days.
- **Color** (in the view's config menu, in the list, the board, the calendar and the timeline) tints tasks with a bar on their leading edge and a faint wash, in your theme's colours:
  - **Due date:** overdue tasks red, tasks due today orange.
  - **Priority:** highest red, high orange, medium yellow, low blue, lowest cyan.
  - **Note property:** pick the property in **Color property**. Each value always gets the same colour (never red, which stays for overdue), so every task in a note shares its note's colour.
  - Finished tasks aren't tinted by due date or priority. Colour is an extra cue, not the only one: screen readers hear it in words (for example "overdue" or "area: home"), and the same facts can be shown as columns.
- **Hide tags in task text** (in the view's config menu, in the list, the board, the calendar and the timeline) shows each task's words without its `#tags`, for example with the Tags column on so the tags sit in their own column. Tags at the start and end of the text are hidden; a tag in the middle keeps its word without the `#`, so `Plan #home trip` shows as "Plan home trip". The board, calendar and timeline have no Tags column, so there the hidden tags aren't shown anywhere. Only the view changes: the note keeps its tags, the tooltip still shows the tags, and **Edit text…** edits it as written. Tags inside `inline code`, links and `%% comments %%` stay, and a task that is only tags still shows them.
- **Links and formatting in task text** show as they do in a note, in the list, the board, the calendar and the timeline: `[[wikilinks]]`, `[Markdown](links)`, web addresses, **bold**, *italics*, ~~strikethrough~~, ==highlights== and `inline code`. Click a link to follow it; Cmd/Ctrl-click opens a note in a new tab, and Obsidian's page preview works. As in a note, clicking a link to a note that doesn't exist yet creates it. Embedded images and notes (`![[Plan.png]]`) show as links, so nothing is loaded from the web. Searching finds the words you see and the text as written, and sorting by text goes by the words you see.
- **Open a task:** click its words to open the note at that line; Cmd/Ctrl-click opens a new tab. The list and the board also have a small note button for it, and the ⋯ menu on the board, the calendar and the timeline has **Open note**.
- **Large vaults:** only the rows on screen are drawn, and each note is read once and cached until it changes.

## Task board

Add a view with the **Task board** layout to see the same tasks as cards in columns.

![The task board with To do, In progress, Done and Cancelled columns; overdue cards tinted red and today's orange](docs/screenshots/board.png) In the view's config menu, **Columns** picks the field: **Status**, **Priority**, **Due date** or **Urgent and important (Eisenhower)**. The task toolbar filters and sorts the cards, and sorting applies within each column.

- **Move a card** by dragging it to another column, or with its **⋯** menu (on phones, and from the keyboard). A move is one ordinary change to that one line, with the same checks as everywhere else:
  - **Status:** To do, In progress, Done and Cancelled. Moving to Done adds the completion date. A recurring task moved to Done is completed through the Tasks plugin, so it gets its next occurrence.
  - **Priority:** one column per priority, including No priority.
  - **Due date:** dropping on **Today** or **Tomorrow** sets the due date, and **No due date** clears it. **Overdue**, **Next 7 days** and **Later** cover ranges of dates, so they show tasks but don't accept drops. Finished tasks with a past due date sit in their own column instead of Overdue.
  - **Urgent and important:** four boxes, **Do first**, **Schedule**, **Delegate** and **Later**. *Urgent* means overdue or due by tomorrow, going by the due date only (not scheduled or start dates). *Important* means high or highest priority (⏫ or 🔺). Finished tasks sit in their own **Finished** column. A move changes one thing:
    - Into an urgent box, the due date becomes today, even if it was later. Out of one, the due date is removed. A recurring task keeps its date: moving it out is refused, so give it a later date in the list or the calendar instead.
    - Into an important box, the priority becomes high. Out of one, the priority is removed.
    - A move that would change both (from Later straight to Do first, say) is refused with a notice naming the boxes to go through, so every move stays one edit you can undo. To move a finished task, reopen it first.

    ![The urgent-and-important board as a 2×2 grid: Do first and Schedule on top, Delegate and Later below, with Urgent and Not urgent across the top and Important and Not important down the side; overdue tasks tinted red](docs/screenshots/urgent.png)

    - **Layout:** with room for it (a board at least about 600 px wide and 400 px tall, as in most desktop panes and on tablets), the boxes form a 2×2 grid: urgent on the left, important on top, with the axes labelled. All four stay in view, and a full box scrolls on its own. Finished, when shown, runs along the bottom. In less room (phones, a phone held sideways, a narrow or short pane) they're swipeable columns like the other boards.
- **Undo:** after a move, the notice has an **Undo** button that puts the line back exactly as it was (unless it has changed since). Once the notice has closed, the **Undo last change** command does the same. Completing a recurring task can't be undone this way, because it adds the next occurrence.
- Custom statuses keep their place: a `[!]` task stays in To do. They aren't a drop target of their own, so moving it to another status replaces the custom status.
- Long columns show 100 cards at a time, with a **Show more** button.

A board view in a `.base` file:

```yaml
views:
  - type: tasklines-board
    name: Board
    boardField: status
    taskQuery:
      doneWithinDays: 7
```

## Task calendar

Add a view with the **Task calendar** layout to see tasks on the days of their dates.

![The task calendar's month view, with tasks on their due dates, overdue ones outlined, and a No date tray](docs/screenshots/calendar.png) In the view's config menu:
- **Date** picks which date places a task: **Due**, **Scheduled**, **Start** or **Done**. **Done** shows what you finished on each day, like a log. You can't drag a task to another day there, because ticking the task sets its done date. Its agenda looks back: today, then each of the past two weeks' days, newest first, then **Earlier**.
- **Layout** picks **Month**, **Agenda** or **Automatic**. Automatic, the default, shows the agenda on phones and the month elsewhere, so one base suits both.
- **Show all tasks on each day** (month layout, off by default) lists every task in a day's cell instead of the first three, in every month. A day with more than 100 tasks shows 100 at a time, with a **Show more** button.

The task toolbar's filters and sort still apply.

- **Month:** a grid of weeks. It starts on the first day of the week for your Obsidian language. Use **‹**, **Today** and **›** to change month. A day shows three tasks, with **+N more** for the rest, unless **Show all tasks on each day** is on. Tasks without the date are in **No date**, beside the grid (below it on phones).
  - On phones the month fits the screen: each day shows a dot per task (up to three, red when one is overdue). Tap a day to list its tasks below the month, where you can tick them and use their **⋯** menu.
- **Agenda:** **Overdue** (open tasks only), then each of the next two weeks' days that has tasks, then **Later** and **No date**. On desktop the next seven days always show, as places to drop tasks.
- **Reschedule a task** by dragging it to another day, or with its **⋯** menu (on phones, and from the keyboard): Today, Tomorrow, One day later, One week later, **Pick a date…** and Remove date. Each is one ordinary date edit, in the line's own style, with the same checks as everywhere else. The notice offers **Undo**. Dropping a task on **No date** removes that date.
- A recurring task keeps its last date, so it always has one to repeat from.
- A date that isn't a real day (such as `2026-11-31`) shows the task under **No date** with the date marked, so you can fix it.
- Dates only: the calendar has no times of day and no reminders.

A calendar view in a `.base` file:

```yaml
views:
  - type: tasklines-calendar
    name: Calendar
    calendarField: due
    taskQuery:
      statuses: [todo, in-progress]
```

## Task timeline

Add a **Task timeline** view to a base to see tasks on a time axis, Gantt-style, from the dates they already have.

![The task timeline at Days zoom, grouped by section: bars between start and due dates under each section's summary bar, subtasks indented, two bars hatched because they wait on another task, a diamond for a one-day task, and a red line at today](docs/screenshots/timeline.png)

- **Shapes:** a task with a start (`🛫`, or a scheduled date `⏳`) and a due date (`📅`) is a bar between them. A task with only one of those dates is a diamond on that day. Finished tasks end on their done (`✅`) or cancelled (`❌`) date and are faded.
- **Problem dates are outlined, never "fixed":** a start after its due date, or a day that doesn't exist (`2026-11-31`). Change those in the note.
- **Layout:**
  - grouped like the table, with a faint summary bar on each group heading showing its open work;
  - subtasks indented under their parent;
  - **Days**, **Weeks** and **Months** zoom, a red today line, and **Today** to jump back to it;
  - tasks without dates are listed with "No dates";
  - tasks far outside the chart show an arrow and their date.
- **Changing dates:**
  - **Drag a bar's ends:** the left end changes the start (or scheduled) date, the right end the due date. A diamond drags whole. A start never passes its due date, and a due date never passes its start: they stop on the same day.
  - **Drag the middle of a bar** to move it whole: both dates shift by the same number of days, in one change.
  - **Escape** while dragging cancels.
  - **The ⋯ menu** on each row has the same changes, for phones and keyboards: nudge either end a day or a week, move the whole bar a day or a week, or pick a date. It also has **Open note**, and **Edit text…**, which **F2** opens too.
  - Every change is written in the line's own format, touching only the dates it moves, with **Undo** in the notice and through **Undo last change**.
  - Finished tasks and tasks with problem dates can't be dragged.
  - **Select** in the task toolbar changes several tasks at once, as in the other views (see [Changing several tasks at once](#changing-several-tasks-at-once)). Shift-click selects the rows between, as they're drawn, subtasks included.
- **Details:** point at a bar, or tap its row, to see its dates. The name column takes about a third of the view, up to the desktop width: on a phone or a narrow pane the names are short, and tapping or focusing a row shows the rest.
- **Right-to-left languages:** in Arabic or Hebrew, time runs from the right.

A timeline view in a `.base` file (`timelineZoom` is `day`, `week` or `month`):

```yaml
views:
  - type: tasklines-timeline
    name: Timeline
    timelineZoom: week
    taskQuery:
      statuses: [todo, in-progress]
```

## Changing several tasks at once

![Select mode in the list: the action bar above the tasks, the "Work" group fully selected, two tasks of "Home" selected with a dash on its checkbox, and the notice of the change just made with Undo](docs/screenshots/bulk.png)

Press **Select** in the task toolbar of any Tasklines view (list, board, calendar or timeline); it stays highlighted while select mode is on, and pressing it again (or **Done**, or Escape) leaves. Each task's checkbox becomes a selection box (on the timeline, each row gets one), and tapping a task selects it too. While select mode is on, nothing can be dragged. To select several at once:

- **Shift-click** a task to select (or unselect) everything from the last task you ticked to this one, in the order they appear on screen.
- The checkbox at the start of a list group, board column, calendar day or timeline group selects every task under it, and shows a dash when only some are selected.
- **Select all** selects every task the view's filters show.

An action bar appears above the tasks and stays there as they scroll. From left to right:

- What's selected: the count, **Select all** and **Clear**.
- The actions: **Complete**, **Reopen**, **Status**, **Priority**, **Change date**, **Tags** and **Copy**.
  - **Change date** has Today, Tomorrow, One day later, One week later, Pick a date… and Remove for each of the due, scheduled and start dates (a calendar's own date first). "One day later" moves each task's own date (counting from today once it has passed), and skips tasks with no date.
  - **Tags** has **Add tag…** and **Remove tag…**. Each asks for one tag and suggests the ones already there. Tasks that already have the tag, or don't have it, are skipped.
  - **Copy** puts the selected tasks on the clipboard as a plain list with a link to each task's note (no checkboxes, so pasting it doesn't make copies of the tasks), or as the task lines themselves.
- **Undo** and **Done**. Undo is always in the same place, and is greyed out when there's nothing to undo.

On a phone the bar is two rows: the count, **Select all**, **Undo** and **Done**, then **Complete**, **Date** and **More** (Reopen, Status, Priority, Tags, Copy and Clear).

Each selected task is still changed on its own, one line at a time, with the same checks as everywhere else. If a line changed since you selected it, that task is refused and the rest go ahead. Tasks with nothing to change are skipped. One notice reports what was done, skipped and refused, and **Undo** (in the notice and in the action bar) puts every changed line back, each only if it's still what the batch wrote.

Batches of more than 20 tasks ask first. So do batches that complete a recurring task: those go through the Tasks plugin, which adds the next occurrence, so Undo can't take them back.

## Completing, editing and adding tasks

Every change follows the same safety rule. Tasklines re-reads the note and checks that the line is still exactly what the view showed. It then writes through Obsidian's atomic `Vault.process`, changing only that line. If anything differs (you edited the line, it moved, the note was renamed), nothing is written, and a notice with an **Open at line** button appears.

- **Tick a checkbox** to complete or reopen a task. A completion date is added in the line's own style: `✅ 2026-11-20` or `[completion:: 2026-11-20]`. Unticking removes it. Cancelling a task adds a cancelled date the same way (`❌ 2026-11-20` or `[cancelled:: 2026-11-20]`), and reopening it removes that date.
- **Click a Status, Due, Scheduled, Start or Priority cell** to edit it. Existing fields are changed where they are. New ones go at the end of the line, before any `^block-id`. Text in `inline code` is never touched.
- **Click a field column's cell** to type a new value. Enter or clicking away saves, Escape cancels. The field changes where it is, keeping its brackets and spacing; clearing the cell leaves an empty `[key:: ]`, as in a template. A task without the field gets `[key:: value]` at the end, before any `^block-id`. Some changes are refused, with the reason, and are left to the note:
  - adding a field to a line with Tasks emoji, because Tasks only reads its emoji at the end of a line and a field after them would hide its dates;
  - a field written twice on the line, or a value holding `inline code`;
  - a value with brackets or parentheses outside a link, `::`, or a line break.
- **Click a Tags or Recurrence cell** to type into it (turn these columns on in the view's config menu). Press Enter or click away to save, or Escape to cancel.
  - **Tags:** the tags are listed with spaces between them (commas work too). Tags you delete are taken off the line wherever they are, and new ones go at the end, before any `^block-id`. Tags are compared without regard to case, as Obsidian compares them. A tag inside a field value, a link or `inline code` isn't a tag and is never touched. Tasklines won't take off the Tasks plugin's global filter (such as `#task`), because Tasks would stop treating the line as a task, and it won't remove a task's last words.
  - **Repeat:** a rule starts with "every", as in `every week` or `every month on the 1st`. It's written as `🔁 every week` or `[repeat:: every week]`, in the line's own style, and an empty cell removes the rule. A rule that wouldn't read back as typed (one holding a tag, field or emoji) is refused, with the reason.
- **Edit a task's text** with the ✎ button after it in the table (it shows when you point at or tab to the row), with **Edit text…** in a card's ⋯ menu on the board and calendar or a row's ⋯ menu on the timeline, or by pressing **F2** while a task (or anything in its row or card) has keyboard focus. Elsewhere, F2 still renames the file as usual. Only the description changes: dates, priority, repeat rules, inline fields and any `^block-id` stay exactly where they are. Text that would be read as a field (say, `📅 2026-12-01` or `[due:: …]`) is refused as you type, with the reason, so set those with their own columns. Tags after the fields (`Buy milk 📅 … #shop`) stay where they are: keep them at the end of the text, and the words before the fields change. If you use the Tasks plugin's global filter (such as `#task`) and the new text leaves it out, the window warns that the line will drop out of Tasks; you can still save. **Undo** in the notice puts the line back.
- **New task** adds one line to any note in the base, after the note's last task (and anything nested under it), in the same style and inside the same callout. A note without tasks gets it at the end.
- **Undo last change** is a command, so you can run it from the command palette or give it a hotkey in Settings → Hotkeys. It undoes the latest change Tasklines made: an edit in the table, a tick, a move on the board or calendar, a date change on the timeline, a text edit or a whole bulk change. Run it again for the change before that, back through the last 20 changes of this session. Each line goes back only if it's still exactly what Tasklines wrote; if you've edited it since, Undo says so and leaves it. Completing a recurring task and adding a task aren't undone, because they add lines.

![The New task window over the view](docs/screenshots/new-task.png)

## Works with the Tasks plugin

- **Completion:** when the Tasks plugin (7.2.0 or later) is enabled, Tasklines asks it to complete tasks. Recurrence, done dates and custom status transitions then follow your Tasks settings, and a recurring task gets its next occurrence exactly as it would in the editor.
- **Formats:** Tasks reads one format at a time (emoji or Dataview). If it's set to the other format than a line uses, Tasklines never writes the mixed result. One-off tasks are completed by Tasklines itself; recurring ones are refused, so the next occurrence is never lost.
- **Without Tasks:** recurring tasks (marked 🔁) can't be completed from the view; open the note to complete them. Everything else works.
- **Dependencies:** a task that depends on another (`⛔ id`, or `[dependsOn:: id]`) shows a **Waiting** marker in every view while the task it waits on (`🆔 id`, or `[id:: id]`) is still open. Point at it, or listen with a screen reader, for "Waiting on …"; on the timeline its bar is hatched. Ids work across the whole vault, as in Tasks, so the task it waits on can be in a note outside the base. Finished tasks, unknown ids and a task that depends on itself never count as blocking.

## Supported task syntax

Any list item Obsidian recognizes as a task: a `-`, `*`, `+` or numbered list item, with any status character, including inside block quotes and callouts.

| Field | Tasks plugin emoji | Dataview inline field |
| --- | --- | --- |
| Due | `📅` `📆` `🗓` | `[due:: 2026-01-01]` |
| Scheduled | `⏳` `⌛` | `[scheduled:: …]` |
| Start | `🛫` | `[start:: …]` |
| Created | `➕` | `[created:: …]` |
| Done | `✅` | `[completion:: …]` |
| Cancelled | `❌` | `[cancelled:: …]` |
| Priority | `🔺` `⏫` `🔼` `🔽` `⏬` | `[priority:: high]` |
| Recurrence | `🔁 every week` | `[repeat:: every week]` |
| ID / depends on / on completion | `🆔` `⛔` `🏁` | |

Also read: `#tags`, `[[wikilinks]]`, a trailing `^block-id`, any other `[key:: value]` or `(key:: value)` field, the nearest heading and subtask nesting. Checkboxes in code blocks are ignored.

## Moving from Dataview

Put the cursor inside a ```` ```dataview ```` block that starts with `TASK` and run **Convert Dataview task query under cursor to a base**. Tasklines creates `<note> tasks.base` next to the note and opens it. Your note isn't changed; embed the base with `![[<note> tasks.base]]` when you're happy with it.

| Dataview | Tasklines |
| --- | --- |
| `FROM "folder"`, `#tag`, `-"folder"`, `AND` / `OR` | Base filters `file.inFolder()`, `file.hasTag()` |
| `WHERE !completed` / `completed` / `status = "/"` | Status filter |
| `due < date(today)`, `= date(today)`, `<= date(today) + dur(7 days)` (or 30), `due >= date(2026-01-01)` | Due filter: overdue, today, next 7/30 days, date range |
| `contains(text, "…")`, `contains(tags, "…")`, `!contains(tags, "…")` | Text and tag filters (`-#tag` for "not this tag") |
| `project = "Alpha"` | Base filter `note.project == "Alpha"` |
| `SORT due ASC, priority DESC` | Up to 3 sort keys |
| `GROUP BY file.link`, `status`, `section` | Group by note, status, section |

Anything else (`OR` inside `WHERE`, `LIMIT`, `FLATTEN`, link sources, custom functions) is listed at the top of the new file to fix by hand.

## Settings

- **Completion date** on or off, and whether to **let the Tasks plugin complete tasks**.
- **Style for new fields on plain tasks:** Tasks emoji (`📅 2026-01-31`) or Dataview fields (`[due:: 2026-01-31]`). Tasks that already have a style keep it.
- **Task statuses:** one per line, `character | name | kind`, where kind is `todo`, `in-progress`, `done`, `cancelled` or `other`. Space, `x` and `-` always mean to do, done and cancelled.
- **Excluded folders:** notes in these folders are never indexed (for example `Templates`).
- **Language:** Obsidian's language (the default) or English. Takes effect after restarting Obsidian or turning Tasklines off and on.

## Languages

Tasklines shows its menus and messages in Obsidian's language when it has a translation, and in English otherwise. Simplified Chinese is the first translation (since 1.8.0). With Obsidian set to Traditional Chinese, Tasklines shows the Simplified translation until a Traditional one has been reviewed. To see Tasklines in English whatever Obsidian's language, set **Language** to **English** in its settings (it takes effect after a restart). Text written into your notes, such as dates and field names, stays the same in every language.

**Help translate.** If you'd like Tasklines in your language, or can check an existing translation, please say so in [Discussions](https://github.com/casazium/tasklines/discussions). A translation is a copy of [`src/locales/en.ts`](src/locales/en.ts) with the English replaced, so no coding is needed; words in `{braces}` are filled in by the plugin and stay as they are. A language is added once a native speaker has reviewed it. A Traditional Chinese reviewer would be especially welcome.

## Troubleshooting

- **A task disappeared after I ticked it.** It's still in your note. The view's **Status** filter is hiding finished tasks. Turn on **Done** in the task toolbar to see it.
- **A task doesn't show up.** It must be a list item with a checkbox (`- [ ] Task`), in a note the base's **Filters** select, and outside your **Excluded folders**. Check the task toolbar's filters too, or press **Reset**.
- **A date isn't recognized.** Dates are written `YYYY-MM-DD`. A date inside inline code, a link or a `%% comment %%` is treated as text on purpose.
- **"That change could not be made safely on this line."** The line has repeated or competing fields, such as two priorities. Tasklines refuses rather than guess, so make that change in the note.
- **A recurring task won't complete.** The next occurrence comes from the Tasks plugin, so it needs Tasks 7.2.0 or later, turned on, with **Let the Tasks plugin complete tasks** enabled.
- **I can't find the Tasklines layout.** It needs Obsidian 1.13 or newer with the **Bases** core plugin turned on.

**Still stuck?** [Report a bug](https://github.com/casazium/tasklines/issues/new?template=bug_report.yml). Run **Tasklines: Copy debug info** from the command palette and paste the result into the form. It has versions and settings, and no note content.

## Privacy

Tasklines works entirely inside your vault. It makes no network requests, collects no data, and changes notes only when you tick, edit or add a task. (Following a link in a task to a note that doesn't exist creates that note, as Obsidian does anywhere.) It reads only the notes a base's filters return, and only those that contain tasks, skipping the **Excluded folders** in its settings. The one time it lists every file in the vault is **New task base**, which checks the names so the new `.base` file never replaces an existing one. It touches the clipboard only when you press **Copy** in select mode, which writes the selected tasks to it, or run **Copy debug info**, which writes versions and settings with no note content; it never reads the clipboard. Turning the plugin off leaves every note and `.base` file as plain, valid Markdown and YAML.

## Known limits

- Task fields can't appear in Bases' own filter, sort or group menus, because the Bases API only allows note, file and formula properties. That's why the task toolbar exists.
- Task text can be edited when it's one piece, or when only tags come after the fields, as in `Buy milk 📅 2026-12-01 #shop`. There the words before the fields change and the tags after them stay. To change those tags, edit the note. On a line such as `Buy 📅 2026-12-01 milk`, where words sit on both sides of a field, the edit is refused and the note is the place to change it.
- Bases' own "N results" counter, above the view, counts the notes the base returns, not tasks, so two notes holding five tasks read "2 results". The Bases API gives views one entry per note and no way to change that counter. Task counts are in the line above the table.
- Unless **Wrap long tasks** is on in the view's config menu (it is by default on phones), rows have a fixed height: long text is cut off with an ellipsis, and the full text is in the tooltip.
- Field values are numbers, durations or text. Durations only sort by length: grouping goes by the value as written, so `PT90M` and `1h 30m` are two groups, and **is between** takes numbers only. A month counts as 30 days and a year as 365, as in Dataview. Dates in custom fields sort as text.
- A custom done field such as `[done:: …]` isn't read as the done date. Tasklines reads Dataview's `[completion:: …]`.
- Sorting and grouping by a note property use the value's displayed text, with numbers in natural order (`9` before `10`).
- In files with old Mac line endings (CR only), a change may be refused if Obsidian numbers lines differently. Tasklines never writes to the wrong line.
- With Obsidian set to a language that doesn't use 0-9, such as Arabic, the Tasks plugin can write dates in that language's digits, which neither plugin reads back as dates. Tasklines won't accept those lines: it completes plain tasks itself with 0-9 dates and refuses recurring ones.
- A change to a line with repeated or competing fields (two priorities, or a date written both as an emoji and as a Dataview field) is refused if the line wouldn't read back exactly as asked. Make that change in the note.

## Development

Needs Node 22.18 or newer. CI builds, lints and tests on Node 22 and 24.

```bash
npm ci
npm run build   # type-check and bundle to main.js
npm test        # parser fixtures, write-back safety and feature tests
npm run lint
npm run bench   # index and query timing on a synthetic vault
npm run coverage  # tests with a coverage report for src/
```

- [CONTRIBUTING.md](CONTRIBUTING.md): how to report a problem, suggest a feature and get a change accepted.
- [AGENTS.md](AGENTS.md): code layout and the rules every change must keep.
- [VERIFY.md](VERIFY.md): manual checks in Obsidian; `test-vault/` has material for each.
- [RELEASE.md](RELEASE.md): how to cut a release and the community-submission checklist.
- [SPIKE.md](SPIKE.md): the Bases API findings behind the design.

## License

[MIT](LICENSE) © 2026 Bob Casazza
