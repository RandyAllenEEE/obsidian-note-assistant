// Adapted from Inline TOC 0.2.0. See licenses/Inline-TOC-MIT.txt.
import { ButtonComponent, Keymap, MarkdownRenderChild, setIcon, loadMathJax, renderMath, finishRenderMath } from 'obsidian';
import type { HoverParent, HoverPopover, MarkdownPostProcessorContext } from 'obsidian';
import { splitInlineMath, layout, numberLabel, optionsFromSettings, parseOptions, signature, type Heading, type TocItem, type TocOptions } from './logic';
import { t } from '../i18n/helpers';
import type { TocManager } from './manager';
import { resolveSectionLine } from './place';

// Keep the original text until MathJax is ready. Never render arbitrary embeds/links from a heading.
async function renderLabel(el: HTMLElement, text: string) {
  if (!text.includes('$')) return;
  const pieces = splitInlineMath(text);
  if (pieces.length < 3) return;
  try {
    await loadMathJax();
    if (!el.parentElement) return;
    const nodes = pieces.map((piece, i) => i % 2 ? renderMath(piece.slice(1, -1), false) : piece);
    el.replaceChildren(...nodes);
    await finishRenderMath();
  } catch {
    el.textContent = text;
  }
}

/** A live table of contents: re-reads the note's headings whenever Obsidian re-indexes the note. */
export class TocBlock extends MarkdownRenderChild implements HoverParent {
  hoverPopover: HoverPopover | null = null;
  id: number;
  path: string;
  /** Item elements in order, for the current-section highlight. */
  itemEls: { line: number; el: HTMLElement }[] = [];
  private nav: HTMLElement;
  private sig = '';
  private again: number | null = null;
  private retries = 0;
  private sectionLine?: number;
  private isSection = false;
  private active = -1;

  constructor(
    private plugin: TocManager,
    el: HTMLElement,
    private source: string,
    path: string,
    private ctx: MarkdownPostProcessorContext,
  ) {
    super(el);
    this.path = path;
    this.id = ++plugin.counter;
    this.nav = el.createEl('nav', { cls: 'na-inline-toc' });
  }

