import type { EditorPosition, EditorRange } from 'obsidian';
import type { ReadingOptions } from '../toc/outline/options';

export interface Progress {
  cursor?: EditorRange;
  scroll?: number;
  expandedKeys?: string[];
}
export type ProgressMap = Record<string, Progress>;

export function isMarkdownPath(path: string) {
  return /\.md$/i.test(path);
}

function point(p: unknown): p is EditorPosition {
  const v = p as EditorPosition;
  return !!v && Number.isSafeInteger(v.line) && v.line >= 0 && Number.isSafeInteger(v.ch) && v.ch >= 0;
}
function range(value: unknown): value is EditorRange {
  const r = value as EditorRange;
  return !!r && point(r.from) && point(r.to);
}
export function readProgress(json: string): ProgressMap {
  const source = JSON.parse(json);
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw Error('Invalid reading state');
  const result: ProgressMap = Object.create(null);
  for (const [path, data] of Object.entries(source)) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid record');
    // Older versions also moved a note's saved position when it became a non-Markdown file.
    // Discard only recognizable stale positions. Never rewrite an unrelated data format.
    if (!isMarkdownPath(path)) {
      if ('cursor' in data || 'scroll' in data || 'expandedKeys' in data) continue;
      throw Error('Invalid record');
    }
    const { cursor, scroll, expandedKeys } = data as Progress;
    const row: Progress = {};
    if (range(cursor)) row.cursor = { from: cursor.from, to: cursor.to };
    if (typeof scroll === 'number' && Number.isFinite(scroll) && scroll >= 0) row.scroll = scroll;
    if (Array.isArray(expandedKeys)) row.expandedKeys = expandedKeys.filter((k) => typeof k === 'string');
    result[path] = row;
  }
  return result;
}

// Avoid replacing a user's intentional selection, including an explicit jump to line zero.
export function directed(data: Record<string, unknown> = {}): boolean {
  return (
    !!data?.subpath ||
    ['line', 'cursor', 'scroll', 'startLoc', 'match', 'propertyMatches'].some((k) => data?.[k] != null)
  );
}

export function restoreValues(
  saved: Progress,
  options: ReadingOptions,
  lines: number,
  length: (line: number) => number
) {
  const out: Progress = {};
  if (!options.reading) return out;
  if (options.scroll && saved.scroll != null && saved.scroll >= 0 && saved.scroll < lines)
    out.scroll = saved.scroll;
  const cursor = saved.cursor;
  if (
    options.cursor &&
    cursor &&
    [cursor.from, cursor.to].every((p) => point(p) && p.line < lines && p.ch <= length(p.line))
  ) {
    out.cursor = cursor;
  }
  return out;
}

export function mergeProgress(row: Progress, patch: Progress, options: ReadingOptions): boolean {
  if (!options.reading) return false;
  let changed = false;
  const { cursor, scroll, expandedKeys } = patch;
  if (options.cursor && range(cursor) && JSON.stringify(row.cursor) !== JSON.stringify(cursor)) {
    row.cursor = { from: { ...cursor.from }, to: { ...cursor.to } };
    changed = true;
  }
  if (
    options.scroll &&
    scroll !== undefined &&
    Number.isFinite(scroll) &&
    scroll >= 0 &&
    row.scroll !== scroll
  ) {
    row.scroll = scroll;
    changed = true;
  }
  if (options.branches && expandedKeys && JSON.stringify(row.expandedKeys) !== JSON.stringify(expandedKeys)) {
    row.expandedKeys = [...expandedKeys];
    changed = true;
  }
  return changed;
}

// Both numbering ownership and reading state use vault-relative keys.
export function movePaths<T>(map: Record<string, T>, old: string, next?: string): boolean {
  if (old === next) return false;
  let changed = false;
  for (const path of Object.keys(map)) {
    if (path !== old && !path.startsWith(old + '/')) continue;
    if (next) map[next + path.slice(old.length)] = map[path];
    delete map[path];
    changed = true;
  }
  return changed;
}

export class ViewEpoch<T extends object> {
  private current = new WeakMap<T, number>();
  start(view: T) {
    const epoch = (this.current.get(view) ?? 0) + 1;
    this.current.set(view, epoch);
    return () => this.current.get(view) === epoch;
  }
}
