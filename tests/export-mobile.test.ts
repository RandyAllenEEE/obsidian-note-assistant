import { build } from 'esbuild';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';
import { normalizeExport } from '../src/export/config';

it('starts the bundled mobile plugin without desktop globals and preserves desktop export preferences', async () => {
    const { outputFiles } = await build({
        entryPoints: ['src/main.ts'], bundle: true, write: false, packages: 'external',
        format: 'cjs', target: 'es2018', loader: { '.lua': 'text', '.tex': 'text', '.sty': 'text' }
    });
    const myExport = normalizeExport(null);
    myExport.lastSuccessful.win32 = { id: 'pdf', directory: 'E:/Exports', layout: 'neurips.tex' };
    myExport.env.push({ platform: 'linux', name: 'TEST', value: 'ok' });
    const save = vi.fn(async () => {});
    const commands: string[] = [];
    const module = { exports: {} as any };
    const obsidian = {
        Plugin: class {
            app = {
                workspace: { on: vi.fn(), offref: vi.fn(), onLayoutReady: vi.fn() },
                vault: { on: vi.fn() }, metadataCache: { on: vi.fn(), offref: vi.fn() }
            };
            loadData = async () => ({ myExport });
            saveData = save;
            registerEvent() {}
            registerEditorExtension() {}
            registerHoverLinkSource() {}
            registerMarkdownCodeBlockProcessor() {}
            registerView() {}
            registerDomEvent() {}
            register() {}
            addCommand(c: { id: string }) { commands.push(c.id); }
            addSettingTab(tab: any) { this.tab = tab; }
            tab: any;
        },
        getLanguage: () => 'en',
        Component: class {}, ItemView: class {}, PluginSettingTab: class {}, Modal: class {}, MarkdownRenderChild: class {},
        Platform: { isDesktopApp: false, isMobileApp: true }
    };
    const desktop: string[] = [];
    const require = (name: string) => {
        if (name === 'obsidian') return obsidian;
        if (name === '@codemirror/view') return {
            keymap: { of: vi.fn() }, ViewPlugin: { fromClass: vi.fn() }, EditorView: { updateListener: { of: vi.fn() } }
        };
        if (name === '@codemirror/state') return { Prec: { high: vi.fn() } };
        desktop.push(name);
        throw new Error(name);
    };
    runInNewContext(outputFiles[0].text, {
        module, require, setTimeout, clearTimeout, document: {},
        window: { addEventListener: vi.fn(), removeEventListener: vi.fn() }
    });
    const plugin = new module.exports.default();
    await plugin.onload();
    expect(commands).toEqual(expect.arrayContaining(['configure-headings', 'configure-formulas', 'open-outline', 'prev-heading', 'next-heading']));
    expect(commands).not.toContain('export');
    expect(commands).not.toContain('quick-export');
    expect(plugin.tab.getSettingDefinitions().filter((item: any) => item.type === 'page')).toHaveLength(3);
    plugin.settings.myHeadings.enabled = false;
    await plugin.saveSettings();
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ myExport }));
    plugin.onunload();
    expect(desktop).toEqual([]);
});
