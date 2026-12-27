import { describe, expect, it } from 'vitest';
import { buildTree, expandToHeading, markdownRows, reconcile, visibleRows } from '../../src/toc/core/tree';
import { composeRefresh, renameReference, sectionEdits, type Operation } from '../../src/toc/core/sections';
import { calculateHeadingNumbering, stringifyHeaders } from '../../src/toc/core/copy';
import { outlineDefaults, readOptions } from '../../src/toc/outline/options';
import { watch } from '../../src/toc/outline/watch';
import { applyEditsToText } from '../../src/utils/reconcile';
import { DEFAULT_MY_HEADINGS_SETTINGS } from '../../src/settings';
import { parseHeadings } from '../../src/toc/headings';
import { applyChanges, refreshChanges } from '../../src/toc/marked';

const note = [
  '# A',
  'one',
  '### B',
  'two',
  '#### C',
  '$$x$$',
  '~~~',
  '# ignore',
  '~~~',
  '### B',
  'three',
  '# D',
  'four',
].join('\n');
const rows = (source = note) => buildTree(markdownRows(source));
const tree = rows();
const run = (at: number, op: Operation, dest?: number) =>
  applyEditsToText(note, sectionEdits(note, tree[at], op, '', dest === undefined ? undefined : tree[dest]));

