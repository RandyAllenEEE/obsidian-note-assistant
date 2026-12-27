// Pure logic: no `obsidian` import, so tests/ can run it under plain Node.

export interface Heading {
  level: number;
  /** Heading text as written, without the leading `#`s. */
  raw: string;
  /** Zero-based line in the note. */
  line: number;
}

const FENCE = /^\s*(`{3,}|~{3,})/;
const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const SETEXT = /^ {0,3}(=+|-+)[ \t]*$/;
const QUOTE_PREFIX = /^(?:[ \t]*>[ \t]?)+/;
const LIST_PREFIX = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/;

/**
 * Marks the lines that never hold headings or markers: front matter, fenced
 * code (fences included), `$$` maths and `%%` comments.
 */
export function maskLines(lines: string[], fenceStarts?: Set<number>): boolean[] {
  const mask = new Array<boolean>(lines.length).fill(false);
  let i = 0;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((l, n) => n > 0 && /^(---|\.\.\.)\s*$/.test(l.replace(/\r$/, '')));
    if (end > 0) {
      for (; i <= end; i++) mask[i] = true;
    }
  }
  let fence: string | null = null;
  let math = false;
  let comment = false;
  let htmlComment = false;
  for (; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    if (fence) {
      mask[i] = true;
      const m = FENCE.exec(line);
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && line.trim() === m[1]) fence = null;
      continue;
    }
    if (math) {
      mask[i] = true;
      if (line.includes('$$')) math = false;
      continue;
    }
    if (comment) {
      mask[i] = true;
      if (line.includes('%%')) comment = false;
      continue;
    }
    if (htmlComment || (/^\s*<!--/.test(line) && !line.includes('-->'))) {
      htmlComment = !line.includes('-->');
      mask[i] = true;
      continue;
    }
    const f = FENCE.exec(line);
    if (f) {
      fenceStarts?.add(i);
      fence = f[1];
      mask[i] = true;
      continue;
    }
    const t = line.trim();
    if (t.startsWith('$$')) {
      mask[i] = true;
      if (t.indexOf('$$', 2) < 0) math = true;
      continue;
    }
    const pct = (line.match(/%%/g) ?? []).length;
    if (pct % 2 === 1) {
      mask[i] = true;
      comment = true;
      continue;
    }
    if (pct > 0 && t.startsWith('%%') && t.endsWith('%%')) mask[i] = true;
  }
  return mask;
}

// Only a matched pair reserves lines. Never hide the rest of a note on an unfinished marker.
export function tocLineMask(lines: string[], ignored = maskLines(lines)): boolean[] {
  const result: boolean[] = [];
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (ignored[i]) continue;
    if (/^\s*<!--\s*inline-toc(?:\s+.*?)?-->\s*$/.test(lines[i])) start = i;
    else if (start >= 0 && lines[i].trim() === '<!-- /inline-toc -->') {
      for (let j = start; j <= i; j++) result[j] = true;
      start = -1;
    }
  }
  return result;
}

/** Headings of a note, skipping front matter, code, maths and comments. */
export function parseHeadings(text: string): Heading[] {
  return parseHeadingLines(text.split('\n')).filter((h) => h.raw !== '');
}

// Structural edits must include unfinished headings and use the same protected
// lines as the outline. Only the rendered outline omits empty titles.
export function parseHeadingLines(lines: string[], mask = maskLines(lines), toc = tocLineMask(lines, mask)): Heading[] {
  const out: Heading[] = [];
  let prev = ''; // paragraph line right above, for setext headings
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    if (mask[i] || toc[i]) {
      prev = '';
      continue;
    }
    if (/^\s*<!--.*-->\s*$/.test(line)) {
      prev = '';
      continue;
    }
    // Obsidian's index does not treat a heading inside a callout or list item as a heading.
    const a = ATX.exec(line);
    if (a) {
      out.push({ level: a[1].length, raw: (a[2] ?? '').trim(), line: i });
      prev = '';
      continue;
    }
    const s = SETEXT.exec(line);
    if (
      s &&
      prev.trim() !== '' &&
      !LIST_PREFIX.test(prev) &&
      !QUOTE_PREFIX.test(prev) &&
      !/^\s*\|/.test(prev) &&
      !/^\s*<!--/.test(prev) &&
      !ATX.test(prev)
    ) {
      out.push({ level: s[1][0] === '=' ? 1 : 2, raw: prev.trim(), line: i - 1 });
      prev = '';
      continue;
    }
    prev = line;
  }
  return out;
}

/** Heading text as a reader sees it: no emphasis marks, link syntax, comments or footnotes. */
export function displayText(raw: string): string {
  // Markdown emphasis in a heading must not eat TeX superscripts or subscripts.
  if (!raw.includes('$')) return cleanText(raw);
  const parts = splitInlineMath(raw);
  const text = parts.map((part, i) => i % 2 ? '\u0000' + i + '\u0000' : part).join('');
  return cleanText(text).replace(/\u0000(\d+)\u0000/g, (token, i) => parts[Number(i)] ?? token);
}

/** Odd entries are inline math including the delimiters. Avoid lookbehind on older WebKit. */
export function splitInlineMath(text: string): string[] {
  const re = /(?:^|[^\\$])(\$(?![\s$])(?:\\.|[^$\\\n])+\$(?!\$))/g;
  const parts: string[] = [];
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    const token = match[1];
    if (/\s\$$/.test(token)) continue;
    parts.push(text.slice(start, re.lastIndex - token.length), token);
    start = re.lastIndex;
  }
  parts.push(text.slice(start));
  return parts;
}

function cleanText(raw: string): string {
  return raw
    .replace(/%%.*?%%/g, '')
    .replace(/\[\^[^\]]*\]/g, '')
    .replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/!?\[\[([^\]]*)\]\]/g, (_, t: string) => (t.includes('#') ? t.slice(t.lastIndexOf('#') + 1) || t : t))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\*{1,3}([^\s*](?:[^*]*[^\s*])?)\*{1,3}/g, '$1')
    .replace(/(^|[^\w])(__?)([^_]+)\2(?![\w])/g, '$1$3')
    .replace(/(==|~~|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * What `[[#...]]` must contain to reach the heading. Obsidian matches against
 * the heading as written with a few characters removed, not against what the
 * reader sees; the e2e spec opens every generated link to confirm this.
 */
export function linkTarget(raw: string): string {
  return raw
    .replace(/%%.*?%%/g, '')
    .replace(/!?\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$1 $2')
    .replace(/!?\[\[([^\]]*)\]\]/g, '$1')
    .replace(/[#|^:[\]\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const NUMBER_PREFIX = /^(?:\d+(?:\.\d+)+[.)]?|\d+[.)]|[IVXLC]+[.)])[ \t]+(?=\S)/;

/** Whether a heading starts with its own section number. */
export function hasNumberPrefix(text: string): boolean {
  return NUMBER_PREFIX.test(text);
}

export function stripNumber(text: string): string {
  return text.replace(NUMBER_PREFIX, '');
}
