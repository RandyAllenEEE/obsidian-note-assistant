import type { Editor } from 'obsidian';
import { applyEditsToText, normalizeEdits, type TextEdit } from '../utils/reconcile';
import { findMarkedBlocks, refreshChanges, type RenderContext } from './marked';

/** Both counters only edit within a line. Recompute links on the resulting text,
 * but map the replacement blocks back to the original document for a single undo. */
export function withTocRefresh(source: string, edits: TextEdit[], ctx: RenderContext): TextEdit[] {
  if (!source.includes('inline-toc') || edits.some(e => /[\r\n]/.test(e.text + source.slice(e.from, e.to)))) return edits;
  const after = applyEditsToText(source, edits);
  const { changes } = refreshChanges(after, ctx);
  if (!changes.length) return edits;
  const offsets = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') offsets.push(i + 1);
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  return normalizeEdits(source, [...edits, ...changes.map(c => ({
    from: offsets[c.from.line],
    to: offsets[c.to.line] + c.to.ch,
    text: c.text.replace(/\n/g, eol)
  }))]);
}

export function canRefresh(editor: Editor, text: string): boolean {
  if (!text.includes('inline-toc') || (editor as Editor & {cm?: { composing: boolean }}).cm?.composing) return false;
  const { blocks, orphans } = findMarkedBlocks(text);
  if (!blocks.length || orphans.length) return false;
  return !editor.listSelections().some(({ anchor, head }) =>
    blocks.some(b => Math.min(anchor.line, head.line) <= b.closeLine && Math.max(anchor.line, head.line) >= b.openLine));
}
