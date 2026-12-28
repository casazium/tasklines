### New

**Property totals.** The list can now add up a note property, as it already does fields on the task line. For example, with a note per show, a task per episode and a `runtime` property, you get the minutes for each show and for the whole list. Totals are off until you turn them on: in the view's config menu, open **Property totals** and pick the properties.

- **What's counted:** the note's value counts once for every task shown, so five episodes of a show whose `runtime` is 10 come to 50. That suits a value that applies to each task, not one for the whole note, such as a project's budget.
- **What you can add up:** note properties and formulas that hold numbers, money or durations. Each item of a list is added, and negative durations are taken off.
- **Mixed values:** as with field totals, durations are never added to numbers, or one currency to another. The line above the table says how many values weren't added.

Tested on macOS, Android and iPhone. Details are in [VERIFY.md](https://github.com/casazium/tasklines/blob/1.14.0/VERIFY.md#1140-pass).
