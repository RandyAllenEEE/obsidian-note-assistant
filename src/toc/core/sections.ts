import { ChangeSet } from '@codemirror/state';
import { applyEditsToText, normalizeEdits, type TextEdit } from '../../utils/reconcile';
import { refreshChanges, type RenderContext } from '../marked';
import { linkTarget } from '../headings';
import { buildTree, markdownRows, type Branch } from './tree';

export type Drop = 'before' | 'inside' | 'after';
export type Operation = 'up' | 'down' | 'upAll' | 'downAll' | 'remove' | 'rename' | Drop;
export function section(source: string, tree: Branch[], row: Branch) {
  const lines = source.split('\n');
  const offset = (n: number) =>
    n >= lines.length ? source.length : lines.slice(0, n).reduce((total, line) => total + line.length + 1, 0);
  const from = offset(row.line!);
  const to = offset(tree[row.end]?.line ?? lines.length);
  const atx = /^\s*#{1,6}(?:\s|$)/.test(lines[row.line!]);
  const body = offset(row.line! + (atx ? 1 : 2));
  return { from, to, body };
}

export function sectionEdits(source: string, row: Branch, op: Operation, name = '', dest?: Branch): TextEdit[] {
  const tree = buildTree(markdownRows(source));
  const valid = (node: Branch) =>
    tree[node.index]?.key === node.key &&
    tree[node.index].line === node.line &&
    tree[node.index].title === node.title &&
    tree[node.index].level === node.level &&
    tree[node.index].end === node.end;
  if (!valid(row) || (dest && !valid(dest))) return [];
  const { from, to } = section(source, tree, row);
  const cut = { from, to, text: '' };
  if (op === 'remove') return [cut];
  const lines = source.split('\n');
  if (op === 'rename') {
    if (
      !name.trim() ||
      /[\r\n]/.test(name) ||
      !linkTarget(name) ||
      tree.some(
        (other) =>
          other !== tree[row.index] &&
          [linkTarget(row.title), linkTarget(name)].some(
            (s) => s.toLowerCase() === linkTarget(other.title).toLowerCase()
          )
      )
    )
      return [];
    const line = lines[row.line!];
    const prefix = /^ {0,3}#{1,6}[ \t]+/.exec(line)?.[0].length || 0;
    const offset = line.indexOf(row.title, prefix);
    if (offset < 0) return [];
    const pos = from + offset;
    return [{ from: pos, to: pos + row.title.length, text: name.trim() }];
  }
  const moving = op === 'before' || op === 'after' || op === 'inside';
  if (moving && (!dest || (dest.index >= row.index && dest.index < row.end))) return [];
  const delta = dest ? dest.level - row.level + (op === 'inside' ? 1 : 0) : op.startsWith('up') ? -1 : 1;
  const offsets = [0];
  lines.forEach((l, i) => offsets.push(offsets[i] + l.length + 1));
  const edits: TextEdit[] = [];
  for (const node of tree.slice(row.index, moving || op.endsWith('All') ? row.end : row.index + 1)) {
    const level = node.level + delta;
    if (level < 1 || level > 6) return [];
    if (!delta) continue;
    const n = node.line!,
      start = offsets[n],
      match = /^(\s*)#+(?:\s|$)/.exec(lines[n]);
    if (match) {
      const a = start + match[1].length;
      edits.push({ from: a, to: a + node.level, text: '#'.repeat(level) });
    } else
      edits.push({
        from: start,
        to: offsets[n + 1] + lines[n + 1].length,
        text: '#'.repeat(level) + ' ' + node.title,
      });
  }
  if (!dest) return edits;
  const target = section(source, tree, dest);
  const pos = op === 'before' ? target.from : target.to;
  let text = applyEditsToText(
    source.slice(from, to),
    edits.map((e) => ({ ...e, from: e.from - from, to: e.to - from }))
  );
  if (pos === source.length && pos !== to && !source.endsWith('\n')) text = '\n' + text;
  if (pos < source.length && !text.endsWith('\n')) text += '\n';
  if (pos === to || pos === from) return edits;
  return [cut, { from: pos, to: pos, text }];
}

// Map a refresh on the resulting document back into the original transaction.
// Unchanged text between edits stays untouched, preserving selections there.
export function composeRefresh(source: string, edits: TextEdit[], ctx: RenderContext) {
  if (!source.includes('inline-toc') || !edits.length) return edits;
  const after = applyEditsToText(source, edits);
  const { changes, invalid } = refreshChanges(after, ctx, source);
  if (invalid) return [];
  if (!changes.length) return edits;
  const offsets = [0];
  for (let i = 0; i < after.length; i++) if (after[i] === '\n') offsets.push(i + 1);
  const first = ChangeSet.of(
    normalizeEdits(source, edits).map((e) => ({ ...e, insert: e.text })),
    source.length
  );
  const second = ChangeSet.of(
    changes.map((c) => ({
      from: offsets[c.from.line],
      to: offsets[c.to.line] + c.to.ch,
      insert: c.text,
    })),
    after.length
  );
  const result: TextEdit[] = [];
  first
    .compose(second)
    .iterChanges((from, to, _a, _b, text) => result.push({ from, to, text: text.toString() }));
  return result;
}

// Change only the fragment. Preserve aliases, embedding, relative paths and Markdown labels.
export function renameReference(original: string, old: string, name: string): string | undefined {
  const wiki = /^!?\[\[/.test(original);
  const match = (wiki ? /#([^|\]]+)(?=[|\]])/ : /\]\(<?[^#]*#([^\s)>]+)/).exec(original);
  if (!match) return;
  const fragment = match[1];
  let decoded = fragment;
  if (!wiki)
    try {
      decoded = decodeURIComponent(fragment);
    } catch {
      return;
    }
  if (decoded.trim().toLowerCase() !== linkTarget(old).toLowerCase()) return;
  const next = linkTarget(name);
  const start = match.index + match[0].length - fragment.length;
  return (
    original.slice(0, start) +
    (wiki ? next : encodeURIComponent(next).replace(/\(/g, '%28').replace(/\)/g, '%29')) +
    original.slice(start + fragment.length)
  );
}
