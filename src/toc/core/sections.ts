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
  let end = tree[row.end]?.line ?? lines.length;
  // The trailing settings comment belongs to the board, not the last lane.
  if (end === lines.length && source.includes('kanban:settings')) {
    let last = end - 1;
    while (last > row.line! && !lines[last].trim()) last--;
    if (lines[last].trim() === '%%') {
      for (let i = last - 1; i > row.line!; i--) {
        if (/^%%\s*kanban:settings\s*$/.test(lines[i])) end = i;
        if (lines[i].trimStart().startsWith('%%')) break;
      }
    }
  }
  const to = offset(end);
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
        to: offsets[n + 1] + lines[n + 1].replace(/\r$/, '').length,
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
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  if (pos === source.length && pos !== to && !source.endsWith('\n')) text = eol + text;
  if (pos < source.length && !text.endsWith('\n')) text += eol;
  if (pos === to || pos === from) return edits;
  const move = [cut, { from: pos, to: pos, text }];
  // A trailing unfinished fence or comment can swallow the next section after a move.
  if (markdownRows(applyEditsToText(source, move)).length !== tree.length) return [];
  return move;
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
  // Offsets in a vault read count both CR and LF. Split only on LF so CodeMirror
  // keeps the CR as a character throughout both transactions.
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const first = ChangeSet.of(
    normalizeEdits(source, edits).map((e) => ({ ...e, insert: e.text })),
    source.length,
    '\n'
  );
  const second = ChangeSet.of(
    changes.map((c) => ({
      from: offsets[c.from.line],
      to: offsets[c.to.line] + c.to.ch,
      insert: c.text.replace(/\n/g, eol),
    })),
    after.length,
    '\n'
  );
  const result: TextEdit[] = [];
  first
    .compose(second)
    .iterChanges((from, to, _a, _b, text) => result.push({ from, to, text: text.toString() }));
  return result;
}

// Isolate the destination before looking for a hash. Labels, aliases and optional
// Markdown titles can contain hashes of their own.
function linkDestination(link: string) {
  const open = link.startsWith('!') ? 1 : 0;
  if (link[open] !== '[') return;
  if (link.startsWith('[[', open) && link.endsWith(']]')) {
    const alias = link.indexOf('|');
    // In a Markdown table the separator is escaped as \| and must stay escaped.
    let end = alias < 0 ? link.length - 2 : alias;
    if (alias >= 0 && link[alias - 1] === '\\') end--;
    return { start: open + 2, end, wiki: true };
  }
  let depth = 0;
  let i = open;
  for (; i < link.length; i++) {
    if (link[i] === '\\') i++;
    else if (link[i] === '[') depth++;
    else if (link[i] === ']' && --depth === 0) break;
  }
  if (link[i + 1] !== '(' || !link.endsWith(')')) return;
  i += 2;
  while (i < link.length && /\s/.test(link[i])) i++;
  if (link[i] === '<') {
    const end = link.indexOf('>', i + 1);
    if (end > i) return { start: i + 1, end, wiki: false };
    return;
  }
  const start = i;
  for (; i < link.length; i++) {
    if (link[i] === '\\') i++;
    else if (link[i] === '(') depth++;
    else if (link[i] === ')') {
      if (depth === 0) break;
      depth--;
    } else if (/\s/.test(link[i])) break;
  }
  return { start, end: i, wiki: false };
}

export function renameReference(original: string, old: string, name: string): string | undefined {
  const dest = linkDestination(original);
  if (!dest) return;
  const { start, end, wiki } = dest;
  const parts = original.slice(start, end).split('#');
  const target = linkTarget(old).toLowerCase();
  if (!target || parts.length < 2) return;
  for (let i = 1; i < parts.length; i++) {
    let value = parts[i];
    if (!wiki) {
      try {
        value = decodeURIComponent(value);
      } catch {
        return;
      }
    }
    if (value.trim().toLowerCase() !== target) continue;
    const next = linkTarget(name);
    parts[i] = wiki ? next : encodeURIComponent(next).replace(/\(/g, '%28').replace(/\)/g, '%29');
    return original.slice(0, start) + parts.join('#') + original.slice(end);
  }
}
