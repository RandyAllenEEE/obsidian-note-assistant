import { FileView, MarkdownView, type Editor, type WorkspaceLeaf } from 'obsidian';
import type NoteAssistantPlugin from '../../main';
import { t } from '../../i18n/helpers';
import { markdownRows } from '../core/tree';
import { activeIndex } from '../active';
import { OutlineView, VIEW, report } from './view';

const commands = {
  show: 'open-outline',
  tree: 'focus-heading-tree',
  reset: 'outline-reset',
  locate: 'outline-locate',
  find: 'outline-focus-input',
  copy: 'outline-copy-as-text',
  increase: 'inc-level',
  decrease: 'dec-level',
  prev: 'prev-heading',
  next: 'next-heading',
} as const;

export class OutlineManager {
  private stopped = false;
  private last?: FileView;
  private opening?: Promise<OutlineView | undefined>;
  constructor(readonly plugin: NoteAssistantPlugin) {}
  get enabled() {
    return !this.stopped && this.plugin.settings.outline.enabled;
  }
  get workspace() {
    return this.plugin.app.workspace;
  }
  private views() {
    return this.workspace
      .getLeavesOfType(VIEW)
      .map((l) => l.view)
      .filter((v): v is OutlineView => v instanceof OutlineView);
  }
  start() {
    const plugin = this.plugin,
      ws = this.workspace;
    plugin.registerView(VIEW, (leaf) => new OutlineView(leaf, this));
    plugin.registerHoverLinkSource(VIEW, { display: t('outline.enabled'), defaultMod: false });
    plugin.registerEvent(plugin.app.vault.on('rename', () => this.attach(ws.activeLeaf)));
    plugin.registerEvent(ws.on('active-leaf-change', (leaf) => this.attach(leaf)));
    plugin.registerEvent(ws.on('file-open', () => this.attach(ws.activeLeaf)));
    plugin.registerEvent(ws.on('layout-change', () => this.attach(ws.activeLeaf)));
    plugin.registerEvent(
      plugin.app.metadataCache.on('changed', (file) => {
        if (this.enabled)
          for (const panel of this.views()) {
            if (panel.file === file || panel.target?.getViewType() === 'canvas') panel.schedule();
          }
      })
    );
    for (const key of Object.keys(commands) as (keyof typeof commands)[]) {
      plugin.addCommand({
        id: commands[key],
        name: t(('outline.' + key) as 'outline.show'),
        checkCallback: (checking) => {
          if (!this.enabled) return false;
          if (key === 'prev' || key === 'next') {
            const view = ws.getActiveViewOfType(MarkdownView);
            if (!view) return false;
            if (!checking) {
              const lines = markdownRows(view.editor.getValue()).map((r) => r.line!);
              const line =
                view.getMode() === 'source' ? view.editor.getCursor().line : view.currentMode.getScroll();
              const index = key === 'next' ? activeIndex(lines, line) + 1 : activeIndex(lines, line - 1);
              if (lines[index] != null) plugin.tocManager.jump(view, lines[index], true);
            }
          } else if (key === 'locate') {
            if (!ws.activeLeaf) return false;
            const active = ws.activeLeaf.view;
            const panel = active instanceof OutlineView ? active : this.views().find((p) => p.target === active);
            const type = (panel?.target ?? this.target(ws.activeLeaf))?.getViewType();
            if (type !== 'markdown' && type !== 'pdf') return false;
            if (!checking) {
              const reveal = panel ? ws.revealLeaf(panel.leaf).then(() => panel) : this.open();
              void reveal.then((view) => view?.command('locate')).catch(report);
            }
          } else if (!checking)
            void this.open()
              .then((panel) => panel?.command(key))
              .catch(report);
          return true;
        },
      });
    }
    ws.onLayoutReady(() => {
      if (!this.stopped) this.configure();
    });
  }
  private attach(leaf: WorkspaceLeaf | null) {
    if (!this.enabled) return;
    if (leaf?.view instanceof FileView && !leaf.view.containerEl.closest('.popover')) this.last = leaf.view;
    else if (leaf && leaf.view.getViewType() !== VIEW && leaf.getRoot() === this.workspace.rootSplit)
      this.last = undefined;
    for (const panel of this.views()) panel.bind(this.target(panel.leaf));
  }
  target(leaf: WorkspaceLeaf) {
    const ws = this.workspace;
    const group: unknown = leaf.getViewState().group;
    if (typeof group === 'string' && group)
      return ws
        .getGroupLeaves(group)
        .map((l) => l.view)
        .find((v): v is FileView => v instanceof FileView);
    const recent = ws.getMostRecentLeaf()?.view;
    if (ws.activeLeaf?.view instanceof FileView && !ws.activeLeaf.view.containerEl.closest('.popover'))
      return ws.activeLeaf.view;
    if (this.last && this.last.leaf.view === this.last && this.last.containerEl.isConnected) return this.last;
    return recent instanceof FileView ? recent : undefined;
  }
  async open() {
    if (!this.opening)
      this.opening = this.reveal().finally(() => {
        this.opening = undefined;
      });
    return this.opening;
  }
  private async reveal() {
    if (!this.enabled) return;
    const ws = this.workspace;
    const leaf = ws.getLeavesOfType(VIEW)[0] || ws.getRightLeaf(false);
    if (!leaf) return;
    if (leaf.getViewState().type !== VIEW) await leaf.setViewState({ type: VIEW, active: true });
    await ws.revealLeaf(leaf);
    if (leaf.view instanceof OutlineView) {
      leaf.view.bind(this.target(leaf));
      return leaf.view;
    }
  }
  configure(open = false) {
    if (!this.enabled) {
      this.workspace.detachLeavesOfType(VIEW);
      this.last = undefined;
      return;
    }
    for (const panel of this.views()) panel.configure();
    if (open) void this.open().catch(report);
  }
  track(view: MarkdownView, cursor: boolean) {
    if (this.enabled) for (const panel of this.views()) if (panel.target === view) panel.track(cursor);
  }
  edited(editor: Editor) {
    if (this.enabled)
      for (const panel of this.views()) {
        if (panel.target instanceof MarkdownView && panel.target.editor === editor) panel.schedule();
      }
  }
  stop() {
    this.stopped = true;
    this.last = undefined;
  }
}
