import { refreshEditor } from '../utils/editor-reconcile';
// Adapted from Inline TOC 0.2.0. See licenses/Inline-TOC-MIT.txt.
import { MarkdownView, Notice, type Command, type Editor } from 'obsidian';
import { t } from '../i18n/helpers';
import { adoptable, blockAt, blockBody, findMarkedBlocks, layout, linkTarget, optionsFromSettings,
  parseHeadings, parseOptions, placeBlock, refreshChanges, renderMarkedBlock, toMarkdown } from './logic';
import type { TocManager } from './manager';

export function registerTocCommands(toc: TocManager) {
  function add(command: Command) {
    const { editorCallback, editorCheckCallback, checkCallback, ...meta } = command;
    if (checkCallback) {
      toc.plugin.addCommand({ ...meta, checkCallback: checking => toc.inlineEnabled && checkCallback(checking) });
      return;
    }
    toc.plugin.addCommand({
      ...meta,
      editorCheckCallback: (checking, editor, info) => {
        if (!toc.inlineEnabled) return false;
        if (editorCheckCallback) return editorCheckCallback(checking, editor, info);
        if (!checking) editorCallback?.(editor, info);
        return true;
      }
    });
  }

  function liveBlock(body: string) {
    if (!toc.language) return '';
    return '```' + toc.language + '\n' + (body ? body + '\n' : '') + '```';
  }

  function refreshMarkdown(editor: Editor): boolean {
    const text = editor.getValue();
    const r = refreshChanges(text, toc.renderCtx());
    if (r.orphans.length) {
      new Notice(t('toc.notice.noClosing', { line: r.orphans[0] + 1 }));
      return false;
    }
    if (r.invalid) { new Notice(t('toc.notice.unsafe')); return false; }
    const extra = r.warnings.length ? ` ${r.warnings.join(' ')}` : '';
    if (!r.changes.length) {
      new Notice(t('toc.notice.upToDate', { extra }));
      return false;
    }
    if (!refreshEditor(editor,text,r.changes)) return false;
    new Notice(r.changes.length === 1 ? t('toc.notice.refreshedOne', { extra }) : t('toc.notice.refreshedMany', { count: r.changes.length, extra }));
    return true;
  }

  function insertBlock(editor: Editor, block: string) {
    if (!block) { new Notice(t('toc.notice.conflict')); return; }
    const change = placeBlock(editor.getValue(), editor.getCursor('to').line, block);
    editor.transaction({ changes: [change] });
  }


  add({
    id: 'insert-live-toc',
    name: t('toc.command.insert'),
    icon: 'list-tree',
    editorCallback: (editor) => insertBlock(editor, liveBlock('')),
  });

  add({
    id: 'insert-markdown-toc',
    name: t('toc.command.insertMarkdown'),
    icon: 'list-ordered',
    editorCallback: (editor) => {
      const text = editor.getValue();
      const markers = findMarkedBlocks(text);
      if (markers.blocks.length || markers.orphans.length) {
        refreshMarkdown(editor);
        return;
      }
      const line = editor.getCursor('to').line;
      const r = renderMarkedBlock(parseHeadings(text), optionsFromSettings(toc.settings), toc.renderCtx(), line + 1);
      insertBlock(editor, r.text);
      if (r.warnings.length) new Notice(r.warnings.join(' '));
    },
  });

  add({
    id: 'refresh-markdown-toc',
    name: t('toc.command.refreshMarkdown'),
    icon: 'refresh-cw',
    editorCheckCallback: (checking, editor) => {
      const r = findMarkedBlocks(editor.getValue());
      if (!r.blocks.length && !r.orphans.length) return false;
      if (!checking) refreshMarkdown(editor);
      return true;
    },
  });

  add({
    id: 'toggle-toc-mode',
    name: t('toc.command.toggleMode'),
    icon: 'repeat',
    editorCheckCallback: (checking, editor) => {
      const text = editor.getValue();
      const at = blockAt(text, editor.getCursor().line);
      if (!at) return false;
      if (checking) return true;
      const lines = text.split('\n');
      const base = optionsFromSettings(toc.settings);
      let out: string;
      if (at.kind === 'live') {
        const {opts, notes} = parseOptions(lines.slice(at.start + 1, at.end).join('\n'), base);
        if (notes.length) { new Notice(t('toc.notice.unsafe')); return true; }
        out = renderMarkedBlock(parseHeadings(text), opts, toc.renderCtx(), at.start).text;
      } else {
        const marker = findMarkedBlocks(text).blocks.find((b) => b.openLine === at.start);
        const body = marker ? blockBody(marker.opts, base) : '';
        if (!marker || marker.notes.length || !toc.language) { new Notice(t('toc.notice.unsafe')); return true; }
        out = liveBlock(body);
      }
      editor.transaction({
        changes: [{ from: { line: at.start, ch: 0 }, to: { line: at.end, ch: lines[at.end].length }, text: out }],
      });
      return true;
    },
  });

  add({
    id: 'insert-section-toc',
    name: t('toc.command.insertSection'),
    icon: 'list-plus',
    editorCheckCallback: (checking, editor) => {
      const text = editor.getValue();
      const line = editor.getCursor('to').line;
      const headings = parseHeadings(text);
      const parent = headings.filter(h => h.line <= line).pop();
      if (!parent || parent.level === 6) return false;
      if (checking) return true;
      const opts = { ...optionsFromSettings(toc.settings), scope: 'section' as const, title: t('toc.sectionTitle'), skipH1: 'no' as const };
      // A global depth cap at or above the parent would exclude every possible child.
      if (parent.level >= opts.max) opts.max = 6;
      if (toc.settings.insertFormat === 'markdown') {
        const r = renderMarkedBlock(headings, opts, toc.renderCtx(), line + 1);
        insertBlock(editor, r.text);
      } else {
        const body = blockBody(opts, optionsFromSettings(toc.settings));
        insertBlock(editor, liveBlock(body));
      }
      return true;
    },
  });

  add({
    id: 'adopt-toc',
    name: t('toc.command.adopt'),
    icon: 'list-checks',
    editorCheckCallback: (checking, editor) => {
      const text = editor.getValue();
      const found = adoptable(text, editor.getCursor().line);
      if (!found) return false;
      if (checking) return true;
      const headings = parseHeadings(text);
      const levels = found.targets
        .map((t) => headings.find((h) => linkTarget(h.raw) === t)?.level)
        .filter((l): l is number => l !== undefined);
      const opts = { ...found.opts, skipH1: 'no' as const };
      if (levels.length) {
        opts.min = Math.min(...levels);
        opts.max = Math.max(...levels);
      }
      const lines = text.split('\n');
      const r = renderMarkedBlock(headings, opts, toc.renderCtx(), found.start);
      editor.transaction({
        changes: [{ from: { line: found.start, ch: 0 }, to: { line: found.end, ch: lines[found.end].length }, text: r.text }],
      });
      new Notice(t('toc.notice.adopted'));
      return true;
    },
  });

  add({
    id: 'copy-toc',
    name: t('toc.command.copy'),
    icon: 'copy',
    checkCallback: (checking) => {
      const view = toc.app.workspace.getActiveViewOfType(MarkdownView);
      if (!view) return false;
      if (checking) return true;
      const headings = parseHeadings(view.editor.getValue());
      const opts = optionsFromSettings(toc.settings);
      const ctx = toc.renderCtx(view.file);
      const { items } = layout(headings, opts, ctx);
      const md = toMarkdown(items, headings, opts, ctx.style).text;
      const count = opts.style === 'inline' ? items.filter(i => i.depth === 0).length : items.length;
      void Promise.resolve().then(() => navigator.clipboard.writeText(md))
        .then(() => new Notice(t('toc.notice.copied', { count })))
        .catch(() => new Notice(t('toc.copyFailed')));
      return true;
    },
  });
}
