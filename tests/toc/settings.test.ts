import { describe, expect, it, vi } from 'vitest';
import type { SettingDefinitionPage } from 'obsidian';
import type NoteAssistantPlugin from '../../src/main';
import { SettingsTree } from '../../src/searchable-settings';
import { normalizeSettings } from '../../src/settings';
import { renderContents, renderReadingSettings } from '../../src/toc/outline/settings-ui';
import { t, type TranslationKey } from '../../src/i18n/helpers';
import en from '../../src/i18n/locales/en';

vi.mock('obsidian', async importOriginal => ({
  ...await importOriginal<typeof import('obsidian')>(), PluginSettingTab: class {}
}));

describe('independent contents settings', () => {
  for (const enabled of [true, false]) {
    for (const inline of [true, false]) {
      for (const sidebar of [true, false]) {
        it(`preserves effective states on upgrade (master ${enabled}, inline ${inline}, sidebar ${sidebar})`, () => {
          const next = normalizeSettings({
            myToc: { enabled, inline, title: 'Overview' },
            outline: { enabled: sidebar, level: 4, day1: '#123456' },
            position: { reading: true, cursor: false },
          });
          expect(next.myToc).not.toHaveProperty('enabled');
          expect(next.myToc).toMatchObject({ inline: enabled && inline, title: 'Overview' });
          expect(next.outline).toMatchObject({ enabled: enabled && sidebar, level: 4, day1: '#123456' });
          expect(next.position).toMatchObject({ reading: true, cursor: false });
          next.outline.enabled = true;
          expect(normalizeSettings(next)).toEqual(next);
        });
      }
    }
  }

  it('keeps both native pages reachable and applies each switch only to its own feature', async () => {
    const settings = normalizeSettings({ myToc: { enabled: false }, position: { reading: true } });
    const store = { settings, saveSettings: vi.fn(async () => {}) };
    const plugin = {
      ...store,
      outline: { configure: vi.fn() }, position: { configure: vi.fn() },
      tocManager: { plugin: store, settings: settings.myToc, settingsChanged: vi.fn(), blockedLanguages: [] },
    };
    const owner = plugin as unknown as NoteAssistantPlugin;
    const refresh = vi.fn();
    const build = () => {
      const tree = new SettingsTree(key => t(key as TranslationKey), key => en[key as TranslationKey]);
      renderReadingSettings(tree.group(tree.items, 'general'), owner, refresh);
      renderContents(tree, owner, refresh);
      return tree;
    };
    const tree = build();
    const contents = tree.items[1] as SettingDefinitionPage;
    const pages = contents.items as SettingDefinitionPage[];
    expect(contents.type).toBe('page');
    expect(pages.map(p => [p.type, p.name])).toEqual([
      ['page', 'Inline table of contents'], ['page', 'Sidebar outline'],
    ]);
    const states = () => pages.map(p => typeof p.displayValue === 'function' ? p.displayValue() : p.displayValue);
    const switches = [...tree.bindings.values()].filter(b => !b.path?.startsWith('position.'));
    expect(switches.map(b => b.path)).toEqual(['myToc.inline', 'outline.enabled']);
    expect(states()).toEqual(['Disabled', 'Disabled']);
    await switches[1].write(true);
    expect(states()).toEqual(['Disabled', 'Enabled']);
    expect(plugin.outline.configure).toHaveBeenCalledWith(true);
    expect(plugin.tocManager.settingsChanged).not.toHaveBeenCalled();
    await switches[0].write(true);
    await switches[1].write(false);
    expect(states()).toEqual(['Enabled', 'Disabled']);
    expect(plugin.tocManager.settingsChanged).toHaveBeenCalledOnce();
    expect(plugin.outline.configure).toHaveBeenLastCalledWith(false);
    expect(plugin.position.configure).not.toHaveBeenCalled();
    expect(plugin.saveSettings).toHaveBeenCalledTimes(3);
    expect(refresh).toHaveBeenCalledTimes(3);

    // Every option has exactly one native binding, even with all conditional colors visible.
    Object.assign(settings.outline, { enabled: true, ellipsis: true, custom: true, rainbow: true, accent: true });
    const all = build();
    const paths = [...all.bindings.values()].map(binding => binding.path).sort();
    const expected = ['myToc', 'outline', 'position'] as const;
    expect(paths).toEqual(expected.flatMap(k => Object.keys(settings[k]).map(key => k + '.' + key)).sort());
    const [inline, sidebar] = (all.items[1] as SettingDefinitionPage).items as SettingDefinitionPage[];
    expect(JSON.stringify(inline)).not.toContain('Default expansion level');
    const nested = sidebar.items?.filter((i): i is SettingDefinitionPage => 'type' in i && i.type === 'page');
    expect(nested?.map(p => p.name)).toEqual(['Appearance', 'Canvas']);
    expect(JSON.stringify(nested?.[0])).toContain('H6 in dark mode');
    expect(JSON.stringify(nested?.[1])).toContain('Fetch titles for web links');
  });
});
