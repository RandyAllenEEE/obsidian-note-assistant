import { MarkdownView, Notice, WorkspaceLeaf, type ViewState, type Editor } from 'obsidian';
import type NoteAssistantPlugin from '../main';
import { SaveQueue } from '../utils/settings/save-queue';
import { reportApplyError, watchExit } from '../utils/settings/lifecycle';
import { t } from '../i18n/helpers';
import {
  directed,
  isMarkdownPath,
  mergeProgress,
  movePaths,
  readProgress,
  restoreValues,
  ViewEpoch,
  type Progress,
  type ProgressMap,
} from './state';

// Obsidian's file-open event doesn't expose subpath/search/line. Inspect the opening
// request only while enabled. Never initiate a second navigation or delay the original.
export class PositionManager {
  private rows: ProgressMap = Object.create(null);
  private loaded = false;
  private stopped = false;
  private unhook?: () => void;
  private epoch = new ViewEpoch<WorkspaceLeaf>();
  private opening = new WeakSet<WorkspaceLeaf>();
  private lastViewport = new WeakMap<MarkdownView, { path: string; scroll: number }>();
  private previewSelections = new WeakMap<WorkspaceLeaf, NonNullable<Progress['cursor']>>();
  private queue: SaveQueue<ProgressMap>;
  private input = 0;
  private get prefs() {
    return this.plugin.settings.position;
  }
  private get active() {
    return this.loaded && !this.stopped && this.prefs.reading;
  }
  private get path() {
    return this.plugin.manifest.dir + '/markdown-states.json';
  }

  constructor(private plugin: NoteAssistantPlugin) {
    this.queue = new SaveQueue(
      () => this.rows,
      async (data) => {
        await plugin.app.vault.adapter.write(this.path, JSON.stringify(data));
      },
      () => new Notice(t('outline.failed'))
    );
    plugin.registerEvent(plugin.app.workspace.on('quit', () => this.captureLast()));
    watchExit(plugin, this.queue);
  }

  async start() {
    const app = this.plugin.app;
    const register = (doc: Document) => {
      for (const name of ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const) {
        this.plugin.registerDomEvent(
          doc,
          name,
          () => {
            this.input++;
          },
          { capture: true, passive: true }
        );
      }
      this.plugin.registerDomEvent(
        doc,
        'scroll',
        (e) => {
          const view = app.workspace.getActiveViewOfType(MarkdownView);
          const el = e.target as HTMLElement;
          if (
            !view ||
            !el?.classList ||
            !view.contentEl.contains(el) ||
            !(el.classList.contains('cm-scroller') || el.classList.contains('markdown-preview-view'))
          )
            return;
          this.capture(view);
          this.plugin.tocManager.queueActive();
          this.plugin.outline?.track(view, false);
        },
        { capture: true, passive: true }
      );
    };
    register(document);
    this.plugin.registerEvent(app.workspace.on('window-open', (_, win) => register(win.document)));
    await this.configure();
  }

  private loading?: Promise<void>;
  async configure() {
    if (!this.prefs.reading || this.stopped) {
      this.unhook?.();
      this.unhook = undefined;
      this.opening = new WeakSet();
      this.lastViewport = new WeakMap();
      this.previewSelections = new WeakMap();
      this.epoch = new ViewEpoch();
      if (this.queue.hasPendingChanges()) await this.queue.flush();
      return;
    }
    if (!this.loaded) {
      try {
        if (!this.loading) this.loading = this.read();
        await this.loading;
      } catch {
        this.loading = undefined;
        new Notice(t('outline.invalidState'));
        return;
      }
    }
    if (this.active && !this.unhook) this.install();
  }

  private async read() {
    const adapter = this.plugin.app.vault.adapter;
    if (!this.plugin.manifest.dir) throw Error('Missing plugin directory');
    if (await adapter.exists(this.path)) this.rows = readProgress(await adapter.read(this.path));
    this.loaded = true;
  }

