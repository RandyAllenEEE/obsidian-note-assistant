import { beforeEach, expect, it, vi } from 'vitest';
import type { SettingDefinitionList } from 'obsidian';
import { normalizeExport } from '../src/export/config';
import type { ExportManager } from '../src/export/manager';
import { confirmAction } from '../src/export/modal';
import { renderExportSettings } from '../src/export/settings-ui';
import { SaveQueue } from '../src/utils/settings/save-queue';
import { SettingsTree } from '../src/searchable-settings';

vi.mock('obsidian', async importOriginal => ({
    ...await importOriginal<typeof import('obsidian')>(), PluginSettingTab: class {}
}));
vi.mock('../src/export/modal', () => ({ confirmAction: vi.fn() }));

function setup() {
    const settings = normalizeExport(null);
    const save = vi.fn(async () => {});
    const refresh = vi.fn();
    const manager = {
        settings, signal: new AbortController().signal,
        plugin: { app: {}, saveSettings: save, settingsWriter: { isClosed: () => false } }
    };
    const tree = new SettingsTree(k => k, k => k);
    function render() {
        const page = tree.page('export');
        renderExportSettings(tree.group(page, 'export'), manager as unknown as ExportManager, refresh);
        return page.filter((i): i is SettingDefinitionList => 'type' in i && i.type === 'list');
    }
    return { settings, manager, save, refresh, render };
}

beforeEach(() => vi.mocked(confirmAction).mockReset());

it('keeps native add controls available even when both export lists are empty', () => {
    const { settings, render } = setup();
    settings.presets = [];
    const lists = render();
    expect(lists.map(list => list.addItem?.name)).toEqual(['New export preset', 'New environment variable']);
    for (const list of lists) {
        expect(list.items).toHaveLength(0);
        expect(list.emptyState).toBeTruthy();
        expect(list.addItem?.action).toBeTypeOf('function');
    }
});

it('requires confirmation for list deletion and never displays variable values', async () => {
    const { settings, save, render, refresh } = setup();
    settings.env.push({ name: 'TOKEN', platform: '*', value: 'private-value' });
    const [, env] = render();
    expect(JSON.stringify(env)).not.toContain('private-value');
    vi.mocked(confirmAction).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await env.onDelete!(0);
    expect(vi.mocked(confirmAction).mock.calls[0][2]).toBe('TOKEN · All platforms');
    expect(settings.env).toHaveLength(1);
    expect(save).not.toHaveBeenCalled();
    await env.onDelete!(0);
    expect(settings.env).toHaveLength(0);
    expect(save).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
});

it('restores the same preset at its original index after a failed write', async () => {
    const { settings, save, render, refresh } = setup();
    const before = settings.presets.slice();
    const [presets] = render();
    vi.mocked(confirmAction).mockResolvedValue(true);
    save.mockRejectedValueOnce(new Error('unavailable'));
    await presets.onDelete!(2);
    expect(settings.presets).toEqual(before);
    expect(refresh).not.toHaveBeenCalled();
    await presets.onDelete!(2);
    await presets.onDelete!(2);
    expect(settings.presets).toEqual(before.filter((_, i) => i !== 2));
    expect(refresh).toHaveBeenCalledOnce();
});

it('ignores a pending deletion if settings are reset during confirmation', async () => {
    const { settings, manager, save, render } = setup();
    const [presets] = render();
    vi.mocked(confirmAction).mockResolvedValue(true);
    const pending = presets.onDelete!(0);
    manager.settings = normalizeExport(null);
    await pending;
    expect(settings.presets).toEqual(manager.settings.presets);
    expect(save).not.toHaveBeenCalled();
});

it('never persists a failed deletion in a later write', async () => {
    const { manager, render, settings } = setup();
    const original = settings.presets[0].id;
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const writes: typeof settings[] = [];
    const writer = new SaveQueue(() => settings, async snapshot => {
        writes.push(snapshot);
        if (writes.length === 1) { await wait; throw new Error('offline'); }
    });
    Object.assign(manager.plugin, {
        settingsWriter: writer,
        saveSettings: (rollback?: () => void) => writer.request(0, rollback)
    });
    vi.mocked(confirmAction).mockResolvedValue(true);
    const deleting = render()[0].onDelete!(0);
    await vi.waitFor(() => expect(writes).toHaveLength(1));
    settings.open = !settings.open;
    const next = writer.request();
    release();
    await Promise.all([deleting, next]);
    expect(settings.presets[0].id).toBe(original);
    expect(writes[1].presets[0].id).toBe(original);
    expect(writes[1].open).toBe(settings.open);
});