  onload() {
    this.plugin.attach(this);
    this.render();
    // Reading view may recycle a hidden block after lines were inserted above it.
    // Its getSectionInfo() only reflects the new document once it becomes visible.
    if (this.isSection) {
      const observer = new IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) this.render();
      });
      observer.observe(this.containerEl);
      this.register(() => observer.disconnect());
    }
  }

  syncPosition() {
    if (!this.isSection || !this.plugin.inlineEnabled) return;
    const line = this.blockLine();
    if (line !== undefined && line !== this.sectionLine) this.render();
  }

  onunload() {
    this.plugin.detach(this);
    if (this.again !== null) window.clearTimeout(this.again);
  }

  private blockLine(): number | undefined {
    return this.ctx.getSectionInfo(this.containerEl)?.lineStart;
  }

  private key(): string {
    return `${this.path}:${this.blockLine() ?? this.id}`;
  }

  render(force = false, indexedText?: string) {
    const nav = this.nav;
    const s = this.plugin.settings;
    if (!this.plugin.inlineEnabled) {
      this.paint('disabled', () => nav.createEl('pre', { text: this.source || t('settings.moduleDisabled') }), true);
      return;
    }
    const { opts, notes } = parseOptions(this.source, optionsFromSettings(s));
    this.isSection = opts.scope === 'section';
    const file = this.plugin.fileAt(this.path);
    const cache = file ? this.plugin.app.metadataCache.getFileCache(file) : null;
    nav.toggleClass('is-framed', s.framed);

    if (!file || (!cache && !file.path.endsWith('.md'))) {
      this.paint('unavailable', () => nav.createDiv({ cls: 'na-inline-toc-note', text: t('toc.block.unavailable') }), force);
      return;
    }
    const headings: Heading[] = (cache?.headings ?? []).map((h) => ({ level: h.level, raw: h.heading, line: h.position.start.line }));
    const section = this.ctx.getSectionInfo(this.containerEl);
    this.sectionLine = section?.lineStart;
    let line = this.sectionLine;
    if (this.isSection && cache?.sections) {
      const starts = cache.sections.filter(s => s.type === 'code').map(s => s.position.start.line);
      const text = indexedText ?? section?.text;
      if (text && starts.length) {
        const resolved = resolveSectionLine(text, starts, this.source, line);
        line = resolved ?? (line !== undefined && starts.includes(line) ? line : undefined);
      }
    }
    const result = layout(headings, opts, { ...this.plugin.renderCtx(file), blockLine: line });
    const allNotes = [...notes, ...result.notes];
    const sig = signature(result.items, opts) + JSON.stringify([allNotes, s.framed, s.math, line]);
    if (opts.scope === 'section' && line === undefined && this.again === null && this.retries++ < 5) {
      // The section position is only known once Obsidian has attached the block.
      this.again = window.setTimeout(() => {
        this.again = null;
        this.render();
      }, 60);
    }
    if (this.isSection && line === undefined) return;
    this.paint(sig, () => this.build(result.items, opts, allNotes), force);
  }

  private paint(sig: string, build: () => void, force: boolean) {
    if (!force && sig === this.sig) return;
    this.sig = sig;
    this.nav.empty();
    this.nav.removeClass('is-hidden', 'is-collapsed');
    this.itemEls = [];
    this.active = -1;
    build();
    this.plugin.queueActive();
  }

  private build(items: TocItem[], opts: TocOptions, notes: string[]) {
    const nav = this.nav;
    nav.removeClass('is-collapsed');
    nav.toggleClass('is-hidden', opts.hideWhenEmpty && items.length === 0);
    const key = this.key();
    const bodyId = `na-inline-toc-${this.id}-body`;
    const titleId = `na-inline-toc-${this.id}-title`;
    const collapsed = this.plugin.collapsed.get(key) ?? opts.collapsed;

    if (opts.title) {
      nav.setAttr('aria-labelledby', titleId);
      nav.removeAttribute('aria-label');
      const header = nav.createDiv({ cls: 'na-inline-toc-header' });
      const toggle = new ButtonComponent(header).setClass('na-inline-toc-toggle').setClass('clickable-icon').buttonEl;
      toggle.setAttr('aria-controls', bodyId);
      header.createSpan({ cls: 'na-inline-toc-title', text: opts.title, attr: { id: titleId } });
      const body = nav.createDiv({ cls: 'na-inline-toc-body', attr: { id: bodyId } });
      const apply = (c: boolean) => {
        nav.toggleClass('is-collapsed', c);
        body.hidden = c;
        toggle.setAttr('aria-expanded', String(!c));
        toggle.setAttr('aria-label', c ? t('toc.block.expand') : t('toc.block.collapse'));
        toggle.empty();
        setIcon(toggle, c ? 'chevron-right' : 'chevron-down');
        toggle.querySelector('svg')?.setAttr('aria-hidden', 'true');
      };
      apply(collapsed);
      toggle.addEventListener('click', () => {
        const next = !nav.hasClass('is-collapsed');
        this.plugin.collapsed.set(key, next);
        apply(next);
      });
      header.addEventListener('dblclick', (ev) => ev.preventDefault());
      this.fill(body, items, opts, notes);
    } else {
      nav.setAttr('aria-label', t('toc.block.label'));
      nav.removeAttribute('aria-labelledby');
      this.fill(nav.createDiv({ cls: 'na-inline-toc-body', attr: { id: bodyId } }), items, opts, notes);
    }
  }

  private fill(body: HTMLElement, items: TocItem[], opts: TocOptions, notes: string[]) {
    if (!items.length) body.createDiv({ cls: 'na-inline-toc-empty', text: t('toc.block.empty') });
    else if (opts.style === 'inline') {
      const p = body.createDiv({ cls: 'na-inline-toc-inline' });
      items.filter((it) => it.depth === 0).forEach((it, n) => {
        if (n) p.createSpan({ cls: 'na-inline-toc-sep', text: ' · ' });
        const li = p.createSpan({ cls: 'na-inline-toc-item', attr: { 'data-line': String(it.line) } });
        this.link(li, it, opts);
        this.itemEls.push({ line: it.line, el: li });
      });
    } else this.list(body, items, opts);
    for (const n of notes) body.createDiv({ cls: 'na-inline-toc-note', text: n });
  }

  private list(body: HTMLElement, items: TocItem[], opts: TocOptions) {
    const ordered = opts.style === 'numbered' && opts.format === '1.';
    const numbered = opts.style === 'numbered' && !ordered;
    const make = (p: HTMLElement) => p.createEl(ordered ? 'ol' : 'ul', { cls: ['na-inline-toc-list', ...(numbered ? ['is-numbered'] : []), ...(ordered ? ['is-ordered'] : [])] });
    const lists: HTMLElement[] = [make(body)];
    const lastLi: HTMLElement[] = [];
    const lastItem: TocItem[] = [];
    for (const it of items) {
      while (lists.length > it.depth + 1) lists.pop();
      while (lists.length < it.depth + 1) {
        const parentLi = lastLi[lists.length - 1];
        const parentItem = lastItem[lists.length - 1];
        const child = make(parentLi);
        this.foldButton(parentLi, child, parentItem);
        lists.push(child);
      }
      const li = lists[it.depth].createEl('li', { cls: 'na-inline-toc-item', attr: { 'data-line': String(it.line) } });
      lastLi[it.depth] = li;
      lastItem[it.depth] = it;
      if (numbered) li.createSpan({ cls: 'na-inline-toc-number', text: `${numberLabel(it, opts)} ` });
      this.link(li, it, opts);
      this.itemEls.push({ line: it.line, el: li });
    }
  }

  private foldButton(li: HTMLElement, child: HTMLElement, item: TocItem) {
    const key = `${this.path}:${item.line}`;
    const btn = new ButtonComponent(li).setClass('na-inline-toc-fold').setClass('clickable-icon').buttonEl;
    li.insertBefore(btn, li.firstChild);
    li.addClass('has-children');
    const apply = (folded: boolean) => {
      child.hidden = folded;
      li.toggleClass('is-folded', folded);
      btn.setAttr('aria-expanded', String(!folded));
      btn.setAttr('aria-label', `${folded ? t('toc.block.expand') : t('toc.block.collapse')} ${item.text}`);
      btn.empty();
      setIcon(btn, 'chevron-down');
      btn.querySelector('svg')?.setAttr('aria-hidden', 'true');
    };
    apply(this.plugin.folded.get(key) ?? false);
    btn.addEventListener('click', () => {
      const next = !child.hidden;
      this.plugin.folded.set(key, next);
      apply(next);
    });
  }

  private link(parent: HTMLElement, it: TocItem, opts: TocOptions) {
    if (!opts.links) {
      const label = parent.createSpan({ cls: 'na-inline-toc-link', text: it.text });
      if (this.plugin.settings.math) void renderLabel(label, it.text);
      return;
    }
    const a = parent.createEl('a', { cls: 'na-inline-toc-link', text: it.text, attr: { href: `#${it.target}`, 'data-line': String(it.line) } });
    if (this.plugin.settings.math) void renderLabel(a, it.text);
    a.addEventListener('mousedown', (ev) => ev.stopPropagation());
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      void this.plugin.goTo(this, it, Keymap.isModEvent(ev) !== false);
    });
    a.addEventListener('auxclick', (ev) => {
      if (ev.button !== 1) return;
      ev.preventDefault();
      void this.plugin.goTo(this, it, true);
    });
    a.addEventListener('mouseover', (ev) => {
      this.plugin.app.workspace.trigger('hover-link', {
        event: ev,
        source: 'note-assistant-toc',
        hoverParent: this,
        targetEl: a,
        linktext: `${this.path}#${it.target}`,
        sourcePath: this.path,
      });
    });
  }

  /** Marks the item of the section the reader is in. */
  setActive(index: number) {
    if (index === this.active) return;
    for (const i of [this.active, index]) {
      const el = this.itemEls[i]?.el;
      if (!el) continue;
      const on = i === index;
      el.toggleClass('is-active', on);
      const link = el.querySelector('.na-inline-toc-link');
      if (on) link?.setAttr('aria-current', 'location');
      else link?.removeAttribute('aria-current');
    }
    this.active = index;
  }
}
