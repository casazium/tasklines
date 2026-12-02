# Task timeline: design spike

A read-only Gantt-style view, built as a spike on `spike/timeline` (2026-12-01). The finished Task timeline, with date changes by dragging, shipped in 1.7.0; this note is kept as the design record. This note records what was built, what an independent review found, and what is still open, so the real feature can start from evidence instead of guesses.

## Why

One user (jeanys, in [discussion #61](https://github.com/casazium/tasklines/discussions/61)) asked for Gantt charts; their answers to how they'd use one are still pending. A timeline fits Tasklines without new task syntax: tasks already carry start (`🛫` / `[start::]`), scheduled (`⏳`), due (`📅`), done (`✅`) and cancelled (`❌`) dates, and the Tasks plugin's `🆔` / `⛔` dependencies.

## What the spike does

- A fourth view, **Task timeline**, beside the table, board and calendar. It uses the table's filters, sorting and two-level grouping, so groups become swimlanes.
- **Zoom:** days, weeks or months. The view option sets the starting zoom, and the buttons change it for the session, without rewriting the `.base` file. There is a **Today** button and a today line.
- **Rows:** each has the task text (which opens the note), ✎ and F2 for Edit text, and a bar or diamond. Rows are limited to 500, with a note saying how many are hidden.
- **Writes:** the view itself changes nothing. Edit text and New task write as they do in the other views, and there is no select mode.

Code: rules in `src/timeline.ts` (pure, `tests/timeline.test.ts`), rendering in `src/timeline-view.ts`, registration in `src/bases-adapter.ts`, sample tasks in `test-vault/Timeline samples/` viewed through `test-vault/Task timeline.base`.

### Bar rules (`barFor`)

| Task has | Shown as |
| --- | --- |
| start (or, failing that, scheduled) and due | a bar between them |
| only one of start, scheduled, due | a diamond on that day |
| done / cancelled, with a ✅ / ❌ date | ends on that date (a cancelled task on ❌, a done task on ✅), faded |
| start after its end | a diamond on the end date, outlined as a problem, never "fixed" |
| a date that isn't a real day (`2026-11-31`) | that date is ignored and the task is outlined; with nothing left, a "No dates" row |
| no usable date | a "No dates" row, counted in the note |

### Range (`timelineRange`)

- **What sets it:** open tasks and today, plus three days on each side. Finished tasks don't stretch it, because a vault holds years of them; with no open task, the finished ones set it.
- **When it's too long:** it's cut to 3 years. The window holds today and starts at most about nine months before it, so the coming weeks are always visible.
- **What's outside:** a task outside the window shows "← date" or "→ date" next to its name.

## How it was checked

- **Unit:** 23 timeline tests, including:
  - a property test over 5,000 random tasks: bars are well-formed and come from the task's own dates;
  - one over 3,000 random task sets: open tasks within 30 days of today are always drawn.

  The full suite is 3,182 tests.
- **Desktop Obsidian:** every rule in the sample note was checked, by the labels screen readers get and by screenshots. At tablet width, Obsidian's mobile emulation was used.
- **Independent review:** a separate agent was given the code and AGENTS.md, not my conclusions. Its findings and their status are below.

## Review findings

| # | Finding | Status |
| --- | --- | --- |
| 1 | One old date (often a years-old ✅) pushed all upcoming work off the chart. The spike's own test asserted it. | **Fixed:** finished tasks don't stretch the range, and a cut window keeps at most ~9 months of the past. There is a regression test for the exact case, plus the property test. |
| 2 | A "read-only" view still offered Select, so bulk changes reached rows that weren't drawn. | **Fixed:** no Select on the timeline. The comments now say exactly what writes: Edit text and New task, as elsewhere. |
| 3 | "N without dates not shown", but those tasks were shown. | **Fixed:** the note now reads "N without dates". |
| 4 | Rows past the 500 limit vanished without the note when the limit fell on a group boundary. | **Fixed:** a pure `limitRows`, with tests for the review's cases. Group counts read "N of M". |
| 5 | Every redraw reset the vertical scroll and dropped keyboard focus. | **Fixed:** both scroll positions and focus are kept, as the calendar does. Checked by editing the note and clicking a zoom button. |
| 6 | The saved scroll position was keyed on the range start, and a timing race could open at the far left. | **Fixed:** keyed on the zoom; the scroll to today happens in the same draw. |
| 7 | Right-to-left mixed physical and logical positions. | **Fixed:** positions are logical (CSS variables with `inset-inline-start`), so in Arabic or Hebrew the names sit on the right and time runs leftward. Scrolling handles right-to-left's negative positions, and the off-chart arrows point the way time runs. Checked in Obsidian in Arabic. |
| 8 | The first axis label overlapped the next. | **Fixed:** a cramped leading label is dropped, and the first month label always gives the year. |
| 9 | Finished tasks crowd the chart. | **Fixed:** they no longer stretch the range, and the toolbar's existing completed filter ("All completed", "Completed in the last N days") hides them, as in every view. No new option is needed. |
| 10 | Bars aren't focusable: no tooltip on touch or keyboard, and no keyboard panning. | **Fixed without adding tab stops:** a detail line, announced to screen readers, shows a bar's dates when it is tapped or clicked or when its task gets focus. Focusing a task scrolls its bar into view (keyboard panning). The scroll area is focusable for arrow-key scrolling. |
| 11 | The Color option barely shows on solid bars. | **Fixed:** a tinted bar takes the tone as its colour (for example red when colouring by due date). |
| 12 | Plain DOM rows (500 at most), and 30,000 px at day zoom for a cut range. | **Fixed for the spike:** 200 rows at a time with **Show more**, like the calendar, which then moves focus to the first new task. One today line instead of one per row. A virtual list remains a design choice for the real feature. |
| 13 | English month names. | **Fixed:** `Intl`, in Obsidian's language, with a test. |
| 14 | Small duplications, no stats line. | **Fixed:** it uses `daysBetween` and `weekday`, and has an empty state and a summary line (open, overdue, done, cancelled, filtered out; each task counted once). |
| 15 | Zoom clicks rewrote the `.base` file (the spike's sample base had picked one up). | **Fixed:** zoom is kept in memory, and the stray line was removed from the sample base. |
| 16 | Rule quirks: a cancelled task ended on its ✅; milestone wording. | **Fixed:** "starts", "scheduled", "done", "cancelled", and "started" once a start has passed. An open task with only a past start is deliberately not "late", because only a due date can be missed; a test pins this down. |
| 17 | `addDays` in local time misbehaves in `Pacific/Apia` 2011. | **Fixed:** `addDays` now works in UTC (shared by every view) and keeps years 0–99 as written. `tests/dates.test.ts` runs the date helpers in child processes under six time zones, including Samoa, and fails against the old code. |

The review also confirmed what is sound:
- the split between pure rules and rendering;
- placement and date checks (with 20,000 random ranges);
- leap years and month ends;
- that every AGENTS.md rule is kept.

## Second round (fixing the open findings)

- **Unit:** 25 timeline tests and 4 date tests. `timeline.ts` is at 100% of lines; the full suite is 3,188 tests.
- **Desktop Obsidian:**
  - the summary line;
  - 200 rows, then "Show 73 more", with focus moving to the first new task;
  - the detail line when a bar is clicked;
  - keyboard panning when a far task is focused;
  - tinted bars with Color by due date (overdue in the theme's red).
- **Arabic:**
  - names on the right, earlier dates further right;
  - today visible on opening, and the Today button working after scrolling away;
  - panning to a focused task;
  - Arabic month labels, and arrows pointing the way time runs.
- **Not covered:** the drawing code (`timeline-view.ts`) has no automated tests, like every view in this repository. It needs Obsidian's DOM helpers. A DOM test setup would be new infrastructure, a separate decision.

## Open design questions

1. **Read-only, or drag to reschedule?** Dragging a bar's end reuses the calendar's date moves and Undo. Moving a whole bar changes two dates on one line, which is the only new write.
2. **Finished tasks:** shown faded (the spike's choice), or hidden by default with a toggle?
3. **Dependencies:** draw arrows from `🆔` / `⛔`? They are already parsed, and no new syntax is needed.
4. **Subtasks:** indent rows as a tree, using the existing `depth` and `parentLine`?
5. **Many tasks:** reuse the table's virtual list, or add "Show more" like the calendar?
6. **Phones:** scroll sideways with a narrower zoom (the spike's choice), or fall back to a list by date like the calendar's agenda?
7. **Project bars:** should a note's properties (a project's start and end) draw a bar for the note?

## Decisions (2026-12-01)

Agreed with the maintainer after the spike.

1. **Read-only first.** Then dragging a bar's ends, which reuses the calendar's single-date edits and Undo. Last, dragging a whole bar, the only new kind of write (two dates on one line), with its own fuzz coverage. On phones, dragging becomes a ⋯ menu, as in the calendar.
2. **Phones keep the chart** (not a second agenda), with a narrower name column. Tapping a row's track shows the full text and dates in the detail line. It gets a proper device pass.
3. **Many tasks:** measure at 1,000, 5,000 and 10,000 tasks. Keep Show more if 5,000 stays responsive; otherwise reuse the table's virtual list.
4. **Dependencies:** "blocked" markers from `🆔` / `⛔` first, useful in every view and readable by screen readers. Arrows only if people ask.
5. **Project bars:** a summary bar on each note's group heading (earliest to latest date of its tasks), computed with no settings. Bars from note properties only on request.
6. **Subtasks:** indented under their parent, each right after its parent, as the table shows nesting. No collapsible tree.

**Order of work:**
1. The read-only timeline (performance, phones, subtasks, summary bars), with a full device pass, then release.
2. Blocked markers.
3. Dragging a bar's ends.
4. Dragging a whole bar.
5. Arrows and property bars, only on request.

## Step 1 built: the read-only timeline (2026-12-01)

What the decisions above added to the spike:
- **Subtasks:** shown in outline order under their parent and indented (`treeOrder`). The order is applied per group before paging, so a page never separates a subtask from its parent. A subtask whose parent is filtered out moves to the top level.
- **Summary bars:** each group heading has a faint bar from its tasks' earliest to latest date (`groupSpan`). Like the range, it counts open work, or the history when nothing is open, and has localized words for screen readers (`spanLabel`).
- **Phones:** a 120 px name column. Tapping anywhere on a row's track shows its full text and dates in the detail line. Off-chart markers sit in the track with the full date ("→ 1 Jun 2031") rather than squeezed beside the name.

### Performance (desktop, the decision for a virtual list)

| Tasks in base | First draw (incl. indexing) | Redraw, 200 rows | After 3× Show more (800 rows) | Scroll layout |
| --- | --- | --- | --- | --- |
| 1,000 | 107 ms | 26 ms | 81 ms | 4 ms |
| 5,000 | 102 ms | 31 ms | 87 ms | 4 ms |
| 10,000 | 121 ms | 37 ms | 98 ms | 4 ms |

The cost follows rows drawn, not tasks in the base. Everything stays under about 100 ms, so we keep **Show more**; the virtual list waits until someone needs it. The notes were generated with subtasks, undated and finished tasks mixed in, then deleted.

### Tests

- **New test files:**
  - `tests/timeline-tree.test.ts` (outline order and summary bars, with property tests over 2,000 random task trees);
  - `tests/timeline-pipeline.test.ts` (the view's whole chain over 400 random vaults, axis ticks in 9 languages and 3 zooms, empty and broken inputs, all-finished and all-future vaults, and a 10,000-task timing budget).
- **Totals:** 3,210 tests pass. `timeline.ts` is at 100% of lines.
- **Planted bugs:** ten were planted in `timeline.ts`, and every one failed at least one test:
  - un-indented subtasks;
  - subtasks not placed under their parent;
  - duplicate rows;
  - dropped rows;
  - wrong group spans;
  - finished tasks stretching the range;
  - cramped leading labels;
  - the first month without its year;
  - no "started" wording;
  - unreal due dates counted as overdue.

### Checked in Obsidian

- **Desktop, English and Arabic:**
  - subtasks indent inward in both directions;
  - summary bars start exactly at their group's earliest open task, with localized words;
  - tapping a row's track shows the details, including for undated and off-chart tasks.
- **Android emulator,** with real taps and swipes:
  - the chart renders at Weeks with today in view, with indented subtasks and all the bar kinds;
  - swiping scrolls the chart both ways without opening Obsidian's sidebars;
  - tapping rows shows their details;
  - Days, Today and ✎ (which opens Edit text) work;
  - no console errors.
- **Not yet:** iPhone and Windows. That's part of the full device pass before release.

## Step 2 built: blocked markers (2026-12-01)

A **Waiting** marker in every view, with hatched bars on the timeline, for tasks whose `⛔` / `dependsOn` names an open task. The rules (pure, following the Tasks plugin) are in `src/blocked.ts`, and the checks are in VERIFY.md under "Waiting markers". Next: dragging a bar's ends.

## Step 3 built: dragging a bar's ends (2026-12-01)

On desktop, a bar's ends drag (a diamond drags whole). On phones and keyboards the same changes are in a ⋯ menu. Every change is one ordinary single-date edit with Undo, so there is no new kind of write. A start and due on the same day drag like a one-day bar; a planted bug found that case. Details are in VERIFY.md. Next, step 4: dragging a whole bar, which moves two dates on one line, the only new kind of write, so it needs its own edit and fuzz coverage.

## Step 4 built: dragging a whole bar (2026-12-01)

Dragging the middle of a bar moves both its dates by the same number of days; the ⋯ menu has Move one day earlier, one day later and one week later. This is the one new kind of write: a `dates` edit in `src/edit.ts` sets several dates on one line in one write, each in the line's own format, and refuses unless every date reads back as set and no other date changes. It has its own tests (`tests/edit-dates.test.ts`), runs over every fixture, and has a fuzz branch (clean on 200,000 lines for three seeds). Details are in VERIFY.md. All four steps of the plan are now built.