describe('outline using the full inline heading parser', () => {
  it('tracks skipped levels and duplicate siblings independently', () => {
    expect(tree.map((r) => [r.parent, r.end])).toEqual([
      [-1, 4],
      [0, 3],
      [1, 3],
      [0, 4],
      [-1, 5],
    ]);
    expect(new Set(tree.map((r) => r.key)).size).toBe(5);
    expect(calculateHeadingNumbering(tree)).toEqual(['1', '1.1', '1.1.1', '1.2', '2']);
  });
  it('distinguishes absence from intentional collapse', () => {
    expect([...reconcile(tree, 5)]).toEqual([0, 1]);
    expect([...reconcile(tree, 5, [])]).toEqual([]);
    expect([...reconcile(tree, 0, [tree[1].key])]).toEqual([1]);
  });
  it('reveals the exact heading, its ancestors and immediate children, keeping other branches', () => {
    const outline = rows('# A\n## Match\n# B\n### Match\n#### Child\n##### Detail\n#### Other child');
    const saved = new Set([0]);
    const open = expandToHeading(outline, 3, saved);
    expect(open).toEqual(new Set([0, 2, 3]));
    expect(visibleRows(outline, open, '', false, false).visible.map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 6]);
    expect(expandToHeading(outline, 3, open)).toEqual(open);
    expect(saved).toEqual(new Set([0]));
  });
  it('never stores leaf indices or fabricates a heading before the first one', () => {
    expect(expandToHeading(tree, 2, new Set())).toEqual(new Set([0, 1]));
    expect(expandToHeading(tree, 4, new Set())).toEqual(new Set());
    expect(expandToHeading(tree, -1, new Set([0]))).toEqual(new Set([0]));
    expect(expandToHeading([], 12, new Set())).toEqual(new Set());
  });
  it('keeps manually expanded headings on insert, renumber and rename', () => {
    const next = rows('# Prefix\n' + note.replace('# A', '# 1. A'));
    expect([...reconcile(next, 0, [tree[0].key, tree[1].key], tree)]).toEqual([1, 2]);
    expect([...reconcile(rows(note.replace('# A', '# Root')), 0, [tree[0].key, tree[1].key], tree)]).toEqual([
      0, 1,
    ]);
  });
  it('reveals matching descendants without persisting temporary search expansion', () => {
    const expanded = new Set<number>();
    const result = visibleRows(tree, expanded, '^C$', true, true);
    expect(result.visible.map((r) => r.title)).toEqual(['A', 'B', 'C']);
    expect([...result.hits.keys()]).toEqual([2]);
    expect(expanded.size).toBe(0);
    expect(visibleRows(tree, expanded, '[', true, true).invalid).toBe(true);
    expect(visibleRows(tree, expanded, '[', false, true).invalid).toBe(false);
    expect(visibleRows(tree, expanded, 'B', false, true).hits.size).toBe(2);
  });
  it('lets a search path collapse temporarily without changing the saved outline', () => {
    const saved = new Set([0]);
    const overrides = new Map([[1, false]]);
    const result = visibleRows(tree, saved, 'C', false, true, overrides);
    expect(result.visible.map((r) => r.index)).toEqual([0, 1]);
    expect([...result.hits.keys()]).toEqual([2]);
    expect([...result.open]).toEqual([0]);
    expect([...result.branches]).toEqual([0, 1]);
    expect(visibleRows(tree, saved, '', false, true, overrides).visible.map((r) => r.index)).toEqual([0, 1, 3, 4]);
    expect([...saved]).toEqual([0]);
  });
  it('shows a disclosure only when a child is available in the filtered tree', () => {
    const saved = new Set<number>();
    const filtered = visibleRows(tree, saved, 'B', false, true);
    expect([...filtered.branches]).toEqual([0]);
    expect([...filtered.open]).toEqual([0]);
    const all = visibleRows(tree, saved, 'B', false, false, new Map([[1, true]]));
    expect(all.visible.map((r) => r.index)).toEqual([0, 1, 2, 3, 4]);
    expect(saved.size).toBe(0);
  });
  it('applies a search level underneath explicit folds without changing the saved tree', () => {
    const saved = new Set([0]);
    const search = (level?: number, folds = new Map<number, boolean>()) =>
      visibleRows(tree, saved, 'C', false, true, folds, level).visible.map((r) => r.index);
    expect(search()).toEqual([0, 1, 2]);
    expect(search(0)).toEqual([0]);
    expect(search(1)).toEqual([0, 1]);
    expect(search(0, new Map([[0, true]]))).toEqual([0, 1]);
    expect(search(5, new Map([[1, false]]))).toEqual([0, 1]);
    expect(search()).toEqual([0, 1, 2]);
    expect(saved).toEqual(new Set([0]));
  });
  it('distinguishes a completely folded tree from hidden expanded descendants', () => {
    const result = visibleRows(tree, new Set([1]), '', false, false);
    expect(result.open.size).toBe(0);
    expect([...result.branches]).toEqual([0]);
  });
  it('expands deep PDF bookmarks past the last Markdown level, including in searches', () => {
    const bookmarks = buildTree(Array.from({ length: 9 }, (_, i) => ({ title: 'Page ' + i, level: i + 1 })));
    expect(reconcile(bookmarks, 5).size).toBe(5);
    expect(reconcile(bookmarks, Infinity).size).toBe(8);
    const saved = new Set<number>();
    expect(visibleRows(bookmarks, saved, 'Page 8', false, true, undefined, 5).visible.length).toBe(6);
    expect(visibleRows(bookmarks, saved, 'Page 8', false, true, undefined, Infinity).visible.length).toBe(9);
    expect(saved.size).toBe(0);
  });
  it('retains template counters, path encoding, separators and exact indentation', () => {
    expect(
      stringifyHeaders(rows('# A B\n## C\n## D'), '{bullet} {title}{path} {num} {num-nest} {num-nest[/]}')
    ).toEqual(['- A B#A%20B 1 1 1', '\t- C#C 1 1 1/1', '\t- D#D 2 2 1/2']);
  });
  it('honors default-off network access and isolated settings types', () => {
    const settings = readOptions(outlineDefaults, {
      fetch: 'true',
      expand: 'invalid',
      level: 6,
      filter: false,
    });
    expect(settings.fetch).toBe(false);
    expect(settings.level).toBe(0);
    expect(settings.filter).toBe(false);
    expect(settings.expand).toBe('only');
  });
  it('handles five thousand headings with matches under collapsed sections', () => {
    const large = rows(Array.from({ length: 5000 }, (_, i) => (i % 5 ? '### ' : '# ') + i).join('\n'));
    expect(visibleRows(large, new Set(), '4999', false, true).visible.map((r) => r.index)).toEqual([
      4995, 4999,
    ]);
  });
});