  private install() {
    const proto = WorkspaceLeaf.prototype;
    const previous = proto.setViewState;
    let owner: PositionManager | undefined = this;
    proto.setViewState = wrapped;
    function wrapped(this: WorkspaceLeaf, state: ViewState, data?: Record<string, unknown>) {
      const manager = owner;
      if (!manager?.active || this.view?.app !== manager.plugin.app) return previous.call(this, state, data);
      return manager.open(this, state, data, () => previous.call(this, state, data));
    }
    this.unhook = () => {
      owner = undefined;
      if (proto.setViewState === wrapped) proto.setViewState = previous;
    };
  }

  private async open(
    leaf: WorkspaceLeaf,
    state: ViewState,
    data: Record<string, unknown> | undefined,
    next: () => Promise<void>
  ) {
    const path = state.state?.file;
    const epoch = this.epoch;
    const current = epoch.start(leaf);
    const valid = () => epoch === this.epoch && current();
    const input = this.input;
    const before = leaf.view;
    const same = before instanceof MarkdownView && before.file?.path === path;
    const normal =
      state.type === 'markdown' &&
      typeof path === 'string' &&
      !directed(data) &&
      !before?.containerEl.closest('.popover');
    // A mode switch stays in the same document. Keep the live viewport even
    // if the editor cursor is in another chapter. Do not consult its file history.
    const transition =
      normal &&
      same &&
      before.currentMode &&
      ((state.state?.mode !== undefined && state.state.mode !== before.getMode()) ||
        (state.state?.source !== undefined && before.getState?.().source !== state.state.source));
    const pending = transition && before.getMode() === 'preview' ? this.previewSelections.get(leaf) : undefined;
    if (!same || directed(data) || transition) this.previewSelections.delete(leaf);
    const saved = transition
      ? { scroll: this.prefs.scroll ? this.viewport(before) : undefined, cursor: pending }
      : normal && !same
      ? this.rows[path]
      : undefined;
    if (before instanceof MarkdownView && !same) {
      this.capture(before);
      this.capture(before, true);
    }
    this.opening.add(leaf);
    try {
      await next();
      if (!this.active || !valid() || input !== this.input) return;
      const view = leaf.view;
      if (!(view instanceof MarkdownView) || view.file?.path !== path || view.containerEl.closest('.popover'))
        return;
      if (!saved) {
        if (directed(data)) {
          this.opening.delete(leaf);
          this.capture(view, true);
          this.capture(view);
        }
        return;
      }
      const editor = view.editor;
      if (!editor || view.leaf !== leaf || !view.containerEl.isConnected) return;
      const values = restoreValues(saved, this.prefs, editor.lineCount(), (n) => editor.getLine(n).length);
      // A newly opened reading view ignores cursor state. Defer just that field
      // until this same leaf returns to editing. A later explicit jump wins.
      if (view.getMode() === 'preview' && this.prefs.cursor && saved.cursor) {
        this.previewSelections.set(leaf, saved.cursor);
        delete values.cursor;
      }
      if (values.scroll !== undefined && view.file) this.lastViewport.set(view, { path:view.file.path, scroll: values.scroll });
      if (Object.keys(values).length) view.setEphemeralState(values);
      if (values.scroll !== undefined && (transition || view.getMode() === 'source')) {
        // A virtualized editor initially lays out distant lines using estimates.
        // Re-check once after measurement, and abandon on any intervening intent.
        const mode = view.currentMode,
          scroll = values.scroll;
        const selection = JSON.stringify(editor.listSelections());
        const doc = (editor as Editor & { cm?: { state: { doc: unknown } } }).cm?.state.doc;
        const win = view.containerEl.ownerDocument.defaultView || window;
        const ready = () =>
          this.active &&
          valid() &&
          this.input === input &&
          leaf.view === view &&
          view.currentMode === mode &&
          view.file?.path === path &&
          view.containerEl.isConnected &&
          (editor as Editor & { cm?: { state: { doc: unknown } } }).cm?.state.doc === doc &&
          selection === JSON.stringify(editor.listSelections());
        let checked = false;
        const finish = () => {
          if (checked) return;
          checked = true;
          clearTimeout(fallback);
          if (!ready()) return;
          const diff = Math.abs(mode.getScroll() - scroll);
          if (diff > 0.05 && (transition || diff < 4)) mode.applyScroll(scroll);
        };
        // Background windows may throttle animation frames. Bound the lifetime
        // of the correction so an old layout can never move a newly focused pane.
        const fallback = setTimeout(finish, 120);
        const settle = (frames: number) =>
          win.requestAnimationFrame(() => {
            if (checked) return;
            if (!ready()) {
              checked = true;
              clearTimeout(fallback);
              return;
            }
            if (frames) settle(frames - 1);
            else finish();
          });
        settle(3);
      }
    } finally {
      if (valid()) this.opening.delete(leaf);
    }
  }

