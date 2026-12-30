# Note Assistant desktop regression tests on Windows

These opt-in tests use the installed Obsidian executable with an isolated profile and a synthetic vault under `build/outline-lab`. They require Node.js with a global WebSocket implementation. Build the plugin first. Set `OBSIDIAN_EXECUTABLE` to the absolute path of Obsidian.exe. Optionally set `OBSIDIAN_ASAR` to a locally installed Obsidian update package to exercise that version.

```powershell
npm run check
node tests/desktop/run.cjs reading
node tests/desktop/run.cjs matrix
node tests/desktop/run.cjs opening
node tests/desktop/run.cjs toolbar
node tests/desktop/run.cjs locate
node tests/desktop/run.cjs settings
node tests/desktop/run.cjs locale
node tests/desktop/run.cjs structure
node tests/desktop/run.cjs shifter
node tests/desktop/run.cjs adapters
```

Run one instance at a time. The editor and reading view need to render for viewport assertions. The runner connects to an ephemeral loopback debugging port on its own instance and checks the vault path before each test session. It leaves the isolated profiles and result JSON files in the build directory for diagnosis.

The settings suite checks the two native contents pages, all four switch combinations, the appearance and Canvas pages, navigation from settings search, and the saved configuration.

The structure suite renames a heading through the outline dialog. It checks local references, a generated table of contents, links and embeds in another note, aliases, unrelated targets and the scope of a single undo.

The adapters suite checks Canvas group membership, selected text and file cards, and navigation to a virtualized row in Bases table, cards and list views. The Kanban check uses a simulated board with two lanes. It does not require the third-party plugin.

The opening suite holds back the initial Markdown read until the outline has seen the new file. It checks new tabs, reused tabs, splits and reading view without switching away. It also checks notes without headings and unsaved edits.

The toolbar suite checks accessible control names, hover text and slider feedback. It uses mouse and keyboard input to drag the six-stop slider, toggle all branches, fold filtered results, select duplicate matches, dismiss invalid searches, preview and jump. It checks that the first Enter focuses the outline, the second jumps, and filtering leaves saved folds unchanged. Jumping to a matching heading can expand its parents.

The locate suite checks the button to the left of search, the heading menu and the command. It checks centering, duplicate titles, repeated commands, filtered results, branch preservation, automatic expansion, and a reversed selection away from the viewport. It also checks nested PDF bookmarks on the same page and navigation to another page.

## Plugin name and language

The locale suite opens the settings sidebar and installed plugin list in Chinese and English. It checks that unloading restores the original metadata, that enabling the plugin again restores the translation and that the on-disk manifest stays unchanged. Screenshots are saved as `plugins-zh.png` and `plugins-en.png` under `build/outline-lab`.

## Heading editor commands

The shifter suite runs the actual commands with the sidebar disabled. It checks overlapping sections, a reversed selection, a primary cursor in another range, smart insertion, H6 rejection, code fences, the module switch, Tab and Shift+Tab, Chinese input composition, undo/redo and a viewport far from the cursor. It also triggers window blur to verify heading numbers, formula tags, managed links and separate undo steps in the same note.

## Reading scenarios

The reading suite runs three rounds of twelve scenarios. It checks window-blur numbering with a detached cursor, focus cancellation, formula layout, two static tables of contents with undo and redo, multiple selections, explicit navigation, mode changes with a note switch and reverse selection, split panes, reloading the plugin with a pending write, a three-second late start, independent reading memory with both contents features off, and shrinking, renaming and deleting a file. The restart scenario reloads the plugin in place. The runner checks the returned memory file, current cursor, viewport and branch state where applicable.

## Editing matrix

The matrix runs four edit types, four locations, three selection directions and both memory states. Each record reports the expected line-count adjustment and actual scroll difference. Positions replaced inside a regenerated table of contents are checked for valid destinations. The combined edit must update heading numbers, formula tags and the stale table in the same document.

The regular Vitest suite independently controls completion order and timers in [the position tests](../reading-position.test.ts). See [the outline tests](../toc/outline.test.ts) for structural edit, hierarchy, search, copying and link checks.
