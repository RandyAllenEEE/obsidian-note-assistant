import { maskLines, parseHeadings } from './headings';
import type { Heading } from './headings';
import { layout, type LayoutContext } from './layout';
import { toMarkdown } from './markdown';
import type { MarkdownStyle } from './markdown';
import { CLOSE_MARK, compilePattern, markerLine, parseMarker } from './options';
import { t } from '../i18n/helpers';
import type { TocOptions } from './options';

export interface MarkedBlock {
  /** Lines of the opening and closing markers (zero-based). */
  openLine: number;
  closeLine: number;
  opts: TocOptions;
  notes: string[];
}

export interface Pos {
  line: number;
  ch: number;
}

export interface Change {
  from: Pos;
  to: Pos;
  text: string;
}

/** Complete marked blocks outside code, plus the lines of opening markers that never close. */
export function findMarkedBlocks(text: string): { blocks: MarkedBlock[]; orphans: number[] } {
  const lines = text.split('\n');
  const mask = maskLines(lines);
  const blocks: MarkedBlock[] = [];
  const orphans: number[] = [];
  let open: { line: number; opts: TocOptions; notes: string[] } | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (mask[i]) continue;
    const line = lines[i].replace(/\r$/, '');
    const marker = parseMarker(line);
    if (marker) {
      if (open) orphans.push(open.line);
      open = { line: i, ...marker };
    } else if (open && line.trim() === CLOSE_MARK) {
      blocks.push({ openLine: open.line, closeLine: i, opts: open.opts, notes: open.notes });
      open = null;
    }
  }
  if (open) orphans.push(open.line);
  return { blocks, orphans };
}

export interface RenderContext extends Pick<LayoutContext, 'headingSettings'> {
  stripNumbers: boolean;
  style: MarkdownStyle;
}

/** Markers plus the Markdown between them. */
export function renderMarkedBlock(
  headings: Heading[],
  opts: TocOptions,
  ctx: RenderContext,
  blockLine?: number,
): { text: string; warnings: string[] } {
  const { items, notes } = layout(headings, opts, { ...ctx, blockLine });
  const body = toMarkdown(items, headings, opts, ctx.style);
  body.warnings.push(...notes);
  return { text: [markerLine(opts), ...(body.text ? [body.text] : []), CLOSE_MARK].join('\n'), warnings: body.warnings };
}

/**
 * One change per block whose text differs. Ranges refer to the original text,
 * which is what `editor.transaction` expects.
 */
export function refreshChanges(
  text: string,
  ctx: RenderContext,
  beforeEdit?: string,
): { changes: Change[]; blocks: number; warnings: string[]; orphans: number[]; invalid?: boolean } {
  const lines = text.split('\n');
  const { blocks, orphans } = findMarkedBlocks(text);
  if (orphans.length || blocks.some(b => b.notes.length ||
    [b.opts.include, b.opts.exclude].some(pattern => {
      const compiled = compilePattern(pattern);
      return compiled && 'error' in compiled;
    }))) {
    return { changes: [], blocks: blocks.length, orphans, invalid: true, warnings: [t('toc.notice.unsafe')] };
  }
  const headings = parseHeadings(text);
  if (beforeEdit !== undefined) {
    const old = parseHeadings(beforeEdit);
    const sameOutline = old.length === headings.length &&
      old.every((h, i) => h.level === headings[i].level && h.raw === headings[i].raw);
    // Paragraphs can move a heading without changing the list. Only the position
    // of a section TOC relative to the headings affects its contents.
    if (sameOutline) {
      const hosts = (list: MarkedBlock[], hs: Heading[]) => list.filter(b => b.opts.scope === 'section')
        .map(b => hs.filter(h => h.line < b.openLine).length).join(',');
      if (hosts(blocks, headings) === hosts(findMarkedBlocks(beforeEdit).blocks, old)) {
        return { changes: [], blocks: blocks.length, warnings: [], orphans };
      }
    }
  }
  const changes: Change[] = [];
  const warnings: string[] = [];
  for (const b of blocks) {
    const next = renderMarkedBlock(headings, b.opts, ctx, b.openLine);
    warnings.push(...next.warnings);
    const old = lines.slice(b.openLine, b.closeLine + 1).join('\n').replace(/\r/g, '');
    if (next.text !== old) {
      changes.push({
        from: { line: b.openLine, ch: 0 },
        to: { line: b.closeLine, ch: lines[b.closeLine].replace(/\r$/, '').length },
        text: next.text,
      });
    }
  }
  return { changes, blocks: blocks.length, warnings: [...new Set(warnings)], orphans };
}

/** Text with the changes applied, for tests and for deciding whether anything differs. */
export function applyChanges(text: string, changes: Change[]): string {
  const lines = text.split('\n');
  const offset = (p: Pos) => lines.slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.ch;
  let out = text;
  for (const c of [...changes].sort((a, b) => offset(b.from) - offset(a.from))) {
    out = out.slice(0, offset(c.from)) + c.text + out.slice(offset(c.to));
  }
  return out;
}