  onEdit(editor: Editor, cursorMoved: boolean, changed: boolean) {
    const view = this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view || view.editor !== editor || view.getMode() !== 'source') return;
    if (cursorMoved || changed) this.capture(view, true);
    this.plugin.outline?.track(view, cursorMoved && !changed);
  }

  // Some hidden or still-rendering preview panes report NaN. Never let that
  // replace the last known position or fall through to a different split.
  private viewport(view: MarkdownView) {
    const path = view.file?.path;
    if (!path || !view.currentMode) return;
    const scroll = view.currentMode.getScroll();
    if (Number.isFinite(scroll) && scroll >= 0) {
      this.lastViewport.set(view, { path, scroll });
      return scroll;
    }
    const old = this.lastViewport.get(view);
    return old?.path === path ? old.scroll : undefined;
  }

  private captureLast() {
    if (!this.active || !this.prefs.scroll) return;
    const view = this.plugin.app.workspace.getActiveViewOfType?.(MarkdownView);
    if (view && view.file && this.lastViewport.get(view)?.path === view.file.path) this.capture(view);
  }

  capture(view: MarkdownView, selection = false) {
    const path = view.file?.path;
    if (
      !this.active ||
      !path ||
      this.opening.has(view.leaf) ||
      view.containerEl.closest('.popover') ||
      this.plugin.app.workspace.getActiveViewOfType(MarkdownView) !== view
    )
      return;
    const patch: Progress = {};
    if (selection && this.prefs.cursor && view.getMode() === 'source') {
      const editor = view.editor as Editor & { cm?: { state: { selection?: { mainIndex: number } } } };
      const s = editor.listSelections()[editor.cm?.state.selection?.mainIndex ?? 0];
      if (s) patch.cursor = { from: s.anchor, to: s.head };
    }
    if (!selection && this.prefs.scroll && view.currentMode) patch.scroll = this.viewport(view);
    this.save(path, patch);
  }

  previewJump(view: MarkdownView, line: number) {
    if (!this.active || !view.file || !this.prefs.cursor) return;
    const p = { line, ch: 0 };
    const cursor = { from: p, to: p };
    this.previewSelections.set(view.leaf, cursor);
    this.save(view.file.path, { cursor });
  }

  branches(path: string) {
    return this.active && this.prefs.branches ? this.rows[path]?.expandedKeys : undefined;
  }

  save(path: string, patch: Progress) {
    if (!this.active || !isMarkdownPath(path)) return;
    const row = this.rows[path] || {};
    if (mergeProgress(row, patch, this.prefs)) {
      this.rows[path] = row;
      this.persist();
    }
  }
  move(path: string, next?: string) {
    if (!this.loaded) return;
    // Only files are direct keys. A renamed folder can have any extension.
    const converted = this.rows[path] && next && !isMarkdownPath(next);
    if (movePaths(this.rows, path, converted ? undefined : next)) this.persist();
  }
  private persist() {
    void this.queue.request(this.prefs.delay * 1000).catch(reportApplyError);
  }
  stop() {
    this.captureLast();
    this.stopped = true;
    this.unhook?.();
    void this.queue.stop().catch(reportApplyError);
  }
}
