import { t, type TranslationKey } from '../../i18n/helpers';
import type NoteAssistantPlugin from '../../main';
import type { Control, Fields, SettingsTree } from '../../searchable-settings';
import { fieldsFor, settingsOf } from '../../utils/settings/fields';
import { renderTocSettings } from '../settings-ui';
import { choices, validOption, type ReadingOptions, type OutlineOptions } from './options';

type Key = Exclude<keyof OutlineOptions, 'enabled'> | keyof ReadingOptions;
const help: Partial<Record<Key, TranslationKey>> = {
  format: 'outline.formatHelp',
  fetch: 'outline.fetchHelp',
  reading: 'outline.readingHelp',
  level: 'outline.levelHelp',
  expand: 'outline.expandHelp',
  cursorMode: 'outline.cursorHelp',
};

function addFields(rows: Fields, plugin: NoteAssistantPlugin, keys: Key[], refresh: () => void) {
  const access = settingsOf(plugin);
  for (const key of keys) {
    const reading = Object.hasOwnProperty.call(plugin.settings.position, key);
    const path = ((reading ? 'position.' : 'outline.') + key) as
      | `position.${keyof ReadingOptions}`
      | `outline.${keyof OutlineOptions}`;
    const value = access.read(path);
    let control: Control;
    if (choices[key]) {
      const options: Record<string, string> = {};
      for (const v of choices[key]) options[v] = t(('outline.' + v) as TranslationKey);
      control = { type: 'dropdown', options };
    } else if (typeof value === 'boolean') control = { type: 'toggle' };
    else if (key === 'level') control = { type: 'slider', min: 0, max: 5, step: 1 };
    else if (typeof value === 'number') control = { type: 'number', min: 0, step: key === 'delay' ? 0.1 : 1 };
    else if (/^#[\da-f]{6}$/i.test(String(value)) && /^(guide|day|night|light|dark)/.test(key))
      control = { type: 'color' };
    else control = { type: 'text' };
    rows.field(
      'outline.' + key,
      help[key],
      control,
      () => access.read(path),
      async (input) => {
        if (typeof input !== typeof value || !validOption(key, input)) return;
        const current = access.beginEdit(path);
        await access.write(path, input);
        if (!current()) return;
        if (reading) await plugin.position.configure();
        else plugin.outline.configure();
        if (['reading', 'custom', 'rainbow', 'accent', 'ellipsis'].includes(key)) refresh();
      },
      [],
      undefined,
      path
    );
  }
}

export function renderReadingSettings(rows: Fields, plugin: NoteAssistantPlugin, refresh: () => void) {
  addFields(rows, plugin, ['reading'], refresh);
  if (plugin.settings.position.reading)
    addFields(rows, plugin, ['cursor', 'scroll', 'branches', 'delay'], refresh);
}

export function renderContents(tree: SettingsTree, plugin: NoteAssistantPlugin, refresh: () => void) {
  const settings = settingsOf(plugin);
  const contents = tree.page('module.toc');
  const state = (enabled: boolean) => t(enabled ? 'toc.on' : 'toc.off');
  const inlinePage = tree.page('outline.inline', contents, () => state(plugin.settings.myToc.inline));
  const inline = tree.group(inlinePage, 'module.toc/outline.inline');
  fieldsFor(inline, settings).field({
    path: 'myToc.inline',
    name: 'toc.enableInline',
    aliases: ['TOC', 'Inline TOC', 'table of contents', t('toc.command.insert'), t('module.toc')],
    control: { type: 'toggle' },
    onChanged: () => {
      plugin.tocManager.settingsChanged();
      refresh();
    },
  });
  if (plugin.settings.myToc.inline) renderTocSettings(inline, plugin.tocManager, refresh);

  const sidebar = tree.page('outline.enabled', contents, () => state(plugin.settings.outline.enabled));
  const panel = tree.group(sidebar, 'module.toc/outline.enabled');
  fieldsFor(panel, settings).field({
    path: 'outline.enabled',
    name: 'toc.enableSidebar',
    aliases: ['Outline', '大纲', t('module.toc')],
    control: { type: 'toggle' },
    onChanged: (enabled) => {
      plugin.outline.configure(enabled);
      refresh();
    },
  });
  const s = plugin.settings.outline;
  if (!s.enabled) return;
  const group = (page: typeof sidebar, name: TranslationKey, keys: Key[]) =>
    addFields(tree.group(page, 'module.toc/' + name, name), plugin, keys, refresh);
  group(sidebar, 'outline.searchSettings', ['search', 'regex', 'filter', 'keep']);
  group(sidebar, 'outline.expansion', ['slider', 'level', 'expand']);
  group(sidebar, 'outline.navigation', ['cursorMode', 'track', 'preview', 'drag', 'format']);

  const appearance = tree.page('outline.appearance', sidebar);
  const display: Key[] = ['markdown', 'prefix', 'bidi', 'ellipsis'];
  if (s.ellipsis) display.push('direction');
  group(appearance, 'outline.display', display);
  group(appearance, 'outline.typography', ['font', 'size', 'weight', 'height', 'gap']);
  const colors: Key[] = ['accent'];
  if (s.accent) colors.push('light', 'dark');
  colors.push('rainbow');
  if (s.rainbow) colors.push('guide1', 'guide2', 'guide3', 'guide4', 'guide5');
  colors.push('custom');
  group(appearance, 'outline.colors', colors);
  if (s.custom) {
    group(appearance, 'outline.lightHeadings', ['day1', 'day2', 'day3', 'day4', 'day5', 'day6']);
    group(appearance, 'outline.darkHeadings', ['night1', 'night2', 'night3', 'night4', 'night5', 'night6']);
  }

  const canvas = tree.page('outline.canvas', sidebar);
  group(canvas, 'outline.canvasNodes', ['sort', 'files', 'groups', 'texts', 'links']);
  group(canvas, 'outline.canvasTitles', ['limit', 'fetch']);
  group(canvas, 'outline.canvasKeys', ['vim']);
  group(sidebar, 'outline.bases', ['property']);
}
