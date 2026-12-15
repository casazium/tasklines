### New

**Field columns.** Any Dataview inline field on your tasks, such as `[estimate:: 2]`, `[cost:: $120]`, `(context:: 💻)` or `[link:: [[Plan]]]`, can now be a column in the list view. Turn fields on under **Field columns** in the view's config menu; it lists the fields found on that view's tasks.

- **Sort** by a field. Numbers sort as numbers, money included (`$35.50` before `$1,200`), and come before text. Tasks without the field go last.
- **Group** by a field, at either level. A field holding several links puts the task under each link, the way tags do.
- **Filter by field** in the toolbar: **is any of** (pick from the values on your tasks), **has a value**, **has no value**, **contains**, or **is between** for numbers.
- **Edit** a value in its cell. The field changes where it is, in the line's own style. Clearing a cell keeps an empty `[key:: ]`, as in a template, and a task without the field gets it added at the end. Undo works as for any other change.
- `id`, `dependsOn` and `blockedBy` can be columns too, whatever your ids look like.

Tasklines refuses rather than guesses. It won't add a field to a line with Tasks emoji (the field would hide the line's dates from Tasks), or change a field written twice, a value holding inline code, or anything that wouldn't read back exactly as typed. The notice says why, and the note is left as it was.

Tested on macOS, Android and iPhone. Details are in [VERIFY.md](https://github.com/casazium/tasklines/blob/1.10.0/VERIFY.md#1100-pass).
