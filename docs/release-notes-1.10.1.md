### New

**Durations sort by length.** A field holding a duration, such as `[estimate:: PT1H30M]` or `[duration:: 2h]`, now sorts by how long it is instead of alphabetically. Both the ISO style (`PT30M`, `P1DT6H`, `P2W`) and Dataview's style (`45m`, `1h 30m`, `2 days`) are read. Numbers come first, then durations, then other text. Groups by that field and the filter's list of values follow the same order.

### Fixed

- **Fields with a space before `::`.** On a line such as `- [ ] Pay rent [due :: 2026-12-20]`, changing the date added a second `[due:: …]` instead of changing the first, and priority and repeat edits were refused. They now change the field where it is, keeping its spacing.
- **Reopening a Dataview task with the Tasks plugin installed.** Unticking a task with `[completion:: …]` could leave its done date behind, so it still showed as done in the Done column and the calendar's Done mode. The date now goes, as with ✅.

Tested on macOS, Android and iPhone. Details are in [VERIFY.md](https://github.com/casazium/tasklines/blob/1.10.1/VERIFY.md#1101-pass).
