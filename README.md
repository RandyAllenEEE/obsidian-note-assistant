# Note Assistant

Requires Obsidian 1.13.4 or later for native, searchable settings.

A comprehensive toolkit for structural document management in Obsidian, designed to automate headings, formulas, and outline organization.

This plugin combines advanced heading management, automatic numbering, and formula indexing into a single, cohesive workflow.

## What's New in v2.1.1

Edit each heading level in its own dialog. Save to apply the new numbering style or cancel to keep the original. You can also change numbering for a single note and fold an outline with native buttons.

## What's New in v2.1.0

Note Assistant now includes [Inline TOC](https://github.com/perezamadorluisenrique-gif/inline-toc/tree/0.2.0). Insert a live outline, generate Markdown for export or add a list of the subsections in one chapter. Existing heading and equation settings are preserved.

Search for **My Table of Contents** in **Settings → Note Assistant**. The module works independently of both numbering switches. Disable the standalone Inline TOC plugin before reloading to avoid two plugins handling the same fences. If another renderer already owns a standard TOC fence, Note Assistant uses `na-toc` for new blocks when available and suspends automatic Markdown refresh.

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

- **5 Numbering Styles**:
  - `1.1.1` (Arabic)
  - `A.A.A` (Uppercase)
  - `a.a.a` (Lowercase)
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

- **Apply Headings**: Quickly set a line to H1-H6 (Ctrl+1~6).
- **Shift Levels**: Batch increase/decrease heading levels for selected text.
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

For upgrades, replace the three release files in the existing folder and keep `data.json`.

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
- **Increase Level**: `Tab` (if enabled in settings) or custom hotkey.
- **Decrease Level**: `Shift+Tab` (if enabled) or custom hotkey.
- **Apply H1-H6**: Map `Ctrl+1` through `Ctrl+6` in Obsidian Hotkeys settings to "Apply Heading 1" etc.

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

2. **[kasahala (k4a-l)](https://github.com/k4a-l)** - Creator of **[Heading Shifter](https://github.com/k4a-dev/obsidian-heading-shifter)**
   - The "Heading Shifter" module is a direct integration of his powerful heading manipulation tools, including the apply, shift, and smart insert features.

3. **[Siulved54](https://github.com/perezamadorluisenrique-gif/inline-toc/tree/0.2.0)** - Author of Inline TOC. The parser, layout, navigation, Markdown conversion, commands, styles and tests are adapted from version 0.2.0.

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
Headings copyright notice. The built plugin also includes the
[Heading Shifter MIT notice](licenses/Heading-Shifter-MIT.txt) and
[Inline TOC MIT notice](licenses/Inline-TOC-MIT.txt).
