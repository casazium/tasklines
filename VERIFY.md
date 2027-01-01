# Manual checks in Obsidian

The automated tests cover parsing, extraction, querying and the byte-level write-back logic. They can't cover Bases itself, the DOM or the Tasks plugin. Run these checks in `test-vault/` with Obsidian 1.10 or newer (`npm run build`, then copy `main.js`, `manifest.json` and `styles.css` into `test-vault/.obsidian/plugins/tasklines/`).

## Milestone 1: reading
- [ ] `Project tasks.base` opens, and the **Tasklines** view lists tasks from `Alpha` and `Beta` only. `NoTasks` and the checkbox inside the code block are absent.
- [ ] The `status` and `owner` columns show the note's values. Adding a property in the Properties menu adds a column.
- [ ] The task inside the callout (`> - [ ] Task inside a callout`) appears. If it doesn't, the metadata cache skips callout list items.
- [ ] Subtasks are indented, including the grandchild under a plain bullet.
- [ ] Clicking a task opens the note **at that line**. Cmd/Ctrl-click opens it in a new tab.
- [ ] **Body-only edit:** with the base open in a split, type a new `- [ ] task` into `Alpha` in the editor. The view updates within about a second.
- [ ] A note that had no tasks gets its first one: the view updates.
- [ ] Rename `Beta` to `Beta 2`, then delete it: the rows follow, then disappear.

## Milestone 2: filter, sort, group
- [ ] The view fills the pane height and scrolls. If it is 320px tall in a tall pane, the Bases container has no height, so fix the CSS.
- [ ] Toolbar changes apply at once and survive closing and reopening the base (check that `taskQuery` appears in the `.base` file).
- [ ] Typing in the search box doesn't lose focus or characters while the `.base` file saves.
- [ ] The three views in the test base show their saved presets.
- [ ] Group by `owner` (a note property) and sort by `size` work.
- [ ] Turning off **Show task toolbar** hides it.
- [ ] Performance: generate a large vault (see `bench/bench.ts` for a note template), open a base over it, then scroll, filter and group without visible lag.

## Milestone 3: write-back
- [ ] Ticking `Write announcement` in the view changes only that line in `Alpha.md` to `- [x] … ✅ <today>`. Check with `git diff` if the vault is under git.
- [ ] Unticking removes the `✅` date again.
- [ ] `Dataview style` gets `[completion:: <today>]`.
- [ ] `Has a block id` gets the `✅` date **before** `^beta-block`.
- [ ] Without the Tasks plugin: ticking the recurring task shows a notice and changes nothing.
- [ ] With Tasks 7.2.0 or newer enabled: ticking the recurring task creates the next occurrence (two lines) the same way Tasks does in the editor. Note which line comes first.
- [ ] With the Tasks setting off: tasks still toggle, and recurring ones are refused.
- [ ] **Mismatch:** open `Alpha.md`, edit a task's text, then *immediately* (before the view refreshes) tick it in the view. You get a "task line changed" notice and the file is unchanged.
- [ ] Ticking a task while the same note is open in an editor: the editor updates, and undo in the editor still works.
- [ ] Double-clicking a checkbox quickly toggles once, not twice.

## Milestone 4: v1
- [ ] Click a **Due** cell, pick a date, press Enter: only that line changes, in its own style (try `Write announcement` (emoji), `Dataview style` and a plain task).
- [ ] Clear a due date: the date token disappears and nothing else on the line changes.
- [ ] **Priority** and **Status** cells open a dropdown. Setting status to Done adds `✅ <today>`, and setting it back removes it.
- [ ] Escape or clicking away cancels an edit without writing.
- [ ] Add a custom status in Settings (e.g. `b | Blocked | in-progress`). It appears in the Status editor, and a `- [b]` task shows "Blocked" and counts as open.
- [ ] **New task** into `Alpha`: it lands after the last task in the Edge cases section (after the nested bullet), in Tasks emoji style. Into `NoTasks`: it lands at the end after a blank line.
- [ ] Switch on the computed columns. Overdue shows days late, Subtasks shows `done/total` on `Parent with nested bullet`, and Note progress matches the note.
- [ ] Group headers show `N open · N overdue · N done (x%)`.
- [ ] The completed-task window hides tasks completed more than N days ago.
- [ ] Add `Templates` to **Excluded folders**: the `Templates/Weekly.md` task disappears from any base that includes it.
- [ ] In `Dataview queries.md`, run the convert command in each block. A `.base` opens with the expected filters, and the second one lists the parts it couldn't convert. The note is unchanged.
- [x] **Mobile** (iOS and Android): the view opens, rows are taller, checkboxes and cells can be tapped, the date picker opens, and the grid scrolls sideways. The toolbar starts folded into one **Filter, sort, group (N)** button next to **New task**; tapping it shows all controls, and "Group" stays beside its dropdown. (Checked with `app.emulateMobile(true)` at phone width on desktop, then on a real iPhone and the Android emulator: see below.)

## Recurring tasks
- [ ] Recurring tasks show 🔁 with a "Repeats …" tooltip.
- [ ] Without Tasks: the recurring task's checkbox is dimmed with an explanation. Clicking it shows a notice with **Open at line**, which opens the note at the task.
- [ ] Tasks in **Dataview format** (Tasks settings → Task format): ticking `Recurring (Dataview)` in `Beta` creates the next occurrence in Dataview style.
- [ ] Tasks in **emoji format**: ticking `Recurring (Dataview)` is refused with the "different task format" notice, and the file is unchanged. Ticking `Dataview style` (not recurring) still completes it with `[completion:: …]`.
- [ ] A recurring task with `🏁 delete`: completing it from the view gives the same result as completing it in the editor. Note what Tasks does.

Findings from the first runs (0.9.0, Obsidian 1.15.1, Tasks 8.6.0): Tasks inserts the next occurrence **above** the completed line; callout tasks are indexed; the Settings window keeps the plugin code it was opened with, so **quit and reopen Obsidian** (not just Force Reload) after changing settings code.

## MVP acceptance

Run on 2026-11-20 with Tasklines 0.9.2 in Obsidian 1.15.1 (macOS), using `npm run perf-vault` (5,000 notes, 10,494 tasks) and `bench/perf-in-obsidian.js`:

- [x] **A 10,000-task vault renders and filters without visible lag.**

  | Step | Time |
  | --- | --- |
  | First open of the base (indexing 3,000 notes with tasks takes 42 ms of it) | 199 ms |
  | Reopening it | 130 to 143 ms |
  | Filter (add Done) | 45 to 51 ms |
  | Group by priority | 31 ms |
  | Text search, after the 300 ms typing pause | 33 to 41 ms |
  | Scrolling: frame time while jumping 1,500 px a frame | median 17 ms (60 fps), p95 17 to 18 ms |
  | Refresh after a note is edited elsewhere | 91 to 97 ms |

  Only 24 to 35 rows are ever in the page.
