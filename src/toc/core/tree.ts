import { displayText, parseHeadings, stripNumber } from '../headings';

export interface Entry {
  title: string;
  level: number;
  id?: string;
  icon?: string;
  line?: number;
  row?: number;
  dest?: unknown;
}
export interface Branch extends Entry {
  index: number;
  parent: number;
  end: number;
  depth: number;
  key: string;
  label: string;
}
export function markdownRows(text: string): Entry[] {
  return parseHeadings(text).map(({ raw, level, line }) => ({ title: raw, level, line }));
}
export function buildTree(rows: Entry[]): Branch[] {
  const tree: Branch[] = [],
    stack: Branch[] = [];
  const ids = new Map<string, number>();
  rows.forEach((row, index) => {
    while (stack.length && stack[stack.length - 1].level >= row.level) stack.pop()!.end = index;
    const parent = stack[stack.length - 1];
    const label = displayText(row.title) || row.title;
    const id = (parent?.key || '') + '/' + JSON.stringify(row.id || stripNumber(label));
    const seen = ids.get(id) || 0;
    ids.set(id, seen + 1);
    const node = {
      ...row,
      label,
      index,
      parent: parent?.index ?? -1,
      end: rows.length,
      depth: stack.length,
      key: id + ':' + seen,
    };
    stack.push(node);
    tree.push(node);
  });
  return tree;
}

export function reconcile(tree: Branch[], level: number, saved?: string[], previous?: Branch[]) {
  const expanded = new Set<number>();
  const keys = new Set(saved);
  const existing = new Set(previous?.map((r) => r.key));
  const incoming = new Set(tree.map((r) => r.key));
  for (const r of tree) {
    if (r.end <= r.index + 1) continue;
    const old = previous?.[r.index];
    const renamed = old && previous?.length === tree.length && !existing.has(r.key) && !incoming.has(old.key);
    if (
      keys.has(r.key) ||
      (renamed && keys.has(old.key)) ||
      ((!saved || (previous && !existing.has(r.key) && !renamed)) && r.level <= level)
    )
      expanded.add(r.index);
  }
  return expanded;
}

export function expandToHeading(tree: Branch[], index: number, expanded: ReadonlySet<number>) {
  const next = new Set(expanded);
  for (let i = index; tree[i]; i = tree[i].parent) {
    if (tree[i].end > i + 1) next.add(i);
  }
  return next;
}

export function visibleRows(
  tree: Branch[],
  expanded: Set<number>,
  q: string,
  regex: boolean,
  filter: boolean,
  overrides?: ReadonlyMap<number, boolean>,
  searchLevel?: number
) {
  const hits = new Map<number, RegExpExecArray>(),
    ancestors = new Set<number>(),
    branches = new Set<number>(),
    open = new Set<number>();
  let pattern: RegExp | undefined;
  if (q) {
    try {
      pattern = new RegExp(regex ? q : q.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), 'i');
    } catch {
      return { visible: [], hits, branches, open, invalid: true };
    }
    for (const row of tree) {
      const hit = pattern.exec(row.label);
      if (hit) {
        hits.set(row.index, hit);
        for (let i = row.parent; i >= 0 && !ancestors.has(i); i = tree[i].parent) ancestors.add(i);
      }
    }
  }
  const visible: Branch[] = [];
  for (let i = 0; i < tree.length; ) {
    const r = tree[i];
    const path = ancestors.has(i);
    if (q && filter && !path && !hits.has(i)) {
      i = r.end;
      continue;
    }
    visible.push(r);
    // Search starts with matches revealed. A temporary level and then individual
    // folds take precedence, without mutating the document's saved branches.
    if (q && filter ? path : r.end > i + 1) {
      branches.add(i);
      const normal = expanded.has(i);
      const search = searchLevel === undefined ? path || normal : r.level <= searchLevel;
      if (q ? overrides?.get(i) ?? search : normal) open.add(i);
    }
    i = open.has(i) ? i + 1 : r.end;
  }
  return { visible, hits, branches, open, invalid: false };
}
