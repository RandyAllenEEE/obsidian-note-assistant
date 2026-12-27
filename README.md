# Note Assistant

Requires Obsidian 1.13.4 or later for native, searchable settings.

A comprehensive toolkit for structural document management in Obsidian, designed to automate headings, formulas, and outline organization.

On desktop, Note Assistant can also export the saved Markdown note through Pandoc or a trusted custom command. Mobile keeps the heading, formula and table of contents tools and preserves desktop export preferences.

## Sidebar outline and reading position

Open **Settings → Note Assistant → My Table of Contents** to see whether **Inline table of contents** and **Sidebar outline** are enabled. Each page has its own switch. If the former master switch was off, both features stay off after the update. Your other preferences are preserved.

Under **Sidebar outline**, turn on **Enable sidebar outline** to open it for the first time. Use **Open sidebar outline** to show it again. **Appearance** contains the typography, indent guides and heading colors. **Canvas** controls which nodes appear and how their titles are displayed. The sidebar uses the full heading hierarchy, even when inline blocks stop at H3. To set an individual note's initial expansion, add `qo-default-level: 2` in frontmatter. The supported range is 0–5.

Click a stop on the level slider or drag to preview the outline at each level. The leftmost stop shows top-level headings only. The rightmost stop expands through H5, revealing H6. Use **Collapse all** or **Expand all** beside the slider to toggle the whole outline, including deeper PDF bookmarks. Reset clears the search and restores the note's default level.

Search supports literal text and optional regular expressions. While searching, the slider and fold controls affect only the results. Clearing the search restores your previous folds and outline scroll position. Jumping to a result can expand its parent headings. Use Up and Down to choose a result and Enter to focus it in the outline. In the outline, arrow keys or H/J/K/L move between headings and expand or collapse branches. Space previews the destination. Enter jumps and returns focus to the note. Escape clears a search or leaves the outline. Use / to search, gg and Shift+G for the first and last rows, and zz to center the selection.

Click **Locate current heading** just to the left of the search box to reveal the heading at the center of the Markdown view or the current PDF bookmark. This clears the search and opens the heading and its parents. Other branches, the document position and the editor selection stay unchanged. The same action is available in the outline menu, a heading's context menu and the command palette.

Right-click to copy, rename, change heading levels or delete a section. Renaming updates matching links in other Markdown files separately. Undo in the current editor affects that note alone. Enable section dragging explicitly to move a section before, inside or after another section. Moves into a descendant, moves outside H1–H6 and moves that hide headings inside an unfinished code block are rejected.

The sidebar can also navigate PDF bookmarks, Canvas, Bases and Kanban. Canvas links display their URLs by default. Enabling title requests contacts the linked websites. Selecting a text or Markdown card shows the headings inside it. Optional Canvas keys include H/J/K/L for direction, I to edit, ZZ to zoom, ZA to fit and Escape to deselect.

**Remember reading position** is a global setting and starts off. Cursor and primary selection, fractional scroll position and expanded headings are stored independently in `markdown-states.json` next to `data.json`. Turning memory off retains the file. Opening a specific heading, block, search result or line takes priority over the saved location. Already open views are left alone when the plugin starts late. Disable other reading-position plugins before enabling this feature.

The outline uses Obsidian controls and a DOM tree. PDF, Canvas, Bases and Kanban adapters rely on host or third-party view internals. Markdown edits use CodeMirror's mapped scroll snapshot when available. See [Quiet Outline attribution](licenses/Quiet-Outline-MIT.txt).

## Export a note

1. Install Pandoc on the desktop computer. The bundled Markdown filters require Pandoc 3.1.7 or newer. In **Settings → Note Assistant → My Export**, leave the executable blank for automatic detection or select the full path. **Check version** runs only the version probe.
2. Open a Markdown note and run **Export note**, or right-click a Markdown file. Choose a preset, file name and existing output folder. Export reads the saved file from disk without saving edits or changing numbering.
3. Use **Quick export** to reuse the last successful preset, directory and layout on this operating system. The file name follows the current note. Additional arguments entered in the dialog last for one export. If a saved choice is unavailable the dialog explains what to correct.

