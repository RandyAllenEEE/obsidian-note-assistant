# Release notes

## 2.1.3

- Enable the sidebar outline and inline tables of contents independently. If you had disabled the old table of contents switch, both stay off after upgrading.
- Search the outline, locate the current heading, and navigate with the keyboard. You can also rename headings, adjust levels and move sections in Markdown notes.
- Turn on **Remember reading position** to restore the cursor, selection, scroll position and expanded headings. Opening a specific heading or search result takes priority.
- Keep the viewport in place when numbering or generated tables of contents change above it.
- The sidebar outline and reading memory are off by default. Obsidian 1.13.4 or later is still required.

## 2.1.2

- Export a saved Markdown note on desktop using 17 built-in presets or a trusted custom command. Quick export recalls the last successful preset, folder and layout on each platform.
- Manage presets and environment variables in native lists. Confirm before deleting an entry, resetting settings or overwriting files.
- Lock the export form while a job runs and focus the custom template path when it needs correction.
- Keep existing mobile features and the minimum Obsidian version of 1.13.4.

## 2.1.1

- Edit H1 through H6 in a native list. Changes stay in the dialog until you save.
- Use native controls for per-note numbering and table of contents folding.
- Check that the refresh interval is a whole number from 100 to 60,000 milliseconds before saving.
- Requires Obsidian 1.13.4 or later.

## 2.1.0

- Integrate Inline TOC 0.2.0 with all seven commands, live and Markdown lists, section outlines, folding and current-section highlighting.
- Reuse existing heading numbers by default, render inline math in live outlines and update eligible Markdown links when headings are renumbered.
- Protect generated tables of contents from heading and formula numbering. Skip unsafe automatic refreshes during undo, redo or editing inside a list.
- Add English and Chinese TOC settings. Disable the standalone Inline TOC plugin and reload Obsidian before using the integrated commands.

## 2.0.0

- Search heading, formula and refresh settings by localized name or English keyword.
- Keep numbering options and ownership records in the same write queue.
- Prevent delayed settings callbacks from restarting numbering after unload.
- Keep existing settings and minimum Obsidian version (1.4.4). Pending edits are flushed on close. Failed writes show a notice and can be retried without discarding changes in memory.

## 1.0.1

- Place the numbering refresh interval directly above the Headings and Formulas sections.
- Use consistent disclosure controls and independent module switches.
