import { vaultPreferences } from '../utils/vault-preferences';
import { FileSystemAdapter, Notice, TFile, getFrontMatterInfo, parseLinktext, parseYaml } from 'obsidian';
import * as path from 'path';
import { homedir } from 'os';
import type NoteAssistantPlugin from '../main';
import type { Fields } from '../searchable-settings';
import { t } from '../i18n/helpers';
import { draft, type Draft, type ExportSettings } from './config';
import { execute, validate, ExportConfigError, type Issue } from './executor';
import { desktop, ExportModal, confirmFiles, showText } from './modal';
import { localValue, platform, type Source } from './resolver';
import { ensureResources } from './resources';
import { renderExportSettings } from './settings-ui';

export function initialDraft(settings: ExportSettings, basename: string, sourceDir: string, documents: string, quick: boolean) {
    const previous = settings.lastSuccessful[platform];
    const match = settings.presets.find(p => p.id === previous?.id);
    const preset = match ?? settings.presets[0];
    if (!preset) throw new Error(t('export.empty'));
    const directory = quick && previous ? previous.directory
        : settings.directoryMode === 'same' ? sourceDir
        : settings.directoryMode === 'custom' ? localValue(settings.directory)
        : previous?.directory || documents;
    const request = draft(preset, basename, directory, match ? previous?.layout : '');
    const issue: Issue | undefined = previous && !match ? { field: 'preset', message: t('export.missingPreset') }
        : match && previous?.layout && !preset.layout ? { field: 'preset', message: t('export.layoutChanged') } : undefined;
    return { request, issue, previous };
}

export function captureExport(settings: ExportSettings, request: Draft) {
    return structuredClone({ settings, request });
}

export class ExportManager {
    private readonly controller = new AbortController();
    private modal?: ExportModal;
    private busy = false;

    constructor(readonly plugin: NoteAssistantPlugin) {}
    get settings() { return this.plugin.settings.myExport; }
    get signal() { return this.controller.signal; }

    onload() {
        const { plugin } = this;
        const { workspace } = plugin.app;
        const available = (file: TFile | null): file is TFile =>
            this.settings.enabled && file?.extension.toLowerCase() === 'md';
        for (const quick of [false, true]) {
            plugin.addCommand({
                id: quick ? 'quick-export' : 'export',
                name: t(quick ? 'export.quick' : 'export.normal'),
                checkCallback: checking => {
                    const file = workspace.getActiveFile();
                    if (!available(file)) return false;
                    if (!checking) void this.start(file, quick);
                    return true;
                }
            });
        }
        plugin.registerEvent(workspace.on('file-menu', (menu, file) => {
            if (file instanceof TFile && available(file)) {
                menu.addItem(item => item.setTitle(t('export.normal')).setIcon('file-output')
                    .onClick(() => { void this.start(file, false); }));
            }
        }));
    }

    renderSettings(fields: Fields, refresh: () => void) {
        renderExportSettings(fields, this, refresh);
    }

    onunload() {
        this.controller.abort();
        this.modal?.close();
    }

    private async start(file: TFile, quick: boolean) {
        if (!this.settings.enabled || this.signal.aborted) return;
        if (this.busy || this.modal) { new Notice(t('export.busy')); return; }
        this.busy = true;
        const { app, manifest } = this.plugin;
        try {
            if (!this.settings.presets.length) {
                this.modal = new ExportModal(app, file.path, this.settings, undefined, async () => false,
                    () => { this.modal = undefined; });
                this.modal.open();
                return;
            }
            const adapter = app.vault.adapter;
            if (!(adapter instanceof FileSystemAdapter) || !manifest.dir) throw new Error(t('export.noNote'));
            const pluginDir = adapter.getFullPath(manifest.dir);
            const sourcePath = file.path;
            const sourceDir = path.dirname(adapter.getFullPath(sourcePath));
            const documents = desktop().remote?.app?.getPath('documents') || homedir();
            const { request, issue, previous } = initialDraft(this.settings, file.basename, sourceDir, documents, quick);
            let problem = issue;
            const submit = async (selection: Draft, signal: AbortSignal) => {
                if (!this.settings.enabled || signal.aborted || this.signal.aborted) return false;
                if (file.path !== sourcePath || app.vault.getAbstractFileByPath(sourcePath) !== file)
                    return { field: 'settings', message: t('export.noNote') } as Issue;
                return this.submit(file, adapter, pluginDir, selection, signal);
            };
            if (quick && previous && !problem) {
                const result = await submit(request, this.signal);
                if (typeof result === 'boolean') return;
                problem = result;
            }
            if (this.signal.aborted) return;
            this.modal = new ExportModal(app, sourcePath, this.settings, request, submit,
                () => { this.modal = undefined; }, problem);
            this.modal.open();
        } catch (error) {
            if (!this.signal.aborted) showText(app, t('export.failed'), String(error));
        } finally {
            this.busy = false;
        }
    }

