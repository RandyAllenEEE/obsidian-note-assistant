# Note Assistant

English · [简体中文](README_zh-CN.md) · [Release notes](release-notes.md)

Number headings and equations, reorganize sections and navigate long notes in Obsidian. The desktop plugin also exports saved Markdown files with Pandoc. Requires Obsidian **1.13.4** or later.

## Install or update

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/RandyAllenEEE/obsidian-note-assistant/releases/latest).
2. Create a folder named `obsidian-note-assistant` in your vault's `.obsidian/plugins/` directory.
3. Place the files into this folder.
4. Restart Obsidian and enable Note Assistant.

For upgrades, replace only the three release files. Keep `data.json` and, if present, `markdown-states.json` to preserve your preferences and reading positions.

Once loaded, the plugin appears as **笔记助手** in Chinese and **Note Assistant** in other languages. The name and description in the installed plugins list follow the interface language. Before startup or while disabled, Obsidian can show the English name from `manifest.json`. The plugin ID stays `obsidian-note-assistant`.

## Quick start

| Goal | Where to start |
| --- | --- |
| Reorganize a chapter | [Heading commands](#heading-commands) in the command palette |
| Number headings and equations | [Numbering](#numbering) under **My Headings** and **My Formulas** |
| Insert a live or printable list of links | [Inline tables of contents](#inline-tables-of-contents) |
| Find the current heading or reopen a note in place | [Sidebar outline and reading position](#sidebar-outline-and-reading-position) |
| Export Word, PDF or other formats | [Export a note](#export-a-note) on desktop |

## Heading commands

Enable **My Headings** and open the command palette in a Markdown editor. The sidebar can stay closed.

- Put the cursor on a heading and run **Demote section including subheadings**. An H2 and its H3 children become H3 and H4. The next H2 stays put. **Promote section including subheadings** moves the section up one level. A cursor in ordinary text alone selects no section.
- Select several headings to adjust them together. Each heading changes once, even when you select both parent and child. A selection ending at the start of the next line excludes that line. A section that would cross H1, H6 or the configured lower limit cancels the whole shift.
- The optional `Tab` and `Shift+Tab` shortcuts still shift just the selected headings. You can assign separate shortcuts for whole sections. **Apply Heading** sets a fixed level on every selected line. Level 0 clears heading markup.
- With **Insert Heading**, each cursor uses the preceding heading in the original note. Each selection contributes only its first line. Under H2 and H3, **Insert Heading at one level deeper** creates H3 and H4 respectively. A first heading starts at H1.

The edit keeps cursors with their text and skips front matter, fenced code, display math, comment blocks and managed tables of contents. Changing a Setext heading converts it to `#` notation. One undo reverses the structural change. Automatic numbering and table of contents refresh can run later and have their own undo history.

## Numbering

Choose a level range, starting values and separators under **My Headings**. The six available styles are Arabic digits, lowercase and uppercase letters, Roman numerals, Chinese numerals and circled digits. Use **My Formulas** to number display equations continuously or by section, with a configurable heading depth. Automatic numbering runs after the window loses focus.

### Per-note frontmatter

Numbering settings remain ordinary text properties so they render in Obsidian Properties. The following example enables automatic numbering.

```yaml
---
number headings: auto, 1-6, 111111, ....., 111111
number formulas: auto, continuous
---
```

The first field controls per-note behavior.

- `auto` maintains numbering automatically.
- `none` removes numbering managed by the current configuration and keeps the note unnumbered.
- `off` leaves existing content unchanged.
- Omitting the state field keeps the compact configuration in manual mode.

Changing only the first field preserves the numbering pattern.

```yaml
number headings: none, 1-6, 111111, ....., 111111
number formulas: none, heading-based(4)
```

The global heading/formula module switches always take precedence. When a module is disabled, a note-level `auto` or `none` value cannot modify note content.

For notes imported from Number Headings, use `skip=^skipped` in the `number headings` property. Unrecognized options such as `skip ^skipped` pause heading and heading-based equation numbering for that note. Review the whole property before enabling automatic numbering.

## Inline tables of contents

Open **Settings → Note Assistant → My Table of Contents → Inline table of contents**. The module works independently of both numbering switches. Disable the standalone Inline TOC plugin before reloading to avoid two plugins handling the same fences. If another renderer already owns a standard TOC fence, Note Assistant uses `na-toc` for new blocks when available and suspends automatic Markdown refresh.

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

## Development

Use Node.js 24. See the [development and release guide](DEVELOPING.md) for build, test and publishing instructions, and the [desktop test guide](tests/desktop/README.md) for isolated Obsidian checks.

## Acknowledgments

1. **[Kevin Albrecht (onlyafly)](https://www.kevinalbrecht.com)** - Creator of **[Number Headings](https://github.com/onlyafly/number-headings-obsidian)**
   - Note Assistant builds on its numbering algorithm and document traversal.

2. **[kasahala (k4a-l)](https://github.com/k4a-l)** created **[Heading Shifter](https://github.com/k4a-l/obsidian-heading-shifter)**. Note Assistant adapts its apply, shift and smart insert commands. [Updates through 1.15.0](https://github.com/k4a-l/obsidian-heading-shifter/releases/tag/1.15.0) informed the multi-selection, cursor tracking and section commands. See the [Heading Shifter MIT notice](licenses/Heading-Shifter-MIT.txt).

3. **[Siulved54](https://github.com/perezamadorluisenrique-gif/inline-toc/tree/0.2.0)** - Author of Inline TOC. The parser, layout, navigation, Markdown conversion, commands, styles and tests are adapted from version 0.2.0.

4. **[YISH](https://github.com/mokeyish/obsidian-enhancing-export)** - Export presets, filters and templates are adapted from Enhancing Export 1.11.4. See the [MIT notice](licenses/Enhancing-Export-MIT.txt) and the credits and terms in the [TeX resources](src/export/textemplate).

5. **[the_tree](https://github.com/guopenghui)** created **[Quiet Outline](https://github.com/guopenghui/obsidian-quiet-outline)**. Note Assistant adapts its sidebar outline, heading navigation, reading position features and support for PDF, Canvas, Bases and Kanban from [commit 96ae269 after 0.5.22](https://github.com/guopenghui/obsidian-quiet-outline/tree/96ae2692543d7443da8f9a422d1a2a611db4bf41). See the [Quiet Outline MIT notice](licenses/Quiet-Outline-MIT.txt).

## License

MIT License

Copyright (c) 2026 Randy Allen

The [MIT license](LICENSE) covers Note Assistant and preserves the Number
Headings copyright notice. The built plugin also includes MIT notices for
[Heading Shifter](licenses/Heading-Shifter-MIT.txt),
[Inline TOC](licenses/Inline-TOC-MIT.txt),
[Enhancing Export](licenses/Enhancing-Export-MIT.txt) and
[Quiet Outline](licenses/Quiet-Outline-MIT.txt).
