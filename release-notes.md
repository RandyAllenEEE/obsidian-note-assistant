# Release notes

## 2.2.0

### 笔记助手

- 中文界面下，设置侧栏、已安装插件列表和插件说明跟随 Obsidian 语言。插件加载前仍可能显示英文名 Note Assistant。
- 新增整节升级和降级命令，同时调整子标题。支持多选区、光标跟随和一次撤销。原有插入标题命令支持多光标，每段只转换首行。
- 修复子列表退格误改标签、首行标题判断和从代码块内部开始选择时的误判。改进大纲重命名、链接更新和阅读位置记录。
- 升级只需替换三个插件文件，保留现有设置和阅读记录。最低版本仍为 Obsidian 1.13.4。参阅[中文使用说明](https://github.com/RandyAllenEEE/obsidian-note-assistant/blob/2.2.0/README_zh-CN.md)。

### Note Assistant

- Show the localized name and description in Chinese settings after the plugin loads. Other languages retain the English name.
- Promote or demote whole sections, edit several selections in one undo step and keep cursors with their text. Smart insert changes only the first line of each selection.
- Protect list tags, code blocks, equations and generated contents. Improve heading links, outline edits and reading position recovery.
- Keep existing settings and reading history. Requires Obsidian 1.13.4 or later.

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