- [x] **Disabling the plugin leaves every note and `.base` file valid.** With Tasklines off, notes open and render normally. A base with Tasklines views still opens, and Bases shows "Unknown view type: tasklines" for those views. The `.base` file stays valid YAML.
- [x] **Real iPhone.** Run on 2026-11-20 on an iPhone with Obsidian for iOS, driven through iPhone Mirroring, with the test vault synced by iCloud. Every edit was diffed on the Mac afterwards.
  - The plugin loads in iOS's WebKit, and the base opens with the toolbar folded.
  - The toolbar opens and fits the width: status chips, search and the native Group menu all work; Reset and folding work.
  - Ticking a task, completing a recurring task through the Tasks plugin (new occurrence above), changing a due date with the iOS date picker, changing status and priority with native menus, and New task all wrote exactly the intended line. A new priority on a Dataview line was added as `[priority:: low]`, and a block ID stayed at the end.
  - The grid scrolls sideways to reach the columns after Status.
  - Found and fixed:
    - Rows were only as wide as the pane, so cells scrolled in from the right could not be tapped on iOS and row lines stopped short. Rows now span the whole grid.
    - An empty date or priority cell collapsed to zero height and could not be tapped, on any platform. Editable cells now fill the row.
    - Grouping by status showed `todo` instead of "To do".
  - Not covered here: the on-screen keyboard (iPhone Mirroring types with the Mac's keyboard). The Android run below covers it.
- [x] **Android.** Run on 2026-11-20 in the Android Studio emulator (Pixel-size phone, Android API 37, light theme) with Obsidian 1.15.1 from Obsidian's official GitHub release. The test vault was copied in and back out with `adb`, and every edit was diffed on the Mac.
  - The plugin loads, the toolbar opens and fits, search filters with the on-screen keyboard up, the native Group menu works, and grouping by status shows "To do".
  - A real touch swipe scrolls the grid sideways, and row lines span every column.
  - Tick, recurring completion through Tasks, status (including the custom `[?]`), priority (a new `[priority:: high]` on a Dataview line), due dates in both styles, and New task each wrote exactly the intended line.
  - Found and fixed:
    - Status, priority and date cells needed two taps: Android shows the control on focus but doesn't open its picker. On phones the picker now opens on the first tap.
    - A picked date saved only after tapping somewhere else (iPhone too). On phones it now saves as soon as the picker closes.
    - In New task, the keyboard covered **Add task**, and its action key moved to the next field. The key now says Done and adds the task.
  - Rechecked on the iPhone with these fixes: one tap still opens one native menu, and a picked date saves when you press ✓ (it wrote `📅 2026-11-24`).

## Themes

Run on 2026-11-20 in Obsidian 1.15.1 (macOS) with `perf-vault/theme-check.js` (not committed), which measures row height, clipped cells, checkbox size and position, header alignment, toolbar overflow and the cell editor's fit. Five themes, each in light and dark, at desktop width and with `app.emulateMobile(true)`: the default theme, Minimal 9.1.4, AnuPpuccin 1.5.0, Things 2.2.6 and Blue Topaz (2026110301). I also looked at each one.

- [x] Rows keep their fixed height (30 px, 40 px on touch), nothing is clipped, checkboxes stay inside their rows, header columns line up with the cells, the toolbar fits, and the cell editors fit their cells, in all 20 combinations.
- [x] Checkbox states follow the theme (Minimal's circles, a dash for cancelled in Minimal and Things).
- [x] Found and fixed: Blue Topaz removed the gap between the checkbox and the task text. The gap now comes from the cell (`gap`), and the checkbox's own margin is reset, so a theme's checkbox margins can't close or widen it.
- [x] **Select mode** (2026-11-22, Obsidian 1.15.1 on macOS, `main` with #51 and #52, same five themes in light and dark). Measured over the DevTools protocol in the list, board, agenda and month views with a group half selected, at desktop width (1632 px) and with `app.emulateMobile(true)` in a 390 px window (phone layout, the iPhone's width); 80 combinations, each also looked at.
  - The bar is one row on desktop and two rows on the phone, with every control the same height (30 px; 32 px in Minimal; 44 px on the phone) and nothing overflowing.
  - Every group checkbox is at the same x as the first task box under it, in all four views. The only offset is in the list's "work" group, whose first task is a subtask and is indented on purpose.
  - The partial-selection dash shows in every theme, including Minimal's round checkboxes.
  - Nothing to fix.

## Tasks plugin settings

Run on 2026-11-20 with Tasks 8.6.0 in the test vault. For each setting, a fresh note with plain, tagged, recurring, scheduled-recurring and in-progress tasks was ticked through the Tasklines view, and the note was diffed after each tick.

- [x] **Defaults:** one-off tasks get ✅; recurring tasks get their next occurrence above; in progress → done.
- [x] **Set created date:** the next occurrence gets ➕ (Tasks' own behaviour). Tasklines' New task does not add ➕.
- [x] **Done date off:** completions have no ✅, as in the editor.
- [x] **Next occurrence on next line:** the new occurrence goes below the completed one.
- [x] **Remove scheduled date on recurrence:** the next occurrence has no ⏳.
- [x] **Custom status cycle (To do → In progress → Done):** ticking moves a task to `[/]`, as clicking it in the editor does.
- [x] **Global filter `#task`** (also with "remove global filter" on): tagged tasks complete as usual. An untagged one-off is toggled the way Tasks toggles a plain checkbox (no ✅).
- [x] Found and fixed: an untagged **recurring** task was completed without its next occurrence, because Tasks treats a line without the global filter as a plain checkbox. Tasklines now refuses it, changes nothing and explains why (add the filter to the line, or complete it in the note).

## Windows

Run on 2026-11-20 on a Windows 11 test PC with Obsidian 1.15.1 (installed with winget) and Tasklines 0.9.7, driven over the Chrome DevTools Protocol from an SSH session. The test vault included a copy of Beta.md saved with Windows (CRLF) line endings, and the note was diffed on the Mac afterwards.

- [x] The plugin loads, the view renders with the Windows title bar, and grouping, the toolbar and the stats line work.
- [x] On the CRLF note: tick (✅ added), recurring completion through Tasks (next occurrence above), due date (Enter), priority and status edits each changed only their line. Every line kept CRLF, Tasks' two-line output was joined with CRLF, no bare LF appeared, and the file still ends with CRLF.
- [x] A Dataview-format recurring task with Tasks in emoji mode was refused, and the note was unchanged.
- [x] **On the visible desktop** (rerun the same day in the casaz Remote Desktop session with 0.9.9, Obsidian started there by a one-off scheduled task):
  - The refusal notice appears with its text, and the note is unchanged.
  - **Open at line** opens the note with the cursor on the refused task.
  - The New task window opens with the cursor in the text box. Both **Add task** and Enter add the task, with a 📅 date where given, and the window closes.
  - The Tasklines settings tab renders in Obsidian's separate Settings window.
- Note: Obsidian itself rewrites a note to LF line endings when it opens the note in its editor. Tasklines keeps CRLF in notes that are not open in the editor. Obsidian's `vault.adapter.read` also reports CRLF as LF, so line endings must be checked on disk.

## Task board on Windows

Run on 2026-11-21 on the Windows 11 test PC (hypatia, reached over Tailscale) with Obsidian 1.15.1, Tasklines from `main` (1.1.1 plus unreleased fixes) and Tasks. The test vault included a CRLF copy of `Beta.md` ("Windows CRLF").

- [x] **Headless, over SSH and the DevTools protocol.** Every move was made on the CRLF note's cards, and nothing was logged as an error:
  - To do to In progress.
  - A recurring task to Done (completed by Tasks, next occurrence added).
  - A Dataview line to Cancelled (`[cancelled:: <today>]`) and back to To do (removed).
  - Overdue to Tomorrow, and a Dataview due date set to today.
  - Medium to Low (🔽, before `^beta-block`).
  - Drops onto the card's own column and onto Later were refused. The live region announced the last move.
  - The note kept CRLF throughout: 15 CRLF line endings before and 16 after (one for the new occurrence), no lone LF or CR, and still ending in CRLF.
- [x] **Real mouse drag in the user's RDP session** (Obsidian started there by a one-off scheduled task, the mouse driven through Windows App on the Mac):
  - Windows started a native drag (`dragstart`, `drop`, `dragend`), and the drop wrote `[/]` with the CRLF ending kept.
  - The "Moved to In progress · Undo" notice appeared. A click on **Undo** straight after a second drag put that line back byte for byte. A first click arrived after the 8-second notice had closed.
- Cleanup: Obsidian was stopped, the scheduled task and `C:\Users\casaz\tasklines` were removed, and Obsidian's vault list was restored. Obsidian 1.15.1 stays installed for later tests.
- Note: SSH sessions end the processes they start, so a headless run has to launch Obsidian and drive it in the same `ssh` command.

## Task calendar

Run on 2026-11-21 with `test-vault/Task calendar.base`. Fable reviewed the code first, and its must-fix and should-fix points were addressed before these checks.

- [x] **Desktop** (Obsidian 1.15.1, macOS, DevTools protocol; nothing was logged as an error):
  - The month grid starts on the locale's first weekday and highlights today. Overdue tasks are outlined, the next month's days are greyed, and No date sits beside the grid. Day-cell menu buttons appear on hover or focus.
  - A drag to a day set the date, and the notice's **Undo** restored it. A drag to No date removed a date. Dropping a recurring task with no other date on No date was refused.
  - A task dated `2026-11-31` showed under No date as "Not a real date: 2026-11-31", and moving it to a real day fixed the line.
  - Keyboard: **›** kept focus and announced "December 2026". **+2 more** kept focus (as "Show fewer") and showed all five tasks.
  - Agenda: Overdue, the next seven days (empty ones included), dated days, and No date. The summary counts only what it shows.
- [x] **Android** (emulator, Obsidian 1.15.1). The notes were diffed on the Mac afterwards: exactly the intended lines changed.
  - **Automatic** opened as the agenda.
  - The **⋯** menu left out choices that change nothing ("Tomorrow" for a task due tomorrow), and gave a recurring task's only date no "Remove date".
  - **Pick a date…** opened Android's date picker. Saving the 27th wrote `[due:: 2026-11-27]`, and **Undo** put the 22nd back.
  - Today rescheduled an overdue recurring task.
  - In the month layout the whole month scrolls as one page, with No date below. Scheduling a task from the tray added `⏳` in the line's style.
- [x] **iPhone** (same day, Obsidian 1.15.1 for iOS, through iPhone Mirroring). The vault was reset over iCloud to the original notes and the build from `main`, and Obsidian was reloaded once the files had synced. The notes were diffed on the Mac afterwards: exactly the intended lines changed.
  - **Automatic** opened as the agenda.
  - The **⋯** menu sheet matched Android, and a recurring task's only date had no "Remove date".
  - **Pick a date…** opened iOS's calendar picker straight away. Choosing the 27th enabled **Save**, and saving moved the task; **Undo** put it back.
  - Tomorrow rescheduled an overdue recurring task.
  - Month layout: **›** and **Today** change month, and the page scrolls as one, with No date below. Scheduling from the tray added `⏳ <date>` before the `^block-id`.
  - Found and fixed: the date field in **Pick a date** ran past the window's right edge on iOS. `box-sizing: border-box`, and then `min-width: 0` with no native appearance, didn't help. Sizing the field to its content and centring it did (`width: auto; max-width: 100%; margin: 0 auto`). This was rechecked on the iPhone in dark mode: the field sits inside the window, level with the buttons.
- [x] **Real mouse drag** (same day, macOS, Obsidian 1.15.1, with the real pointer through computer use):
  - Month: dragging a task shows its preview, dims the original, and outlines the day under the pointer. Dropping on the 26th moved it ("Moved to Thursday, November 26 · Undo"), and a real click on **Undo** put it back on the 22nd. A task dragged from No date onto the 24th got that date.
  - Agenda: a task dragged from Overdue onto Monday the 23rd (an empty day shown as a drop target) moved there. A recurring task dropped on the Overdue section was refused: no outline, nothing changed.
  - The drag log (`dragstart`, `drop`, `dragend` with each day) matched what was seen on screen.
  - Not covered here: a drop on the month's No date tray, which a window of another app covered on screen; it's covered by the DevTools run above. The notes weren't diffed after this run (the same write path was diffed in the desktop, Android and iPhone runs).
- [x] **Windows** (same day, hypatia over Tailscale, Obsidian 1.15.1, headless over SSH and the DevTools protocol). The test vault had a CRLF copy of `Beta.md` with an extra task dated `2026-11-31`. Nothing was logged as an error.
  - **Automatic** opened as the month, starting on Sunday.
  - The impossible date showed under No date as "Not a real date: 2026-11-31", and dragging the task to the 24th fixed it.
  - Moves on the CRLF note:
    - Overdue to a day.
    - A Dataview line to No date (`[due:: …]` removed).
    - Agenda Overdue to Today on a Dataview recurring line.
    - Scheduling from the tray (`⏳` before `^beta-block`).
  - "+3 more" expanded a day of six tasks. Dropping a recurring task's only date on No date was refused, and the line was unchanged.
  - The **⋯** menu (drawn in the page on Windows) offered Today, Tomorrow, One week later and Pick a date…, with no "Remove date" for the recurring task. **Pick a date…** kept **Save** disabled while empty, and saving 2026-12-03 wrote exactly that date.
  - The CRLF note kept CRLF throughout: 17 CRLF endings before and after, no lone LF or CR, and still ending in CRLF.
  - hypatia was cleaned up afterwards: Obsidian stopped, `C:\Users\casaz\tasklines` removed, and the vault list restored.
- [ ] Not covered: VoiceOver on the calendar (its names and roles follow the board's, which the accessibility-tree check covered).

## Bulk actions

Fable reviewed the design before it was built; its must-change and should-change points are in. Checked on 2026-11-21.

- [x] **Planner tests** (`tests/bulk.test.ts`):
  - each action's rules (Complete via the board's rules, so a recurring task completes through Tasks and a cancelled recurring one is refused; shifting from today once past; a recurring task keeping its last date);
  - write order;
  - undo-record shifting;
  - reports;
  - every fixture through every action;
  - an in-memory batch with a recurring completion between two plain tasks: written bottom-up, then undone, with every line back in place and only the completion kept.
- [x] **Desktop** (Obsidian 1.15.1, DevTools protocol; nothing was logged as an error):
  - Board: **Select** showed the action bar and selection boxes, and hid the ⋯ menus. Completing three tasks, one recurring, asked first and said the recurring one can't be undone; all three completed, the recurring one through Tasks. **Undo** in the bar put both plain lines back. Escape left select mode, and focus returned to **Select**.
  - List: **Select all** (16) then priority High changed exactly 14 lines and skipped 2 ("already has that priority"). Undo restored both notes byte for byte. Editable cells were off in select mode.
  - A selected task whose line was edited outside the view dropped out of the selection rather than being applied to the changed line.
  - Calendar: the date menu acts on the view's field ("Scheduled date"). "Tomorrow" added `⏳` before a `^block-id`, and Undo removed it.
- [x] **Android** (emulator): **Select** sits beside New task in the folded toolbar, and the action bar wraps. Tapping task text selects. The date menu opens as Android's list. "Tomorrow" rescheduled an emoji line and a Dataview line, each in its own style, and the bar's **Undo** left both notes byte for byte as before.
- [x] **iPhone** (iCloud vault, through iPhone Mirroring): **Select** sits beside New task in the calendar and list toolbars, and the action bar wraps to three rows. Tapping task text selects, as does the box. The date menu opens as iOS's popup. "One week later" moved an overdue emoji task and an overdue Dataview recurring task to today + 7, each in its own style. The bar's **Undo** ("undid 2 of 2 changes") left the note byte for byte as before. **Done** left select mode.
- [x] **Windows** (hypatia, Obsidian 1.15.1 with Tasks, headless over SSH and the DevTools protocol; the vault had a CRLF copy of `Beta.md`). Nothing was logged as an error.
  - List: **Select all 20**, then priority High, wrote 17 lines in three notes (the CRLF one included) and skipped 3 ("already has that priority"). **Undo** reported "undid 17 of 17 changes", and every note was byte for byte as before.
  - **Cancel**: pressed as the next batch started ("Working… 0 of 20"). The step already in progress finished, and the other 19 were skipped as "cancelled". **Undo** put the one line back, and every note was again byte for byte as before.
  - Escape from a selection box left select mode, and focus returned to **Select**. Tasklines' editable cells were off in select mode.
  - Board: the cards had no ⋯ menu and couldn't be dragged in select mode. Completing a plain task and a recurring task on the CRLF note asked first ("1 recurring task will be completed through the Tasks plugin…"). Tasks completed the recurring task and added the next occurrence. **Undo** reopened the plain task and left the recurring completion.
  - The CRLF note kept CRLF throughout: 15 CRLF endings before, 16 after the recurring completion added a line, no lone LF or CR, and still ending in CRLF.
  - hypatia was cleaned up afterwards: Obsidian stopped, `C:\Users\casaz\tasklines` removed, and the vault list restored.
- [ ] Not covered: VoiceOver.

### Selecting more at once, choosing the date, and Copy

Checked on 2026-11-21 on the Mac (Obsidian 1.15.1, DevTools protocol). Nothing was logged as an error, and every note was byte for byte as before at the end.

- [x] **Tests** (`tests/bulk.test.ts`): Shift-click ranges in either direction (and a single task when the first one is no longer shown); scheduled and start dates planned and written in each line's own format; Copy as a list with links (block links where a task has a `^block-id`, no checkboxes) and as task lines without indent or callout prefix.
- [x] **List**: **Select** on the "home" group selected its 6 tasks and turned into **Unselect**, which cleared them. Ticking the 2nd row and Shift-clicking the 5th selected rows 2–5. Unticking the 4th and Shift-unticking the 3rd left 2 selected.
- [x] **Copy**: "List with links" gave `- Recurring: water plants ([[Beta]])` lines; "Task lines" gave the lines as written. Read back from the clipboard.
- [x] **Date to change**: choosing Scheduled kept keyboard focus on the picker and renamed Remove to "Remove scheduled date". **Tomorrow** added `⏳ 2026-11-22` to an emoji line and `[scheduled:: 2026-11-22]` to a Dataview line, keeping the due dates. Undo put both back.
- [x] **Board**: To do, In progress and Done had **Select** beside their counts (none on the empty Cancelled column); To do's selected its 13 tasks.
- [x] **Calendar agenda**: Overdue and days with tasks had **Select**; empty days had none. The date picker started on the calendar's field.
- [x] **Android** (emulator, calendar agenda): the bar wraps to four rows with nothing cut off. Overdue's **Select** selected its 4 tasks and turned into **Unselect**. The date picker and **Change date** open as Android's lists. Start date → **Tomorrow** added `🛫 2026-11-22` to three emoji lines and `[start:: 2026-11-22]` to a Dataview line, keeping the due dates. The bar's **Undo** left every note byte for byte as before. **Copy → List with links** showed "copied 1 task.", and pasting gave `- Fix gate ([[Beta]])`.
- [x] Opening select mode focuses **Select all**: the date picker is off until a task is selected, like the menus.

#### After a UI review

The review found: the bar changed shape when Undo appeared, a tall phone bar that could scroll away, a two-part date control, drop hints while dragging was off, group "Select" buttons far from their headings, a Select button that didn't show the mode, small touch targets, and selection and actions mixed in the bar. Rechecked on 2026-11-21:

- [x] **Desktop**: the bar is the same 48 px tall before a batch, after it and after Undo. Undo stays in place, greyed out when there's nothing to undo, and named "Undo the last change (6 tasks)". The order is selection | actions | Undo and Done. **Change date** is one menu with Due, Scheduled and Start groups of six; "Scheduled date → Tomorrow" on a group of 6 wrote `⏳`/`[scheduled:: ]` and the notice read "Set the scheduled date to tomorrow on 6 of 6 tasks." Undo restored every note.
- [x] **Group checkboxes** come first in list groups, board columns and agenda days, in line with the tasks' boxes. They show all, none and a dash for some, and selecting a group when only some were selected selects the rest. Ticking a single task redraws them, and keyboard focus stays on that task's box in the list, board and agenda.
- [x] **Select** is highlighted (without matching New task's colour) and announced as pressed in select mode; pressing it again leaves, with focus back on it.
- [x] An empty board column says "No tasks" in select mode, and "Drop tasks here" again after.
- [x] **Android**: the bar is two rows that keep their shape through a batch and Undo, and stays put while the agenda scrolls. **Date** and **More** open as Android lists with group headings. Overdue's checkbox selected 4, and unticking one showed the dash. Scheduled → Tomorrow on 3 tasks, then the bar's Undo, left every note byte for byte. **More → Copy → List with links** copied `- Draft spec #spec ([[Alpha]])`. The group checkboxes have 44 px tap areas.
- [x] **iPhone** (iCloud vault, through iPhone Mirroring; "Reload app" kept the old plugin until Obsidian was quit and reopened, which makes it fetch the vault's files from iCloud). List view: the two-row bar fits, and the group checkboxes line up with the tasks' boxes. Ticking "home" then unticking Fix gate showed the dash with 5 selected. **Date** opens as iOS's menu with "Due date" and "Scheduled date" headings. Scheduled → Tomorrow wrote `⏳ 2026-11-22` and `[scheduled:: 2026-11-22]` on the 5 lines (before `^beta-block` where there was one) and left Fix gate alone. The bar kept its shape, and its **Undo** ("undid 5 of 5 changes") closed the batch notice and left the notes byte for byte as before. **More → Copy → List with links** copied `- Dataview style ([[Beta]])`, read back on the Mac through Universal Clipboard. Pressing **Select** again left select mode.
- [x] **Windows** (hypatia, Obsidian 1.15.1 with Tasks, headless over SSH and the DevTools protocol; the vault had a CRLF copy of `Beta.md`). Nothing was logged as an error.
  - **Select** was announced as pressed, and the bar read Select all 20, Clear | Complete, Reopen, Status, Priority, Change date, Copy | Undo (off), Done.
  - The group checkboxes came first in both groups. "home" selected 12, unticking one task showed the dash with 11, ticking the group again selected all, and once more cleared it.
  - Focus stayed on the ticked task's box. A Shift-click on the 5th row's text selected rows 2–5.
  - Copy gave `- Fix gate ([[Windows CRLF]])` etc. as a list and the task lines as written.
  - Select all (20) then Scheduled → Tomorrow changed 20 lines in three notes (no confirmation, as 20 is not more than 20), including 6 on the CRLF note in their own formats.
  - The bar stayed the same height (134 px in this narrower window) before, after and after Undo ("Undo the last change (20 tasks)", "undid 20 of 20 changes"). Every note was byte for byte as before, and the CRLF note kept 15 CRLF endings with no lone LF or CR.
  - Pressing **Select** again left select mode with focus on it.
  - Board: the three columns with tasks had checkboxes, and the empty Cancelled column said "No tasks" in select mode and "Drop tasks here" after.
  - hypatia was cleaned up afterwards.

## Select mode: keyboard and accessibility tree

Run on 2026-11-21 on the Mac (Obsidian 1.15.1) with real key events and Chromium's accessibility tree over the DevTools protocol.

- [x] **Keyboard.** Enter on **Select** turns on select mode and puts focus on **Select all**. Tab then goes Done → each group checkbox → that group's tasks, in screen order; controls that are off (nothing selected, nothing to undo) are skipped. Space on a group checkbox selected its 6 tasks; Space on a task unticked it and kept focus there. Escape left select mode with focus back on **Select**.
- [x] **Accessibility tree.** The bar is a toolbar named "Bulk actions"; its buttons and menus are named (Select all 14 shown tasks, Clear the selection, Complete, Reopen, Status, Priority, Change date, Copy). Undo with nothing to undo is disabled and named "Nothing to undo". The group checkboxes are named "Select all in home" etc. and report `checked: mixed` when some of their tasks are selected; task boxes are "Select: <task>". The toolbar's Select reports `pressed: true` in select mode and is named "Leave select mode". The count is a polite live region.
- [x] **Fixed:** Done was named "Leave select mode", which leaves out the word on the button, so "click Done" in speech control wouldn't find it (WCAG 2.5.3, label in name). It's now "Done: leave select mode".
- [x] **Ticking without a redraw, on Android** (emulator, agenda): with Overdue selected, unticking Fix gate showed the dash at once, ticking it again showed the full tick, and the group checkbox then unselected all four.
- [x] **Ticking without a redraw, on iPhone** (iCloud vault, Obsidian quit and reopened to load the build): ticking "home" then unticking Fix gate showed the dash with 5 selected, ticking it again showed the full tick with 6, and the group checkbox then unselected all.

## Two-level grouping and Color

Checked on 2026-11-22 in Obsidian 1.15.1 (macOS) over the DevTools protocol, in the dark and light themes and with `app.emulateMobile(true)` in a 390 px window, using the test vault's views set to: Open tasks (base grouping then note, Color: Priority), All tasks by section (note then section, Color: Note property `owner`), the status board (Color: Due date), the agenda (Color: Note property `area`) and the month (Color: Priority). The `.base` files were put back afterwards.

- [x] **Grouping:** second-level headings sit under their group, indented and lighter, each with its own counts. In select mode every group and subgroup checkbox is at the same x as the task boxes (368 px on desktop, 24 px on the phone). Their names say where they are ("Select all in Edge cases in Alpha"), their focus keys include the parent group (so "Today" under two groups can't collide), and screen readers hear ", in Alpha" after a subgroup's name.
- [x] **Toolbar:** **then by** appears next to **Group** only while there is a grouping, and offers every key except the current group. On the phone it wraps next to **Reset** in the folded toolbar.
- [x] **Color:** tinted rows, cards and chips have the expected tone, a 3 px bar and a faint wash, in both themes; checkboxes don't move. Hover and selection still show. Words for screen readers are added once: "(due today)" on a status board card, but no second "(overdue)" where the card already says it.
- Found and fixed while checking:
  - Coloring by note property hashed "work" to red, which reads as overdue (the calendar outlines overdue tasks in red). Property values now use every theme colour but red.
  - Choosing **No grouping** hid **then by** but kept a saved second level, which would still have grouped the list with nothing on screen to explain it. No grouping now means none, and choosing it clears the second level.
- [x] **Android** (same day, emulator, Obsidian 1.15.1, with the same view settings pushed to the device):
  - Note-then-section subgroups and the owner colour drew as on the Mac, and the folded toolbar shows **then by** next to **Reset**.
  - Ticking the "Launch" subgroup's checkbox selected its 4 tasks and showed the dash on "Alpha" at once.
  - Complete changed 3 (the fourth was already done) and **Undo** from the bar put all 3 back. The notes were identical afterwards, and the device's `.base` files were put back.
  - The status board coloured overdue cards red and today's orange; the agenda coloured high orange and medium yellow.
- [x] **iPhone** (same day, Obsidian 1.15.1 on iOS 18.7 through iPhone Mirroring, the same view settings copied into the iCloud vault):
  - Note-then-section subgroups are indented under their note, and the owner colour shows as a bar and wash, as on the Mac.
  - Ticking the "Edge cases" subgroup selected its 4 tasks and showed the dash on "Alpha"; selected rows keep their bar.
  - Complete on the 4 and **Undo** from the bar both worked; the notes were identical afterwards, and the vault's `.base` files were put back.
  - The status board coloured overdue cards red and today's orange.
  - As before, iCloud delivered the new `.base` file before the new `main.js`, so the first launch showed the old build. A second restart a minute later loaded it.
- **Independent code review** (a separate reviewer given the diff, not these notes) found no serious bugs and confirmed rows are never lost or doubled, old `.base` files load, and the board and calendar stay one level. Fixed from it:
  - Changing **Group** to the key already chosen in **then by** left that hidden level saved and counted on the phone's toolbar button, so it could come back later. It's now cleared, and never counted.
  - Whether a card already said its tint was decided by matching words, so a property value such as "high priority" was wrongly silenced. Each tint now carries its kind, and one pure rule (`tintAlreadySaid`) decides for the list, board and calendar.
  - The list read the priority twice when the Priority column was shown. Re-checked in the app: the words are now left off when that column shows them.
  - A due date that doesn't exist (`2026-02-30`) was tinted as overdue; it isn't tinted now.
- Tests: `tests/grouping.test.ts` (both levels with every key, tags in several subgroups, base order, sections, filters before grouping, the same key twice, no grouping, a base without groups at either level, rows never lost or doubled across levels, saved and hand-edited queries, tags as the first level, the toolbar count) and `tests/tint.test.ts` (each mode, both task formats, finished tasks, dates that don't exist, missing or blank values, stable property colours that never use red, invalid modes, and when each place already says a tint). 758 tests pass.

## Bulk actions on a large vault

Run on 2026-11-21 on the Mac (Obsidian 1.15.1, DevTools protocol) in `perf-vault` (`npm run bench`'s synthetic vault: 5,003 notes, 10,511 tasks), with a temporary board and calendar base. Times run from the action until the view had been still for 150 ms; "blocked" is the longest stretch the main thread was busy (long tasks over 50 ms). The vault was backed up first and was byte for byte as before at the end (checksum of every note).

- [x] **Selecting.** With the fix below, ticking one task takes 1 ms in the list, 4–5 ms in a grouped list, 9–11 ms on the board and 4–5 ms in the agenda, with nothing blocked. Select all (10,511), a group of 2,001, a board column of 7,510, a Shift-click range of 312 rows and Clear each take 35–55 ms in the list and board, and 180–235 ms in the agenda (a full redraw of 10,511 tasks; once per action, not per tick).
- [x] **Fixed.** Before, ticking one task redrew the whole view to keep the group checkboxes right: about 35–50 ms in the list and board, and 200 ms of blocked main thread in the agenda on every tick. Ticks now update the group, column and day checkboxes in place; a check in the test vault confirmed the same checkbox goes all → some → all in the list, board and agenda without a redraw.
- [x] **Writing.** 312 tasks in 88 notes → Scheduled tomorrow: asked first ("Change 312 tasks in 88 notes?"), then 2.1 s; Undo 1.9 s. 2,001 tasks in 2,001 notes: 13.5 s, Undo 12.9 s, so about 6.7 ms a task at either size. The count updated every ~110 ms throughout, the main thread was never blocked for more than 56 ms (at the final redraw), and every line came back on Undo.
- [x] **Cancel.** Pressed at "Working… 65 of 256": 66 written (the one in progress finished), 190 skipped as cancelled, 56 skipped as already Low. Undo put back all 66.

## Select mode layout polish

Checked on 2026-11-21 by measuring the bar and checkboxes on the Mac (DevTools protocol) and looking at the Android emulator.

- [x] **One row of controls.** Before, the bar's buttons were 18 px tall and its menus 30 px; now every control is 30 px on the same line. On the phone, Date and More use the same text size and height as Complete.
- [x] **Menus fit their labels.** They were 98–168 px wide (Copy 162 px, sized to its longest option); now 73–119 px. iOS sizes menus its own way, so there they're as before.
- [x] **Group checkboxes line up.** They were 5 px left of the task boxes on the board and 9 px in the agenda; now they're at the same x in the list, board, agenda and the month view's No date tray, on desktop and on the phone.
- [x] **"0 ms" stays together.** The stats line used to leave "ms" alone on a line on the phone; the number and unit now wrap as one.
- [x] The README and listing images were retaken to match.
- [x] **iPhone** (2026-11-22, Obsidian 1.15.1 on iOS 18.7, a 390 pt wide iPhone, through iPhone Mirroring). Sizes were read on the phone by a temporary probe plugin that wrote them to a file in the vault; it was removed afterwards.
  - Every bar control is 44 px tall (Obsidian's touch height on iOS), Complete, Date and More alike.
  - Group checkboxes sit at the same x as the task boxes in the list, the board (each column) and the agenda.
  - Ticking a group selected its tasks, unticking one task showed the dash, and Complete on 2 tasks followed by Undo from the bar put both lines back. The notes were identical to the backup afterwards.
  - Found and fixed: at iOS's taller button size the bar's top row (count, Select all, Undo, Done) needed 351 px and had 340, so Undo and Done wrapped and the bar became three rows. On phones the top row is now a grid that never wraps, the buttons in it have narrower padding, and the count shortens with an ellipsis if it must. Measured after the fix: two rows, with 33 px to spare at "14 selected", so a 375 pt iPhone fits too.
  - The first look was misleading: iCloud brought the new `main.js` to the phone before the new `styles.css`, so the bar briefly drew with the 1.3.0 styles. Check the probe or the vault's file dates before judging a layout on iOS.
  - **Android after the fix** (same day, emulator, 412 dp wide): the bar stays two rows, including with "14 selected". The group boxes line up in the agenda and on the board. Complete on 2 board cards and Undo from the bar left the notes identical.

## Select bar contrast on phones

Checked on 2026-11-22 in Obsidian 1.15.1 (macOS) with `app.emulateMobile(true)` in a 390 px window, over the DevTools protocol.

- [x] **Found:** on phones and tablets Obsidian colours buttons with the secondary background, which is also the bar's colour. In light themes the bar's buttons (Select all, Undo, Done, Date, More) were the same rgb(246, 246, 246) as the bar and looked like plain text; in dark themes they were already lighter than the bar.
- [x] **Fixed:** on touch devices the bar takes the page's background. Measured: light, bar 255 and buttons 246; dark, bar 0 and buttons 52. The buttons now sit on the bar as the toolbar's controls sit on the page. Desktop is unchanged.
- [x] **Themes:** the phone pass of the theme check (five themes, light and dark, four views) still gives two rows of 44 px controls, nothing overflowing and every group checkbox lined up; the buttons stand out from the bar in each.

## Release 1.4.1

Test pass on 2026-11-22 for the batch #57–#60 (the directory review's two CSS warnings, the manifest description and the Discussions links), on `main` at `79ab43c` plus the version bump. Only CSS, the manifest's description and docs changed since 1.4.0.

- [x] **Automated:** build, 758 tests and lint (no warnings) pass. **Fuzz, large run** (`FUZZ_CASES=200000 FUZZ_SEED=7`): no failures (9 s).
- [x] **Desktop:** screen-reader text is 1×1 px, clipped, and still read ("To do 13 tasks"); the select bar keeps 16 px between groups and 4 px between rows; the quick pass (tick, board drag, a bulk change on 4 tasks and its Undo) changed only the intended lines, which were put back.
- [x] **Android** (emulator): the phone bar is still two rows with its own spacing, nothing overflows. The device's board and calendar bases still had the Color settings from the 1.4.0 screenshots (an earlier restore compared notes but not `.base` files); they now match `test-vault/` exactly. Compare `.base` files too when restoring.
- [x] **iPhone, Windows:** not needed. No code changed; the two CSS rules use properties every engine supports.
- [x] **Screenshots:** unchanged; nothing visible changed.

## Community directory review of 1.4.0

The directory's automated review reported two browser-feature warnings and one disclosure (2026-11-22). None blocks installing.

- [x] **"css-clip-path is only partially supported by Obsidian 1.11.4":** from the screen-reader-only text class. It now hides with `clip: rect(0 0 0 0)` (with a 1 px box, negative margin and no padding or border). Checked over the DevTools protocol: the text is 1×1 px and clipped, and the accessibility tree still reads it (board headings "To do 13 tasks", where "tasks" is the hidden part).
- [x] **"multicolumn is only partially supported":** from `column-gap` in the select bar's flex row, which the check reads as multi-column layout. It's now the `gap` shorthand; measured the same 16 px between groups and 4 px between rows. The stylesheet has no other `column-` property.
- [x] **Clipboard access:** **Copy** in select mode writes the selected tasks to the clipboard; Tasklines never reads it. The README's Privacy section now says so.

## Release 1.4.0

Full test pass on 2026-11-22 for the batch #51–#55 (select-mode polish, the phone bar, two-level grouping and Color), on `main` at `55d9125` plus the version bump and screenshots.

- [x] **Automated:** build, 758 tests and lint (no warnings) pass.
- [x] **Fuzz, large run:** `FUZZ_CASES=200000 FUZZ_SEED=7`: no failures (10 s).
- [x] **Themes:** grouping and Color in the default theme, Minimal, AnuPpuccin, Things and Blue Topaz, light and dark, in the list (note then section, Color by owner), the status board (Color by due date), the agenda and the month (Color by priority), at desktop width and in phone emulation at 390 px: 160 combinations. Every group and subgroup checkbox lined up with the task boxes and every tint drew its bar; the screenshots were looked at.
- [x] **Desktop:** ticking a task wrote `✅ <today>` on its line only; a board drag wrote `[/]` on its Dataview line; a bulk "one week later" on 4 agenda tasks and its Undo; and, with subgroups, ticking the "Edge cases" subgroup selected its 4 tasks (dash on "Alpha"), setting priority Low wrote 🔽 on each (outside the inline code) and Undo restored them. Only the intended lines changed, and the notes were put back.
- [x] **Android** (emulator): the list, the board (card ⋯ menu move to In progress, scrolled into view, and Undo from the notice), a status edit from the cell's picker (`[/]` on a Dataview line) and New task (one line after the note's last task). The diff showed exactly those changes; the notes were put back.
- [x] **iPhone, Windows:** not repeated. The iPhone was checked for #52, #54 and #55; nothing in this batch reads or writes files differently, which is when RELEASE.md asks for Windows.
- [x] **Screenshots:** all README images retaken, and the listing images replaced with a set of exactly 5 desktop and 5 phone images (see RELEASE.md, Screenshots).

## Release 1.3.0

Full test pass on 2026-11-21 for the batch #46–#49 (bulk actions and their follow-ups), on `main` at `fa12642` plus the version bump and screenshots.

- [x] **Automated:** build, 726 tests and lint (no warnings) pass.
- [x] **Fuzz, large run:** `FUZZ_CASES=200000 FUZZ_SEED=7`: no failures (9.4 s).
- [x] **Desktop:** the Bulk actions sections above, plus a quick pass on this commit. In the list, ticking Write announcement wrote `✅ 2026-11-21`. On the board, dragging Confirm catering to In progress wrote `[/]` on its indented Dataview line. In the agenda, a bulk "one week later" on 4 tasks and its Undo. The notes were put back afterwards.
- [x] **Android, iPhone, Windows:** see Bulk actions above (each platform checked, Windows with a CRLF note), and the tick check for #48 on Android and iPhone.
- [x] **Screenshots:** `docs/screenshots/bulk.png`, and listing images `desktop-6-bulk.png` and `mobile-3-select.png`.

## Fuzz testing

`tests/fuzz.test.ts` generates random task lines and notes and checks the write-back rules: a tick, an edit or a new task changes only its own line, every line ending survives, the line stays a task in its own format, inline code is never touched, an edit reads back as set, and tick-then-untick restores the line. `npm test` runs 3,000 cases. On 2026-11-20 it ran 200,000 cases on each of six seeds (1.2 million lines) with no failures.

Found and fixed (each one is now a fixture or an edit check):
- A block ID right after the checkbox (`- [ ] ^id`) was read as text by the parser but treated as a block ID by edits.
- A bare 🔁 directly before a Dataview field took the field as its repeat rule, so an unticked task kept a stale `[completion:: …]`.
- A repeat rule ran on into inline code that followed it.
- A bare 🔁 followed by another emoji became an empty repeat rule, so ticking such a task was refused.
- Edits on lines with repeated or competing fields (two priorities, a date in both styles, a repeat rule that ended at the field being changed) could leave the line reading differently. Every edit now checks that the line reads back as asked, with the description and repeat rule unchanged, and refuses otherwise. Clearing a date removes every copy of it.
- New task refuses text that would not read back with the chosen due date or priority (for example a 🔁 typed into the text).

## Accessibility

Run on 2026-11-20 in Obsidian 1.15.1 (macOS) with axe-core 4.10.3 (run from the developer console, not committed) and a keyboard-only pass logged with a focus listener.

- [x] **axe-core:** no violations on the view, with the toolbar open and with a cell editor open. Before the fixes it reported a missing table role (critical), an unlabelled cell dropdown (critical) and low contrast on active chips and the New task button (serious).
- [x] **Keyboard:** Tab and Shift+Tab move through checkbox, task link and each editable cell in order. Space ticks and reopens a task. Enter opens a cell's editor, Enter saves and Escape cancels, and focus returns to the cell. After a tick or an edit redraws the list, focus stays on the same control of the same task, even when the task moves to a new position.
- [x] Checkboxes and task links show a clear focus ring.
- Found and fixed:
  - The grid now has `role="table"`, a full `aria-rowcount` and `aria-rowindex` on each drawn row (only on-screen rows exist). Group headings are rows with a row header.
  - Cell editors are labelled ("Priority for Fix gate"), and the 🔁 marker is announced as "Repeats every week".
  - Focus was lost to the page after every redraw. The list now restores it by task and control.
  - The Enter that saved a cell editor reached the cell and reopened the editor.
  - Active chips and the New task button use a darker accent so small text meets 4.5:1 contrast.
- [ ] Not covered: listening with VoiceOver or NVDA. The roles and labels follow the ARIA table pattern, but a screen-reader pass is still worth doing.

## Upgrade and downgrade

Run on 2026-11-20 in Obsidian 1.15.1 (macOS) with the published 0.9.0 and 0.9.9 release files, swapped into the test vault from the developer console.

- [x] **Formats unchanged since 0.9.0:** the settings fields, the view options stored in `.base` files (`taskQuery`, `showToolbar`, `taskCol_…`), the saved filter's shape and the code that reads it back (`normalizeQuery`) are identical in 0.9.0 and 0.9.9.
- [x] **0.9.0 → 0.9.9 → 0.9.0:** 0.9.0 saved non-default settings (completion date off, Tasks off, Dataview fields, an extra custom status, an excluded folder) and a customised view (Done and High chips, tag filter `#work`, group by status). After the upgrade, and again after downgrading, the settings, the saved filter, the active chips, the sort and group menus and the tag filter were identical. Neither version rewrote the other's `data.json` or `.base` file, and no errors were logged.
- The stats line differs only where 0.9.1 changed how notes are counted, by design.

## Soak test (memory and listeners)

Run on 2026-11-20 in Obsidian 1.15.1 (macOS) in the perf vault (5,000 notes) with 0.9.9, from the developer console. Measured after each batch: live change listeners, cached notes, Tasklines views, rows and page elements, and JavaScript heap.

- [x] **300 opens and closes of the base:** 0 listeners and 0 views afterwards, and page elements back to the starting count.
- [x] **2,000 note edits with a view open:** 1 listener, 1 view and the same number of rows and elements throughout.
- [x] **200 notes created, renamed and deleted with a view open:** the cache stayed at one entry per note (deleted and renamed paths dropped).
- [x] **Heap** rose and fell with garbage collection (79–166 MB) and ended at 85–101 MB, with no steady climb.
- [x] **Plugin turned off and on 30 times with a view open:** the open view keeps the old code until closed (a known Bases behaviour), but nothing accumulates. Closing it returns to the starting state, and a fresh view has exactly 1 listener.

## Oldest supported Obsidian

`manifest.json` declares `minAppVersion` 1.10.0. The oldest public 1.10 release is 1.10.3 (1.10.0 to 1.10.2 were early-access builds). Run on 2026-11-20 on the Windows 11 test PC with Obsidian 1.10.3 (official installer, version confirmed from the running app) and Tasklines 0.9.9, driven over the Chrome DevTools Protocol. No errors or exceptions were logged.

- [x] The plugin and the Tasks plugin load. The view renders with its columns, table semantics and stats line.
- [x] Tick, recurring completion through Tasks (next occurrence above), and due date (Enter), priority and status edits each changed only their line, and the CRLF note kept CRLF throughout.
- [x] Toolbar: the Done chip and group by status work.
- [x] Newer calls used by Tasklines (the cross-window `instanceOf()`, run on every redraw) exist in 1.10.3. `showPicker()` is only called on phones and is guarded.
- Not covered on 1.10.3: notices and modals (off-screen session). They use the same Obsidian APIs as on 1.15.1.

## Oldest supported Obsidian for the board (1.13)

From 1.0.3 `minAppVersion` is 1.13.0. The oldest public 1.13 release is 1.13.4 (1.13.0 to 1.13.3 were early-access builds).

Run on 2026-11-21 on macOS with the official `Obsidian-1.13.4.dmg`, signed by Dynalist Inc. and notarized. It ran from the mounted image with its own `--user-data-dir`, on a copy of `test-vault/`, with Tasklines from `main` (1.1.1 plus the unreleased accessibility fixes) and Tasks 8.6.0. It was driven over the DevTools protocol, and the version was confirmed from the running app. Nothing was logged as an error.

- [x] Both plugins load. The three board views render with the right columns, which shows the view's **Columns** dropdown is read correctly. The list view renders with its table, and the board hides the toolbar's group control.
- [x] Moves each wrote exactly one intended line:
  - To do to In progress.
  - Done to Cancelled (`❌ <today>`).
  - A recurring task to Done (completed by Tasks, next occurrence above).
  - Overdue to Today.
  - Later to No due date (field removed).
  - Medium to Highest (🔺 before `^beta-block`).
- [x] Drops onto the card's own column and onto Later were refused.
- [x] After a move, the live region announced it ("Moved "Write announcement" to In progress.").
- [ ] Not confirmed on 1.13.4: the **Undo** notice. No notice appeared, but Obsidian's own `new Notice('…')` didn't appear either. A separate Settings window had opened on first launch and held focus, so this looks like Obsidian not showing notices in an unfocused window, not a Tasklines problem. `Notice` and the `DocumentFragment` helpers Tasklines uses exist in 1.13.4. The test was cut short before the window could be focused.
- The download, the mounted image and the vault copy were removed afterwards.

## Declarative settings (1.0.3)

From 1.0.3 the settings tab uses `getSettingDefinitions()` (Obsidian 1.13+) and `minAppVersion` is 1.13.0. Checked on 2026-11-20 in Obsidian 1.15.1 (macOS), after quitting Obsidian so the Settings window loaded the new code:

- [x] Settings search finds Tasklines' settings ("excluded folders", "completion date") and jumps to them.
- [x] The tab shows the three headed groups, the format dropdown, the wide statuses box with its reset button, and the excluded-folders box.
- [x] Each control saves: the completion-date toggle writes `auto`/`off`, the Tasks toggle writes `true`/`false`, and excluded folders saves its text. An invalid status line shows its warning as you type, and the reset button restores the defaults and clears it.
- [x] Lint reports no warnings.
- Obsidian 1.10 to 1.12 keep 1.0.2 through `versions.json`.


## Task board

Checked on 2026-11-21 in Obsidian 1.15.1 (macOS), with the Tasks plugin enabled, using `test-vault/Task board.base`. Drags were sent as DOM drag events from the developer tools protocol. macOS shows Obsidian menus as native menus, so the card menu was opened on screen and its items were then run from the menu object.

- [x] Status board: To do, In progress, Done and Cancelled columns. Dragging a card writes one line and moves the card. Dropping on its own column is refused while dragging.
- [x] Undo in the notice restored the exact line (Dataview style, tab indent).
- [x] Card menu: "Move to To do" was disabled for a to-do card, and "Move to Done" added `✅ <today>`. Keyboard focus followed the card, and the live region announced the move.
- [x] A note changed during a drag (which redraws the board), and the drop still landed.
- [x] A recurring task dragged to Done was completed by Tasks: next occurrence above, done line below.
- [x] Cancelling a recurring Tasks-style task added `❌ <today>`.
- [x] Due-date board: Overdue, Next 7 days and Later are dashed, show their explanations, and refuse drops. Today and Tomorrow set the date, and No due date removes it.
- [x] Priority board: dropping on High added ⏫ to a task inside a callout.
- [x] Failure cases (2026-11-21, same setup). Each was refused with a notice, and the note was left as it was:
  - The note changed while its card was being dragged. The drop was refused with "The task line changed since the view was drawn", and the later edit was kept.
  - Undo after the line was edited again was refused the same way. The move and the later edit were both kept.
  - A cancelled recurring task dropped on Done got the "Reopen it first" message.
  - The Tasks plugin was replaced with a stand-in that returns In progress, then a recurring task was dropped on Done. It was refused with "would move this task to a status other than done". The Tasks API is a getter that returns a new object on each read, so the stand-in has to be set on the plugin instance (`Object.defineProperty`), not on `apiV1`.
- [x] Performance (2026-11-21, `perf-vault`, 5,008 notes, 10,512 tasks, Obsidian 1.15.1 on an M-series Mac):
  - The status board opened in 115 ms; the list view of the same vault took 148 ms. Each column draws 100 cards, about 1,900 DOM nodes in all.
  - Each "Show more" redraws the whole board: 17 ms with 300 cards on screen, rising to 42 ms with 900. Changing a note showed on the board 126 ms later.
  - The due-date board opened in 115 ms.
- [x] **Android** (2026-11-21, Android Studio emulator, API 37, Obsidian 1.15.1, Tasks enabled). The vault was copied in and out with `adb`, and the notes were diffed on the Mac afterwards: every change was exactly one intended line.
  - Columns are most of the screen wide with the next one peeking in, and the toolbar folds into "Filter, sort (N)".
  - The **⋯** menu opens as Obsidian's bottom sheet, with the card's own column disabled. On the due-date board it lists only Today, Tomorrow and No due date.
  - Menu moves worked:
    - To do to In progress.
    - In progress to Done, which added `[completion:: …]`, and **Undo** in the notice put the line back exactly.
    - Overdue to Tomorrow.
    - Medium to Highest, kept before `^beta-block`.
  - A recurring task moved to Done from the menu was completed by Tasks, with the next occurrence above it and no Undo offered.
  - Unticking a done card reopened it and removed its ✅ date.
  - Found and fixed:
    - After a menu move, focus followed the card by focusing its **⋯** button. That scrolled the board only as far as the button, which left columns half off screen. The whole column and card are now scrolled into view first.
    - On phones a sideways swipe could also stop between columns. It now settles on a whole column (scroll snap).
    - The Undo notice now stays 8 seconds instead of 6, to give time to reach it on a phone.
    - Found while checking the scrolling fix on desktop: ticking a checkbox, in the board or the list, dropped keyboard focus to the page. The checkbox was disabled while the change was saved, and Obsidian 1.15.1's Chromium moves focus away from a disabled element. It is now marked busy (`aria-disabled`) instead. Focus stays on the checkbox and follows the task after the redraw, which the accessibility check above expects.
  - Not a Tasklines problem: the emulator's Play Store updated Android WebView in the background, and Android closed Obsidian for the update (`killDueToPackageUpdate` in the device log).
- [x] **Real mouse drag** (2026-11-21, macOS, Obsidian 1.15.1, with the real pointer through computer use). A background drag can't start a macOS drag session, so this needs Obsidian in front.
  - While dragging, Obsidian's preview of the card follows the pointer, the original card dims, and the target column gets an accent outline. The outline stays while the pointer is over a card in that column.
  - Dropping on another column wrote one line ("Confirm catering" to In progress), and a real click on **Undo** restored a later move.
  - Dropping on the card's own column did nothing.
  - Dropping a card into an open note in a split pane inserted nothing and changed nothing. The editor sees the drag, but the card carries only Tasklines' own drag type.
  - Found and fixed: hovering anywhere on a card showed its column's name as a tooltip, and hovering a list row showed "Tasks". Obsidian shows any `aria-label` as a tooltip, and the card lists and the table were named that way. They are now named with `aria-labelledby` (the column title, and a hidden "Tasks" label), so the names are kept and the stray tooltips are gone. Controls such as checkboxes still show their own tooltips.
- [x] **iPhone** (2026-11-21, Obsidian 1.15.1 for iOS, Tasks enabled, driven through iPhone Mirroring). The vault was reset over iCloud to the original notes and the build from `main` (1.1.1 plus the tooltip fix). Obsidian was reloaded once the files had synced, and the run started from the original counts (14 open, 4 overdue, 1 done). Afterwards every note was diffed on the Mac: each change was exactly one intended line, and the notes kept their final newline.
  - Columns are most of the screen wide with the next one peeking in, and the toolbar folds into "Filter, sort (N)".
  - The **⋯** menu opens as the iOS bottom sheet, with the card's own column disabled. On the due-date board it lists only Today, Tomorrow and No due date.
  - Menu moves:
    - To do to In progress.
    - In progress to Done, and **Undo** put the line back.
    - Done to Cancelled swapped ✅ for ❌, and Cancelled to To do removed the ❌.
    - Overdue to Tomorrow.
    - Tomorrow to No due date removed the `[due:: …]` field.
    - High to Highest (⏫ to 🔺).
  - After each move the board scrolled the card's whole column into view.
  - A recurring task moved to Done was completed by Tasks, with the next occurrence above it and no Undo offered. Ticking a card's checkbox added `✅ <today>`.
  - The Overdue column shows its dashed border and explanation.
  - iOS doesn't focus a tapped checkbox, so after ticking, the board stays where it is rather than following the card. That's fine on a phone.
  - Not covered: swiping between columns, because iPhone Mirroring doesn't pass mouse drags or scrolling through as touch swipes. Arrow keys from a hardware keyboard scroll the board, but WebKit doesn't snap keyboard scrolling to columns. Swipe snapping was checked on Android.
  - Obsidian for iOS rewrote `Project tasks.base` in its own format when it opened it, as desktop Obsidian does. Tasklines doesn't write that file in these tests.
- [x] **Accessibility tree** (2026-11-21, Obsidian 1.15.1 on macOS, read through the developer tools protocol with `Accessibility.getFullAXTree`, the roles and names VoiceOver uses):
  - Board: each column is a level-3 heading ("To do 13 tasks") followed by a list named by its title (`aria-labelledby`). Each card is a list item with:
    - a checkbox ("Complete: Fix gate", "Reopen: …" when done, mixed when in progress);
    - a link ("Fix gate — open Projects/Beta.md at line 6");
    - a "Move: Fix gate" button with `hasPopup=menu`;
    - named icons ("high priority", "Repeats every week").
  - List view: a table named "Tasks" (`aria-labelledby`) with column headers. Group rows have the group as a row header, and editable cells are labelled "Edit due: 2026-11-30".
  - After a move, the polite, atomic live region reads "Moved "Confirm catering" to In progress.".
  - Found and fixed:
    - An overdue date on a card was shown only in red. It now carries hidden text, "(overdue)".
    - The column count was named with `aria-label` ("13 tasks"), which Obsidian shows as a tooltip. It now uses hidden text, and the heading still reads "To do 13 tasks".
- [x] **VoiceOver** (same day, partial, the user listening while Claude pressed the keys):
  - Tabbing from the To do heading read the first card's checkbox as "Complete: Fix gate, unchecked, checkbox", then its link with the note and line, then "Move: Fix gate" as a menu button.
  - The pass stopped before moving a card from the menu. The announcement is covered by the live-region check above.
  - The first attempts heard nothing, because VoiceOver's Quick Start window, which opens the first time VoiceOver is switched on, kept VoiceOver's attention.
- [ ] Not covered: hearing VoiceOver read a move and the column headings, and NVDA on Windows.
- Known limit: **Undo** lives in Obsidian's notice, which keyboard and screen-reader users can't easily reach before it closes after 8 seconds. Undo is a convenience: a move can always be made again in the other direction.

## Urgent-and-important board and New task base

Checked on 2026-11-22 in Obsidian 1.15.1 (macOS), using `test-vault/`. Clicks were sent as real input events through the developer tools protocol, with native menus turned off for the test (then back to the default).

- [x] **New task base** (command, with `Projects/Alpha.md` open) created `Projects/Projects tasks.base`, opened it, and showed a notice. Its four views render: Open tasks (grouped by note), Board, Urgent and important, Calendar.
- [x] The folder's right-click menu has **New task base** right after **New base**. Choosing it again created `Projects tasks 2.base`, not a replacement. The vault root's menu has it too.
- [x] A folder named `Café & Co's ü/Sub folder`: the base listed only that folder's two tasks. Obsidian won't create folders with `"`, `:` or `#`, so the unit tests parse the YAML for those names instead.
- [x] Urgent and important board on the test vault: Do first (Fix gate: ⏫, overdue), Schedule (Draft spec: high, no date), Delegate (Confirm catering due today, three overdue recurring tasks), Later (eight). Each box shows its meaning under the title.
- [x] Card menu on Draft spec: "Move to Schedule" disabled, the others enabled. **Move to Do first** added `[due:: <today>]` in the line's Dataview style. **Undo** put the line back.
- [x] Refused with a notice, the note unchanged:
  - Write announcement (Later) → Do first: "Move it to Schedule or Delegate, then here."
  - Recurring: water plants (Delegate) → Later: "A recurring task needs its due date."
- [x] **Android** (2026-11-22, emulator, API 37, Obsidian 1.15.1):
  - Long-pressing `Projects` in the file list shows **New task base** with its icon, right after **New base**. It created `Projects tasks.base`, byte for byte what `folderBaseContent` writes, and opened it with the notice.
  - The Urgent and important view shows one box per screen, with the next peeking in. A swipe snapped to the next box.
  - Card menus grey out the card's own box. Fix gate → Delegate removed `⏫` (the board followed the card), and **Undo** put it back. Dataview style → Delegate wrote `[due:: <today>]`, and **Undo** put the old date back.
  - Refused with notices, nothing changed: Confirm catering → Schedule ("Move it to Later or Do first, then here.") and Recurring: water plants → Later ("A recurring task needs its due date.").
  - Afterwards the device's notes were byte for byte as before. Found on the way: the device's three `.base` files were empty, from the 1.4.1 restore. They were put back from `test-vault/`, and the whole device vault now matches it.
- [x] **iPhone** (2026-11-22, iPhone Mirroring, Obsidian for iOS, iCloud vault):
  - The first launch still had the old `main.js` (no menu item): iCloud delivered it about a minute later, and the next launch had it.
  - Long-pressing `Projects` shows **New task base** right after **New base**. It created `Projects tasks.base`, the same bytes `folderBaseContent` writes, and opened it with the notice.
  - Fix gate → Schedule removed its date (the overdue count went from 4 to 3), and **Undo** put it back.
  - Draft spec → Delegate was refused: "Move it to Do first or Later, then here."
  - Afterwards the notes matched the backup byte for byte, the test base was deleted, and the iCloud vault matches `test-vault/`.
- [x] **Themes** (2026-11-22, Mac): default, Minimal, AnuPpuccin, Things and Blue Topaz, each light and dark, on `Task board.base` → Urgent and important.
  - Every column is 272 px wide, and the titles, notes, cards, dates and priority marks follow each theme.
  - Title contrast is 6.6:1 to 18.8:1. The notes under the titles use the theme's muted text, 3.3:1 (AnuPpuccin light) to 9.9:1, like the existing column notes and other muted text in Obsidian.
- [x] **Drag and drop** (same day, drag events sent to the page):
  - A card dropped on its own box isn't accepted (no highlight, no change).
  - Draft spec dropped on Do first got `[due:: <today>]` and moved there. **Undo** restored the line.
  - Write announcement dropped from Later on Do first: the box highlights (as for the other refused moves on the boards), then the drop is refused with the two-step notice, and the line is unchanged.

## Urgent-and-important board as a 2×2 grid

Checked on 2026-11-22 in Obsidian 1.15.1, with `test-vault/Task board.base` → Urgent and important. Pane sizes were set on the view's container through the developer tools protocol.

- [x] **Layout by size** (board size in brackets):
  - Grid at 1,100 px (1,053 × 660) and 800 px (753 × 638). It stayed a grid at 593 px wide, inside the slack, and became columns at 533 px.
  - Columns when the board was short: 309 px and 229 px tall in wide panes.
  - Axis labels show only in the grid.
- [x] **Rows share the height:** all four boxes are in view. Delegate and Later scroll inside, and no card spills past its box. An earlier version that let rows grow with their cards cut off Later's last card; the UI review caught it.
- [x] **Moving cards in the grid:**
  - Drag to Do first, then **Undo**. Dropping on its own box isn't accepted, and the diagonal drop is refused.
  - ⋯ menu move of Fix gate to Schedule: focus followed the card into Schedule and stayed visible. **Undo** restored the line.
- [x] **Hidden tab:** switching to another tab and back kept the grid and a box's scroll position. The axis labels are `aria-hidden`.
- [x] **Android** (emulator): portrait keeps swipeable columns, and so does landscape, where the board is about 200 px tall. The device vault was unchanged afterwards.
- [x] **Windows** (same day, hypatia over SSH and the developer tools protocol, Obsidian 1.15.1, a 1,024 × 767 window):
  - Grid at board widths 756 and 1,056 px. Columns when the board was under 400 px tall, which happens sooner here because the toolbar wraps.
  - Scrollbars are 12 px wide and appear only on the boxes that are full.
  - Shrinking the width a few pixels at a time (with a tall view, so only width changed): the grid held down to a 589 px board and switched to columns at 586. Widening, it stayed columns until 612 and then switched back. That's exactly one flip each way, and none in 3 seconds held still near the threshold.
  - The box counts are grey (`rgb(92, 92, 92)`). They look coloured in screenshots only because of ClearType.
  - Afterwards the test folder was removed, Obsidian stopped, and `obsidian.json` restored.
- [x] **Embedded in a note** (`![[Task board.base#Urgent and important]]`, live preview and reading view, a 700 px wide note): grid with the axes. Found and fixed: an embed's height follows its content, so rows that share the height grew to the fullest box. Do first, with one card, was 623 px tall, and the embed was 1,520 px. Embedded boards now size each row to its own cards (top 131 px, bottom 623 px, board 1,308 → 816 px). Only width decides the layout there, since judging by a content-driven height could flip it back and forth. Nothing spills. In a 520 px pane the embed shows columns that scroll sideways.
- [x] **Popout window** (1,000 × 900): grid. Narrowed to 560 px it showed columns, and widened again it showed the grid. A drag inside the popout wrote `[due:: <today>]`, and **Undo** restored it. The popout was closed afterwards.
- [x] **Themes on the grid** (default, Minimal, AnuPpuccin, Things, Blue Topaz, light and dark): every one shows the grid with its axes. Axis labels use muted text, from 3.5:1 (AnuPpuccin light) to 9.4:1, like the box notes.
- [x] **Regression pass** over every view in `test-vault/`: the three list views, the status, due and priority boards (272 px flex columns, no grid, no axes) and the calendar and agenda all render as before, with no errors in the console.
- [x] Build, lint (no warnings), 787 tests, and fuzz at 200,000 cases (seed 7) pass.
- [x] **iPhone** (same day, iPhone Mirroring, iCloud vault): the Urgent and important board stays swipeable columns, with no axes. As before, iCloud delivered the new `main.js` only after a second restart. The first launch still said "Drop tasks here" in an empty box, and the second said "No tasks", which proves the new build loaded. Mirroring doesn't pass sideways swipes or scrolls through, so the other boxes were checked on Android. The search typed for the test was saved into `Task board.base`; it was put back, and the iCloud vault matches `test-vault/`.
- [ ] Not covered: an iPad (no device).

## New task base on Windows

Checked on 2026-11-22 on hypatia (Windows 11, Obsidian 1.15.1, over SSH and the developer tools protocol), running the command from notes in different folders of a copy of `test-vault/`.

- [x] **A name that differs only in case:** `Projects` already held `projects TASKS.base`. The command made `Projects tasks 2.base`, then `3`, and left that file byte for byte as it was. Without the case-blind check, Windows would have refused to create the file.
- [x] **Folder names:**
  - A deep folder `Deep/a/b/c` got `c tasks.base`, listing only its own task.
  - The vault root got `Tasks.base`, with every task.
  - A folder made in Obsidian on Windows, `Café & Co's ü 日本/Sub folder`, got `Sub folder tasks.base`, listing only its two tasks. Each new base opened with the notice, and its Urgent and important view sorted the folder's tasks.
- [x] **On disk:** the new files have plain LF line endings and no byte-order mark, like the ones Obsidian writes.
- Test setup notes:
  - Windows' `Expand-Archive` misreads UTF-8 names in a zip made on the Mac (`Café` arrived as `CafÃ©`), so unusual names have to be created on Windows.
  - Names from the Mac use the decomposed form of accents, so look files up by normalized path.
- [x] Afterwards Obsidian was stopped, `obsidian.json` restored, and the test folder removed.

## Release 1.5.0

Batch: the urgent-and-important board (#63), its 2×2 grid (#64, #65) and **New task base** (#63). The full pass ran on `main` at f991bff plus this release commit (version, docs and images only):

- [x] Build, lint (no warnings), 787 tests, and fuzz at 200,000 cases (seed 7).
- [x] Desktop: the board, the grid, New task base, embeds, a popout window, five themes, and a regression pass over every view (see the sections above).
- [x] Android, iPhone and Windows: see the sections above.
- [x] Images: `docs/screenshots/urgent.png` is new. In the directory set, `desktop-4-urgent` replaces `desktop-5-bulk` (Calendar moves to 5), and `mobile-3-card-menu` was retaken on the new board. Afterwards the Mac window, theme and sidebar were put back, the Color setting used for the images was reverted, and the emulator's vault matches `test-vault/`.

## Languages, week starts and right-to-left

Run on 2026-11-23 in Obsidian 1.15.1 (macOS) with Tasks 8.6.0, in a separate demo vault and profile, with notes in Arabic, Hebrew, Japanese, German and mixed scripts. Every view was opened in each language and checked for clipped or overflowing controls.

- [x] German, Japanese, British English, Arabic and Hebrew: the table, board, 2×2 grid and calendar lay out correctly.
- [x] The calendar starts on the language's first weekday (German and British English Monday, Japanese and Hebrew Sunday, Arabic Saturday), and its headings line up with the dates.
- [x] Right-to-left: columns, the grid and the calendar mirror. Fixed here: English task names were cut off at their start, mixed text and summary numbers were out of order, and calendar borders were on the wrong side.
- [x] In Arabic, date edits, ticking, board moves, grid moves and calendar moves wrote the expected line, with 0-9 dates.
- [x] Fixed here: in Arabic the Tasks plugin wrote `📅 ٢٠٢٦-١١-٢٩`, which neither plugin reads as a date. Tasklines now refuses that output. A plain task is completed by the built-in toggle with its dates intact, and a recurring task is refused with nothing changed.

## Release 1.5.1

Batch: real-world task lines (#72), easier bug reports (#73), and other languages and right-to-left (#74). The full pass ran on `main` at fa5e18b plus this release commit (version only):

- [x] Build, lint (no warnings), 1,590 tests, and fuzz at 200,000 cases (seed 7). An earlier fuzz run failed its 50 ms per-line timing check on a different random line each time while another test suite was using several cores; each line parsed in under 7 ms alone, and the run passed once the machine was quiet.
- [x] Desktop (macOS, Obsidian 1.15.1, Tasks 8.6.0): every view in `test-vault/` (three lists, four boards, three calendars) renders with no console errors, and ticking from the list writes the note. The batch's own sections are above (languages and right-to-left), and the link, code and debug-info checks ran in a separate demo vault.
- [x] Windows (hypatia, Obsidian 1.15.1, Tasks 8.6.0, separate profile): dates in links and code stay text, a tag after a repeat rule survives, date edits and ticks write the expected lines, a CRLF note keeps its line endings, the board and calendar moves write one line each, and Copy debug info has no note content. The real `obsidian.json` was unchanged and the test folder was removed.
- [x] Android emulator (Obsidian 1.15.1, Tasks 8.6.0): the same checks, without drags (phones move cards with the menu). The emulator's vault matches `test-vault/` again, checked after a reboot. Note for testers: copying files and stopping the emulator straight away can leave them empty, and Obsidian then fills an empty `.base` with a default table view. Run `adb shell sync` before stopping it.
- [x] iPhone (iCloud vault): with the old build the table showed the bugs (the link's date taken out, `#home` missing, two false overdue tasks). After a restart picked up the new build, links and code stayed text, `#home` showed, and a tick synced back as `- [x] Tick me 📅 2026-11-29 ✅ 2026-11-24` with the other lines untouched. The vault and plugin were put back afterwards.


## Release 1.5.2

Batch: bases redraw after Tasklines turns on, and mixed tab and space nesting (#76); the redraw for bases embedded in notes (#81); tests, docs and process (#77, #78, #79, #80). The full pass ran on 2026-11-25 on `main` at 2ce140a plus this release commit (version, VERIFY.md and the test vault's stylesheet only):

- [x] Build, lint (no warnings), 2,495 tests, and fuzz at 200,000 cases (seed 7).
- [x] Desktop (macOS, Obsidian 1.15.1, Tasks 8.6.0):
  - All ten views in `test-vault/` (three lists, four boards, three calendars) render with no visible errors and no console errors.
  - Ticking Fix gate from the list wrote `- [x] Fix gate ⏫ 📅 2026-11-18 ✅ 2026-11-25` and changed no other line.
  - Redraw: `Project tasks.base` opened while Tasklines was off shows "Unknown view type: tasklines" and redraws with its 14 tasks when Tasklines is turned on. The note `Manual tests/Other languages.md` does the same for its embedded base. Choosing "Trust author and enable plugins" when opening `test-vault` as a new vault also redraws the open base (checked earlier the same day, on the #76 build).
- [x] Android emulator (API 37, Obsidian 1.15.1, Tasks 8.6.0), driven through the WebView's debugging socket:
  - The same ten views render with the same task counts and no console errors.
  - The base-tab and embedded-base redraw checks pass.
  - Obsidian re-saved `Project tasks.base` in its own format during the checks; it was put back, and the emulator's vault matches `test-vault/`.
  - Note for testers: the tab had remembered a view named "View", which `Task board.base` doesn't have, so it opened with 'View "View" not found'. Choosing a view fixed it. This was leftover state, not a Tasklines problem.
- [ ] iPhone and Windows: not needed. The batch doesn't change touch, pickers, the keyboard, files, line endings or paths.
- [x] Found during the pass: the committed `test-vault/.obsidian/plugins/tasklines/styles.css` predated the 1.5.1 right-to-left styles, so `git checkout -- test-vault/` restored an old stylesheet. It now matches `styles.css`.

## Tags after the fields

Text editing also works when only tags follow the task's fields (`Buy milk 📅 2026-12-01 #shop`). The words before the fields change, and the tags stay where they are. The tests are in `tests/text-edit.test.ts` (exact outputs, refusals and every fixture with such tags) and the fuzz test's text branch, which usually keeps the tags in its new text. In three 200,000-case runs (seeds 7, 42 and 20261201), about 700 lines per run were edited this way.

- [x] **Desktop** (2026-12-01, macOS, Obsidian 1.15.1): `- [/] Draft spec [priority:: high] #spec`, refused earlier the same day, now opens editable.
  - Leaving `#spec` out disables **Save** with "The tags after this task's fields (#spec) can only be changed in the note, so keep them at the end of the text."
  - `Draft the spec #spec` wrote `- [/] Draft the spec [priority:: high] #spec`, and **Undo** restored Alpha.md byte for byte.
- No interface change, so the phone and Windows passes from the same day still apply. The window, the button and the write path are unchanged.
- Six deliberate bugs were planted in the new code; five were caught by the tests. The survivor is the guard against a description that fits in two places. No such line could be built, because the probe check already rules out copies inside fields, so the guard stays as a defence.

## Editing task text

Unit, fixture and fuzz tests cover the line rules (`tests/text-edit.test.ts`, the text branch in `tests/fuzz.test.ts`). These checks are for the app itself. Run on 2026-12-01 on `main` at eea0bb9 (PRs #84 and #85), with Obsidian 1.15.1 and Tasks 8.6.0. Every edit was diffed and then undone, and each vault matched the repo afterwards.

- [x] **Desktop table** (macOS, driven over the Chrome DevTools Protocol):
  - ✎ shows when you point at a row and hides when you move away.
  - Tab from the text link reaches ✎ ("Edit text: Fix gate"), and focus shows it.
  - The window, "Edit task text", opens with the text selected.
  - `Fix gate` → `Fix the gate` changed only those words on `- [ ] Fix gate ⏫ 📅 2026-11-18`. The notice read "Text changed." with **Undo**, which restored Beta.md byte for byte.
- [x] **Refused as you type:**
  - `📅 2026-12-01`, `[due:: 2026-12-01]` and an empty field disable **Save** and show the reason. Enter does nothing, and Escape closes without writing.
  - `^id` is refused only where it would end the line. On `Fix gate ⏫ 📅 …` the fields follow it, so it stays plain text, which matches how Obsidian reads block ids. On `Parent with nested bullet` it is refused.
  - Found: the message didn't mention block ids. It now does.
- [x] **Split text:** on `- [/] Draft spec [priority:: high] #spec` the field is disabled, with "This task's text is split up by its fields, so it can only be edited in the note."
- [x] **Board and calendar:**
  - The ⋯ menu ("Actions: …") starts with **Edit text…** on the board and ends with it on the calendar.
  - Edits from both wrote one line each, and Undo restored them. One of them was the callout task `> - [ ] Task inside a callout 📅 2026-11-30`.
  - Desktop Obsidian uses native macOS menus by default, which page scripts can't reach. The native menu was checked on screen; the test vault was then switched to in-page menus for the scripted clicks and switched back.
- [x] **Styles kept:** a Dataview line, a task with `^beta-block`, and a recurring task kept every field in place. Through the writer, `1. [ ] Numbered task` kept its marker, and `Cache samples/crlf.md` kept all six CRLF endings with only the target line changed.
- [x] **Changed underneath:** the line was edited while the window was open. Save was refused with **Open at line**, and the other change was kept.
- [x] **Tasks plugin global filter:** with the filter set to `#deep` for the test, removing `#deep` from "Grandchild task #deep" shows the warning and Save stays enabled. Typing it back clears the warning. With no filter there's no warning. Tasks' settings file was restored byte for byte.
- [x] **No console errors** with all three bases open, on desktop and Android.
- [x] **Android emulator** (API 37, driven through the WebView's debugging socket and `adb input`):
  - ✎ is always visible: 35 × 26 px, like the card ⋯ buttons.
  - A real tap opens the window above the keyboard. The keyboard's action key is ✓ (Done); typing with `adb input text` and tapping ✓ saved.
  - Tapping **Undo** in the notice restored the note.
  - The refusal, the split-text message, and the board and calendar edits work as on desktop.
  - Back doesn't close the window on this emulator, but Obsidian's own command palette and the New task window behave the same. The ✕ button closes it.
  - The emulator's vault was also missing `Cache samples/`, and Obsidian had re-saved `Project tasks.base`. Both were copied from the repo, and the vault now matches it.
- [x] **iPhone** (iCloud vault, through iPhone Mirroring, full-screen control):
  - "Reload app without saving" loaded the new build once iCloud had synced it, with no quit needed this time.
  - ✎ shows on every row. The window opens with the text selected and iOS selection handles.
  - `Fix the gate` saved with "Text changed." and Undo. A Dataview field in the text disabled Save, showed the reason in red, and Return did nothing.
  - The board's ⋯ opens a bottom sheet with **Edit text…** first. An edit from there saved and undid.
  - After syncing back, Alpha.md and Beta.md matched the repo byte for byte.
  - Not covered: the iPhone's on-screen keyboard (Mirroring types with the Mac keyboard; Android covered it) and the calendar menu on iPhone (the same menu code as the board, checked on the other platforms).
- Known limit: the notice with **Undo** closes after 8 seconds, as it does for board and calendar moves.

## Undo last change

`tests/undo-history.test.ts` drives the same pure pieces the writer uses (the history, `undoFrom` and the checked write) over notes in memory:
- **What it covers:** latest-first order, a notice undoing its own older change, bulk changes, lines moved by a recurring completion or an added task, renamed notes and folders, the 20-change limit and labels.
- **Refusals:** a line edited or moved since, a deleted note, a change undone twice, and a partly undone bulk change.
- **Planted bugs:** eight in the history; six failed tests at first and the other two led to new tests. One remaining change (undoing a bulk change front to back) gives the same result, because each step restores only its own line.

- [x] **Desktop** (2026-12-01, macOS, Obsidian 1.15.1, Tasks 8.6.0):
  - The command palette lists **Tasklines: Undo last change**.
  - **Table:** a priority change in the table (which has no notice) was undone: "Undid the priority change on “Fix gate”.", with Beta.md byte for byte as before. Ticking `Dataview style` wrote `[completion:: 2026-12-01]`, and the command reopened it exactly.
  - **Nothing left:** with nothing left, it says "Nothing to undo."
  - **Edited since:** when the line was edited after Tasklines wrote it, it reports "Couldn't undo the priority change on “Fix gate”: The line has changed since then. Nothing was changed." The edit stays.
  - **Board:** a move to In progress was undone by the command after its notice had gone. Pressing an old notice's **Undo** after the command had already undone it says "That change was already undone." and writes nothing.
  - **Bulk:** Lowest set on two tasks (an emoji line and a Dataview line) was undone by the command ("Undid 2 of 2 changes."), and the bar's Undo then turned itself off ("Nothing to undo").
  - The scripted menu clicks used in-page menus (`nativeMenus` off), which were switched back afterwards.
- [ ] Phones and Windows: not run here. The command is ordinary Obsidian command code with no new interface, and the write path is the checked write already tested on every platform. (Android: see "Android pass for 1.6.0" below.)
- **Later refactor:** the writer's recording rules (`afterWrite`, `recordEdit`, `recordToggle`, `recordAdd`) moved into `undo-history.ts`, so the tests run exactly what the writer does, including ticks: a tick and an untick are undone exactly, and a recurring completion through Tasks and a refused tick record nothing. Planting bugs in those rules: every one that changes behaviour failed a test. The single survivor is equivalent, because a refused result has no lines to record.

## F2 for Edit text

`tests/edit-key.test.ts` covers the rule. Bare F2 counts on a link, button, cell or the checkbox. It doesn't count with a modifier, or in a text, date or search field, a dropdown or a text area. Desktop checks used real key presses over the DevTools protocol (2026-12-01, macOS, Obsidian 1.15.1):

- **Found first: Obsidian's own F2 wins.** F2 is bound by default to "Edit file title", and Obsidian's hotkeys run before a key reaches the page. Key listeners on rows, and even a window capture listener, never saw it. Tasklines now pushes an Obsidian `Scope`, which runs before global hotkeys, but only while focus is on a task. A scope swallows the key, so holding it for the whole view had stopped F2 renaming from the view's toolbar; that was found in testing and fixed.
- [x] **Opens the editor:** in the table from the text link, the checkbox, a field cell and the ✎ button; on the board from a card's link and its ⋯ button; on the calendar from a chip; and in a base embedded in a note (an Arabic task, in Arabic Obsidian's test note).
- [x] **Leaves F2 to Obsidian:**
  - Shift+F2;
  - the Tasklines toolbar and search box;
  - a group heading;
  - a date or dropdown cell editor that's open;
  - select mode;
  - inside the Edit text window, which doesn't open a second window;
  - outside Tasklines.

  In each case Obsidian's rename runs as it would without Tasklines.
- [x] **Two bases side by side:** F2 edits the task focused in whichever pane has focus.
- [x] **The scope is released:**
  - when focus moves off a task, on blur, and on entering select mode;
  - when a pane closes with a task focused;
  - when a redraw removes the focused row, in which case F2 goes to Obsidian and nothing is swallowed.

  Counted on Obsidian's per-window scope stack. Closing the editor puts focus back on its task, which holds the scope again, as it should.
- [ ] Not covered: screen readers announcing `aria-keyshortcuts="F2"` on the ✎ button. Phones have no F2.

## Android pass for 1.6.0

Covers what #88 and #89 hadn't been checked with on a phone. Run on 2026-12-01 on the Android emulator (API 37, Obsidian 1.15.1, Tasks 8.6.0) with the build from this branch. Taps are real (`adb input tap`), and every note was pulled back to the Mac and compared byte for byte.

- [x] **Tags after the fields:** on `- [/] Draft spec [priority:: high] #spec`, a tap on ✎ opens the editor.
  - Leaving `#spec` out disables Save with the reason.
  - `Draft the spec #spec`, saved with a tap, wrote `- [/] Draft the spec [priority:: high] #spec`.
  - Tapping the notice's **Undo** restored Alpha.md byte for byte.
- [x] **Undo last change from the command palette:** a priority edit in the table wrote `🔽`.
  - The palette, searched for "undo last", offers "Tasklines: Undo last change". Tapping it undid the edit ("Undid the priority change on “Fix gate”.") and restored Beta.md byte for byte.
- [x] **Bulk bar, phone layout:** two tasks selected with taps, then **More › Priority › Lowest** wrote `⏬` and `[priority:: lowest]`.
  - Tapping the bar's **Undo** reported "Undid 2 of 2 changes." and restored Beta.md byte for byte. The button then reads "Nothing to undo" and is off.
- [x] **Already undone:** after a board move to In progress was undone by the command, tapping the move's own notice **Undo** says "That change was already undone." and writes nothing.
- [x] No console errors with the three bases open. Afterwards the emulator's vault was put back: Obsidian had re-saved `Project tasks.base`. It matches the repo again.

## Windows pass for Undo and F2

Run on 2026-12-01 on hypatia over Tailscale, with Obsidian 1.15.1 and Tasks 8.6.0. It used a separate profile and a throwaway copy of the test vault with a CRLF copy of Beta.md, was driven over SSH and the DevTools protocol, and used the build from this branch. After every step the CRLF note was read back as raw bytes.

- [x] **Undo on CRLF:** each change below kept all 15 CRLF endings with no bare LF, and its undo left the file byte for byte as before:
  - a table priority edit, undone with **Undo last change**;
  - a tick (`[completion:: 2026-12-01]`), undone with the command;
  - a text edit, undone with the command ("Undid the text change on “Has a block id”."). Its old notice Undo then says "That change was already undone." and writes nothing;
  - a bulk Lowest on two tasks, undone with the bar's **Undo** ("Undid 2 of 2 changes.").
- [x] **F2 with real key presses:**
  - opens the editor from a task's link, checkbox and due cell, from a board card, and from a task again after the toolbar;
  - Shift+F2 opens nothing; on the Tasklines toolbar F2 starts Obsidian's rename;
  - no F2 scope is left over;
  - no console errors in the three bases.
- [x] A stale ✎ button (its row redrawn by a tick) still opens the right task.
- [x] With a cell dropdown open, clicking ✎ on another row opens the editor and closes the dropdown.
- [x] **The ✎ click that once didn't open: ruled out.**
  - **The miss:** one scripted click didn't open the window. It came straight after a script error whose output was hidden.
  - **The retry:** a follow-up run on a freshly started Obsidian clicked ✎ 100 times with real mouse events (DevTools `Input.dispatchMouseEvent`) at the button's position. The clicks cycled through the situations around the miss: the first action after start-up, just after a tick redraws the table, after the redraw, just after an undo redraws it, with a cell dropdown open, after leaving select mode, right after a script error, and right after closing the editor.
  - **Result:** all 100 opened the editor for the right task, within 9 ms. The CRLF note was byte for byte as it started, and no window or stray F2 scope was left.
  - So the miss was the test script, not Tasklines.
  - **Note for testers:** Obsidian on Windows also exposes an `about:blank` debug target *before* its own page. A harness that takes the first page drives the blank one. Pick the target whose URL starts with `app://obsidian.md`, and check the page has `app` and the expected rows before trusting any result.
- **Note for testers:** on this Obsidian the window's close control is a header button, not `.modal-close-button`, and Escape closes only the focused window. Count open windows (`.modal-container`) rather than reading the first one's title, or a leftover window hides the result.
- [x] **Unit:** a CRLF test in `tests/undo-history.test.ts` covers edits, a tick, an added task and a bulk change on one note, all undone with CRLF kept.
- [x] **Cleanup:** Obsidian was stopped and the test folder removed. The real `obsidian.json` wasn't touched (last written 20 Nov).

## Release 1.6.0

Batch: editing task text (#84), tests for the checked write (#85), the platform pass for text editing with the block-id message fix (#86), editing text when tags follow the fields (#88), and the **Undo last change** command (#89). The full pass ran on 2026-12-01: first on `main` at 6e4d6d8, then again for #88 and #89 on `main` at 2563511, plus this release commit (version and the test vault's manifest only):

- [x] Build, lint (no warnings), 3,152 tests, and fuzz at 200,000 cases (seed 7) on the final `main`. The first run, at 6e4d6d8, had 3,097 tests and 112,984 text edits.
- [x] Desktop (macOS, Obsidian 1.15.1, Tasks 8.6.0):
  - **Editing task text:** the "Editing task text" section above covers the list, the board and the calendar, with no console errors.
  - **Redraw:** with Tasklines off, `Project tasks.base` shows "Unknown view type: tasklines"; turning it back on redraws the 14 tasks. The embedded base in `Manual tests/Other languages.md` does the same (7 tasks), a few seconds later.
  - **Arabic and right-to-left:** with Obsidian in Arabic, ✎ sits at the end of the text (on its left), the edit field runs right to left, and editing `مراجعة التقرير` kept its `📅 2026-11-30 ⏫`. Undo restored the note byte for byte. Obsidian was switched back to its original language afterwards.
- [x] Windows (hypatia over Tailscale, Obsidian 1.15.1, Tasks 8.6.0, separate profile, driven over SSH and the DevTools protocol), with a CRLF copy of Beta.md:
  - Text edits on four lines changed only their own line: an emoji task, a Dataview task, a block-id task and a recurring task.
  - Every write kept all 15 CRLF endings, with no bare LF, and the file still ends in CRLF. Undo restored the file byte for byte each time.
  - A date typed into the text was refused, and there were no console errors.
  - Cleanup: Obsidian was stopped and the test folder removed. The real `obsidian.json` wasn't touched (last written 20 Nov).
  - Note for testers: the first scripted edit after starting Obsidian headless typed into nothing, because the window didn't have focus yet. Nothing was written, and retrying worked.
- [x] Android emulator and iPhone: see "Editing task text" above.
- [x] #88 and #89: desktop checks in their own sections above ("Tags after the fields", "Undo last change"). Neither changes the interface beyond the new command, and the write path is unchanged, so the phone and Windows results above still apply.
- [x] #90 (F2 for Edit text, and the undo recording moved where tests run it): see "F2 for Edit text", "Android pass for 1.6.0" and "Windows pass for Undo and F2" above. 3,159 tests pass.

## Waiting markers (blocked tasks)

`tests/blocked.test.ts` (15 tests) covers:
- reading ids and dependencies in both formats, including Dataview's case-insensitive keys and fields inside code;
- in-progress and custom statuses blocking, and finished ones not;
- unknown ids, self-dependency, shared ids and dependency loops;
- a custom done-kind status, and the lookup beyond the base;
- a property test over 1,500 random graphs in both formats.

Ten bugs were planted in `blocked.ts`; nine failed tests. The survivor, a guard against listing a task twice, can't make a difference, because dependencies are already de-duplicated and each task has one id.

- [x] **Desktop** (2026-12-01, macOS, Obsidian 1.15.1). The sample notes in `test-vault/Timeline samples/` use both formats, plus `test-vault/Dependencies/Upstream.md` outside the base. Checked through a temporary base with all four views:
  - The table, board, calendar and timeline all mark the same three tasks:
    - "Polish the UI" (Dataview `dependsOn`);
    - "Review with the team" (emoji `⛔`);
    - "Launch day", waiting on a task in a note outside the base and on one inside it.

    "Start the newsletter", which waits on a finished task, has no marker.
  - On the timeline, waiting bars are hatched, and their labels end "waiting on …".
  - Ticking the outside task in its own note removed it from "Launch day"'s marker without a reload. Ticking "Draft the spec" cleared both tasks waiting on it.
  - There were no console errors in any of the four views.
- [ ] Phones and Windows: not run yet. There's no new interaction, only a marker and a label, so it can go in the next release's device pass.

## Timeline: changing dates (drag and ⋯ menu)

`tests/timeline-drag.test.ts` (20 tests) covers:
- which field each end edits;
- pixels to days (rounding, right to left, nonsense input);
- drags, clamps, and month, year and leap-day boundaries;
- picks and their refusals, and the menu for each kind of bar;
- every drag applied to 11 real line shapes through `editInContent`, checking only the dragged date changes, in the line's own format, and no problem date is created;
- a property test over 5,000 random drags.

**Planted bugs:** ten were planted in the drag rules. The first run caught eight. One survivor was a redundant menu guard, now removed. The other exposed a real bug: a start and due on the same day show as a diamond, and dragging it earlier moved only the due date, before the start. That's fixed: such a diamond drags like a one-day bar (earlier moves the start, later the due). Tests and a sample line now cover it, and every way of reintroducing the bug fails them.

- [x] **Desktop** (2026-12-01, macOS, Obsidian 1.15.1, real mouse drags over the DevTools protocol, day zoom):
  - **Handles:** two on each of the 7 open bars, 4 draggable diamonds, none on finished or flagged tasks.
  - **Drags:**
    - a due end 3 days later wrote only `📅 2026-12-07`, with "Due date set to 7 Dec." and Undo;
    - a Dataview start 2 days earlier wrote `[start:: 2026-11-28]`;
    - a start dragged far past its due stopped on the due day;
    - Escape wrote nothing, and a drag under half a day wrote nothing;
    - a diamond moved its one date;
    - the same-day diamond moved its start when dragged earlier and its due when dragged later.
  - **Undo:** the notice's Undo, and **Undo last change**, both undid drags. The note ended byte for byte as it started.
  - **⋯ menu** (with in-page menus for scripting, switched back afterwards):
    - a bar gets 7 date choices after Edit text…;
    - a diamond gets 4;
    - finished, flagged and undated tasks get only Edit text…;
    - a nudge wrote and undid;
    - a picker opened on the current date;
    - a due date before the start was refused ("The due date would be before the start. Nothing was changed.");
    - a valid pick wrote.
  - **Arabic:** dragging the due end left moved it later.
- [x] **Android emulator** (taps):
  - no drag handles on touch, and a ⋯ on every row;
  - the bar menu's choices match desktop;
  - "Due one day later" wrote and the notice's Undo (tapped) restored it;
  - a diamond's "One week later" wrote `📅 2026-12-28`;
  - no console errors;
  - the emulator's vault matches the repo afterwards.
  - Note for testers: a tap right after another step's notice can land on that notice. Clear notices between steps, and click Undo before the notice's 8 seconds run out.
- [ ] iPhone and Windows: in the next release's device pass.

## Timeline: moving a whole bar

The one new kind of write: a `dates` edit sets the start (or scheduled) and due dates of one line in one write.

`tests/edit-dates.test.ts` (20 tests) covers:
- emoji, Dataview and mixed lines, scheduled as the start, fields in reverse order, a block id, a repeat rule, a callout subtask, dependency fields, other dates untouched, a year end, a line with no dates, and a date inside inline code;
- the checked write path with CRLF endings, a round trip back to the original line, and the Undo label ("start and due date change on …");
- refusals: no changes, a field twice, a date that isn't a date, a line changed since it was read, and repeated Dataview fields (found by searching random lines; only the read-back check stops them).

Also:
- the fixture sweep in `tests/edit.test.ts` moves two dates on every fixture;
- `tests/fuzz.test.ts` branch 4c moves two dates on random lines and checks both land, nothing else changes and the format is kept. At 200,000 cases: seed 7 moved 199,191 and refused 809; seed 42, 199,154 and 846; seed 20261201, 199,256 and 744; no failures;
- `tests/timeline-drag.test.ts` (now 25 tests): which bars can move, the edit for a move, the menu's Move items, moves applied to 11 real line shapes, and a property test over 5,000 random moves.

**Planted bugs:** skipping the read-back, letting another date change, and editing the original line at each step. A random-line search turned up repeated Dataview fields, which only the read-back stops; they are now tests, and skipping the read-back fails them. The "another date would change" guard never fired on 200,000 random lines and stays as a defence. Editing the original line at each step gives the same result, so it isn't a real bug.

- [x] **Desktop** (2026-12-01, macOS, Obsidian 1.15.1, real mouse drags over the DevTools protocol, day zoom):
  - all 7 open bars are movable (grab cursor on the middle);
  - dragging the middle of an emoji bar 3 days later wrote `🛫 2026-11-27 📅 2026-12-07` ("Moved to 27 Nov – 7 Dec." with Undo), and Undo put it back;
  - a Dataview bar 2 days earlier wrote `[start:: 2026-11-28] [due:: 2026-12-16]`;
  - an end handle still changes only its own date;
  - Escape wrote nothing, and a click without a move showed the details and wrote nothing;
  - **Undo last change** undid a move ("Undid the start and due date change on “Draft the spec”");
  - ⋯ menu: a bar and a same-day diamond list Move one day earlier, one day later and one week later; each wrote both dates, on emoji and Dataview lines, and Undo restored them;
  - the note ended byte for byte as it started.
- [ ] Android, iPhone and Windows: in the next release's device pass. Touch devices get no drag, only the menu's Move items, which share the menu code checked on Android in the step above.

## Timeline: drag gestures and notes changed mid-drag

A second pass over the timeline before 1.7.0 found one bug: a note changed while a bar was being dragged (a sync, another plugin, an edit in another pane) redrew the timeline, which dropped the bar from under the pointer, and the move was silently lost. Nothing was written wrong. Fixed: redraws wait until the drag ends, and the drop then goes through the checked write.

`tests/timeline-gesture.test.ts` (9 tests) covers the gesture now behind every drag (`DragGesture`): release, Escape, a press with no move, away and back, right to left, nonsense input, at most one write, and a property test over 5,000 random gestures on real lines. Eight bugs were planted: six fail it, and the other two make no difference to behaviour. `tests/edit-dates.test.ts` now also reaches the "no other date changes" guard directly, with a task read before another of its dates changed; removing the guard fails it.

- [x] **Desktop** (2026-12-01, macOS, Obsidian 1.15.1, real mouse drags over the DevTools protocol):
  - a body drag, Escape then a second drag (one write), a plain click (details, no write), a handle drag, and Escape on a handle all behave as before;
  - mid-drag changes (a script ran while the button was down):
    - the dragged line edited: refused, "The task line changed since the view was drawn. Nothing was changed.", and the newer line kept;
    - another line in the same note edited: the move landed and the other edit was kept;
    - another note changed: the move landed, and the timeline then showed the change;
    - a handle drag with another line edited: landed;
    - Escape leaves no bar in the dragging state, and later redraws still happen;
  - **Arabic:** the ⋯ menu shows all 11 items; "Move one day later" moved the bar later ("Moved to 25 نوفمبر – 5 ديسمبر.") and Undo restored it;
  - **Off:** `Project tasks.base` reopened with Tasklines off shows "Unknown view type: tasklines" and redraws its 14 rows when it's back on.
- [x] **iPhone** (iPhone Mirroring, new build):
  - **Pick due date…** opens the iOS date picker on the current due date; saving 12 Dec wrote it ("Due date set to 12 Dec.") and Undo put it back;
  - **Pick start date…** opens on the current start; a start after the due date was refused ("The start would be after the due date. Nothing was changed.");
  - Cancel in the picker wrote nothing; Move one day earlier wrote and Undo restored it;
  - the iCloud vault matched the repo afterwards (apart from Obsidian re-saving `Project tasks.base`, put back).
- [x] **Android emulator** (new build): no movable bars on touch; Move one week later wrote and Undo restored it; the vault matched the repo afterwards.

## Dataview dates with a time

A coverage and edge-case review before 1.7.0 found a bug present since the first date edits: changing a Dataview date that has a time (`[due:: 2026-12-09T10:30]`, `(due:: 2026-12-09 10:30)`) dropped the time, in every view, and rewrote the field's spacing (`[start::2026-12-02]`, `[due:: 2026-12-09 ]`). Emoji dates already kept a time. The fix changes only the date's ten characters when the value starts with a date followed by a time, a space or the field's end; any other value is replaced whole, as before. It went unnoticed because no fixture or fuzz line had a timed Dataview date, and the fixture sweep let an edited line's fields change freely.

- `tests/edit-dataview-time.test.ts` (19 tests): times after `T` (with seconds, `Z` or an offset) or a space, round brackets, no space or extra space after `::`, a space before the bracket, a capitalised key, scheduled and start, a whole-bar move, CRLF, and back again byte for byte. Unchanged behaviour: clearing removes the field, values that aren't a plain date (`soon`, `2026-12-099`, empty) are replaced whole, a date in a link is refused, a competing emoji copy is removed, and times elsewhere (in the text, another field or inline code) are untouched.
- The fixture sweep now requires every Dataview field an edit doesn't touch to keep its value exactly, and an edited date to keep what follows it. On the old code it fails on the existing datetime fixture. Four timed fixtures were added.
- A second fuzz test generates Dataview lines with timed dates and odd spacing, on its own stream so the first test's lines are unchanged. At 20,000 cases it kept 12,640 times; on the old code it fails at its second line.
- Six bugs were planted in the fix; all six fail the tests.
- [x] Desktop (macOS, Obsidian 1.15.1), a temporary note with three timed tasks: Move one day later, Due one day later and Move one week later from the timeline's ⋯ menu kept every time and the spacing (`[start:: 2026-12-01T09:00] [due:: 2026-12-04T09:30]`, `(due:: 2026-12-03 14:15 )`, `[start::2026-12-06] [due:: 2026-12-12T17:00:00Z]`); Undo restored the note byte for byte, and the note was then removed.
- [x] Windows (hypatia, Obsidian 1.15.1, separate profile) with the same note in CRLF: the same three changes wrote the same lines, each changed only its own line, all 5 CRLF endings were kept, and Undo restored the file byte for byte each time. The test folder was removed; the real `obsidian.json` wasn't touched.

## Timeline: a separate window, and the keyboard only

Checked on 2026-12-01 in Obsidian 1.15.1 (macOS) on `main` at da616e8, with no code changes.

- [x] **Separate window** (`Task timeline.base` opened with `openPopoutLeaf`, driven through that window's own DevTools target):
  - all 20 rows draw;
  - a body drag wrote `🛫 2026-11-27 📅 2026-12-07`, and the notice with Undo appeared in that window (not the main one); its Undo put the line back;
  - Escape left nothing in the dragging state;
  - an end handle wrote only the due date, and **Undo last change** undid it;
  - another line edited mid-drag: the move landed and the edit was kept (the held redraw works there too);
  - the ⋯ menu opened in that window and Move one week later wrote;
  - Pick due date… opened its picker in that window, on the current date; the main window showed none.
- [x] **Keyboard only** (real key presses, main window, day zoom):
  - five Tabs from the zoom buttons reach the first task, and the detail line shows its dates;
  - Tab reaches its ⋯; Enter opens the menu (11 items), and Escape closes it, writes nothing and leaves focus on ⋯;
  - arrow keys select Move one day later, and Enter wrote both dates; focus stayed on the same ⋯ after the redraw;
  - Pick due date… puts focus in the date field on the current date; typing `12102026` and Enter wrote `📅 2026-12-10`; Enter with the date unchanged wrote nothing;
  - Shift+Tab back to the task name, F2 opens Edit task text, and Escape closes it;
  - Tab to a task whose bar was off screen scrolled the chart (844 px) so the bar was in view.
- The note ended byte for byte as it started, and the menu setting was put back.

## Newer review rules and the minimum Obsidian version

Checked on 2026-12-01 before 1.7.0.

- **Minimum version:** every API marked `@since` later than 1.13.0 (the `minAppVersion`) in `obsidian.d.ts` 1.14.4 was matched against `src/`. The only one used is `placeholder` on a settings text area (1.13.1), which is optional and unchanged since 1.6.0; `groupOrder` in `query.ts` is the plugin's own function. Nothing in 1.7.0 needs a newer Obsidian.
- **Review rules:** `eslint-plugin-obsidianmd` 0.6.0 (the directory's current rules; we had 0.4.0) reported 8 warnings, all fixed, and is now the project's version:
  - code that used the main window's `document` or `instanceof` where a separate window has its own: F2's focus check, the select bar's focus keeping, and the toolbar's "is the user typing" check;
  - screen-reader text "(overdue)" and the "then by" label, now "(Overdue)" and "Then by" (sentence case).
- [x] **Separate window, desktop** (macOS, Obsidian 1.15.1): F2 on a focused task opens Edit task text in that window (on two tasks in turn), and F2 in the search box doesn't. Typing in that window's search while the base was changed from the main window kept focus and the text. Select mode kept focus on the bar's control across a tick. The same checks with the previous build behaved the same: these paths happened to work, so the fixes are for correctness under the rules rather than for a bug anyone saw.
- **Settings and saved data:** `settings.ts`, `main.ts` and the plugin's saved settings are unchanged since 1.6.0; the only new saved key is a timeline view's `timelineZoom`.

## Timeline: embeds, themes, tablets, labels and dependencies at scale

Checked on 2026-12-01 (macOS, Obsidian 1.15.1; Android emulator), on the build with the newer review rules.

- [x] **Embedded in a note**, as a `base` code block and as `![[Task timeline.base]]`, with the page 700 px wide: both draw all 20 rows without sideways page scrolling. In each, a body drag, an end handle, Escape and a plain click behave as in a tab, and the code block never turned back into raw text in the editing view. The ⋯ menu works in an embed, and so does dragging in Reading view.
- [x] **Light and dark themes** (the default theme): contrast against the chart's background, from computed colours. Open bars and diamonds 3.2 (light) and 3.5 (dark), overdue 3.9 and 4.3, the problem outline 2.7 and 6.3, the today line about 2.0, finished bars about 1.5 (faded on purpose; their words say "finished"). No community theme was installed to try.
- [x] **Axis labels:** at day zoom, "Dec 1" ran into the next day's "2" (a month name is wider than a day). Fixed: a label now blanks the labels it would cover (the tick lines stay), by an estimate of its width set from widths measured in Obsidian (`labelWidth`), and the range's first label is left off when it would run into the next one (it ran into "Dec" at month zoom when the range started mid-month). A property test over many languages and zooms checks no two shown labels overlap; in Obsidian, the rendered labels didn't overlap at day, week or month zoom, in English or Arabic.
- [x] **Tablet** (Android emulator at 1600×2560, 320 dpi, so Obsidian's tablet layout): 20 rows, no drag handles, a ⋯ on every row, no sideways page scrolling; a tap shows a task's dates, and Move one day later wrote and was undone. The name column is the touch width (120 px) on a tablet too, so names are cut short with room to spare; a wider column on wide touch screens is a possible later change. The emulator was put back to its own size.
- [x] **Waiting markers at scale:** 2,500 tasks in a base and 2,500 outside it (half with an id, a third depending on up to three others, some across folders, some on ids no task has), against the same tasks with no dependency fields. Opening the list took 88–91 ms with dependencies and 87–94 without; the timeline 119–123 and 115–118. A redraw after a note changed: list 76–83 and 66–86 ms; timeline 94–114 and 93–110. The generated notes were removed.

## Release 1.7.0

Batch: the Task timeline (#91), Waiting markers for blocked tasks (#92), dragging a bar's ends (#93), moving a whole bar (#94), the drag fixes from the second pass (#96) keeping a Dataview date's time (#97) and the newer review rules (#99) and a name column that follows the view's width (#100), plus date steps that no longer depend on the time zone (in #91). The full pass ran on 2026-12-01 on `main` at 63d1782, plus this release commit (version and the test vault's manifest only):

- [x] Build, lint (no warnings) and 3,429 tests. Fuzz at 200,000 cases (seed 7): no failures, 199,191 two-date moves and 809 refused. Seeds 42 and 20261201 also ran clean on the same code (see "Timeline: moving a whole bar").
- [x] Desktop (macOS, Obsidian 1.15.1, Tasks 8.6.0):
  - **Feature sections:** "Timeline", "Waiting markers", "Timeline: changing dates" and "Timeline: moving a whole bar" above.
  - **Quick pass:** the list shows 14 tasks, the board 15 cards, and the timeline 20 rows with 3 Waiting markers.
  - **Redraw:** `Task timeline.base` reopened with Tasklines off showed "Unknown view type: tasklines-timeline"; turning it back on redrew its 20 rows. `Project tasks.base` redrew its 14 tasks, and the embedded base in `Manual tests/Other languages.md` its 7.
  - **Arabic and right-to-left:** the timeline runs right to left, and dragging the middle of a bar to the right moved it 2 days earlier. Undo restored the note, and Obsidian was switched back to its original language.
- [x] Android emulator (scripted taps): the list (14), board (15) and timeline (20 rows, 3 waiting) load. Touch gets no drag handles and no movable bars. The ⋯ menu has 11 items including Move; "Move one day later" wrote both dates ("Moved to 25 Nov – 5 Dec.") and the notice's Undo restored them. The emulator's vault matched the repo afterwards.
- [x] iPhone (iPhone Mirroring, after "Reload app without saving" picked up the synced build): the timeline loads with its bars, diamonds and hatched waiting bars. The ⋯ menu lists the Move items; "Move one week later" wrote ("Moved to 1 Dec – 11 Dec.") and a tap on Undo put it back. A swipe across a bar wrote nothing. The iCloud vault matched the repo afterwards.
  - Note for testers: iCloud can take a minute to bring a new `main.js` to the phone. Until then the base shows "Unknown view type: tasklines-timeline"; reload again once it arrives.
- [x] Windows (hypatia over Tailscale, Obsidian 1.15.1, Tasks 8.6.0, separate profile, driven over SSH and the DevTools protocol), with `Launch plan.md` converted to CRLF:
  - the timeline showed 20 rows, 7 movable bars and 3 waiting;
  - Move one week later (emoji line), Move one day earlier (Dataview line), a whole-bar drag of 3 days and an end-handle drag of 2 days each changed only their own line;
  - every write kept all 27 CRLF endings with no bare LF, and Undo restored the file byte for byte each time;
  - cleanup: Obsidian was stopped and the test folder removed. The real `obsidian.json` wasn't touched (last written 20 Nov).

## Timeline: name column follows the view's width

The task name column was 120 px on any touch screen and 260 px otherwise, so a tablet cut names short with room to spare, and a narrow desktop pane gave most of its width to names. Now it is 30% of the view, between 120 and 260 px (`nameColumnWidth` in `src/timeline.ts`), and it follows a resize without a redraw.

- `tests/timeline.test.ts`: phone, narrow pane, tablet, the edges (400 and 866 px) and wide desktops; widths that make no sense (0, negative, NaN, infinite) get the narrow column; over widths from 1 to 3,000, the column stays between 120 and 260, never shrinks as the view grows, and is at most 30% once the view is 400 px or wider. Six planted bugs (each clamp, the guard, the fallback, rounding, the share) all fail them.
- [x] **Desktop** (macOS, Obsidian 1.15.1): a 754 px view gets 226 px, every name whole; narrowed to a 469 px view without reopening, the same elements change to 141 px. Focusing a task still scrolls its bar's start into view at both widths. In Arabic the column sits on the right at the new width.
- [x] **iPad-sized** (Obsidian's mobile emulation in an 820 px window): 232 px, every name whole, no drag handles, a ⋯ on every row. A real iPad was not tried (skipped by choice); Xcode's iPad simulator can't run Obsidian, an App Store app.
- [x] **Android emulator:** phone (374 px view) keeps 120 px; tablet portrait (763 px) gets 229 px and landscape (1,243 px) 260 px, with no name cut short. On each, Move one day later wrote and Undo restored it, nothing scrolls sideways, and the emulator was put back to its own size; its vault matched the repo afterwards.
- [x] **Before release, on the 1.7.0 draft's own files** (2026-12-01):
  - **Separate window** (macOS): the column follows that window's resizes (260 px at 1,200 px wide, 154 px at 560, back to 260) on the same elements, with no redraw. Opening, resizing and closing a separate timeline window three times threw no errors.
  - **Windows** (hypatia, Obsidian 1.15.1, separate profile): the plugin loads as 1.7.0; the column was 191 px as opened, 120 px with the window narrowed and 260 px widened, without a redraw. On a CRLF copy of the timeline note, a whole-bar drag and Move one week later on a Dataview line each changed only their own line, all 27 CRLF endings were kept, and Undo restored the file byte for byte. The test folder was removed; the real `obsidian.json` wasn't touched.
  - **iPhone** (iPhone Mirroring, after Reload app without saving; the iCloud vault's `main.js` was the draft's byte for byte): the timeline loads with the phone's 120 px column, the ⋯ menu lists the Move items, Move one day later wrote ("Moved to 25 Nov – 5 Dec.") and Undo put it back. The iCloud vault matched the repo afterwards.

## Release 1.7.1

Batch: the directory's 1.7.0 warning ("Avoid using 'globalThis'", `src/timeline-view.ts`), fixed in #102. The timeline now reads its window's `ResizeObserver` through a small type instead of `typeof globalThis`; the only other change is a variable renamed in `src/blocked.ts`. The compiled `main.js` reads `this.el.win.ResizeObserver` exactly as 1.7.0 did, so nothing changes at runtime. Ran on 2026-12-03 on `main` at 83d7fd1, plus this release commit (version and the test vault's manifest only):

- [x] Build, lint (no warnings) and 3,539 tests. `src/` has no `globalThis`.
- Not run: fuzz, desktop, phones and Windows. The parser, write-back and interface are unchanged since 1.7.0, whose full pass (including the separate-window resize check) is above.

## Timeline: select mode

The timeline was the only view without **Select**. It now has select mode, as the list, board and calendar do: a selection box on each row and on each group heading, the same action bar, and no ⋯ menu or dragging while it's on. Shift-click ranges follow the rows as drawn (`screenOrder` in `src/timeline.ts`: group by group, subtasks under their parents, a task in two tag groups once).

- `tests/timeline-tree.test.ts`: screen order across groups, a task in two groups, empty input, and a Shift-click range that takes in a subtask drawn under its parent though the sort put it first.
- [x] **Desktop** (2026-12-03, macOS, Obsidian 1.15.1, `Task timeline.base` grouped by note, driven over the DevTools protocol):
  - **Select** showed the bar with focus on **Select all 19**. All 19 rows had a box, there were no ⋯ menus, and no bar could be dragged. Both group headings had a box.
  - Ticking row 2 and Shift-clicking row 5's text selected rows 2–5: a parent and three subtasks at depths 1, 2 and 1. The group box showed the dash, and the selected rows' name column was tinted.
  - **Change date → Due → One day later** moved the four Dataview lines in `Launch plan.md` a day each, in their own style ("Moved the due date one day later on 4 of 4 tasks."). The bar's **Undo the last change (4 tasks)** gave "Undid 4 of 4 changes", and every note in `Timeline samples/` was byte for byte as before.
  - Escape left select mode with focus back on **Select**; the 12 draggable bars and 19 ⋯ menus came back.
- [x] **Mobile emulation** (`app.emulateMobile(true)`, an 830 px view): **Select** shows in the folded toolbar, tapping a row's text selects it, and nothing is draggable. The action bar is the same height as in the list view at that width.
- [x] **Phone** (2026-12-08, Android emulator, 411 px): in `Task timeline.base` the two-row bar (Select all 19, Undo, Done; Complete, Date, More) sits within the view (16–390 px) above the chart, with nothing scrolling sideways.

## The current note's tasks in the sidebar

A new command, **Show this note's tasks in the sidebar**, opens `Tasks in this note.base` in the right sidebar and creates the file the first time. Its filter is Bases' own `file.path == this.file.path`. Tasklines adds no filtering of its own, so the base follows the active note as Bases decides. Its first view, **Open tasks**, has no toolbar and shows open tasks only. The second, **All tasks**, keeps the toolbar for **New task**.

- `tests/folder-base.test.ts`: the file's path, its filter, and both views' settings, which pass through `normalizeQuery` unchanged.
- [x] **Desktop** (2026-12-05, macOS, Obsidian 1.15.1, driven over the DevTools protocol):
  - Before any code was written: the filter alone works both in a `base` code block (the note's own tasks) and in a sidebar base, where it followed Alpha → Beta → NoTasks (9, 7 and 0 checkboxes).
  - With Alpha open, the command created the file (with its notice) and opened it in the right sidebar: 8 open tasks, the toolbar hidden, the done task filtered out. Running it again revealed the same panel and added no second one.
  - Focusing the sidebar panel kept Alpha's tasks. NoTasks showed "No checkbox tasks in the notes this base selects." So did a `.base` file as the active tab. Beta showed its 6 open tasks.
  - Obsidian re-saves the file in its own format, which drops the comment lines, as it does for folder bases; both views' settings survive.
- [x] **Phone** (2026-12-08, Android emulator, 411 px): with a note of 4 tasks open, the command created the file (with its notice) and slid the right drawer in with **Open tasks**: the 4 tasks, Task and Status columns, in the drawer's 341 px with nothing scrolling sideways. The file was removed afterwards.
- [ ] **Chinese:** the command name and notice read naturally. Asked jeanys on discussion #61.

## Editing tags and repeat rules

The Tags and Repeat columns can now be edited in place, and select mode has **Tags → Add tag… / Remove tag…**. Both edits are pure functions in `src/edit.ts` (`setTags`, `setRecurrence`). Each must read back as asked, with everything else on the line unchanged, or it is refused. Refusals that are already worded for the user (`EditRefusal`) reach the notice as they are, through a new `edit-refused` reason. The Tasks plugin's global filter is never taken off, whether from a cell or in bulk.

- `tests/edit-tags-repeat.test.ts`: adding, removing, case, nested tags, tags in code, links, field values and comments, rules in both styles, refusals, and every fixture through a tag edit and two repeat edits.
- `tests/bulk.test.ts`: Add tag and Remove tag planned and reported, and run over every fixture.
- `tests/fuzz.test.ts`: a tag edit and a repeat edit on each generated line, from a separate random stream so the other cases are unchanged. `FUZZ_CASES=200000 FUZZ_SEED=7`: 199,876 tag edits and 124 refusals; 198,804 repeat edits and 1,196 refusals (mostly lines with two `🔁` rules); no failures.
- [x] **Desktop** (2026-12-05, macOS, Obsidian 1.15.1, a scratch note and base, driven over the DevTools protocol):
  - Cells: `#shop #errand` → `#shop #home` wrote `- [ ] Buy milk #shop 📅 2026-12-10 #home`. Clearing `every week` removed the `🔁` rule. `every month` on a Dataview line added `[repeat:: every month]`. A plain line got `#work`, then `🔁 every 2 days`.
  - `weekly` as a rule, and `#123` as a tag, were refused with their own reason ("A repeat rule is one line that starts with "every"…"), and the note was unchanged. **Undo last change** undid the repeat rule change.
  - Select all, **Tags → Add tag…**: the dialog suggested `#home #shop #work`, and `bulk` added `#bulk` to 4 of 4 tasks. **Remove tag…** with `#BULK` removed it from all 4, and the bar's **Undo** put back all 4 lines exactly.
  - With the Tasks global filter set to `#task` for the test, clearing a Tags cell holding `#task #work #bulk` took off the other two, kept `#task` and said why. The filter was set back to empty afterwards.
  - Found while testing: disabling and re-enabling the plugin after copying a new `main.js` kept running the old code. Restart Obsidian before checking a new build.
- [x] **Phone** (2026-12-08, Android emulator, real taps and Android's keyboard): typing `#home` in a Tags cell wrote `- [ ] Short task #shop #home`. In the Repeat cell the keyboard capitalised the first word, so the line got `🔁 Every 2 weeks`; the cells now turn off autocapitalise and autocorrect (spellcheck was already off), and the same typing wrote `🔁 every 2 weeks`. In select mode, **More** opens Android's picker with a Tags group; **Add tag…** opens "Add a tag to the selected tasks" with the keyboard up, and Cancel closed it without writing.
- [ ] **Chinese:** the new messages read naturally (jeanys, discussion #61).

## Editing tags and repeat rules: test gaps closed

A coverage and edge-case review after #110 found gaps, all in tests except three small behaviour changes.

- **A bug the new tests found:** the Tasks global-filter guard compared the edited line with the view's task, which carries more than the parser gives (path, line number, depth). The comparison always failed, so the guard did nothing in the cell path. Its earlier check, by tag name only, had passed the desktop test above by luck. The guard is now pure (`tagsHoldingFilter`, `keepGlobalFilter` in `src/edit.ts`), parses the line itself, and matches the filter as text, as Tasks does: `#tasks` holds `#task`, and a filter that isn't a tag (`TODO`) counts too. Bulk **Remove tag** now refuses each task where removing the tag would take the filter off, instead of stopping the whole batch.
- **The same mistake made a test hollow:** the bulk fixture loop gave `applyEdit` the view's task, so every tag edit there was refused and skipped. It now parses the line, and a count checks that Add tag writes on nearly every fixture. The tag and repeat fixture loop is counted the same way.
- **Behaviour changes:**
  - Removing the only words of a task (`- [ ] #a`) is refused, as an empty text edit is.
  - Punctuation after a tag no longer blocks removing it (`Buy #shop, milk` → `Buy, milk`).
  - A tag joined to the next (`#x#y`) isn't taken out, since that would glue the text together.
  - The Tags cell takes commas between tags.
- **New tests:** a worded refusal travels through `checkedWrite` as `edit-refused` with its words and writes nothing; tag and repeat edits run over every Obsidian cache sample (only the task's line changes, and nesting is kept); and the edge cases above, plus `every` alone, brackets in a Dataview rule, `🔁️`, a done task losing its rule, a rule in inline code, and lines with two rules.
- `editLine` no longer has cases that can never run.

Still to check by hand in the release pass:

- [x] **Text cells** (desktop, 2026-12-05, real mouse and keys): Escape in the Tags and Repeat cells closed them and left the note unchanged. Clicking away saved: `#work` was added to the Tags cell, and `every month` to the Repeat cell.
- [x] **Tag dialog** (desktop, 2026-12-05): typing `123` showed "“123” can’t be a tag…" and disabled **Add tag**. Enter did nothing, and Escape closed the dialog without writing.
- [x] **Bulk Remove tag with a global filter set** (desktop, 2026-12-05, filter `#task`): removing `#task` from 4 tasks refused the 2 that hold it and skipped the 2 without it; removing `#work` changed 3 and skipped 1. In a cell, clearing `#tasks #work` kept `#tasks` and the notice now names the filter: "#tasks stays: it holds the Tasks plugin's global filter, #task, …".
- [x] **Sidebar command** (desktop, 2026-12-05): after `Tasks in this note.base` was renamed, the renamed base stayed open in the sidebar and the command created a new one, opened as a second sidebar tab. With a folder of that name it said "could not create Tasks in this note.base: File already exists." and left the folder alone.

## Wrap long tasks

A view option, **Wrap long tasks** (off by default, except on phones since 2027-01-01), lets a row grow to show a long task's whole text. Only the task text wraps; other cells stay on one line, and every cell lines up at the top.

- `src/row-layout.ts` (pure) keeps each row's position: rows not yet drawn count as one row tall, drawn rows give their real height, kept by key (note path and line) so a refresh that moves a row keeps its height. `tests/row-layout.test.ts` checks that unmeasured rows give exactly the old fixed-height positions and range, and that on random heights the range holds exactly the rows in view.
- `src/virtual-list.ts` measures drawn rows only when wrapping is on. When rows above the first one in view change height, it scrolls by the same amount so the view doesn't jump. On iOS that waits until the list is still. A width change forgets the measured heights so rows rewrap.
- [x] **Desktop** (2026-12-05, a 300-task scratch note, one in three tasks long, driven over the DevTools protocol): long rows 129px and one-line rows 30px, the same as unwrapped; the checkbox is centred on the first line. Scrolled to a quarter, half and three quarters: no gaps between rows and the viewport covered. The last task is reachable. Adding a line to the note kept the same first visible row at the same place. A wider pane rewrapped the long rows to 69px, and back to 129px. Turning the option off went back to fixed 30px rows.
- [x] **Phone** (2026-12-08, Android emulator, 411 px): one-line rows are 40px and a long task's row 139px; the checkbox's middle (19px) is level with the middle of the first line (19px).
- [x] **On by default on phones** (2027-01-01, Android emulator, 411 px, a 5,000-task scratch note, one in three tasks long):
  - A view with nothing saved wraps, and its switch in Configure view shows on. Tapping it off saved `wrapRows: false` and stopped the wrapping; tapping it on again saved `wrapRows: true`. A view saved as off stays off.
  - Four fast flings from the middle of the list, each way, recorded frame by frame against fixed rows: the same frame times (median 33 ms, 95th percentile 50 ms), no extra jumps and fewer blank frames (19 and 14, against 51 and 41). Four slow drags up into rows not yet measured: no backward jumps.
- [x] **iPhone scrolling, found and fixed** (2027-01-01): flinging up into tasks not drawn yet made the list hop by each long row's extra height (59 px). iOS overwrites a scroll position set while the list is coasting, so the corrections were lost. On iOS they are now held until the list has been still for 200 ms. `tests/virtual-list.test.ts` covers it.
  - **How it was tested:** `virtual-list.ts` and `styles.css` in a test page in Safari in the iOS 27.2 simulator (iPhone 18 Pro), with 5,000 tasks, one in three long, real touch swipes, recorded frame by frame.
  - **Up from the middle:** one fling travels 1,663 px with no hops (2,438 px with them before, 1,608 px with fixed rows). The held correction, 590 px, moved nothing on screen. Several quick flings in a row are smooth too.
  - **Near the top:** a fling into tasks not drawn yet can stop a few tasks short (Task 6 from 2,900 px down); the next one reaches the top.
  - **Down from the top and back up** (before the fix): no corrections were needed, because those rows are already measured.
  - **Android and desktop** keep correcting at once. The same page in Chrome on the Android emulator: three flings and two slow drags went as far as with fixed rows, with no hops. In a desktop browser, 120 steps of 40 px up moved the rows by 40 px each.
- [x] **Real iPhone** (2027-01-01, in Obsidian, the 5,000-task scratch note, a build with the fix and the folding toolbar): finger flings up through the wrapped list are smooth, judged by eye. Before the fix, through Mirroring, an unset view wrapped and slow scrolling up looked right.
- [ ] **Chinese:** the option's name, 长任务自动换行, reads naturally (jeanys, discussion #61).

## Release 1.8.0

Batch: the timeline in the plugin's description (#106), timeline select mode (#107), menus and messages in Obsidian's language with Simplified Chinese (#108), the current note's tasks in the sidebar (#109), editing tags and repeat rules (#110) and its test gaps (#111), and wrapping long tasks (#112). Steps 1 to 3 of the full pass ran on 2026-12-05 on `main` at 5ab4236:

- [x] Build, lint (no warnings) and 4,091 tests.
- [x] Fuzz at 200,000 cases (seed 7): no failures. 199,581 tag edits (419 refused), 198,804 repeat edits (1,196 refused), 199,191 two-date moves (809 refused).
- [x] Desktop (macOS, Obsidian 1.15.1, Tasks 8.6.0):
  - **Feature sections:** the hand checks still open above (text cells, tag dialog, bulk Remove tag with a global filter, the sidebar command after a rename or with a folder in the way) are now done.
  - **Quick pass:** the list shows 14 tasks and the board 15 cards. Ticking `Write announcement` in the list wrote `- [x] … ✅ 2026-12-05`, and unticking it on the board's Done column put `Alpha.md` back exactly.
  - **Redraw:** `Project tasks.base` opened with Tasklines off showed "Unknown view type: tasklines"; turning it back on redrew its 14 tasks with its saved filter, in the same tab. The embedded base in `Manual tests/Other languages.md` redrew its 7.
  - **Arabic and right-to-left** (`Other languages.md`): the list, board and calendar mirror; the calendar week starts on Saturday and its headings line up. Tasklines' menus and commands fall back to English (there's no Arabic table). Writing back used 0–9 digits throughout: a due date set from the list, a card moved to Tomorrow on the board (by due date), and a task moved to Tomorrow in the calendar. Ticking and unticking the plain task restored the note; ticking the recurring task was refused with the digits notice and nothing changed; `مراجعة التقرير` completed with `✅ 2026-12-05`, keeping its due date and priority. New in this batch: the Tags cell added `#عمل` to an Arabic line and the Repeat cell `🔁 every week` to a Hebrew one, both typed right to left; with **Wrap long tasks** on, the mixed Arabic and English task wrapped under its checkbox. Obsidian was switched back to English afterwards.
  - **Found:**
    - With **Wrap long tasks** on, a one-line row with a 🔁 icon was 31px instead of 30, because the icon's line was taller than the text's. Checking touch sizing then showed wrapped rows at 45px instead of 40, from the touch ✎ button's larger padding. Fixed in `styles.css`: the small items beside the text take a 16px line, and the touch ✎ keeps its 24px tap area with negative margins. Rechecked (a 🔁 task, a Waiting task, a done task and a long one): every one-line row is 30px, and 40px with touch sizing; on touch, the checkbox, text and ✎ share one centre line.
    - In right-to-left, the stats line's English text reads out of order ("notes (…) · 1 · 6 open"): the bidi rules separate the note count from "notes". This dates from before the batch.
  - Note for testers: on macOS, Obsidian uses native menus by default, so a script can't see or click the ⋯ menus. Turn off **Settings → Appearance → Native menus** in the test vault for scripted checks, and turn it back on afterwards.
- [x] Android emulator (API 37, Obsidian 1.15.1, Tasks 8.6.0, a 411 px phone), with this branch's build. Taps and typing are real (`adb input`):
  - The list shows 14 tasks and the board 15 cards.
  - **Wrap long tasks:** one-line rows are 40px; long tasks wrap, and the checkbox, text and ✎ line up.
  - **Tags and Repeat cells:** tapping the Tags cell and typing `#phone` wrote it; tapping Repeat and typing `every 2 weeks` wrote `🔁 every 2 weeks`. **Undo last change** undid both, in order.
  - **More › Add tag…** in select mode opened the tag dialog, which fits above the keyboard with the known tags suggested. `phonebulk` added `#phonebulk` to 2 of 2 tasks, and the bar's **Undo** put both back ("Undid 2 of 2 changes.").
  - **New task** added `- [ ] Phone new task` to `Alpha.md`.
  - **Sidebar command:** opens the right drawer with its notice; the Open tasks view lists Beta's 6 open tasks, task and status in view.
  - **Timeline select mode:** the two-row bar (count, Select all, Undo, Done; then Complete, Date, More) fits above the chart with nothing cut off.
  - Afterwards the scratch files were deleted and the notes pushed back; the emulator's vault matches the repo (its `styles.css` is now this build).
- [x] iPhone (Obsidian for iOS through iPhone Mirroring, the iCloud test vault with this branch's build, reloaded once it had synced). Every write was diffed on the Mac:
  - The list shows 14 tasks and the board 15 cards.
  - **Wrap long tasks** is in the phone's Configure view sheet. Turned on, long tasks wrap to two lines with the checkbox, 🔁 and ✎ on the first, and short tasks keep their height.
  - **Tags and Repeat cells:** `every week` in Repeat and `#iphone` in Tags wrote `🔁 every week #iphone` on `Write announcement`. **Undo last change** undid the tag, then the rule ("Undid the repeat rule change on …"), leaving `Alpha.md` byte for byte as before.
  - **Timeline select mode:** the two-row bar fits above the chart. With one row ticked, **More › Add tag…** (the iOS menu lists Tags › Add tag…, Remove tag…) added `#phonetest` at the end of the line, after `🆔 kickoff` ("Added #phonetest to 1 of 1 task."), and the bar's **Undo** restored the note byte for byte. Priorities in the menu read "No priority".
  - **New task** added `- [ ] iPhone new task` as one line after the last task in `Alpha.md`.
  - **Sidebar command:** created `Tasks in this note.base` with its notice and opened the right drawer with Beta's 6 open tasks.
  - Afterwards the scratch files were deleted and the notes put back; the iCloud vault's notes and bases match the repo.
  - Notes for testers: in the background, keystrokes didn't reach the phone (a word arrived as "aaa"), so this run used full-screen control. Taps on iOS sheets need a short press (button down, 0.15 s, up); a plain click closed the sheet. iOS menus scroll with the arrow keys, not the wheel or a drag. The grid scrolls sideways with the wheel.
- [x] Windows (hypatia over Tailscale, Obsidian 1.15.1, Tasks 8.6.0, a separate profile and a throwaway copy of the test vault with `Alpha.md` and `Beta.md` in CRLF, driven over SSH and the DevTools protocol), with this branch's build. After every step the note was read back as raw bytes:
  - **Cells:** Tags (`#launch`; clearing `#spec`; `#home #errand` on a Dataview line) and Repeat (`🔁 every week`; `[repeat:: every month]` on an indented Dataview line; clearing a Dataview rule) each changed only their own line, kept all CRLF endings (27 in Alpha, 15 in Beta) with no bare LF, and **Undo last change** restored the file byte for byte.
  - **Bulk:** Add tag `#bulk` wrote 16 of 16 tasks across both notes with CRLF kept; the bar's **Undo** restored both byte for byte. With the Tasks global filter set to `#spec`, Remove `#spec` refused the one task holding it and skipped the rest.
  - **Tasks plugin:** ticking `Recurring: water plants` added the next occurrence above the completed line, with all 16 CRLF endings.
  - **Sidebar command:** created `Tasks in this note.base` and opened it in the right sidebar with Beta's 6 open tasks.
  - **Wrap long tasks:** one-line rows are 30px.
  - Cleanup: Obsidian stopped and the test folder removed. The real `obsidian.json` wasn't touched (last written 20 Nov).
  - Notes for testers:
    - Obsidian started from an SSH session exits when that session ends; keep the session open (start it, then wait on its process).
    - A fresh profile opens the vault in Restricted Mode with a "Do you trust the author of this vault?" window. While that window is open it takes focus back from any cell editor, which closes at once. Close the window before testing.
    - Pack the vault with `COPYFILE_DISABLE=1 tar`: macOS `._` files land on Windows as a file named `._.` that PowerShell can't delete (`rd /s /q "\\?\<path>"` can).
- [x] Release notes: `docs/release-notes-1.8.0.md`, to paste into the GitHub release.
- [ ] Chinese: waiting on jeanys (discussion #61).
- [x] Release commit (version and the test vault's manifest only), on `main` at 02c22af: build, lint and tests rerun.

## Next release

- [x] **Stats line in right-to-left** (fixed after 1.8.0): with Obsidian in Arabic, so the view runs right to left while Tasklines' words are English, the stats line read "filtered out · 3 notes (…) · 2 · 14 open · 9 overdue", with "3 ms" on its own line. The line now takes the direction of its words (`unicode-bidi: plaintext` on `.tasklines-stats`), and reads "14 open · 9 overdue · 2 filtered out · 3 notes (1 without tasks; 2 read, 0 cached) · 3 ms", starting at the left. Checked on macOS desktop (Obsidian 1.15.1) in the list view, against the same build with the rule switched off; the board, calendar and timeline draw their stats line into the same element. Obsidian was switched back to English afterwards.
- [x] **Themes for the timeline and wrapped rows** (to run in the next release pass): the timeline and **Wrap long tasks** have only been checked in the default theme. Check both in Minimal, AnuPpuccin, Things and Blue Topaz (installed in `perf-vault`), light and dark, at desktop width and with `app.emulateMobile(true)`: the timeline's bars, diamonds and today line keep their contrast against the chart, and wrapped rows keep one-line rows at the row height with the checkbox, text and ✎ lined up. Checked on 2026-12-06 (macOS, Obsidian 1.15.1) with the four themes copied into `test-vault` for the check and removed afterwards, in `Task timeline.base` and in `Project tasks.base` with **Wrap long tasks** turned on for the check, at desktop width and with `app.emulateMobile(true)` at 400 px. In all sixteen combinations the bars, diamonds, hatching for waiting tasks, the outlines of problem dates and the today line stand out from the chart; AnuPpuccin's dark red is pink, its theme's own red. Wrapped rows: one-line rows stay at the row height, "Recurring with on-completion" grows to two lines, and the checkbox, text and ✎ line up with the first line. Seen in passing, in every theme: on a phone-width timeline at Weeks zoom, the first axis label is cut at the name column ("/ 22" for "Nov 22").
- [x] **Language setting** (#123): **Settings → Language → Show Tasklines in**, *Obsidian's language* or *English*. Checked on 2026-12-06 (macOS, Obsidian 1.15.1) on `main` at ea7089b. The dropdown shows its two options in its own Language group, and settings search for "Show Tasklines" finds it. With Obsidian in Simplified Chinese: *Obsidian's language* gives Chinese (the command 撤销上一次修改, the status 待办, the stats line, the setting's own words 语言 / Tasklines 显示语言 / 跟随 Obsidian / English); *English* and a restart give English in commands, toolbar, stats line, view names and settings headings while Obsidian stays in Chinese, and Copy debug info reads "Language: zh, Tasklines in en" and "language en"; back to *Obsidian's language* and a restart gives Chinese again. Turning the plugin off and on applies the setting too. Obsidian was switched back to English and the setting to *Obsidian's language* afterwards.
- [ ] **Chinese:** the Language setting's words (语言, Tasklines 显示语言, its description, 跟随 Obsidian) are a draft (jeanys, discussion #61).

### 1.8.1 pass

Batch: the right-to-left stats line (#116), the theme check (#117), README updates (#118–#122, #124) and the Language setting (#123). Steps run on 2026-12-06 on `main` at ea7089b:

- [x] Automated: build, lint (no warnings) and 4,092 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.15.1): the batch's sections above. `Task board.base` (15 cards in To do, In progress, Done and Cancelled), `Project tasks.base` (17 rows) and `Task calendar.base` render with no console errors, and the calendar redraws when Tasklines is turned off and on again.
- [x] Android emulator (Medium Phone, API 37, 411 px wide), the build from `main` at ea7089b:
  - **Language setting:** with Obsidian in Simplified Chinese, Tasklines' settings show the Language group in Chinese, and the dropdown opens Android's own picker with 跟随 Obsidian and English. Tapping English saved `"language": "en"`; after restarting the app, Tasklines' command, toolbar, stats line and statuses were in English while Obsidian stayed in Chinese. Set back to *Obsidian's language* afterwards.
  - **Right-to-left stats line:** with Obsidian in Arabic, the view mirrors and the stats line reads "14 open · 9 overdue · 2 filtered out · 3 notes (…) · 927 ms" from the left, as on desktop.
  - **Quick pass**, with real taps: ticking Fix gate wrote `[x]` and `✅ 2026-12-06`, and Undo last change restored the line; the Status cell's picker set `[/]`, and Undo restored it; New task added `- [ ] Android 1.8.1 check` after Beta's last task (submitted with the keyboard's Enter, since the keyboard covers Add task on this phone); the board shows its cards. Afterwards the notes were put back and the emulator vault matched `test-vault/`, apart from `Project tasks.base`, which Obsidian had re-saved in its own format and was pushed back from the repo. Obsidian was switched back to English.
- [x] Release notes: `docs/release-notes-1.8.1.md`, to paste into the GitHub release.
- [x] Release commit (version and the test vault's manifest only), on `main` at f424315: build, lint and 4,092 tests rerun.


## Task calendar: Done date (#128)

Checked on 2026-12-08 with a temporary `Done log.base` (the whole vault; a **Done agenda** and a **Done month** view, `calendarField: done`), removed afterwards.

- [x] **Desktop** (macOS, Obsidian 1.15.1): the **Date** option lists Due date, Scheduled date, Start date and Done date. November shows Book venue on the 10th, Kick-off meeting on the 19th and Kick-off on the 25th; no chip is draggable, while `Task calendar.base` (due) still has 7 draggable chips. The agenda reads "Today · Tuesday, December 8" (empty, "Nothing done"), Wednesday, November 25, **Earlier** (Nov 19, Nov 10, Jun 1) and No date (100). Ticking "Write announcement" in No date moved it to Today; unticking moved it back, and the note was unchanged. Nothing was logged as an error.
- [x] **Arabic** (right to left): the same days and agenda; the month starts on Saturday. Tasklines' words and the calendar's dates stay English, as there is no Arabic table.
- [x] **Android** (emulator, Medium Phone, API 37): the agenda (the phone default) and the month match desktop; the **⋯** menu has only **Edit text…**; tick and untick move a task between Today and No date. The vault was pulled back and diffed: no note changed.
- [x] **iPhone** (Obsidian for iOS, through iPhone Mirroring; the build from `main` at 87649fd synced over iCloud, then **Reload app without saving**): the Done agenda reads Today ("Nothing done"), **Earlier** (Nov 19, Nov 10, Jun 1) and No date; the iCloud vault has no `Listing samples`, so there's no November 25. The **⋯** menu sheet offers only **Edit text…**. Ticking Write announcement moved it to Today, and unticking moved it back to No date. The base was removed afterwards and the iCloud vault's notes diffed against a copy taken before: unchanged. The phone was switched back to its previous vault.

## Timeline: first axis label when scrolled (#129)

At phone width the chart opens scrolled toward today, and the first axis label slid under the sticky Task column ("2" of "Nov 22"). Labels now stick at the column's edge until the next one reaches them, and are hidden while it pushes them under. Checked on 2026-12-08 with `Task timeline.base`, scrolling 450 px in 3 px steps at each zoom and looking for a visible label that crosses the column's edge:

- [x] **Android** (emulator, 411 px): no label stays cut at Days, Weeks or Months. Two frames showed one during fast scripted scrolling; both labels were hidden 200 ms later, a one-frame lag.
- [x] **Desktop** (macOS, Obsidian 1.15.1, 1007 px chart): no cut label at any zoom; a label sits at the edge in 79, 56 and 58 of 151 steps (Days, Weeks, Months).
- [x] **Arabic** (right to left, the Task column on the right): no cut label at any zoom, with Arabic dates ("7 نوفمبر", "نوفمبر 2026"). A screenshot shows the stuck label whole against the column.

## Release 1.8.2

### 1.8.2 pass

Batch: the README's date columns (#127), Done on the calendar (#128) and the timeline's first axis label (#129). Steps run on 2026-12-08 on `main` at 87649fd:

- [x] Automated: build, lint (no warnings) and 4,095 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.15.1): the batch's sections above, in English and Arabic. `Project tasks.base` (14 rows: "14 open · 9 overdue · 2 filtered out · 3 notes") and `Task board.base` (To do 13, In progress 1, Done 1, Cancelled 0) render with no console errors.
  - **Turned off and on:** with `Project tasks.base` in front, turning Tasklines off and reopening the base shows "Unknown view type: tasklines"; turning it on redraws the base with its saved filters (14 rows) without reopening it. The base embedded in `Manual tests/Other languages.md` showed the same error and redrew too.
  - Found, not new in this batch: a base in a **background tab** when Tasklines is turned on isn't redrawn, even after it's brought to the front, because the redraw only looks at error messages on screen (`isShown()`). Reopening the base fixes it.
    - Fixed after 1.8.2: the redraw now checks the error element itself, not whether its tab is visible. Checked on 2026-12-08 (macOS, Obsidian 1.15.1): with Tasklines off, `Project tasks.base` in a background tab showed "Unknown view type: tasklines"; turning Tasklines on cleared it, and bringing the tab to the front drew its 14 rows. A base in front and the base embedded in `Manual tests/Other languages.md` still redraw.
  - Notes put back with `git checkout -- test-vault/`; Obsidian switched back to English.
- [x] Android emulator (Medium Phone, API 37, 411 px wide), the build from `main` at 87649fd: the batch's sections above. **Quick pass:** ticking Fix gate wrote `[x]` and `✅ 2026-12-08`, and **Undo last change** restored the line; **New task** added `- [ ] Android 1.8.2 check` after Beta's last task; the board shows 14 cards in To do with it. Afterwards the notes were pulled back and diffed (only that line and Obsidian's re-saved `Project tasks.base` differed), both were pushed back from the repo, and the emulator vault matched `test-vault/`.
- [x] iPhone: the Done calendar's agenda, **⋯** menu and ticking (section above).
- [x] Windows: not needed (nothing in the batch reads or writes files differently).
- [x] Release notes: `docs/release-notes-1.8.2.md`, to paste into the GitHub release.
- [ ] Chinese: the calendar's new words (`date.done`, `calendar.nothingDone`, `calendar.earlier`) and the Language setting's draft, waiting on jeanys (discussion #61). 1.8.2 ships without them: the new words show in English in Chinese.
- [x] Release commit (version and the test vault's manifest only), on `main` at 1c0c744: build, lint and 4,095 tests rerun.

## Task calendar: the month on a phone

On a phone the month didn't fit: seven columns of task chips scrolled sideways. Phones (`Platform.isPhone`; tablets keep the full grid) now draw a compact month: each day shows its number and up to three dots (red when one of its tasks is overdue, `+` past three), and the chosen day's tasks are listed below the grid as agenda cards, with their ⋯ menus and ticking. The list starts on today in the current month, else on the 1st; tapping a day lists it, and tapping a day of the next or previous month goes to that month. The grid, the weekday headings and the dots are drawn only with the `is-compact` class, so desktop and tablets are unchanged.

- `tests/calendar.test.ts`: the day listed (`shownDay`) for a chosen day in and out of the shown month, and the dots (`dayMarks`) for none, three, more than three, and an overdue open task.
- [x] **Android** (2026-12-08, emulator, Medium Phone, API 37, 411 px wide, `Phone month.base` on the due date, removed afterwards): the month fits in 370 px with no sideways scroll, 35 days in five weeks. Days show dots, red on days with overdue tasks. Tapping November 20 listed its 3 recurring tasks; a real tap on November 25 listed Write announcement and Kick-off. That card's **⋯ → Tomorrow** wrote `📅 2026-12-09` and the task left the day's list; **Undo last change** put back `📅 2026-11-25`. The vault was pulled back and diffed: no note changed.
- [ ] **Desktop and tablet:** not drawn by hand; only phones take the new path, and its CSS rules are all under `is-compact`.
- [x] **iPhone** (2026-12-08, Obsidian for iOS through iPhone Mirroring; the build from `main` at d5897d5 synced over iCloud, then **Reload app without saving**): the month fits the screen with seven columns, red dots on past days with open tasks and grey ones ahead, and today chosen ("Nothing scheduled"). Tapping December 3 listed its 2 overdue tasks. That card's **⋯ → Tomorrow** gave "Moved to Wednesday, December 9.", with one dot left on the 3rd, a dot on the 9th and overdue down from 20 to 19; the notice's **Undo** put it back. Tapping January 1 went to January 2027 and listed that day. The base was removed afterwards, the iCloud vault's notes diffed against a copy taken before (unchanged), and the phone switched back to its previous vault. Through iPhone Mirroring, a press and release on an iOS menu sheet closes it without choosing the item, in Obsidian's own menus too; a plain click chooses it.

## Release 1.8.3

### 1.8.3 pass

Batch: bases in background tabs redrawn when Tasklines turns on (#132), the calendar's month on a phone and the Tags and Repeat cells' keyboard (#133), and the phone month's iPhone check (#134). Steps run on 2026-12-08 on `main` at f451891:

- [x] Automated: build, lint (no warnings) and 4,096 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.15.1): `Project tasks.base` (14 rows: "14 open · 9 overdue · 2 filtered out · 3 notes") and `Task board.base` (To do 13, In progress 1, Done 1, Cancelled 0) render with no console errors. `Task calendar.base` draws the full month as before: 35 days, 7 chips, all draggable, no compact grid.
  - **Turned off and on:** with Tasklines off, reopening `Project tasks.base` showed "Unknown view type: tasklines". `Task board.base` and `Manual tests/Other languages.md` were opened in background tabs. Turning Tasklines on redrew the base in front (14 rows), the board when its tab was brought forward (15 cards), and the embedded base.
  - **Arabic** (right to left), with `app.emulateMobile(true)` in a 420 px window so the calendar takes the phone path: a temporary `Phone month.base` (removed afterwards) draws the compact month mirrored, with Saturday on the right, dots and the `+` past three. Tapping December 3 listed its 3 tasks below the month, laid out right to left.
  - Notes put back with `git checkout -- test-vault/`. Obsidian was switched back to English, desktop width and mobile emulation off.
- [x] Android emulator (Medium Phone, API 37, 411 px wide), the build from `main` at f451891: the batch's phone sections above. **Quick pass:**
  - Ticking Fix gate with a real tap wrote `[x]` and `✅ 2026-12-08`, and **Undo last change** restored the line.
  - The Status cell's picker set `[/]`, and Undo restored it.
  - **New task** added `- [ ] Android` after Beta's last task. adb's typing dropped the rest of "Android 1.8.3 check", and the keyboard's Enter submitted the dialog.
  - The board shows 16 cards, To do 14 with the new task.
  - Afterwards the notes were pulled back and diffed. Only that line and Obsidian's re-saved `Project tasks.base` differed; both were pushed back from the repo, and the emulator vault matched `test-vault/`.
- [x] iPhone: the phone month (section above). The Tags and Repeat cells' keyboard change can't be checked through iPhone Mirroring, which types from the Mac's keyboard.
- [x] Windows: not needed (nothing in the batch reads or writes files differently).
- [x] Release notes: `docs/release-notes-1.8.3.md`, to paste into the GitHub release.
- [ ] Chinese: the calendar's Done words and the Language setting's draft are still waiting on jeanys (discussion #61); 1.8.3 ships without them, as 1.8.2 did.
- [x] Release commit (version and the test vault's manifest only), on `main` at 681759e: build, lint and 4,096 tests rerun.

## Hide tags in task text (#138)

A view option, **Hide tags in task text**, in the table, board, calendar and timeline (off by default). With it on, tags at the start and end of a task's text are hidden and a tag in the middle keeps its word without the `#`. Display only: no note changes, and the tooltip and **Edit text…** keep the full line.

- `tests/hide-tags.test.ts`: tags at the start, end and middle; what stays (code, wikilinks, link addresses, comments, `#123`, `#x#y`); a task that is only tags; and every fixture and sample-note line reads back with no tags.
- [x] **Desktop** (2026-12-15, macOS, on the PR branch and again on `main` at 3cde8d9), with a temporary note of tagged tasks in `Projects/` and `Timeline samples/` (removed afterwards): the option is in all four views' config menus. With it on, every view shows `#work Call Sam #urgent` as "Call Sam", `Plan #home trip #travel-2026` as "Plan home trip", ``Fix #bug `#notatag` in parser`` as ``Fix bug `#notatag` in parser``, and leaves `#idea #later` as written. Tooltips keep the full line, and the table's Tags column still lists `#work #urgent` and `#home #travel-2026`. With it off, the text is unchanged.
- [x] **Android** (2026-12-15, emulator, Medium Phone, API 37): the same note and settings give the same text in the table, the board, the calendar (the phone agenda) and the timeline.
- [x] **iPhone** (2026-12-15, after 1.9.0 was published; Obsidian for iOS through iPhone Mirroring, the 1.9.0 release files synced over iCloud, then **Reload app without saving**): a temporary base and note (removed afterwards) with four tagged tasks. The table, sorted by text with the option on, shows Answer email, Buy milk, Call Sam, Plan home trip; the board and the calendar (today's agenda) show the same tag-free text; a table with the option off shows `#work Call Sam #urgent`, Answer email, `Buy milk #shop`, `Plan #home trip`. The iCloud vault was diffed against a copy taken before (only the plugin, now 1.9.0, differs), and the phone switched back to its usual vault.
- **Search and sort** (found while reviewing the first 1.9.0 draft, which was withdrawn unpublished): with the option on, sorting by text went by the line as written, so "#work Call Sam" sorted under `#`, and searching "plan home" didn't find `Plan #home trip`. Now, with the option on, text sorts by the words as shown, and search matches either the words as shown or the line as written (so `#shop` still finds its tasks).
  - `tests/query.test.ts`: sorting up and down with the option on, off and not given; search for shown words, a tag, and nothing.
  - `tests/fuzz.test.ts`: on every random line, hiding tags never leaves empty text, never adds text, changes nothing more when done twice, and leaves no tag that wasn't one already (about 10% of lines have tags hidden; the run asserts at least 5%).
  - [x] **Desktop** (2026-12-15, macOS): a temporary base and note (removed afterwards) sorted by text with the option on show Answer email, Buy milk, Call Sam, Plan home trip; with it off, `#work Call Sam #urgent` comes first as before. Searching "plan home" with the option on finds Plan home trip.

## Release 1.9.0

### 1.9.0 pass

Batch: Hide tags in task text (#138, with its search and sort in #141) and the fuzz test's parser warm-up (#137, tests only). Steps run on 2026-12-15 on `main` at 3cde8d9, then again for #141 where it applies:

- [x] Automated: build, lint (no warnings) and 4,101 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes. With #141: 4,103 tests, and the large fuzz run, now covering Hide tags, passes.
- [x] Desktop (macOS, Obsidian 1.15.1): Hide tags, and its search and sort (sections above). `Project tasks.base` (14 rows: "14 open · 9 overdue · 2 filtered out · 3 notes") and `Task board.base` (To do 13, In progress 1) render with no console errors.
  - **Turned off and on:** with Tasklines off, reopening `Project tasks.base` showed "Unknown view type: tasklines". `Task board.base` and `Manual tests/Other languages.md` were open in background tabs. Turning Tasklines on redrew the base in front (14 rows), the board when its tab was brought forward (14 cards) and the embedded base (7 rows).
  - Arabic not run: the batch changes only which words of a task are drawn, not dates, write-back, the Tasks plugin, or layout and styles.
  - Notes put back with `git checkout -- test-vault/`.
- [x] Android emulator (Medium Phone, API 37, 411 px wide), the build from `main` at 3cde8d9: Hide tags (section above). **Quick pass:**
  - Ticking Fix gate with a real tap wrote `[x]` and `✅ 2026-12-15`, and **Undo last change** restored the line.
  - **New task** added `- [ ] Androidg` after Beta's last task (a missed tap on Add task, under the keyboard, typed the "g"; Enter submitted the dialog). The board then showed 15 cards, To do 14.
  - Afterwards the notes were pulled back and diffed. Only that line and Obsidian's re-saved `Project tasks.base` differed; both were pushed back from the repo, the emulator vault matched `test-vault/`, and the emulator was switched back to its usual vault.
- [x] Android after #141: not rerun. The change is in the pure search and sort (`src/query.ts`) and the option passed to it, the same code on every platform, and is covered by the tests and the desktop check above.
- [x] iPhone: not needed for the release (no change to touch, pickers, menus or the keyboard), and checked after it, below.
- [x] Windows: not needed (nothing in the batch reads or writes files differently).
- [x] Release notes: `docs/release-notes-1.9.0.md`, to paste into the GitHub release.
- [ ] Chinese: `option.hideTags` (在任务文本中隐藏标签) is unreviewed, like the strings still waiting on jeanys (discussion #61).

## Field columns (#143–#147, discussion #61)

Dataview inline fields on tasks as columns: shown, sorted (#143), grouped and filtered (#144), edited (#145); `id`, `dependsOn` and `blockedBy` included (#146); labelled with the notes' spelling (#147). Design: `docs/field-columns-design.md`.

- Tests: `tests/field-columns.test.ts`, `tests/field-group-filter.test.ts`, `tests/field-edit.test.ts` (every fixture line through a field edit in a CRLF note), new fixtures, and a field-edit stream in `tests/fuzz.test.ts`.
- Independent reviews of each PR (data safety first). Found and fixed before merging: a crash on a field named `constructor`, an inconsistent sort of mixed values, exponential backtracking in the link check, the toolbar losing typed filter text, a repeated `repeat::` no longer refused, and inline code in a field value shown as a placeholder and lost on write.
- Speed: field keys and filter choices for 20,000 tasks with six fields take about 30 ms.
- [x] **Desktop** (2026-12-15, macOS, Obsidian 1.15.1), `Field columns.base` with a temporary line using #61's id format (`[id:: 'YYWW𐖶001'] [dependsOn:: 'YYWW𐖶000'] [blockedBy:: x2]`):
  - Headers, the **Field columns** toggles and the sort choices read `blockedBy`, `dependsOn`, `id` (and `joy`, the spelling three of four tasks use).
  - Editing the `dependsOn` cell wrote `[dependsOn:: 'YYWW𐖶000', x4]`, keeping key, quotes and the rare character. Earlier, on the PR branch: editing context wrote `[context:: 4]`; adding `cost` to a Tasks-emoji line was refused with its notice and the note unchanged.
  - **Arabic** (right to left): columns run from the right, the field filter row stays inside the toolbar, and editing `estimate` wrote `[estimate:: 5]`.
- [x] **Android** (2026-12-15, emulator, Medium Phone, API 37): a real tap on Order snacks' cost cell opened its text box ("cost for Order snacks"); typing 40 and Enter wrote `[cost:: 40]`. In the folded toolbar, a cost **is between** filter from 100 fits the 411 px width and leaves Write the brief and Book the venue.
- [x] **iPhone** (2026-12-15, Obsidian for iOS through iPhone Mirroring, the iCloud `Tasklines Test` vault with the build from `main` at 0ba9a1b, after **Reload app without saving**): the table scrolled sideways to the context column; a tap on Book the venue's 📞 opened its text box with the cursor after the value; typing " call" and Return wrote `(context:: 📞 call)`, keeping the parentheses. **Undo last change** from the command palette showed "Undid the context change on “Book the venue”." and put the line back. The phone was switched back to its usual vault, and the iCloud vault diffed against a copy taken before (unchanged). Typing came from the Mac's keyboard; the iOS on-screen keyboard can't be checked through Mirroring.

## Release 1.10.0

### 1.10.0 pass

Batch: field columns (#143–#147). Steps run on 2026-12-15 on `main` at 0ba9a1b:

- [x] Automated: build, lint (no warnings) and 4,560 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes, with the field stream (17,096 edited, 48,468 added, 124,038 refused).
- [x] Pre-release review against the rest of the view: search covers task text only, as for note properties (field values have **contains**); Reset, the folded toolbar's count, screen-reader labels and Undo include fields; bulk field changes in select mode aren't in this version. It found lower-cased labels (`dependson`), fixed in #147.
- [x] Desktop (macOS, Obsidian 1.15.1): field columns (section above). `Project tasks.base` (14 rows: "14 open · 9 overdue") and `Task board.base` (To do, In progress, Done, Cancelled; 14 cards) render with no console errors.
  - **Turned off and on:** with Tasklines off, reopening `Project tasks.base` showed "Unknown view type: tasklines". With `Manual tests/Other languages.md` open in a background tab, turning Tasklines on redrew the base (14 rows) and the embedded base (7 rows).
  - Arabic: section above. Obsidian switched back to English; notes put back with `git checkout -- test-vault/`.
- [x] Android emulator (Medium Phone, API 37, 411 px wide), the build from `main` at 0ba9a1b: field columns (section above). **Quick pass:** ticking Fix gate with a real tap wrote `[x]` and `✅ 2026-12-15`, and **Undo last change** restored the line; **New task** added `- [ ] Android 1.10.0` after Beta's last task; the board then showed 15 cards. Afterwards the notes were pulled back and diffed (only the cost edit, that line, and the filter saved in `Field columns.base` differed), the repo copies pushed back, the emulator vault matched `test-vault/`, and the emulator was switched back to its usual vault.
- [x] iPhone: the field cell's text box, Return to save, and Undo (section above).
- [x] Windows: not needed (no change to how files are read or written, line endings or paths).
- [x] Release notes: `docs/release-notes-1.10.0.md`, to paste into the GitHub release.
- [ ] Chinese: the field strings (`option.fieldColumns`, `toolbar.field*`, `fieldEdit.*`, `undo.label.field`) are unreviewed, like the strings still waiting on jeanys (discussion #61).

## Duration sorting (#150, #151, discussion #61)

Field values that read as durations sort by length: ISO 8601 / RFC 5545 (`PT1H30M`, `P1DT6H`, `P2W`) and Dataview's forms (`2h`, `1h 30m`, `2 days`). Numbers first, then durations, then text, empty values last. Grouping still goes by the value as written, and **is between** takes numbers only.

- Tests: `tests/field-duration.test.ts` (unit words, ISO designators, 67 look-alikes that stay text, Infinity, the order's consistency over a fixed pool and seeded random values, speed on long near-matches). Mutation check: ten of eleven deliberate breaks failed a test; the eleventh showed a lookahead no input reaches, which was removed. #151 also fixed a value of hundreds of digits reading as Infinity (two of them compared as NaN), for numbers too.
- The test vault's `Field samples.md` has six `duration::` lines.
- [x] **Desktop** (2026-12-16, macOS, Obsidian 1.15.1), `Field columns.base` with the `duration` column on: ascending 45m, PT1H30M, 2h, P1DT6H, P2W, soon, then the tasks without one; descending from the toolbar's ↑ reverses all but the empty ones; grouping by duration and the filter's value list follow length order; picking `2h` leaves Rehearse. No console errors.
- [x] **Android** (2026-12-16, emulator, Medium Phone, API 37): the same orders in the folded toolbar, a real tap on ↑ for descending, and Android's own picker for the filter's values (in length order); choosing `2h` left one task.
- [x] **iPhone** (2026-12-16, through iPhone Mirroring, the iCloud vault after **Reload app without saving**; before the reload the old build sorted them as text): ascending and descending, the duration column read after scrolling sideways, and grouping chosen from the iOS menu. The phone was switched back to its usual vault.

## Dataview keys with spaces (#152)

The parser trims spaces around a key, so `[due :: …]`, `[ due:: …]` and `(Due  :: …)` are the due date, but edits looked only for `key::`. A date edit added a second `[due:: …]`, unticking kept `[completion :: …]`, and priority and repeat edits were refused. Edits now find the key as the parser does, and keep its spacing.

- Tests: five fixtures with spaced keys (every per-line suite); the fixture edit suite now checks that no key is written twice and that leaving done or cancelled clears that date; explicit cases; the timed Dataview fuzz writes spaced keys and checks for duplicates. All failed on the old code.
- [x] **Desktop** (2026-12-16, macOS, Obsidian 1.15.1, after a fresh start), temporary lines in `Field samples.md`: setting Pay rent's due date wrote `[due :: 2026-12-27]` in place, **Undo last change** put it back; priority High → Low wrote `[priority :: low]`; clearing the date removed the field.
- [x] **Android** (2026-12-16, emulator): a tap on Pay rent's due cell opened Android's date picker; choosing the 27th and Set wrote `[due :: 2026-12-27]` in place.

## Reopening through the Tasks plugin (#153)

Found in this pass: with Tasks installed (8.6.0, emoji format), Tasklines lets Tasks toggle the checkbox. Reopening a Dataview task, Tasks flipped the box and left `[completion:: …]`, so the open task kept its done date (with or without spaces in the key; older than this batch). Reopening now falls back to the built-in toggle when Tasks' result still has a done or cancelled date, as ticking already did when Tasks added the other style.

- Tests: `tests/writeback.test.ts` with a Tasks stand-in that only flips the box (Dataview done and cancelled, spaced key, and an emoji line the other way round); Tasks' result is kept when it removes the date itself, or there was none. Failed on the old code.
- [x] **Desktop** (2026-12-16, macOS, Tasks 8.6.0): before the fix, unticking File taxes `[ completion:: 2026-12-10]` and Plain key done `[completion:: 2026-12-10]` left both dates. With the fix both became `- [ ] File taxes` / `- [ ] Plain key done`; ticking again added `✅ 2026-12-16`, and Undo put it back.
- [x] **Android** (2026-12-16, emulator, Tasks installed): a real tap reopening File taxes `[ completion:: 2026-12-10]` wrote `- [ ] File taxes`.
- Seen while testing: after turning Tasklines off and on in the same session with a new `main.js`, **Undo last change** said "Nothing to undo" (the view kept the old build's writer, as noted on 2026-12-05). After a restart Undo worked for a tick, a date and a reopening.

## Release 1.10.1

### 1.10.1 pass

Batch: duration sorting (#150, #151), Dataview keys with spaces (#152), reopening through Tasks (#153). Steps run on 2026-12-16 on `main` at 0a5142e plus #153:

- [x] Automated: build, lint (no warnings) and 4,694 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes, with spaced keys in the timed stream (200,000 lines, 192,059 changed, 7,941 refused; the refusal rate matches the stream without spaced keys).
- [x] Pre-release review: duration order also drives group headings and the filter's value list; search, Reset and the range filter are unchanged; no new strings.
- [x] Desktop (macOS, Obsidian 1.15.1): the sections above. `Project tasks.base` (16 rows, "14 open · 9 overdue") and `Task board.base` (To do, In progress, Done, Cancelled; 14 cards) render.
  - **Turned off and on:** with Tasklines off, reopening `Project tasks.base` and `Manual tests/Other languages.md` showed "Unknown view type" in both. Turning it on redrew both (16 and 8 rows) with their saved sort, without reopening.
  - **Arabic** (`Other languages.md`): the list mirrors right to left, with "Sarah" and "Q4" in place and the counts in order. Setting Plain task's due date wrote `📅 2026-12-24`; ticking and unticking مهمة فرعية wrote `✅ 2026-12-16` and then the line as it was; ticking سقي النباتات (recurring) was refused with the digits notice and the note unchanged; ticking مراجعة التقرير wrote `✅ 2026-12-16`, keeping its due date and priority. Board and calendar moves weren't repeated: they use the same date edit, and no layout changed. Obsidian switched back to English; notes put back with `git checkout -- test-vault/`.
- [x] Android emulator (Medium Phone, API 37, 411 px wide): the sections above. **Quick pass:** the board shows 14 cards; **New task** added `- [ ] Android 1.10.1 check` to `Projects/Alpha.md`. Afterwards the repo copies were pushed back and the emulator vault matched `test-vault/` (outside `.obsidian`).
- [x] iPhone: duration sorting (section above). The other changes add no touch, picker or keyboard behaviour.
- [x] Windows: not run. #152 and #153 change which line text is written, not how files are read or written, line endings or paths; the Tasks interaction was checked on macOS and Android.
- [x] Release notes: `docs/release-notes-1.10.1.md`, to paste into the GitHub release.

## Links and formatting in task text (#159, #160, discussion #61)

Links, bold, italics, strikethrough, highlights and `code` drawn in every view, a button that opens the note, and search and sorting by the words shown.

- Tests: `tests/inline-text.test.ts` and `tests/task-text.test.ts`, plus a check in the fuzz test that no visible word is lost, added or reordered.
- [x] **Desktop** (2026-12-24, macOS, Obsidian 1.16.2, a separate copy of the test vault), with real mouse and keyboard input:
  - Clicking the words in the list, board and timeline, or the note button in the list and board, opened the note at the task's line. Links in the list and board opened their note.
  - In select mode a click on a link's words selected the task, and no links were drawn. A finished task kept its grey on hover.
  - On a task with links: ticking, Undo and a due date changed only their own part of the line. The text editor showed the Markdown, and changing the first word left the rest as it was.
  - Search found tasks by the words shown and by a link's address. New task kept `[[Jim Smith]]` as typed.
- [x] **Android** (2026-12-24, emulator, Medium Phone, API 37), real taps: words, note button, note links, a web link (opened Chrome) and layout.
- [x] **iPhone** (2026-12-24, through iPhone Mirroring): words, note button, links in the list, board and calendar, the **Open note** menu item, select mode, and `obsidian://` and web links. Found and fixed: task words kept the hover color after a tap.
- Start the emulator with `-gpu host`: its software renderer shows slivers of other cards on the board (not a plugin bug).
- [ ] Chinese: `task.openNote` (打开笔记) is unreviewed, like the strings still waiting on jeanys (discussion #61).

## Release 1.11.0

### 1.11.0 pass

Batch: links and formatting in task text (#159, #160); new screenshots (#161). Steps run on 2026-12-24 on `main` at aa37296:

- [x] Automated: build, lint (no warnings) and 4,727 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.16.2): the section above. `Project tasks.base` (14 rows, "14 open · 9 overdue") and `Task board.base` (To do, In progress, Done, Cancelled; 14 cards) render, with no console errors. Dragging a card to Done wrote `[x]` and `✅ 2026-12-24`.
  - **Turned off and on:** with Tasklines off, `Project tasks.base` and the base in `Manual tests/Other languages.md` showed "Unknown view type: tasklines". Turning it on redrew both (14 and 7 rows) without reopening.
  - **Arabic** (`Other languages.md`): the list, board and calendar mirror, and the week starts on Saturday. A due date, tick and untick, a board move and a calendar move each wrote only their line, with 0–9 digits.
  - **Changed in Obsidian 1.16.2:** ticking سقي النباتات (recurring) is no longer refused. Obsidian now keeps 0–9 digits in Arabic dates, so Tasks 8.6.0 wrote both lines correctly. The refusal stays for older versions of Obsidian; it wasn't seen in this pass, only in its tests.
  - In Arabic, the arrow beside a web link in English text overlaps the link's last letters. Obsidian's own notes do the same.
- [x] Android emulator (Medium Phone, API 37, 411 px wide), quick pass with real taps: ticking Write announcement and Undo; Android's date picker wrote `📅 2026-11-27`; the note button; the board (14 cards); **New task** added `- [ ] Android check`. The notes were pulled back and diffed (only those lines, and `Project tasks.base` re-saved in Obsidian's own layout), then put back.
- [x] iPhone: the section above, earlier the same day. The phone's `main.js` and `styles.css` are identical to this commit's build.
- [x] Windows: not needed (no change to how files are read or written, line endings or paths).
- [x] Release notes: `docs/release-notes-1.11.0.md`, to paste into the GitHub release.

## Hiding tasks by tag (discussion #61)

In the toolbar's tags box, `-#template` (or `!#template`) hides tasks with that tag. Saved in the view's `taskQuery.tags` with the `-`.

- Tests: `tests/query.test.ts` (nested tags, plain and `-` tags together, half-typed input, a tag that starts with a dash, saving and reading back).
- [x] **Desktop** (2026-12-24, macOS, Obsidian 1.15.1, a separate copy of the test vault), text inserted into the box in the list and board: `-#template` hid `#template` and `#template/evening` tasks and kept untagged ones; `#work -#template` kept only the work task without it; `!template` did the same as `-#template`; `-` and `-#` alone changed nothing. The filter was saved and came back on reopening the base, and the note was unchanged.
- [x] **All four views** (2026-12-24, `main` at 5b1fb64), on desktop (macOS, Obsidian 1.16.2, a separate vault copy) and the Android emulator (Medium Phone, API 37, real taps and `adb` text input). In the list, board, calendar and timeline, `-`, `-#template`, `#work -#template`, `!work` and a tag no task has each showed the right tasks. Each view kept its filter on reopening, and the note was unchanged. In the list, **Select all** took only the 2 shown tasks, grouping by tag had no group for the hidden tag, and **Reset** cleared the box. No exceptions.
- [x] **iPhone** (2026-12-24, through iPhone Mirroring, `main` at 6e2584a): a saved `-#template` filter hid the right tasks in the board, calendar and timeline. Typed into the list's tags box, `-` changed nothing, and `-#template`, `#work -#template` and `!work` each showed the right tasks; the filter saved and synced back to the Mac. A misspelled tag (`-#teh`) was underlined but not autocorrected. Typing came from the Mac's keyboard, so the on-screen keyboard wasn't tried. The box now turns off autocorrect, auto-capitals and spellcheck, as the Tags cell does.
- [x] **On-screen keyboards** (2026-12-24, `main` at 123ff76, with that change):
  - Android emulator (Gboard, each key tapped): `-#template`, `#work -#template` and `!work` showed the right tasks, and `-#teh`, `-teh` and `teh` with a space after stayed as typed. With the old settings Gboard made `teh` into `Teh`; it didn't correct the spelling with either.
  - iPhone, typed by hand on the phone: `-#teh` and a space stayed as typed.
- [ ] Chinese: `toolbar.tagsPlaceholder` and `toolbar.tagsLabel` changed and are unreviewed.

## Tag filter follow-ups

- **Dataview conversion:** `!contains(tags, "#template")` becomes the tags filter `-#template` (it used to be listed as not translated). Tests: `tests/migrate.test.ts`.
- **Filter count on phones:** the "Filter, sort, group" button's count follows the tags, search and field text boxes while you type, instead of waiting for the toolbar to redraw.
- [x] **Desktop** (2026-12-24, macOS, Obsidian 1.16.2, a separate copy of the test vault): **Convert Dataview task query under cursor to a base** on a query with `!completed AND !contains(tags, "#template")` made a base with no warnings that showed the right 2 tasks.
- [x] **Phone mode on desktop** (`app.emulateMobile`), list and board: the count went to 1 for `-#template`, 2 with search text, and back to none when both were cleared; a lone `-` didn't count. The box kept its focus, and the count stayed when the toolbar was folded.
- [x] **Android emulator and iPhone:** in the 1.12.0 pass below. The count wasn't checked while typing in a field filter's text box.

### 1.12.0 pass

Batch: hiding tasks by tag (#164, #166); converting Dataview's "not this tag" and the phone filter count (#168). Steps run on 2026-12-24 on the code of `main` at 9a88b61:

- [x] Automated: build, lint (no warnings) and 4,730 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.16.2, a separate copy of `test-vault/`): `Project tasks.base` (14 rows, "14 open · 9 overdue") and `Task board.base` (14 cards) render, with no exceptions. Ticking Write announcement wrote `[x]` and `✅ 2026-12-24`, dragging its card to Done did the same, and Undo put the note back each time. **New task** added one line.
  - **Turned off and on:** with Tasklines off, `Project tasks.base` and the base in `Manual tests/Other languages.md` showed "Unknown view type: tasklines". Turning it on redrew both (14 and 7 rows) without reopening.
  - **Batch:** `-`, `-#template`, `#work -#template`, `!work` and a tag no task has each showed the right tasks in all four views. The Dataview conversion and, in phone mode, the filter count were right.
  - `Other languages.md` in Arabic: not run. The batch doesn't touch dates, write-back, the Tasks plugin, layout or styles.
- [x] Android emulator (Medium Phone, API 37, 411 px wide), with real taps: the same tag filters in all four views; the filter count in the list and board; the Dataview conversion; ticking Write announcement and Undo; the board (14 cards). **New task**, saved with the keyboard's ✓, added `- [ ] Android check`. The notes were pulled back and diffed (only that line), then put back. Not run: editing a date or text in a cell, which the batch doesn't touch.
- [x] iPhone, through iPhone Mirroring: in the list and board, the count followed the tags box, and in the list also the search box; `-#template` and `-#template #work` showed the right tasks; the filter came back on reopening the vault, and the note was unchanged.
  - The first text typed after opening a view didn't arrive until the box was tapped again. Typing on the phone itself worked earlier the same day, so this looks like Mirroring, but it wasn't tracked down.
- [x] Windows: not needed (no change to how files are read or written, line endings or paths).
- [x] Release notes: `docs/release-notes-1.12.0.md`, to paste into the GitHub release.

## Release 1.12.1

One change since 1.12.0: two redundant `text-decoration-line` declarations are gone from `styles.css` (#170), released on its own to clear the directory review's warning "Unexpected browser feature "text-decoration" is only partially supported by Obsidian 1.11.4". Obsidian's own link rules already set the underline. Only the parts of the test pass that the change touches were run, on 2026-12-24 on `main` at 6fac675:

- [x] Automated: build, lint (no warnings) and 4,730 tests pass; the large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.15.1, a separate copy of `test-vault/`): in the list, an open and a finished task, each with a link to a note, a link to a missing note and a web address. The 1.12.0 stylesheet and the new one were swapped in the same open view over the DevTools protocol: underline, thickness, style, colors, opacity and size were identical for all six links, at rest and hovered.
- [x] Android emulator (Medium Phone, API 37, 411 px wide): the same comparison, also identical.
- [x] A theme's own underline settings (`--link-decoration`, `--link-decoration-hover`, `--link-external-decoration`, `--link-decoration-thickness`), in a test page with Obsidian's `app.css`: the same before and after when both kinds of link are set alike. Web links now follow `--link-external-decoration`; before, they followed `--link-decoration`. That follows from the rules; it wasn't measured with different values.
- Not run: links in the board, calendar and timeline (they use the same rule), the rest of the desktop pass, and `Other languages.md` in Arabic.
- [x] iPhone: not needed (no change to touch, pickers, menus or the keyboard).
- [x] Windows: not needed (no change to how files are read or written, line endings or paths).
- [x] Release notes: `docs/release-notes-1.12.1.md`, to paste into the GitHub release.
- [x] After publishing: the directory's review of 1.12.1 no longer shows the warning. Confirmed on 2026-12-24.

## Field totals and same-named notes

Checked on 2026-12-26 in Obsidian 1.15.1 (macOS) over the DevTools protocol, in a separate profile on a copy of `test-vault/`.

- [x] **Totals match hand counts:** `Field columns.base` → **Totals**: estimate 16.5, cost $1,340.50 and duration 370h 15m (1 not added, "soon") above the table, and each group's and subgroup's own totals. Changing an estimate from 10 to 20 in the note changed the total to 26.5.
- [x] **Off by default:** the **Fields** view shows no totals. The config menu's **Field totals** group lists cost, duration, estimate, joy and time spent, and leaves out context, hype and link.
- [x] **Narrow window** (390 px): the line above the table wraps; group headings scroll sideways with the table.
- [x] **Notes that share a name** have separate headings by path in the list and the timeline, and a tag written twice lists its task once.
- [x] **Android and iPhone** (in the pass below): totals in group headings, turning a total on in the config menu, and a long path as a heading. On a phone the option groups start folded, and a long path can push its counts and totals off the right edge until you scroll sideways.

### 1.13.0 pass

Batch: notes that share a name and repeated tags (#173), field totals (#174). Steps run on 2026-12-26 on the code of `main` at 16a4446:

- [x] Automated: build, lint (no warnings) and 4,746 tests pass. The large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes after a fix to the test itself.
  - It first failed twice at the 50 ms limit for parsing a line, on a different line each time, while other programs were keeping the computer busy. The first of those lines takes 0.004 ms on average and 3 ms at worst on its own. The test now times a slow line again and fails only if it is slow every time; a line made to take 60 ms every time still fails.
- [x] Desktop (macOS, Obsidian 1.15.1, a separate copy of `test-vault/`): every view in `Project tasks.base` (14 rows, "14 open · 9 overdue"), `Task board.base` (14 cards), `Task calendar.base`, `Task timeline.base` and `Field columns.base` renders, with no console errors. Ticking Write announcement wrote `[x]` and `✅ 2026-12-26`, and Undo put the line back.
  - **Totals:** they follow the status filter and search. Turning one on by clicking through the config menu showed it at once, saved it in the base, and it was there on reopening.
  - **Select mode:** selecting one of two notes with the same name selected only its own 2 tasks.
  - **Turned off and on:** with Tasklines off, `Project tasks.base` and the base in `Manual tests/Other languages.md` showed "Unknown view type: tasklines". Turning it on redrew both (14 and 7 rows) without reopening.
  - **Arabic and Chinese:** the Totals view in each. In Arabic it mirrors, with "$1,340.50" and "370h 15m" reading in order; in Chinese the totals are translated. The write-back steps in `Other languages.md` weren't run: the batch doesn't touch dates, write-back or the Tasks plugin.
  - Not run: dragging a card, and **New task** (added on Android below).
- [x] Android emulator (Medium Phone, API 37, 411 px wide), with real taps: the section above; ticking Write announcement (Undo through its command); the board (14 cards); **New task**, saved with Enter, added `- [ ] Android check`. The notes were pulled back and diffed (only that line, and `Project tasks.base` in Obsidian's own layout), then put back. Not run: editing a date or text in a cell, which the batch doesn't touch.
- [x] iPhone, through iPhone Mirroring: the section above. The total turned on there was saved in the base.
- [x] Windows: not needed (no change to how files are read or written, line endings or paths).
- [x] Release notes: `docs/release-notes-1.13.0.md`, to paste into the GitHub release.

## Property totals

Checked on 2026-12-28 in Obsidian 1.15.1 (macOS) over the DevTools protocol, in a separate profile on a copy of `test-vault/`.

- [x] **Totals match hand counts:** `Property totals.base` → **Watch log**: runtime 145 above the table, 95 for Night Trains (2 × 47.5), 50 for Tide Pools (5 × 10), and none for No runtime. Searching "Ep. 1" gives 57.5; Status Done gives 77.5.
- [x] **Config menu:** **Property totals** lists runtime, length, extras, doubled and span, and leaves out rating and file details. Turning span on by clicking showed it at once and saved it in the base.
- [x] **Kinds of value:** text durations (`10 min`, `1h`), a list (each item counts), a number formula, and a duration formula. The last first added up Obsidian's rounded text (90 minutes reads "2 hours"); it now uses the exact length.
- [x] **Field totals** in `Field columns.base` are unchanged.
- [x] **Awkward values:** negative durations (`due - today` on an overdue note) are taken off the total, tiny and huge numbers count, and `1/0`, formula errors, dates, links, true/false and text are never added. The first version dropped negative durations and numbers written like `1e-7`.
- [x] **Live edits:** changing runtime from 10 to 20 in the note gave 195, removing it 95, and putting it back 145.
- [x] **Chinese and Arabic:** the total and the menu group are translated in Chinese; the total shows in right-to-left layout.
- [x] **Speed:** 3,000 notes with 6,000 tasks and two totals: correct sums, first draw 225 ms. Finding the properties to list in the menu took 20 to 60 ms.
- [x] **Android emulator** (Medium Phone, 411 px wide), with real taps: the same totals. Turning span on under **Property totals** showed 12h at once and saved it in the base. The vault opens from a cold start with this build.
- [x] **iPhone,** through iPhone Mirroring: the same totals. Turning length on showed 2h 50m at once and saved it in the base. With two totals on, a group heading runs off the right edge until you scroll sideways, as field totals do.

### 1.14.0 pass

Batch: property totals (#179). Steps run on 2026-12-28 on the code of `main` at dc38463:

- [x] Automated: build, lint (no warnings) and 4,753 tests pass. The large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.15.1, a separate copy of `test-vault/`): all 22 views of the 9 bases render, with no console errors. Ticking Write announcement wrote `[x]` and `✅ 2026-12-28`, and Undo put the note back exactly.
  - **Property totals with other features:** right in two-level groups, grouped by a property, by status and by tag (a task under two tags counts in both headings, once above the table), ungrouped, in select mode, with long tasks wrapped, and with the toolbar hidden.
  - **Turned off and on:** with Tasklines off, `Project tasks.base` and the base in `Manual tests/Other languages.md` showed "Unknown view type: tasklines". Turning it on redrew both (14 and 7 rows) without reopening.
  - Not run: dragging a card, and the write-back steps in `Other languages.md`. The batch doesn't touch dates, write-back or the Tasks plugin.
- [x] Android emulator (Medium Phone, API 37), with real taps: the section above; the board (14 cards); ticking Write announcement (Undo through its command); **New task**, saved with Enter, added `- [ ] Android check`. The notes were pulled back and compared (only that line), then put back. Not run: editing a date or text in a cell, which the batch doesn't touch.
- [x] iPhone, through iPhone Mirroring: the section above.
- [x] Windows: not needed (no change to how files are read or written, line endings or paths).
- [x] Release notes: `docs/release-notes-1.14.0.md`, to paste into the GitHub release.

### 1.15.0 pass

Batch: **Show all tasks on each day** in the calendar (#182) and collapsible groups in the list (#183). Steps run on 2026-12-31 on the code of `main` at feed729:

- [x] Automated: build, lint (no warnings) and 4,792 tests pass. The large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.16.2, a separate profile on a copy of `test-vault/`): all 22 views of the bases render, with no console errors. Ticking Write announcement wrote `[x]` and `✅ 2026-12-31`.
  - **Calendar with the option on:** dragging the last of six tasks on a day to another day wrote the new date. **Undo** in the notice and the **Undo last change** command both work after a drag.
  - **Collapsed groups with property totals:** the totals in the headings and above the table stay the same.
  - **Base embedded in a note, toolbar hidden:** collapsing a group is saved in the note's `base` block, and is still collapsed after reopening the note.
  - **Turned off and on:** with Tasklines off, `Project tasks.base` and the base in `Manual tests/Other languages.md` showed "Unknown view type: tasklines". Turning it on redrew both (13 and 7 rows) without reopening, and kept the collapsed group.
  - Not run: **New task** (run on Android), and a screen reader.
- [x] Obsidian in Arabic (right-to-left), with the Tasks plugin on: ticking, unticking, a recurring task, a due date edited in its cell, a card dragged on the board and undone, and a calendar drag all wrote dates in Western digits. The arrows of collapsed groups point left. In Chinese, the new option and the arrow's label are translated.
- [x] Android emulator (Medium Phone, API 37), with real taps: collapsing one group and all groups, still collapsed after reopening; ticking Write announcement; the board (14 cards); a task's text; a due date (its cell opened by tap, the date set by script); **New task**, saved with Enter, added `- [ ] Android check`. Undo, through its command, put the edits back. The notes were pulled back and compared (only the new task), then put back.
  - **Tablet size** (800 px wide): the calendar shows 7 tasks on a day with the option on, and three and **+4 more** with it off. Collapsing all groups works. The option is hidden at phone size.
- [x] iPhone, through iPhone Mirroring: collapsing one group and all groups, still collapsed after opening another base and coming back; expanding all. The calendar's agenda draws as before.
- [x] Windows: not needed (no change to how files are read or written, line endings or paths).
- [x] Release notes: `docs/release-notes-1.15.0.md`, to paste into the GitHub release.

### 1.16.0 pass

Batch: red overdue dates, the shorter stats line, contrast and pinned weekday names (#185), wrapping by default on phones (#186), the folding toolbar (#187) and the iOS scrolling fix (#188). Steps run on 2027-01-01 on the code of `main` at bb3eb03:

- [x] Automated: build, lint (no warnings) and 4,809 tests pass. The large fuzz run (`FUZZ_CASES=200000 FUZZ_SEED=7`) passes.
- [x] Desktop (macOS, Obsidian 1.16.2, a separate profile on a copy of `test-vault/`), with real clicks and keys: all 22 views of the bases render, with no errors in the console.
  - **Editing:** ticking, a due date, a priority and a bulk **Complete** each changed one line, and **Undo last change** put back the ones it was tried on (not the priority). **New task** added one line.
  - **Drags** on the board and the calendar wrote one line each, and were undone.
  - **Folding:** works in the list, board, agenda and timeline, is saved and survives reopening. A search stays on while folded and is counted on the button. Enter works it from the keyboard, and Tab goes on into the toolbar.
  - **Wrapping:** 600 tasks, one in three long: no gaps or overlaps, the last task is reachable, and 60 steps up into rows not drawn yet didn't jump.
  - **Turned off and on:** `Project tasks.base` and the base in `Manual tests/Other languages.md` redrew (14 and 7 rows) without reopening.
  - **Accessibility tree:** the fold button reads "Filter, sort, group (2)", expanded or collapsed; an overdue cell reads "Edit Due: 2026-11-18 (overdue)".
- [x] Obsidian in Arabic (right-to-left), with the Tasks plugin on: ticking, a recurring task, a due date, a board drag and a calendar drag all wrote dates in Western digits. The folded arrow points left.
- [x] Android emulator (Medium Phone, API 37), with real taps: the toolbar starts folded and opens and folds without saving anything; long tasks wrap; ticking and a due date from Android's picker, both undone; the board (14 cards), calendar and timeline draw; **New task** added `- [ ] Android check`. The notes were pulled back and compared (only the new task), then put back.
  - **Tablet size** (800 px wide): the toolbar starts folded, opens and folds, and nothing overflows. Its buttons are 23 px tall.
- [x] iPhone, through iPhone Mirroring: the toolbar opens and folds, long tasks wrap, ticking wrote one line, and the board and calendar draw. Finger flings: see "Wrap long tasks".
- [x] **Found and fixed: in-progress tasks looked done on iPhone.** Their checkbox showed a full tick in the list and on the board, since the first version. Tasklines set the box both `checked` and `indeterminate`; Safari's `:checked` matches that, Chromium's doesn't (checked in the iOS 27.2 simulator and a desktop browser). Now it is only `indeterminate`. Rerun with the fix:
  - Build, lint and 4,811 tests pass (two new, for the list and the calendar).
  - Desktop: the box is the same, pixel for pixel, in the list, board and agenda. Ticking it wrote `[x]` and the completion date in each, and undo put `[/]` back.
  - Android emulator: the box is empty in all three, and ticking and undo work by tap.
  - iPhone: the box is empty in the list and on the board. Not looked at in the calendar, which uses the same code, and not ticked there.
- [x] Windows: not needed (no change to how files are read or written, line endings or paths).
- [x] Release notes: `docs/release-notes-1.16.0.md`.
- Not run: a real tablet, and listening with a screen reader.

## Show all tasks on each day (calendar)

Checked on 2026-12-31 in Obsidian 1.16.2 (macOS) over the DevTools protocol, in a separate profile on a copy of `test-vault/` with an extra note: 5 tasks on one day, 250 on another and 6 in the next month.

- [x] **Off (the default):** three tasks and **+N more**, as before.
- [x] **On:** every task in the day's cell, in the next month too. The 250-task day shows 100, then **Show 100 more** and **Show 50 more**; that redraw took 28 ms.
- [x] **Config menu:** turning it off and on by clicking changed the month at once. It is saved in the base and was still on after reopening. It is hidden for the agenda layout and on phones.
- [x] **Keyboard focus:** after the last **Show more**, focus goes to the first task it added, in select mode too. It used to be lost, in the agenda and **No date** as well.
- [x] **Phone layout** (emulated on desktop): the month keeps its dots, with the option on.
- Not run here: a tablet, and dragging a task with the option on. Both were checked in the 1.15.0 pass (the tablet emulated).

## Collapsible groups (list)

Checked on 2026-12-31 in Obsidian 1.16.2 (macOS) over the DevTools protocol, in a separate profile on a copy of `test-vault/` with 261 extra tasks.

- [x] **One group:** clicking a heading hides its tasks; its counts and the line above the table stay the same. Keyboard focus stays on the heading.
- [x] **All groups:** the arrow beside **Task** collapses all, then expands all, and keeps focus. From far down the list, the table goes back to the top. It isn't there when nothing is grouped.
- [x] **Saved in the base:** still collapsed after reopening, with the one group opened after collapsing all still open. Obsidian writes the file about 2 seconds after the click. Expanding everything removes the setting.
- [x] **Two levels:** a subgroup collapses on its own, and a collapsed group hides its subgroup headings.
- [x] **Select mode:** a Shift-click range skipped a collapsed group; its checkbox and **Select all** included its tasks.
- [x] **Search:** a match in a collapsed group shows as that heading with its count.
- [x] **Wrap long tasks:** no gaps or overlaps after collapsing and expanding.
- [x] **Right-to-left** (layout switched by script): arrows point left when collapsed.
- [x] **Phone layout** (emulated on desktop): headings are 40 px tap targets.
- Not run here: a phone and a base embedded in a note, both checked in the 1.15.0 pass. Not run at all: a screen reader.

## Folding the toolbar on desktop

Checked on 2027-01-01 in Obsidian 1.16.2 (macOS) over the DevTools protocol, in a separate profile on a copy of `test-vault/`, default theme. `tests/toolbar.test.ts` covers the button, its count, focus and what stays in reach.

- [x] **Starts open,** as before, with an arrow at its start. Folding a 633 px wide list took the toolbar from 176 px to one row of 18 px: the button with its count, **New task** and **Select**. Focus stays on the button.
- [x] **Saved per view** as `toolbarFolded: true`: still folded after reopening, a second pane on the same view follows, and other views keep their own. Unfolding removes the setting.
- [x] **Board, calendar and timeline** fold too, and so does a base embedded in a note, which saves it in the note's `base` block.
- [x] **Filter by field** sits beside the search box; filters in use get their own row below.
- [x] **Contrast** of the button's accent text: 6.66 light (3.94 before), 6.49 dark.
- [x] **Right-to-left** (layout switched by script): the folded arrow points left.
- [x] **Phone mode** (emulated on desktop): starts folded, its button and header row as before, and folding saves nothing.
- In a pane about 300 px wide the open toolbar's arrow takes a line of its own (22 px).
- Not run: a real phone or tablet, and a screen reader.

## Themes for the style changes and the folding toolbar

Checked on 2027-01-01 in Obsidian 1.16.2 (macOS) over the DevTools protocol, in a separate profile on a copy of `test-vault/`: the default theme, Minimal 9.1.4, AnuPpuccin 1.7.0, Things 2.2.6 and Blue Topaz 2026120101.0.2, each light and dark. Measured, and the four community themes also looked at.

- [x] **Toolbar:** open and folded, nothing overflows or is cut off, and the arrow stays inside its button, on desktop and in a tablet-sized window with mobile emulation.
- [x] **Calendar:** the weekday names stay pinned, on a solid background.
- [x] **Wrapped rows** (390 px wide, phone emulation): a long task shows all its text, with no gaps or overlaps.
- [x] **Found and fixed:**
  - AnuPpuccin dark puts dark text on a pale accent, so darkening the accent left **New task**, active chips, the today badge and the timeline's zoom button at 2.3:1. The accent is now mixed with the opposite of the text's colour: 5.4. Themes with white text are unchanged. The lowest of all ten is 4.8.
  - Overdue dates in Minimal dark were 3.75:1 on tinted rows. With more of the text colour in the mix, the lowest of all ten is 4.65.
  - The fold button's text and arrow: 5.3 or more, from 3.4 and 2.6 at worst, except in AnuPpuccin light.
- **Left as it is:** the fold button in AnuPpuccin light is 3.8:1. The theme's own text colour reaches only 5.2 on its buttons, so passing would mean dropping the accent colour.
