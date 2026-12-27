import { refreshEditor } from '../utils/editor-reconcile';
// Adapted from Inline TOC 0.2.0. See licenses/Inline-TOC-MIT.txt.
import { EditorView } from '@codemirror/view';
import type { Text } from '@codemirror/state';
import { editorInfoField, MarkdownView, Notice, TFile, type Editor } from 'obsidian';
import type NoteAssistantPlugin from '../main';
import { parseHeadingsFrontMatter } from '../utils/frontmatter';
import type { TextEdit } from '../utils/reconcile';
import { t } from '../i18n/helpers';
import { activeIndex, refreshChanges, type RenderContext, type TocItem } from './logic';
import { TocBlock } from './block';
import { registerTocCommands } from './commands';
import { canRefresh, withTocRefresh } from './refresh';

const LANGUAGES = ['toc', 'table-of-contents', 'na-toc'];

export class TocManager {
  constructor(readonly plugin: NoteAssistantPlugin) {}
  get app() { return this.plugin.app; }
  get settings() { return this.plugin.settings.myToc; }
  get inlineEnabled() { return this.settings.inline; }
  counter = 0;
  collapsed = new Map<string, boolean>();
  folded = new Map<string, boolean>();
  blockedLanguages: string[] = [];
  private blocks = new Map<string, Set<TocBlock>>();
  private registered = false;
  private pending = new Map<Editor, number>();
  private history = new WeakSet<Editor>();
  private beforeEdit = new WeakMap<Editor, { file: TFile; doc: Text }>();
  private frame?: number;
  private applying = false;

  get language() {
    if (this.blockedLanguages.length && !this.blockedLanguages.includes('na-toc')) return 'na-toc';
    return LANGUAGES.find(lang => !this.blockedLanguages.includes(lang));
  }

  get auto() {
    return this.inlineEnabled && this.settings.autoRefresh &&
      !this.blockedLanguages.some(lang => lang !== 'na-toc');
  }

  fileAt(path: string) {
    const file = this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? file : null;
  }

