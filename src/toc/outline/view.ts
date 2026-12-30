import type { EditorView } from '@codemirror/view';
import type { HoverPopover, TooltipPlacement } from 'obsidian';
import {
  Component,
  ExtraButtonComponent,
  FileView,
  ItemView,
  MarkdownRenderer,
  MarkdownView,
  Menu,
  Notice,
  Platform,
  Scope,
  SearchComponent,
  setIcon,
  setTooltip,
  type TFile,
  type WorkspaceLeaf,
} from 'obsidian';
import type { OutlineManager } from './manager';
import { t, type TranslationKey } from '../../i18n/helpers';
import { activeIndex } from '../active';
import { linkTarget } from '../headings';
import { buildTree, expandToHeading, markdownRows, reconcile, visibleRows, type Branch, type Entry } from '../core/tree';
import { calculateHeadingNumbering, stringifyHeaders } from '../core/copy';
import { section, type Drop, type Operation } from '../core/sections';
import { editSection } from './edit';
import { PdfNav, type PdfFile } from './pdf';
import { OutlineLevels } from './levels';
import { labelControl } from './labels';
import { BasesNav, type BasesFileView } from './bases';
import { CanvasNav, type CanvasFile } from './canvas';

export const VIEW = 'note-assistant-outline';
export function report(error: unknown) {
  console.error('Note Assistant outline', error);
  new Notice(t('outline.failed'));
}
type Nav = CanvasNav | PdfNav | BasesNav;
export class OutlineView extends ItemView {
  target?: FileView;
  file?: TFile | null;
  hoverPopover: HoverPopover | null = null;
  private path = '';
  private nav?: Nav;
  private renderers?: Component;
  private rev = 0;
  private source = '';
  private viewData?: string;
  private tree: Branch[] = [];
  private visible: Branch[] = [];
  private lines: number[] = [];
  private numbers: string[] = [];
  private expanded = new Set<number>();
  private level = 0;
  private initial = 0;
  private current = -1;
  private selected = -1;
  private matches: number[] = [];
  private openRows = new Set<number>();
  private searchFolds = new Map<number, boolean>();
  private searchLevel?: number;
  private beforeSearch = 0;
  private pendingLocate = false;
  private endButton: ExtraButtonComponent;
  private locateButton: ExtraButtonComponent;
  private query = '';
  private search?: SearchComponent;
  private levels: OutlineLevels;
  private levelCounts = new Map<number, number>();
  private results: HTMLElement;
  private count: HTMLElement;
  private list: HTMLElement;
  private nodes = new Map<number, HTMLElement>();
  private frame = 0;
  private timer = 0;
  private byCursor = false;
  private initialTrack = false;
  private drag?: Branch;
  private hovering?: { row: Branch; el: HTMLElement; event: MouseEvent; shown: boolean };
  private lastKey = '';
  private lastTime = 0;
  private get plugin() {
    return this.manager.plugin;
  }
  private get config() {
    return this.plugin.settings.outline;
  }
  private get md() {
    return this.target?.getViewType() === 'markdown' && this.target instanceof MarkdownView;
  }
  private get editable() {
    return this.md || this.target?.getViewType() === 'kanban';
  }
  constructor(leaf: WorkspaceLeaf, readonly manager: OutlineManager) {
    super(leaf);
    this.scope = new Scope(this.app.scope);
  }
  getViewType() {
    return VIEW;
  }
  getDisplayText() {
    return t('outline.enabled');
  }
  getIcon() {
    return 'list-tree';
  }
  onPaneMenu(menu: Menu, source: string) {
    super.onPaneMenu(menu, source);
    if (this.md || this.nav instanceof PdfNav)
      menu.addItem((item) => item.setIcon('locate-fixed').setTitle(t('outline.locate'))
        .onClick(() => this.command('locate')));
  }
  async onOpen() {
    this.registerDomEvent(this.containerEl.ownerDocument, 'keydown', (e) => {
      if (!e.isComposing && !e.repeat) this.preview(e);
    });
    this.registerEvent(this.leaf.on('group-change', () => this.bind(this.manager.target(this.leaf))));
    this.configure();
  }
  async onClose() {
    this.release();
  }
  private release() {
    this.rev++;
    if (this.nav) this.removeChild(this.nav);
    if (this.renderers) this.removeChild(this.renderers);
    this.nav = undefined;
    this.renderers = undefined;
    window.cancelAnimationFrame(this.frame);
    window.clearTimeout(this.timer);
    this.frame = this.timer = 0;
    this.target = undefined;
    this.file = undefined;
    this.tree = [];
    this.levelCounts.clear();
    this.pendingLocate = false;
    this.initialTrack = this.byCursor = false;
    this.visible = [];
    this.lines = [];
    this.source = '';
    this.viewData = undefined;
    this.current = this.selected = -1;
    this.beforeSearch = 0;
    this.searchLevel = undefined;
    this.searchFolds.clear();
    this.matches = [];
    this.drag = undefined;
    this.hovering = undefined;
    this.nodes.clear();
  }
  configure() {
    const el = this.contentEl,
      c = this.config;
    this.release();
    el.empty();
    el.addClass('na-outline');
    el.toggleClass('na-ellipsis', c.ellipsis);
    el.toggleClass('na-rainbow', c.rainbow);
    el.toggleClass('na-accent', c.accent);
    const vars: Record<string, string> = {
      font: c.font,
      size: c.size,
      height: c.height,
      weight: c.weight,
      gap: c.gap,
      light: c.light,
      dark: c.dark,
    };
    for (const key of Object.keys(c))
      if (/^(day|night|guide)\d$/.test(key)) vars[key] = String(c[key as keyof typeof c]);
    for (const [k, v] of Object.entries(vars)) {
      const unit = /^\d+(\.\d+)?$/.test(v) && ['size', 'gap'].includes(k) ? 'px' : '';
      el.style.setProperty('--na-' + k, v + unit);
    }
    this.search = undefined;
    if (!c.search || !c.keep) this.query = '';
    const bar = el.createDiv('na-outline-tools');
    this.endButton = new ExtraButtonComponent(bar)
      .setIcon('arrow-down-to-line')
      .setTooltip(t('outline.end'))
      .onClick(() => {
        const v = this.target;
        if (v instanceof MarkdownView && v.file === this.file) {
          this.app.workspace.setActiveLeaf(v.leaf, { focus: true });
          this.plugin.tocManager.jump(v, v.editor.lastLine(), true);
        }
      });
    new ExtraButtonComponent(bar)
      .setIcon('rotate-ccw')
      .setTooltip(t('outline.resetHint'))
      .onClick(() => this.command('reset'));
    this.locateButton = new ExtraButtonComponent(bar)
      .setIcon('locate-fixed')
      .setTooltip(t('outline.locate'))
      .onClick(() => this.command('locate'));
    this.levels = new OutlineLevels(
      (c.search && c.slider ? el : bar).createDiv('na-outline-level'),
      c.slider,
      () => this.setLevel(this.openRows.size ? 0 : Infinity),
      (level) => this.setLevel(level)
    );
    if (c.search) {
      const search = (this.search = new SearchComponent(bar.createDiv('na-outline-search')));
      search
        .setPlaceholder(t('outline.searchHint'))
        .setValue(this.query)
        .onChange((value) => this.updateSearch(value));
      labelControl(search.inputEl, t('outline.find'));
      search.inputEl.onkeydown = (e) => this.searchKey(e);
    }
    this.results = el.createDiv('na-outline-results');
    new ExtraButtonComponent(this.results)
      .setIcon('chevron-up')
      .setTooltip(t('outline.previousMatch'))
      .onClick(() => this.moveMatch(-1));
    new ExtraButtonComponent(this.results)
      .setIcon('chevron-down')
      .setTooltip(t('outline.nextMatch'))
      .onClick(() => this.moveMatch(1));
    this.count = this.results.createSpan({ attr: { role: 'status' } });
    this.list = el.createDiv({
      cls: 'na-outline-tree',
      attr: { role: 'tree', tabindex: '0' },
    });
    labelControl(this.list, t('outline.enabled'));
    this.list.onkeydown = (e) => this.key(e);
    this.bind(this.manager.target(this.leaf), true);
  }
  bind(view?: FileView, force = false) {
    if (!this.list || !this.manager.enabled) return;
    const data = view instanceof MarkdownView ? view.data : undefined;
    if (!force && this.target === view && this.file === view?.file && this.path === (view?.file?.path || '')) {
      // A new leaf can announce the file before its editor is populated.
      // The next workspace event has the same view and file but new text.
      if (this.md && data !== this.viewData) {
        const firstLoad = this.viewData == null;
        this.viewData = data;
        this.reload().catch(report);
        // The cached outline may already match, but its first viewport was empty.
        if (firstLoad) this.track(false, true);
      }
      return;
    }
    // A reused leaf can still contain the previous document during a layout change.
    const previousText = this.target === view && this.file !== view?.file && data === this.viewData;
    this.release();
    this.target = view;
    this.file = view?.file;
    this.viewData = data;
    this.endButton.extraSettingsEl.toggle(this.md);
    this.locateButton.extraSettingsEl.toggle(this.md || view?.getViewType() === 'pdf');
    this.path = this.file?.path || '';
    if (!this.config.keep) {
      this.query = '';
      this.search?.setValue('');
    }
    this.list.scrollTop = 0;
    this.initial = this.level = this.defaultLevel();
    this.render();
    if (!view || !this.file) return;
    const refresh = () => this.schedule();
    switch (view.getViewType()) {
      case 'canvas':
        this.nav = new CanvasNav(view as CanvasFile, this.config, refresh);
        break;
      case 'bases':
        this.nav = new BasesNav(view as BasesFileView, this.config, refresh);
        break;
      case 'pdf':
        this.nav = new PdfNav(view as PdfFile, refresh, (i) => {
          this.highlight(i);
          if (this.pendingLocate && this.tree[i]) {
            this.pendingLocate = false;
            this.command('locate');
          }
        });
        break;
      case 'markdown':
      case 'kanban':
        break;
      default:
        return;
    }
    if (this.nav) this.addChild(this.nav);
    this.reload(previousText).catch(report);
  }
  private defaultLevel() {
    const value =
      this.file && this.app.metadataCache.getFileCache(this.file)?.frontmatter?.['qo-default-level'];
    return Number.isInteger(value) && value >= 0 && value <= 5 ? (value as number) : this.config.level;
  }
  schedule() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.reload().catch(report), 100);
  }
  private async reload(previousText = false) {
    const view = this.target,
      file = this.file,
      rev = ++this.rev;
    if (!view || !file || view.file !== file) return;
    let source = '';
    let rows: Entry[] | undefined;
    if (this.nav) rows = await this.nav.getHeaders();
    else if (this.editable) {
      // An empty string is a valid unsaved note. Only fall back to the file
      // while the editor is uninitialized or still holds the previous file.
      const live = this.md && view instanceof MarkdownView && view.getMode() === 'source';
      source = live && view.data != null && !previousText
        ? view.editor.getValue()
        : await this.app.vault.cachedRead(file);
    } else return;
    if (rev !== this.rev || view.file !== file) return;
    const initial = this.defaultLevel();
    const sameDefault = this.initial === initial;
    if (!rows) {
      if (sameDefault && source === this.source) return;
      rows = markdownRows(source);
    }
    this.source = source;
    if (!sameDefault) this.initial = this.level = initial;
    if (
      sameDefault &&
      this.tree.length === rows.length &&
      rows.every((r, i) => {
        const old = this.tree[i];
        return (
          old.title === r.title &&
          old.level === r.level &&
          old.line === r.line &&
          old.dest === r.dest &&
          old.id === r.id &&
          old.row === r.row
        );
      })
    )
      return;
    const previous = this.tree.length && sameDefault ? this.tree : undefined;
    const saved = previous ? this.keys() : this.md ? this.plugin.position.branches(this.path) : undefined;
    this.tree = buildTree(rows);
    this.levelCounts.clear();
    for (const { level } of rows) this.levelCounts.set(level, (this.levelCounts.get(level) ?? 0) + 1);
    this.searchFolds.clear();
    this.expanded = reconcile(this.tree, this.level, saved, previous);
    this.lines = rows.map((r) => r.line ?? 0);
    this.numbers = calculateHeadingNumbering(rows);
    if (previous && this.md && this.tree.length && saved?.join('\n') !== this.keys().join('\n')) this.save();
    this.selected = this.current = -1;
    this.render();
    if (this.md) this.track(false, true);
  }
  private keys() {
    return [...this.expanded].map((i) => this.tree[i].key);
  }
  private save() {
    if (this.md && this.tree.length) this.plugin.position.save(this.path, { expandedKeys: this.keys() });
  }
  private get displayedLevel() {
    return Math.min(5, this.searchLevel ?? this.level);
  }
  private updateLevelBar(branches: Set<number>) {
    const level = this.displayedLevel;
    const mixed = this.visible.some(
      (r) => branches.has(r.index) && this.openRows.has(r.index) !== (r.level <= level)
    );
    const count = this.levelCounts.get(level) ?? 0;
    const unit = this.md
      ? count === 1 ? 'outline.singleHeading' : 'outline.expandLevel'
      : count === 1 ? 'outline.singleItem' : 'outline.bookmarkLevel';
    const text = level ? t(unit, { level, count }) : t('outline.folded');
    this.levels.update({
      visible: branches.size > 0 || (!!this.query && this.tree.some((row) => row.parent >= 0)),
      enabled: branches.size > 0,
      expanded: this.openRows.size > 0,
      searching: !!this.query,
      level, mixed, text,
    });
  }
  private setLevel(level: number) {
    // The all-branches action also covers PDF bookmarks beyond level five.
    const depth = level === Infinity ? Infinity : Math.max(0, Math.min(5, level));
    if (this.query) {
      this.searchLevel = depth;
      this.searchFolds.clear();
    } else {
      this.level = Math.min(5, depth);
      this.expanded = reconcile(this.tree, depth);
      this.save();
    }
    this.render();
    if (this.config.track && !this.query) this.scrollTo(this.current);
    else if (this.query && !this.levels.adjusting) this.search?.inputEl.focus({ preventScroll: true });
  }
  private toggle(rows: Branch[], open: boolean) {
    for (const row of rows)
      if (row.end > row.index + 1) {
        if (this.query) this.searchFolds.set(row.index, open);
        else if (open) this.expanded.add(row.index);
        else this.expanded.delete(row.index);
      }
    if (!this.query) this.save();
    this.render();
  }
  private updateSearch(value: string) {
    if (this.query === value) return;
    if (!this.query) this.beforeSearch = this.list.scrollTop;
    this.searchLevel = undefined;
    this.searchFolds.clear();
    this.selected = -1;
    this.query = value;
    this.render();
    if (value) {
      this.list.scrollTop = 0;
      if (this.matches.length) this.scrollTo(this.matches[0]);
    } else this.list.scrollTop = this.beforeSearch;
  }
  private clearSearch() {
    this.search?.setValue('');
    this.updateSearch('');
  }
  private searchKey(e: KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (this.query) this.clearSearch();
      else if (this.target) this.app.workspace.setActiveLeaf(this.target.leaf, { focus: true });
    } else if (e.key === 'Enter') {
      if (!this.query || this.matches.length) this.focusTree();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (this.query) this.moveMatch(e.key === 'ArrowDown' ? 1 : -1);
      else this.focusTree();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }
  private moveMatch(direction: number) {
    const n = this.matches.length;
    if (!n) return;
    const i = this.matches.indexOf(this.selected);
    this.selected = this.matches[i < 0 ? (direction > 0 ? 0 : n - 1) : (i + direction + n) % n];
    this.revealMatch(this.selected);
    this.mark();
    this.search?.inputEl.focus({ preventScroll: true });
    this.scrollTo(this.selected);
  }
  private revealMatch(index: number) {
    if (this.tree[index] && !this.nodes.has(index)) {
      for (let p = this.tree[index].parent; p >= 0; p = this.tree[p].parent)
        this.searchFolds.set(p, true);
      this.render();
    }
  }
  command(key: string) {
    switch (key) {
      case 'locate':
        void this.locate().catch(report);
        break;
      case 'reset':
        this.selected = -1;
        this.clearSearch();
        this.setLevel(this.initial);
        this.list.scrollTop = 0;
        break;
      case 'tree':
        this.focusTree();
        break;
      case 'find':
        if (this.search) this.search.inputEl.focus();
        else this.focusTree();
        break;
      case 'increase':
        this.setLevel(this.displayedLevel + 1);
        break;
      case 'decrease':
        this.setLevel(this.displayedLevel - 1);
        break;
      case 'copy':
        this.copy(this.tree);
        break;
    }
  }
  track(cursor: boolean, initial = false) {
    this.byCursor ||= cursor;
    this.initialTrack ||= initial;
    if (this.frame) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      const v = this.target,
        useCursor = this.byCursor && this.config.cursorMode;
      this.byCursor = false;
      const first = this.initialTrack;
      this.initialTrack = false;
      if (!(v instanceof MarkdownView) || !v.file || v.file !== this.file || !this.lines.length) return;
      this.highlight(this.readingIndex(v, useCursor), first ? 'initial' : 'follow');
    });
  }
  private readingIndex(v: MarkdownView, useCursor: boolean) {
    let line = v.currentMode.getScroll();
    if (v.getMode() === 'source') {
      const editor = v.editor;
      const cm = (editor as typeof editor & { cm?: EditorView }).cm;
      if (useCursor) line = editor.getCursor().line;
      else if (cm) {
        const rect = cm.scrollDOM.getBoundingClientRect();
        const block = cm.lineBlockAtHeight(rect.top + rect.height / 2 - cm.documentTop);
        line = cm.state.doc.lineAt(block.from).number - 1;
      }
    } else {
      const container = v.contentEl.querySelector('.markdown-preview-view');
      const rect = container?.getBoundingClientRect();
      const renderer = (
        v.previewMode as unknown as {
          renderer?: { getSectionForElement?: (el: Element) => { start?: { line: number } } };
        }
      ).renderer;
      if (rect && container)
        for (const el of container.querySelectorAll('.markdown-preview-sizer>div[class|=el]')) {
          if (el.getBoundingClientRect().top > rect.top + rect.height / 2) break;
          line = renderer?.getSectionForElement?.(el)?.start?.line ?? line;
        }
    }
    return activeIndex(this.lines, line);
  }
  private async locate() {
    const view = this.target, file = this.file;
    if (!view || !file || view.file !== file) return;
    let index = this.current;
    if (this.md && view instanceof MarkdownView) {
      // An edit can precede the debounced outline refresh.
      if (!this.tree.length || (view.getMode() === 'source' && this.source !== view.editor.getValue())) {
        await this.reload();
        if (this.target !== view || view.file !== file || this.file !== file) return;
      }
      index = this.readingIndex(view, false);
    } else if (this.nav instanceof PdfNav) {
      if (!this.tree.length) this.pendingLocate = true;
    } else return;
    if (!this.tree[index]) return;
    this.clearSearch();
    this.selected = index;
    this.highlight(index, 'locate');
  }
  private highlight(index: number, reason: 'initial' | 'follow' | 'locate' | 'jump' = 'follow') {
    if ((reason === 'follow' && this.current === index) || (!this.tree[index] && index !== -1)) return;
    this.current = index;
    const mode = reason === 'locate' ? 'only' : this.config.expand;
    if (reason !== 'initial' && index >= 0 && mode !== 'off' && !this.query) {
      const base =
        mode === 'only' ? this.expanded : reconcile(this.tree, mode === 'default' ? this.initial : this.level);
      const next = expandToHeading(this.tree, index, base);
      if (next.size !== this.expanded.size || [...next].some((i) => !this.expanded.has(i))) {
        this.expanded = next;
        this.save();
        this.render();
      }
    }
    this.mark();
    if (reason === 'locate' || (this.config.track && !this.query && !this.list.matches(':focus')))
      this.scrollTo(index, true);
  }
  private render() {
    const { visible, hits, invalid, branches, open } = visibleRows(
      this.tree,
      this.expanded,
      this.query,
      this.config.regex,
      this.config.filter,
      this.searchFolds,
      this.searchLevel
    );
    this.visible = visible;
    this.openRows = open;
    this.matches = [...hits.keys()];
    this.results.toggle(!!hits.size);
    this.updateLevelBar(branches);
    if (this.renderers) this.removeChild(this.renderers);
    this.renderers = this.addChild(new Component());
    this.nodes.clear();
    const frag = this.list.ownerDocument.createDocumentFragment();
    if (invalid || !visible.length)
      frag.createDiv({
        cls: 'na-outline-empty',
        text: t(invalid ? 'outline.invalidRegex' : this.query ? 'outline.noMatches' : 'outline.empty'),
      });
    for (const r of visible) {
      const i = r.index,
        c = this.config;
      const el = frag.createDiv({
        cls: 'na-outline-row',
        attr: { role: 'treeitem', 'aria-level': r.depth + 1, 'data-index': i },
      });
      this.nodes.set(i, el);
      el.style.setProperty('--depth', String(r.depth));
      const depth = Math.min(6, r.level);
      if (c.custom) {
        el.style.setProperty('--day', 'var(--na-day' + depth + ')');
        el.style.setProperty('--night', 'var(--na-night' + depth + ')');
      }
      for (let d = 0; d < r.depth; d++) {
        const guide = el.createSpan({ cls: 'na-outline-guide' });
        guide.style.setProperty('--d', String(d));
        guide.style.setProperty('--guide', 'var(--na-guide' + (1 + (d % 5)) + ')');
      }
      const arrow = el.createSpan({ cls: 'na-outline-arrow' });
      if (branches.has(i)) {
        const expanded = open.has(i);
        el.setAttribute('aria-expanded', String(expanded));
        setIcon(arrow, expanded ? 'chevron-down' : 'chevron-right');
        arrow.onclick = (e) => {
          e.stopPropagation();
          this.selected = i;
          this.toggle([r], !expanded);
        };
      }
      if (r.icon || c.prefix === 'icon')
        setIcon(el.createSpan({ cls: 'na-outline-prefix' }), r.icon || 'heading-' + depth);
      else if (c.prefix === 'number') el.createSpan({ cls: 'na-outline-prefix', text: this.numbers[i] });
      const label = el.createSpan({ cls: 'na-outline-label' });
      if (c.bidi === 'text') label.dir = 'auto';
      const hit = hits.get(i);
      if (hit) {
        label.appendText(r.label.slice(0, hit.index));
        label.createEl('mark', { text: hit[0] });
        label.appendText(r.label.slice(hit.index + hit[0].length));
      } else if (c.markdown && r.line != null && /[*_=$~^#\[<\x60]/.test(r.title)) {
        const text = r.title
          .replace(/\[\^[^\]]+\]|\s+\^[\w-]+$/g, '')
          .replace(/!\[/g, '[')
          .replace(/<(img|audio|video|iframe|object|embed)\b/gi, '&lt;$1');
        void MarkdownRenderer.render(this.app, text, label, this.path, this.renderers).catch(() =>
          label.setText(r.label)
        );
      } else label.setText(c.markdown && r.line != null ? r.label : r.title);
      if (c.ellipsis) setTooltip(el, r.title, { placement: c.direction as TooltipPlacement });
      el.onclick = (e) => {
        e.preventDefault();
        this.jump(r, this.target?.getViewType() !== 'canvas');
      };
      el.oncontextmenu = (e) => {
        e.preventDefault();
        this.menu(e, r);
      };
      if (this.editable) {
        el.onmouseenter = (e) => {
          this.hovering = { row: r, el, event: e, shown: false };
          this.preview(e);
        };
        el.onmouseleave = () => {
          this.hovering = undefined;
        };
        if (this.md && c.drag) this.enableDrag(el, r);
      }
    }
    this.list.replaceChildren(frag);
    this.mark();
  }
  private preview(e: KeyboardEvent | MouseEvent) {
    const hover = this.hovering,
      key = this.config.preview;
    if (
      !hover ||
      hover.shown ||
      !hover.el.isConnected ||
      key === 'off' ||
      !(key === 'ctrl' ? e.ctrlKey : key === 'alt' ? e.altKey : e.metaKey)
    )
      return;
    hover.shown = true;
    this.app.workspace.trigger('hover-link', {
      event: hover.event,
      source: VIEW,
      hoverParent: this,
      targetEl: hover.el,
      linktext: this.path + '#' + linkTarget(hover.row.title),
      sourcePath: this.path,
    });
  }
  private mark() {
    this.locateButton.setDisabled(!this.tree[this.current]);
    if (this.query) {
      const count = this.matches.length, index = this.matches.indexOf(this.selected) + 1;
      this.count.setText(index ? t('outline.matchIndex', { index, count }) :
        t(count === 1 ? 'outline.singleMatch' : 'outline.matches', { count }));
    }
    this.list
      .querySelectorAll('.is-active,.is-selected')
      .forEach((el) => el.removeClass('is-active', 'is-selected'));
    let active = this.current;
    while (active >= 0 && this.tree[active] && !this.nodes.has(active)) active = this.tree[active].parent;
    this.nodes.get(active)?.addClass('is-active');
    this.nodes.get(this.selected)?.addClass('is-selected');
    this.list.toggleClass('is-searching', !!this.query);
  }
  private scrollTo(index: number, center = false) {
    while (index >= 0 && this.tree[index] && !this.nodes.has(index)) index = this.tree[index].parent;
    const node = this.nodes.get(index);
    if (!node) return;
    if (center) {
      const row = node.getBoundingClientRect(), box = this.list.getBoundingClientRect();
      this.list.scrollTop += (row.top + row.bottom - box.top - box.bottom) / 2;
    } else node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  private focusTree() {
    let i = this.current;
    if (this.query) {
      i = this.matches.includes(this.selected) ? this.selected : this.matches[0] ?? -1;
      this.revealMatch(i);
    }
    this.list.focus({ preventScroll: true });
    while (i >= 0 && this.tree[i] && !this.nodes.has(i)) i = this.tree[i].parent;
    this.selected = this.nodes.has(i) ? i : this.visible[0]?.index ?? -1;
    this.mark();
    this.scrollTo(this.selected);
  }
  private key(e: KeyboardEvent) {
    if (e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    const key = e.key === 'Z' ? 'z' : e.key,
      prev = Date.now() - this.lastTime < 500 ? this.lastKey : '';
    this.lastTime = Date.now();
    this.lastKey = key;
    if (this.query && !this.matches.length && (key === 'Enter' || key === ' ')) return;
    const at = this.visible.findIndex((r) => r.index === this.selected);
    const r = this.visible[at] || this.visible[0];
    if (key === 'Escape') {
      if (this.query) {
        this.clearSearch();
        this.search?.inputEl.focus();
      } else if (this.target) this.app.workspace.setActiveLeaf(this.target.leaf, { focus: true });
    } else if (key === '/') this.search?.inputEl.focus();
    else if (!r) return;
    else if (key === 'Enter' || key === ' ') {
      this.jump(r, key === 'Enter');
    } else if (key === 'j' || key === 'ArrowDown') this.selected = (this.visible[at + 1] || r).index;
    else if (key === 'k' || key === 'ArrowUp') this.selected = (this.visible[at - 1] || r).index;
    else if (key === 'h' || key === 'ArrowLeft') {
      if (this.openRows.has(r.index)) this.toggle([r], false);
      else if (r.parent >= 0) this.selected = r.parent;
    } else if (key === 'l' || key === 'ArrowRight') {
      if (this.openRows.has(r.index)) this.selected = (this.visible[at + 1] || r).index;
      else this.toggle([r], true);
    } else if (key === 'g') {
      if (prev === 'g') this.selected = this.visible[0].index;
    } else if (key === 'G') this.selected = this.visible[this.visible.length - 1].index;
    else if (key === 'z') {
      if (prev === 'z') this.scrollTo(this.selected, true);
    } else return;
    e.preventDefault();
    e.stopPropagation();
    this.mark();
    this.scrollTo(this.selected);
  }
  private jump(r: Branch, focus: boolean) {
    const v = this.target;
    if (!v || v.file !== this.file || r !== this.tree[r.index]) return;
    if (
      this.md &&
      v instanceof MarkdownView &&
      v.getMode() === 'source' &&
      this.source !== v.editor.getValue()
    ) {
      this.schedule();
      new Notice(t('outline.unsafe'));
      return;
    }
    if (focus && this.query) {
      for (let i = r.parent; i >= 0; i = this.tree[i].parent) this.expanded.add(i);
      this.save();
      this.clearSearch();
      this.scrollTo(r.index);
    }
    this.selected = r.index;
    if (this.md || this.nav instanceof PdfNav) this.highlight(r.index, 'jump');
    else {
      this.current = r.index;
      this.mark();
    }
    try {
      if (focus) this.app.workspace.setActiveLeaf(v.leaf, { focus: true });
      if (this.nav instanceof CanvasNav) this.nav.jump(r, focus);
      else if (this.nav) this.nav.jump(r);
      else if (this.md && v instanceof MarkdownView && r.line != null)
        this.plugin.tocManager.jump(v, r.line, focus);
      else if (v.getViewType() === 'kanban') {
        const lane = v.contentEl.querySelectorAll('.kanban-plugin__lane-wrapper')[r.index];
        if (lane) lane.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
        else new Notice(t('outline.unavailable'));
      }
      if (!focus) this.list.focus({ preventScroll: true });
      if (Platform.isMobile && focus) {
        this.app.workspace.rightSplit.collapse();
        this.app.workspace.leftSplit.collapse();
      }
    } catch (e) {
      report(e);
    }
  }
  private copy(rows: Entry[] | string) {
    const text = typeof rows === 'string' ? rows : stringifyHeaders(rows, this.config.format).join('\n');
    void navigator.clipboard
      .writeText(text)
      .then(() => new Notice(t('outline.copied')))
      .catch(report);
  }
  private edit(row: Branch, op: Operation, dest?: Branch) {
    const target = this.target,
      source = this.source,
      path = this.path;
    if (!target || !this.editable || this.tree[row.index] !== row) return;
    void editSection(
      this.plugin,
      target,
      source,
      row,
      op,
      () => this.target === target && this.path === path && this.manager.enabled && this.source === source,
      dest
    )
      .then(() => this.schedule())
      .catch(report);
  }
  private menu(e: MouseEvent, row: Branch) {
    const menu = new Menu();
    const add = (name: string, icon: string, action: () => void) =>
      menu.addItem((item) =>
        item
          .setTitle(t(('outline.' + name) as TranslationKey))
          .setIcon(icon)
          .onClick(action)
      );
    const children = this.tree.slice(row.index, row.end),
      peers = this.tree.filter((r) => r.parent === row.parent);
    const current = (fn: () => void) => () => {
      if (this.tree[row.index] === row) fn();
    };
    if (this.nodes.get(row.index)?.hasAttribute('aria-expanded')) {
      const open = this.openRows.has(row.index);
      add(open ? 'closeAll' : 'openAll', open ? 'fold-vertical' : 'unfold-vertical',
        current(() => this.toggle(children, !open)));
    }
    add(
      'openPeers',
      'chevrons-down',
      current(() => this.toggle(peers, true))
    );
    add(
      'closePeers',
      'chevrons-up',
      current(() => this.toggle(peers, false))
    );
    if (this.md || this.nav instanceof PdfNav)
      add('locate', 'locate-fixed', current(() => this.command('locate')));
    menu.addSeparator();
    const formatted = stringifyHeaders(this.tree, this.config.format);
    const subset = (rows: Branch[]) =>
      rows.map((node) => formatted[node.index].slice(row.level - 1)).join('\n');
    add('one', 'copy', () => this.copy(row.title));
    add('peers', 'copy', () => this.copy(subset(peers.filter((p) => p.level === row.level))));
    add('subtree', 'list-tree', () => this.copy(subset(children)));
    if (this.editable && this.file) {
      const link = this.app.fileManager.generateMarkdownLink(this.file, this.path, '#' + linkTarget(row.title));
      add('link', 'link', () => this.copy(link));
      add(
        'section',
        'text',
        current(() => {
          const { from, to } = section(this.source, this.tree, row);
          this.copy(this.source.slice(from, to));
        })
      );
      menu.addSeparator();
      for (const op of ['up', 'down', 'upAll', 'downAll', 'rename', 'remove'] as const) {
        add(
          op,
          {
            up: 'arrow-up',
            down: 'arrow-down',
            upAll: 'chevrons-up',
            downAll: 'chevrons-down',
            rename: 'pencil',
            remove: 'trash',
          }[op],
          () => this.edit(row, op)
        );
      }
    }
    menu.showAtMouseEvent(e);
  }
  private enableDrag(el: HTMLElement, row: Branch) {
    el.draggable = true;
    el.ondragstart = (e) => {
      this.drag = row;
      e.dataTransfer?.setData('text/plain', row.title);
      const app = this.app as typeof this.app & {
        dragManager?: { onDragStart?: (e: DragEvent, info: object) => void };
      };
      app.dragManager?.onDragStart?.(e, {
        source: 'outline',
        type: 'heading',
        icon: 'heading-glyph',
        title: row.title,
        heading: row,
        file: this.file,
      });
    };
    const position = (e: DragEvent): Drop => {
      const box = el.getBoundingClientRect();
      const ratio = (e.clientY - box.top) / box.height;
      return ratio < 0.25 ? 'before' : ratio > 0.75 ? 'after' : 'inside';
    };
    el.ondragover = (e) => {
      if (!this.drag || this.drag === row) return;
      e.preventDefault();
      el.dataset.drop = position(e);
    };
    el.ondragleave = () => delete el.dataset.drop;
    el.ondragend = () => {
      this.drag = undefined;
      delete el.dataset.drop;
    };
    el.ondrop = (e) => {
      const from = this.drag;
      if (!from) return;
      e.preventDefault();
      e.stopPropagation();
      delete el.dataset.drop;
      this.drag = undefined;
      this.edit(from, position(e), row);
    };
  }
}
