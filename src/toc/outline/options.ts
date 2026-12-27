// Original behavior and defaults from Quiet Outline (see licenses/Quiet-Outline-MIT.txt).
export const readingDefaults = {
  reading: false,
  cursor: true,
  scroll: true,
  branches: true,
  delay: 0.2,
};
export const outlineDefaults = {
  enabled: false,
  search: true,
  regex: false,
  filter: true,
  keep: false,
  slider: true,
  level: 0,
  expand: 'only',
  cursorMode: false,
  track: true,
  preview: 'ctrl',
  drag: false,
  format: '{title}',
  markdown: true,
  prefix: 'none',
  ellipsis: false,
  direction: 'left',
  bidi: 'system',
  accent: false,
  light: '#18a058',
  dark: '#63e2b7',
  rainbow: false,
  font: '',
  size: '',
  weight: '',
  height: '',
  gap: '',
  custom: false,
  vim: false,
  sort: 'area',
  files: true,
  groups: true,
  texts: true,
  links: true,
  limit: 20,
  fetch: false,
  property: 'file.name',
  guide1: '#FD8B1F',
  guide2: '#FFDF00',
  guide3: '#07EB23',
  guide4: '#2D8FF0',
  guide5: '#BC01E2',
  day1: '#000000',
  day2: '#000000',
  day3: '#000000',
  day4: '#000000',
  day5: '#000000',
  day6: '#000000',
  night1: '#000000',
  night2: '#000000',
  night3: '#000000',
  night4: '#000000',
  night5: '#000000',
  night6: '#000000',
};
export type ReadingOptions = typeof readingDefaults;
export type OutlineOptions = typeof outlineDefaults;

export const choices: Record<string, string[]> = {
  expand: ['only', 'default', 'current', 'off'],
  preview: ['ctrl', 'alt', 'meta', 'off'],
  prefix: ['none', 'number', 'icon'],
  direction: ['left', 'right', 'top', 'bottom'],
  bidi: ['system', 'text'],
  sort: ['area', 'asc', 'desc'],
};

export function validOption(key: string, value: unknown): boolean {
  if (choices[key]) return choices[key].includes(String(value));
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return false;
    if (key === 'delay') return value <= 2147483;
    return Number.isInteger(value) && (key === 'level' ? value <= 5 : value <= 100000);
  }
  if (typeof value !== 'string') return typeof value === 'boolean';
  if (/^(light|dark|(?:day|night|guide)\d)$/.test(key)) return /^#[\da-f]{6}$/i.test(value);
  return !/[\r\n]/.test(value);
}

export function readOptions<T extends OutlineOptions | ReadingOptions>(defaults: T, input: unknown): T {
  const result = { ...defaults };
  if (input && typeof input === 'object') {
    for (const key of Object.keys(defaults)) {
      const value = (input as Record<string, unknown>)[key];
      if (
        Object.hasOwnProperty.call(input, key) &&
        typeof value === typeof defaults[key as keyof T] &&
        validOption(key, value)
      ) {
        result[key as keyof T] = value as T[keyof T];
      }
    }
  }
  return result;
}