  onload() {
    const p = this.plugin;
    this.settingsChanged();
    registerTocCommands(this);
    p.registerHoverLinkSource('note-assistant-toc', { display: t('module.toc'), defaultMod: true });
    p.registerEvent(this.app.metadataCache.on('changed', (file, text) => {
      if (this.inlineEnabled) this.blocks.get(file.path)?.forEach(b => b.render(false, text));
    }));
    p.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
      for (const [path, blocks] of [...this.blocks]) {
        if (path !== oldPath && !path.startsWith(oldPath + '/')) continue;
        const next = file.path + path.slice(oldPath.length);
        this.blocks.delete(path);
        this.blocks.set(next, blocks);
        blocks.forEach(b => { b.path = next; b.render(true); });
      }
    }));
    p.registerEditorExtension(EditorView.updateListener.of(u => {
      if (u.selectionSet || u.docChanged || u.viewportChanged) {
        const editor = u.state.field(editorInfoField, false)?.editor;
        if (editor) p.position?.onEdit(editor, u.selectionSet, u.docChanged);
        if (u.docChanged && editor) p.outline?.edited(editor);
      }
      if (!this.inlineEnabled) return;
      if (u.docChanged) {
        const info = u.state.field(editorInfoField, false);
        const editor = info?.editor;
        if (editor) {
          if (u.transactions.some(tr => tr.isUserEvent('undo') || tr.isUserEvent('redo'))) {
            this.history.add(editor);
            this.beforeEdit.delete(editor);
            this.cancel(editor);
          } else {
            this.history.delete(editor);
            // Keep one immutable CodeMirror snapshot per burst, without reading the note on each keystroke.
            if (info.file && this.auto && !this.applying && this.beforeEdit.get(editor)?.file !== info.file) {
              this.beforeEdit.set(editor, { file: info.file, doc: u.startState.doc });
            }
          }
        }
      }
      if (u.selectionSet || u.docChanged || u.viewportChanged) this.queueActive();
    }));
    p.registerEvent(this.app.workspace.on('editor-change', (editor, info) => {
      const file = info.file;
      if (!file || this.applying || !this.auto) return;
      this.cancel(editor);
      const timer = window.setTimeout(() => {
        this.pending.delete(editor);
        const before = this.beforeEdit.get(editor);
        this.beforeEdit.delete(editor);
        if (!this.auto || this.history.has(editor)) return;
        // Do not apply a pending edit to another split, a closed note or a reused editor.
        const view = this.app.workspace.getActiveViewOfType(MarkdownView);
        if (!view || view.editor !== editor || view.file !== file) return;
        const source = editor.getValue();
        if (!canRefresh(editor, source)) return;
        const { changes } = refreshChanges(source, this.renderCtx(file), before?.file === file ? before.doc.toString() : undefined);
        if (!changes.length || editor.getValue() !== source) return;
        this.applying = true;
        try { refreshEditor(editor,source,changes); }
        finally { this.applying = false; }
      }, 2000);
      this.pending.set(editor, timer);
    }));
    p.registerEvent(this.app.workspace.on('active-leaf-change', () => this.queueActive()));
    p.registerEvent(this.app.workspace.on('layout-change', () => this.queueActive()));
    p.register(() => {
      this.clearPending();
      this.blocks.clear();
      this.folded.clear();
      this.collapsed.clear();
    });
  }

  private cancel(editor: Editor) {
    const timer = this.pending.get(editor);
    if (timer !== undefined) window.clearTimeout(timer);
    this.pending.delete(editor);
  }

  private clearPending() {
    this.beforeEdit = new WeakMap();
    for (const editor of this.pending.keys()) this.cancel(editor);
    if (this.frame !== undefined) window.cancelAnimationFrame(this.frame);
    this.frame = undefined;
  }

  settingsChanged() {
    if (!this.inlineEnabled || !this.settings.autoRefresh) this.clearPending();
    if (this.inlineEnabled && !this.registered) {
      this.registered = true;
      for (const lang of LANGUAGES) {
        try {
          this.plugin.registerMarkdownCodeBlockProcessor(lang, (source, el, ctx) => {
            ctx.addChild(new TocBlock(this, el, source, ctx.sourcePath, ctx));
          });
        } catch {
          this.blockedLanguages.push(lang);
        }
      }
      if (!this.auto && this.blockedLanguages.some(lang => lang !== 'na-toc')) new Notice(t('toc.notice.conflict'));
    }
    this.blocks.forEach(set => set.forEach(b => b.render(true)));
  }

  attach(block: TocBlock) {
    let set = this.blocks.get(block.path);
    if (!set) this.blocks.set(block.path, (set = new Set()));
    set.add(block);
  }

  detach(block: TocBlock) {
    const set = this.blocks.get(block.path);
    set?.delete(block);
    if (!set?.size) this.blocks.delete(block.path);
  }

  renderCtx(file = this.app.workspace.getActiveViewOfType(MarkdownView)?.file): RenderContext {
    const base = this.plugin.settings.myHeadings;
    const fm = file ? this.app.metadataCache.getFileCache(file)?.frontmatter : undefined;
    return {
      headingSettings: parseHeadingsFrontMatter(fm, base).settings,
      stripNumbers: this.settings.stripNumbers,
      style: { linkFormat: this.settings.linkFormat, titleLine: this.settings.titleLine }
    };
  }

  includeInNumbering(view: MarkdownView, source: string, edits: TextEdit[]) {
    if (!edits.length || !this.auto || this.history.has(view.editor) || !canRefresh(view.editor, source)) return edits;
    return withTocRefresh(source, edits, this.renderCtx(view.file));
  }

  private viewOf(el: HTMLElement): MarkdownView | null {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      if (leaf.view instanceof MarkdownView && leaf.view.containerEl.contains(el)) return leaf.view;
    }
    return null;
  }

  /** Goes to the heading by line, so repeated heading names land on the right one. */
  async goTo(block: TocBlock, item: TocItem, newTab: boolean) {
    if (!this.inlineEnabled) return;
    const view = this.viewOf(block.containerEl);
    if (!newTab && view && view.file?.path === block.path) {
      this.jump(view,item.line,true);
      return;
    }
    const file = this.fileAt(block.path);
    if (!file) return;
    const leaf = this.app.workspace.getLeaf(newTab ? 'tab' : false);
    await leaf.openFile(file, { eState: { line: item.line } });
  }

  jump(view: MarkdownView, line: number, focus: boolean) {
    if (view.getMode() === 'preview') {
      this.plugin.position?.previewJump(view,line);
      view.previewMode.applyScroll(line);
    } else {
      const pos = {line,ch:0};
      view.editor.setCursor(pos);
      view.editor.scrollIntoView({from:pos,to:pos},true);
      if (focus) view.editor.focus();
    }
  }

  // ---- current-section highlight ---------------------------------------

  queueActive() {
    if (!this.inlineEnabled || !this.blocks.size || this.frame !== undefined) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = undefined;
      this.refreshActive();
    });
  }

  private refreshActive() {
    for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || !view.file) continue;
      const set = this.blocks.get(view.file.path);
      if (!set) continue;
      for (const block of set) {
        if (!view.containerEl.contains(block.containerEl)) continue;
        block.syncPosition();
        if (!this.settings.highlight) {
          block.setActive(-1);
          continue;
        }
        const lines = block.itemEls.map((i) => i.line);
        block.setActive(activeIndex(lines, this.topLine(view)));
      }
    }
  }

  private topLine(view: MarkdownView): number {
    if (view.getMode() === 'source' && view.editor.hasFocus()) return view.editor.getCursor().line;
    return Math.floor(view.currentMode.getScroll()) + 1;
  }

}