    private async source(file: TFile, adapter: FileSystemAdapter, plugin: string,
        preferences: ReturnType<typeof vaultPreferences>): Promise<Source> {
        const { vault, metadataCache } = this.plugin.app;
        const location = adapter.getFullPath(file.path);
        const current = path.dirname(location);
        const root = adapter.getBasePath();
        const text = await vault.read(file);
        const info = getFrontMatterInfo(text);
        const metadata = info.exists ? parseYaml(info.frontmatter) : {};
        const { attachmentFolder: folder, markdown } = preferences;
        const attachment = folder === '/' ? root : path.resolve(folder.startsWith('.') ? current : root, folder);
        const folders = new Set<string>();
        for (const embed of metadataCache.getFileCache(file)?.embeds ?? []) {
            const dest = metadataCache.getFirstLinkpathDest(parseLinktext(embed.link).path, file.path);
            if (dest) folders.add(path.dirname(adapter.getFullPath(dest.path)));
        }
        return {
            file: location, vault: root, plugin, attachment, embeds: [...folders],
            markdown, metadata: metadata ?? {}
        };
    }

    private async submit(file: TFile, adapter: FileSystemAdapter, pluginDir: string, selection: Draft,
        signal: AbortSignal): Promise<boolean | Issue> {
        const { app } = this.plugin;
        const sourcePath = file.path;
        const preferences = vaultPreferences(app.vault);
        const live = this.settings;
        const { settings, request } = captureExport(live, selection);
        let notice: Notice | undefined;
        try {
            await ensureResources(pluginDir);
            const issue = await validate(request, settings, pluginDir);
            if (issue) return issue;
            if (signal.aborted) return false;
            const current = () => file.path === sourcePath && app.vault.getAbstractFileByPath(sourcePath) === file;
            if (!current()) return { field: 'settings', message: t('export.noNote') };
            const source = await this.source(file, adapter, pluginDir, preferences);
            if (!current()) return { field: 'settings', message: t('export.noNote') };
            const result = await execute({
                source, settings, request, signal,
                confirm: (files, original) => confirmFiles(app, files, original, signal),
                progress: message => {
                    if (!settings.progress) return;
                    if (notice) notice.setMessage(message);
                    else notice = new Notice(message, 0);
                }
            });
            if (!result || signal.aborted) return false;
            const { preset, directory, layout } = request;
            if (this.settings === live && live.presets.some(p => p.id === preset.id)) {
                live.lastSuccessful[platform] = { id: preset.id, directory, layout };
                try { await this.plugin.saveSettings(); } catch { if (!signal.aborted) new Notice(t('export.historyError')); }
            }
            if (signal.aborted) return false;
            if (result.output) showText(app, t('export.output'), result.output);
            new Notice(t('export.success', { file: result.file || preset.name }));
            const target = result.file;
            if (target) {
                try {
                    const shell = desktop().shell;
                    if (preset.reveal === 'inherit' ? settings.reveal : preset.reveal === 'yes') shell.showItemInFolder(target);
                    if (preset.open === 'inherit' ? settings.open : preset.open === 'yes') {
                        const error = await shell.openPath(target);
                        if (error) throw new Error(error);
                    }
                } catch { new Notice(t('export.openFailed', { file: target })); }
            }
            return true;
        } catch (error) {
            if (signal.aborted) return false;
            const message = error instanceof Error ? error.message : String(error);
            if (error instanceof ExportConfigError) return { field: 'settings', message };
            showText(app, t('export.failed'), message);
            return false;
        } finally {
            notice?.hide();
        }
    }
}
