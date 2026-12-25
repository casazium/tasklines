### New

**Hide tasks by tag.** In the Tags box, put `-` before a tag to hide its tasks: `-#template` hides tasks tagged `#template`, and nested tags such as `#template/evening`. Combine it with the tags you do want: `#work -#template` shows work tasks that aren't templates. It works in the list, board, calendar and timeline, and each view saves its own filter.

If a synced device still has Tasklines 1.11.0 or earlier, a view that uses `-#tag` can look empty there until you update.

### Improved

- **Converting Dataview queries:** `!contains(tags, "#template")` now becomes `-#template`. Before, you had to add it by hand.
- **On phones,** the number of filters on the "Filter, sort, group" button updates while you type.
- **The Tags box** no longer capitalizes or autocorrects what you type.

Tested on macOS, Android and iPhone. Details are in [VERIFY.md](https://github.com/casazium/tasklines/blob/1.12.0/VERIFY.md#1120-pass).