describe('safe section edits', () => {
  it('moves descendants and fenced bodies with the parent, including at EOF', () => {
    const moved = run(1, 'inside', 4);
    expect(moved).toContain('four\n## B\ntwo\n### C\n$$x$$\n~~~\n# ignore\n~~~');
    expect(rows(moved).map((r) => r.level)).toEqual([1, 3, 1, 2, 3]);
    expect(run(4, 'before', 0)).toMatch(/^# D\nfour\n# A/);
    expect(run(1, 'after', 3)).toContain('three\n### B\ntwo');
    expect(run(4, 'before', 1)).toContain('one\n### D\nfour\n### B');
  });
  it('rejects cyclic, stale and out-of-range operations', () => {
    expect(run(0, 'inside', 2)).toBe(note);
    expect(run(0, 'upAll')).toBe(note);
    expect(sectionEdits('# changed\n' + note, tree[1], 'remove')).toEqual([]);
    const deep = rows('###### Deep\n# A');
    expect(sectionEdits('###### Deep\n# A', deep[0], 'down')).toEqual([]);
    expect(sectionEdits(note, tree[1], 'rename', 'New')).toEqual([]);
    expect(sectionEdits(note, tree[0], 'rename', 'D')).toEqual([]);
  });
  it('deletes exactly a subtree and handles Setext conversion', () => {
    expect(run(1, 'remove')).toBe('# A\none\n### B\nthree\n# D\nfour');
    const setext = 'Title\n===\nbody\n';
    expect(applyEditsToText(setext, sectionEdits(setext, rows(setext)[0], 'down'))).toBe('## Title\nbody\n');
    const windows = 'Title\r\n===\r\nbody\r\n';
    expect(applyEditsToText(windows, sectionEdits(windows, rows(windows)[0], 'down'))).toBe('## Title\r\nbody\r\n');
  });
  it('leaves the Kanban settings footer in place when deleting or moving the last lane', () => {
    const footer = '%% kanban:settings\n~~~\n{"kanban-plugin":"board"}\n~~~\n%%\n';
    const source = '## Todo\n- [ ] A\n\n## Done\n- [x] B\n\n' + footer;
    const [todo, done] = rows(source);
    expect(applyEditsToText(source, sectionEdits(source, done, 'remove'))).toBe('## Todo\n- [ ] A\n\n' + footer);
    expect(applyEditsToText(source, sectionEdits(source, done, 'before', '', todo)))
      .toBe('## Done\n- [x] B\n\n## Todo\n- [ ] A\n\n' + footer);
  });
  it('rejects a move that would hide another heading inside an unfinished fence', () => {
    const source = '# Keep\nbody\n# Draft\n~~~js\nfoo()';
    const [keep, draft] = rows(source);
    expect(sectionEdits(source, draft, 'before', '', keep)).toEqual([]);
  });
  it('keeps examples of a board footer inside a normal section', () => {
    const source = '# Guide\n~~~md\n%% kanban:settings\n{}\n%%\n~~~\n%% unrelated note %%';
    expect(applyEditsToText(source, sectionEdits(source, rows(source)[0], 'remove'))).toBe('');
  });
  it('maps both a whole-note and section TOC through the same structural edit', () => {
    const mark = '<!-- inline-toc -->\nold\n<!-- /inline-toc -->\n';
    const source = mark + note.replace('one', 'one\n' + mark.replace('toc -->', 'toc scope=section -->'));
    const r = rows(source);
    const edits = sectionEdits(source, r[1], 'inside', '', r[4]);
    const ctx = {
      headingSettings: DEFAULT_MY_HEADINGS_SETTINGS,
      stripNumbers: false,
      style: { linkFormat: 'wiki', titleLine: 'none' },
    } as const;
    const after = applyEditsToText(source, edits);
    const all = composeRefresh(source, edits, ctx);
    expect(applyEditsToText(source, all)).toBe(applyChanges(after, refreshChanges(after, ctx).changes));
    expect(applyEditsToText(source, all)).not.toContain('old');
  });
  it('preserves paths and aliases when updating heading links', () => {
    expect(renameReference('![[A B#Before|read]]', 'Before', 'Now New')).toBe('![[A B#Now New|read]]');
    expect(renameReference('[link](A%20B.md#Old%20heading)', 'Old heading', 'Now New')).toBe(
      '[link](A%20B.md#Now%20New)'
    );
    expect(renameReference('[[#Other]]', 'Before', 'After')).toBeUndefined();
  });
  it('only renames the destination fragment, never text inside aliases or link titles', () => {
    expect(renameReference('[[Note|See #Old]]', 'Old', 'New')).toBeUndefined();
    expect(renameReference('![[Note|#Old]]', 'Old', 'New')).toBeUndefined();
    expect(renameReference('[[Note#Old|#Old]]', 'Old', 'New')).toBe('[[Note#New|#Old]]');
    expect(renameReference('![[Note#Parent#Old|#Old]]', 'Old', 'New')).toBe('![[Note#Parent#New|#Old]]');
    expect(renameReference('[[Note#Old#Child]]', 'Old', 'New')).toBe('[[Note#New#Child]]');
    expect(renameReference('[[Note#^Old]]', 'Old', 'New')).toBeUndefined();
    expect(renameReference('[ref](Note.md#Old%20heading "see #Old")', 'Old heading', 'New'))
      .toBe('[ref](Note.md#New "see #Old")');
    expect(renameReference('[ref](Note.md "See #Old here")', 'Old', 'New')).toBeUndefined();
    expect(renameReference('[ref](<Note.md#Old heading>)', 'Old', 'New')).toBeUndefined();
    expect(renameReference('[ref](<My Note.md#Old heading> "alias")', 'Old heading', 'New heading'))
      .toBe('[ref](<My Note.md#New%20heading> "alias")');
    expect(renameReference('[ref](Note.md#Gain%20(dB))', 'Gain (dB)', 'Power (W)'))
      .toBe('[ref](Note.md#Power%20%28W%29)');
  });
  it('preserves escaped aliases in tables and nested Markdown labels', () => {
    expect(renameReference('[[Note#Old\\|Alias]]', 'Old', 'New')).toBe('[[Note#New\\|Alias]]');
    expect(renameReference('[see [nested] section](Note.md#Old)', 'Old', 'New'))
      .toBe('[see [nested] section](Note.md#New)');
    expect(renameReference('[ref](Note.md#%FF)', 'Old', 'New')).toBeUndefined();
  });
  it('preserves CRLF and refreshes the table in one edit when moving sections in reading view', () => {
    const source = ['<!-- inline-toc -->', 'stale', '<!-- /inline-toc -->', '# One', 'body', '# Two', 'end'].join('\r\n');
    const [one, two] = rows(source);
    const edits = sectionEdits(source, one, 'after', '', two);
    const ctx = {
      headingSettings: DEFAULT_MY_HEADINGS_SETTINGS, stripNumbers: false,
      style: { linkFormat: 'wiki' as const, titleLine: 'none' as const },
    };
    const moved = applyEditsToText(source, composeRefresh(source, edits, ctx));
    expect(moved).toContain('# Two\r\nend\r\n# One\r\nbody');
    expect(moved).not.toMatch(/stale|[^\r]\n/);
    expect(refreshChanges(moved, ctx).changes).toHaveLength(0);
  });
  it('shares hooks across panels and restores the original instance method', () => {
    const source = { fn: (n: number) => n + 1 },
      original = source.fn;
    const calls: number[] = [];
    const stop1 = watch(source, 'fn', () => calls.push(1)),
      stop2 = watch(source, 'fn', () => calls.push(2));
    expect(source.fn(1)).toBe(2);
    stop1();
    source.fn(2);
    stop2();
    source.fn(3);
    expect(calls).toEqual([1, 2, 2]);
    expect(source.fn).toBe(original);
  });
});