The 17 presets cover Markdown, Hugo, HTML, TextBundle, Typst, PDF, Word, OpenOffice, RTF, EPUB, LaTeX, MediaWiki, reStructuredText, Textile, OPML, BibTeX and PowerPoint. Use the preset list to edit, rename or delete a preset, or create another from a built-in format or **Custom command**. Settings are independent of Enhancing Export.

PDF defaults to `pdflatex`. Install a suitable TeX distribution for LaTeX templates and the packages they reference. For Chinese text choose an engine and fonts that support the document, for example `--pdf-engine=xelatex` with `-V CJKmainfont="Noto Serif CJK SC"` when that font is installed. With no LaTeX layout selected, `--pdf-engine=typst` is another option if Typst is on PATH. Pandoc alone does not include those engines.

### Presets and output safety

Pandoc receives the input file as a separate argument. The preset, fixed additional arguments and temporary arguments are applied in order. Quote paths containing spaces. Use `-o "${outputPath}"` for the primary file. Managed output and extracted media must stay under the chosen directory. The final name can include a subdirectory. TextBundle writes `text.md` and `assets/` inside the bundle.

The plugin stages files, asks once about all existing targets and checks for changes before replacing anything. **Overwrite** can replace the source Markdown itself. **Cancel** leaves managed destinations unchanged. If a post-export command fails, the generated files remain available.

Only use trusted presets, filters and environment definitions. Template expressions can execute arbitrary JavaScript. Custom and post-export commands run in the system shell with the note directory as their working directory. Never interpolate untrusted note content directly into a shell command. External writes outside the staging directory cannot be checked or rolled back.

| Value | Meaning |
| --- | --- |
| `currentPath`, `currentDir`, `currentFileName`, `currentFileFullName` | Saved input path, directory, stem and full name |
| `outputPath`, `outputDir`, `outputFileName`, `outputFileFullName` | Target path, directory, stem and full name. Custom commands receive staging paths. Post-export commands receive the final paths. |
| `vaultDir`, `attachmentFolderPath`, `embedDirs`, `fromFormat` | Vault and attachment locations, embedded resource directories and source syntax |
| `pluginDir`, `luaDir`, `templateDir` | Plugin, bundled filters and bundled TeX resources |
| `metadata`, `env`, `options` | Saved frontmatter, effective environment and fields from the dialog |

Use expressions such as `${metadata.title ?? currentFileName}` and `${options.textemplate}`. Custom fields support text, checkbox, dropdown and file inputs. Platform-specific environment variables override common values. Treat settings as plain text, including on synced devices.

### Verification

Run `npm run check` for type checking, Vitest and the production build. Set `PANDOC_TEST` to the absolute executable path to include real conversions. Set `PDF_TEST_ENGINE` to an installed engine name to include PDF. The mobile test starts a bundled plugin with stubbed mobile APIs and checks that desktop dependencies are never requested. See the [desktop regression tests](tests/desktop/README.md) for isolated checks of navigation, editing, reading positions and settings.

## What's New in v2.1.3

