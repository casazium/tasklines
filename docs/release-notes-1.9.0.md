### New

**Hide tags in task text.** A new option in the config menu of every view (the list, the board, the calendar and the timeline). Turn it on and each task shows just its words, without its `#tags`: handy with the **Tags** column on, so the tags sit in their own column and a filtered list (say, groceries) shows only the items.

- Tags at the start or end of a task are hidden: `#work Call Sam #urgent` shows as "Call Sam".
- A tag in the middle keeps its word without the `#`, so the sentence still reads: `Plan #home trip` shows as "Plan home trip".
- Searching and sorting by text go by the words you see. A search for a tag, like `#shop`, still finds its tasks.
- Only the view changes. Your notes keep their tags, the tooltip shows the full line, and **Edit text…** edits it as written.

The board, calendar and timeline have no Tags column, so there the hidden tags aren't shown at all. Thanks to noellecdv0 for the idea.

Tested on macOS and Android. Details are in [VERIFY.md](https://github.com/casazium/tasklines/blob/1.9.0/VERIFY.md#190-pass).
