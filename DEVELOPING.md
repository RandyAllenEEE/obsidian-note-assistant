# Developing Note Assistant

## Build and test

Use Node.js 24 to match [GitHub Actions](.github/workflows/release.yml). Work in a disposable vault with the plugin ID `obsidian-note-assistant`.

```sh
npm ci
npm run check
```

The check runs TypeScript, Vitest and a production build. The three installable files are `build/main.js`, `build/manifest.json` and `build/styles.css`. Run `npm run dev` to rebuild during development.

Set `PANDOC_TEST` to the absolute path of the Pandoc executable and `PDF_TEST_ENGINE` to an available PDF engine to include the real export tests. The mobile startup test uses stubbed APIs. The [desktop test guide](tests/desktop/README.md) covers the native settings window, editor, reading positions and other views in an isolated Windows profile.

## Localized display names

Keep the stable ID and English metadata in `manifest.json`. At startup `localizePluginManifest` applies the display name and description to the plugin's runtime manifest before registering commands and the native settings tab. Cleanup restores only fields that still hold this plugin's translations. The installed file remains unchanged.

Keep both dictionaries in `src/i18n/locales/` in sync. Run the `locale` desktop scenario after changing either display field. Check Chinese, disable and re-enable, then check English. Test screenshots stay under `build/outline-lab/`.

## Checking Inline TOC and numbering in Obsidian

Run `npm run check` and load the three build files in a disposable vault. Enable Note Assistant with its default settings. Use the following note to exercise rendering, editor transactions and metadata updates together.

````md
---
number headings: auto, 1-6, 111111, ....., 011111
number formulas: auto, heading-based(4)
---

```toc
```

# Motor

## Speed

~~~table-of-contents
scope: section
~~~

### Model $x_{ad}$

$$x=1$$

### Summary

## Comparison

### Summary

# Conclusion
````

1. Check both Live Preview and Reading view. The two lists should have seven and two items. Fold and expand the first branch, check the math label and click the second Summary to verify its destination.
2. Switch the first list to Markdown, edit the end of the note and move focus outside Obsidian. Check that Speed has number `0.1` and the equation has tag `0.1.1-1`.
3. Insert a new H2 immediately before Speed and move focus away again. The Markdown list should have eight links, including `0.2 Speed`. The equation should have tag `0.2.1-1`.
4. Switch the first list back to live and alternate between the two views. The section list should still show only Model and Summary.
5. In a separate note with automatic numbering off, insert a Markdown list, rename a heading and wait two seconds. Undo the list refresh, edit an ordinary paragraph and check that the list stays unchanged until a manual refresh.

## Release checklist

1. Update the version in `manifest.json`, `package.json`, both package entries in `package-lock.json` and the minimum app version mapping in `versions.json`. Add a matching section to [release notes](release-notes.md) and update both user guides.
2. Run `npm run check` and `node .github/scripts/release.mjs verify X.Y.Z`, substituting the version. Use `node .github/scripts/release.mjs stage build build/release-X.Y.Z` to verify and copy the three attachments to a new directory.
3. Push the tested commit to `master` and wait for the branch checks. For a release, tag that exact commit with the version number without a prefix. Push only that tag. The tag workflow rebuilds the plugin, checks the attachments and publishes the GitHub release.
4. Verify the release tag, notes and three files. For a local upgrade, back up and replace only those three files. Preserve `data.json` and `markdown-states.json`.

See the [Obsidian API](https://github.com/obsidianmd/obsidian-api) and the [sample plugin](https://github.com/obsidianmd/obsidian-sample-plugin).