Use the [sidebar outline](#sidebar-outline-and-reading-position) to find the current heading, search and rearrange sections. The sidebar and inline tables of contents have separate switches. To reopen notes where you left off, enable **Remember reading position** in the general settings. Both new features start off.

## What's New in v2.1.2

Export saved Markdown on desktop with Pandoc or a custom command. Manage presets and environment variables with the **+** and delete controls in **My Export**. The confirmation dialog lists all existing targets and focuses **Cancel** by default. If a custom template is missing, the export dialog focuses its path so you can correct it.

## What's New in v2.1.1

Edit each heading level in its own dialog. Save to apply the new numbering style or cancel to keep the original. You can also change numbering for a single note and fold an outline with native buttons.

## What's New in v2.1.0

Note Assistant now includes [Inline TOC](https://github.com/perezamadorluisenrique-gif/inline-toc/tree/0.2.0). Insert a live outline, generate Markdown for export or add a list of the subsections in one chapter. Existing heading and equation settings are preserved.

Open **Settings → Note Assistant → My Table of Contents → Inline table of contents**. The module works independently of both numbering switches. Disable the standalone Inline TOC plugin before reloading to avoid two plugins handling the same fences. If another renderer already owns a standard TOC fence, Note Assistant uses `na-toc` for new blocks when available and suspends automatic Markdown refresh.

## Per-note frontmatter

Numbering settings remain ordinary text properties so they render in Obsidian Properties. Existing compact values continue to work:

```yaml
---
number headings: auto, 1-6, 111111, ....., 111111
number formulas: auto, continuous
---
```

The first field controls per-note behavior:

- `auto` maintains numbering automatically.
- `none` removes numbering managed by the current configuration and keeps the note unnumbered.
- `off` leaves existing content unchanged.
- Omitting the state field keeps the compact configuration in manual mode.

For example, changing only the first field preserves the numbering pattern:

```yaml
number headings: none, 1-6, 111111, ....., 111111
number formulas: none, heading-based(4)
```

The global heading/formula module switches always take precedence. When a module is disabled, a note-level `auto` or `none` value cannot modify note content.

## 🌟 Features

### 🔢 MyHeadings - Intelligent Heading Numbering
Automatically number headings in your documents to maintain a clear structure.

- **6 Numbering Styles**
  - `1.1.1` (Arabic)
  - `A.A.A` (Uppercase)
  - `a.a.a` (Lowercase)
  - `I.II.III` (Roman numerals)
  - `一.一.一` (Chinese)
  - `①.①.①` (Circled)
- **Flexible Configuration**:
  - Custom start values and separators
  - Configurable level ranges (e.g., enable for H2-H4 only)
  - "Skip specific headings" via keyphrase
- **Auto-Numbering**: Automatically update numbers when headings change (optional).

### 📐 MyFormulas - Formula Numbering System
The first plugin to bring scientific paper-style formula numbering to Obsidian.

- **Automatic Tagging**: Appends `\tag{}` to math blocks automatically.
- **Two Numbering Modes**:
  - **Continuous**: `(1)`, `(2)`, `(3)`... across the entire document.
  - **Heading-Based**: `(2.1-1)`, `(2.1-2)`... resets per section.
- **Advanced Control**:
  - Adjustable depth for heading-based numbering (e.g., use H2 or H3 as prefix).
  - Smart detection to avoid numbering specific blocks.

### 🔄 Heading Shifter - Structural Editing
Rapidly reorganize your document structure with powerful hotkeys.

- **Apply Headings** sets a level on the selected lines. Bind your own shortcuts in Obsidian.
- **Shift Levels** adjusts existing headings across one or more selections.
- **Promote or demote a section** changes a heading and all its descendants in one undo step.
- **Smart Insert**:
  - **Insert Same Level**: Quickly add a sibling section.
  - **Insert Child**: Quickly add a sub-section.
  - **Insert Parent**: Quickly add a parent section.
- **Style Management**: Automatically remove list markers/bold/italics when converting to headings.

---

## 📦 Installation

### From Release
1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/RandyAllenEEE/obsidian-note-assistant/releases/latest).
2. Create a folder named `obsidian-note-assistant` in your vault's `.obsidian/plugins/` directory.
3. Place the files into this folder.
4. Restart Obsidian and enable Note Assistant.

For upgrades, replace only the three release files. Keep `data.json` and, if present, `markdown-states.json` to preserve your preferences and reading positions.

### Manual Build
```bash
git clone https://github.com/RandyAllenEEE/obsidian-note-assistant.git
cd obsidian-note-assistant
npm ci
npm run build
```

Build with Node.js 24. The installable files are in `build/`.

### Publishing

Run the checks in [the release workflow](.github/workflows/release.yml) and push the updated default branch. Once its checks pass, push only the `X.Y.Z` tag that matches `manifest.json`. The tag run rebuilds, packages, and verifies the attachments before publishing the GitHub Release.

For the first `1.0.0` release, use a fresh `--no-tags` clone of `master` and tag the commit that passed CI. The old upstream tag can remain in the development clone.

## 🚀 Usage

### Inline tables of contents

Run **Insert table of contents** from the command palette. Move the cursor outside the fence in Live Preview or switch to Reading view. Click a heading to jump to its line, even if another section has the same name. Use the arrows to fold a branch or the entire outline. Ctrl/Cmd-click or middle-click opens the heading in a new tab.

An empty `toc` or `table-of-contents` fence uses your settings. By default the list shows H1–H3 with the numbers already in the headings and renders inline math. A sole H1 at the very start of the outline is treated as the document title. To override these defaults in one block, use one option per line.

```toc
title: Contents
levels: 1-4
skipH1: no
style: list
exclude: /draft/i
```

- **Insert table of contents for this section** lists descendants of the current heading up to the next heading of the same or a higher level. The command extends the depth to H6 when the current depth limit would exclude every child. For a handwritten block, use `scope: section` and set `max` as needed.
- **Insert Markdown table of contents** writes an ordinary list of Markdown links. If the note already has a marked list, the command refreshes it. **Refresh Markdown tables of contents** updates all marked lists in the note on demand.
- **Switch table of contents between live and Markdown** converts the block under the cursor. **Adopt existing table of contents** turns a list of internal heading links or an `insta-toc` block into a managed Markdown list.
- **Copy table of contents as Markdown** copies the outline without editing the note.

Use `min` and `max` or `levels` to select headings. Choose `style: inline` for a single row of top-level links, or `style: numbered` for an independent sequence with `format: 1.2`, `1.2.` or `1.`. The numbered style can strip existing number prefixes from labels while preserving the original link targets. Other options include `include`, `exclude`, `links`, `collapsed` and `hideWhenEmpty`.

Keep personal text outside the generated region between `<!-- inline-toc ... -->` and `<!-- /inline-toc -->`. Both numbering engines skip this region and fenced code. With automatic refresh enabled, heading renumbering updates eligible lists in the same undo step. Other heading edits trigger a refresh after two seconds in the active editor. Automatic refresh skips undo, redo, text composition and selections inside a managed list. Use manual refresh if an update was skipped. Identical sibling headings cannot be distinguished by static links, so use a live block when precise navigation matters.

### Configuring Numbering
1. Go to **Settings > Note Assistant**.
2. Enable "My Headings" or "My Formulas".
3. Configure your preferred styles (e.g., `1.1` vs `1-1`).
4. Run the command **"Number Headings"** or **"Number Formulas"** to apply changes immediately.

### Using Heading Shifter

Enable **My Headings** and open the command palette in a Markdown editor. The sidebar can stay closed.

- Put the cursor on a heading and run **Demote section including subheadings**. An H2 and its H3 children become H3 and H4. The next H2 stays put. **Promote section including subheadings** moves the section up one level. A cursor in ordinary text alone selects no section.
- Select several headings to adjust them together. Each heading changes once, even when you select both parent and child. A selection ending at the start of the next line excludes that line. A section that would cross H1, H6 or the configured lower limit cancels the whole shift.
- The optional `Tab` and `Shift+Tab` shortcuts still shift just the selected headings. You can assign separate shortcuts for whole sections. **Apply Heading** sets a fixed level on every selected line. Level 0 clears heading markup.
- With **Insert Heading**, each cursor uses the preceding heading in the original note. Each selection contributes only its first line. Under H2 and H3, **Insert Heading at one level deeper** creates H3 and H4 respectively. A first heading starts at H1.

The edit keeps cursors with their text and skips front matter, fenced code, display math, comment blocks and managed tables of contents. Changing a Setext heading converts it to `#` notation. One undo reverses the structural change. Automatic numbering and table of contents refresh can run later and have their own undo history.

For notes imported from Number Headings, use `skip=^skipped` in the `number headings` property. Unrecognized options such as `skip ^skipped` pause heading and heading-based equation numbering for that note. Review the whole property before enabling automatic numbering.

### 中文使用说明

打开「我的标题」，在 Markdown 编辑器的命令面板搜索「整节」。侧栏大纲可以保持关闭。

- **整节升级 / 整节降级**。光标放在标题行即可连同子标题一起调整，到下一个同级或更高层级标题为止。光标只在正文中时不会调整整节。原有 Tab 和 Shift+Tab 仍只调整选中的标题。
- **多选区与光标跟随**。可以同时选中几处不相邻的标题，父子重叠时每个标题只改一次。调整后光标跟随原文字。整节操作越界时整批取消，成功后可一次撤销。后续自动编号与目录刷新单独撤销。
- **插入标题**。保留原有的同级、下一级和上一级命令。多个光标分别按原文上方的标题判断级别，每段只转换首行。若想逐行转换整段文字，请使用「应用标题级别」。
- **旧笔记配置**。跳过编号请使用 `skip=^skipped`。遇到无法识别的旧配置时，该笔记的标题编号和按章公式编号会暂停。

---

## 🌐 Internationalization

Fully localized for:
- 🇬🇧 English
- 🇨🇳 简体中文 (Simplified Chinese)

---

## 🙏 Acknowledgments

This plugin is built upon the brilliant work of the open-source community. We want to explicitly credit the original authors whose work forms the core foundation of this plugin:

1. **[Kevin Albrecht (onlyafly)](https://www.kevinalbrecht.com)** - Creator of **[Number Headings](https://github.com/onlyafly/number-headings-obsidian)**
   - The core algorithm for heading numbering and the logic for traversing the document structure are derived from his excellent plugin.

2. **[kasahala (k4a-l)](https://github.com/k4a-l)** created **[Heading Shifter](https://github.com/k4a-l/obsidian-heading-shifter)**. Note Assistant adapts its apply, shift and smart insert commands. The [releases through 1.15.0](https://github.com/k4a-l/obsidian-heading-shifter/releases/tag/1.15.0) informed the multi-selection, cursor tracking and section commands. See the [Heading Shifter MIT notice](licenses/Heading-Shifter-MIT.txt).

3. **[Siulved54](https://github.com/perezamadorluisenrique-gif/inline-toc/tree/0.2.0)** - Author of Inline TOC. The parser, layout, navigation, Markdown conversion, commands, styles and tests are adapted from version 0.2.0.

4. **[YISH](https://github.com/mokeyish/obsidian-enhancing-export)** - Export presets, filters and templates are adapted from Enhancing Export 1.11.4. See the [MIT notice](licenses/Enhancing-Export-MIT.txt) and the credits and terms in the [TeX resources](src/export/textemplate).

5. **[the_tree](https://github.com/guopenghui)** created **[Quiet Outline](https://github.com/guopenghui/obsidian-quiet-outline)**. Note Assistant adapts its sidebar outline, heading navigation, reading position features and support for PDF, Canvas, Bases and Kanban from the [0.5.22 codebase](https://github.com/guopenghui/obsidian-quiet-outline/tree/96ae2692543d7443da8f9a422d1a2a611db4bf41). See the [Quiet Outline MIT notice](licenses/Quiet-Outline-MIT.txt).

### Enhancements by Note Assistant
Building on these foundations, this plugin adds:
- **Integrated Formula Numbering**: A new engine for numbering math blocks with LaTeX tags.
- **Extended Styles**: Added support for Chinese (一, 二) and Circled (①, ②) numbering formats.
- **Unified Settings**: A consolidated interface to manage all structural aspects of your note.

---

## 📄 License

MIT License

Copyright (c) 2026 Randy Allen

The [MIT license](LICENSE) covers Note Assistant and preserves the Number
Headings copyright notice. The built plugin also includes MIT notices for
[Heading Shifter](licenses/Heading-Shifter-MIT.txt),
[Inline TOC](licenses/Inline-TOC-MIT.txt),
[Enhancing Export](licenses/Enhancing-Export-MIT.txt) and
[Quiet Outline](licenses/Quiet-Outline-MIT.txt).
