import { fieldsFor, settingsOf } from "./utils/settings/fields";
import { settingsWriter, watchExit, reportApplyError } from "./utils/settings/lifecycle";
import { App, Platform, Plugin } from 'obsidian';
import type { ExportManager } from './export/manager';
import { ManagedNumberRecord, normalizeSettings, NoteAssistantSettings, NumberingModule } from './settings';
import { SearchableTab, SettingsTree } from './searchable-settings';
import type { Fields } from './searchable-settings';
import en from './i18n/locales/en';
import { t } from './i18n/helpers';

import { HeadingsManager } from './headings/manager';
import { renderHeadingsSettings } from './headings/settings-ui';
import { FormulasManager } from './formulas/manager';
import { renderFormulasSettings } from './formulas/settings-ui';
import { AutoNumberingController } from './auto-numbering';
import { TocManager } from './toc/manager';
import { renderTocSettings } from './toc/settings-ui';


export default class NoteAssistantPlugin extends Plugin {
    readonly settingsWriter = settingsWriter(this, () => this.settings, data => this.saveData(data));
    settings: NoteAssistantSettings;
    headingsManager: HeadingsManager;
    formulasManager: FormulasManager;
    autoNumberingController: AutoNumberingController;
    tocManager: TocManager;
    exportManager?: ExportManager;

    async onload() {
        watchExit(this, this.settingsWriter);
        console.log('Loading Note Assistant...');
        console.log('Loading Settings...');
        await this.loadSettings();

        // Initialize Managers
        this.headingsManager = new HeadingsManager(this.app, this);
        this.formulasManager = new FormulasManager(this.app, this);
        this.tocManager = new TocManager(this);

        // Initialize Auto Controller
        this.autoNumberingController = new AutoNumberingController(
            this.app,
            this,
            this.headingsManager,
            this.formulasManager
        );

        // Managers and listeners are registered once. Runtime gates enforce module switches.
        await this.headingsManager.onload();
        await this.formulasManager.onload();
        this.autoNumberingController.onload();
        this.tocManager.onload();

        this.registerEvent(
            this.app.vault.on('rename', async (file, oldPath) => {
                await this.moveOwnership(oldPath, file.path).catch(reportApplyError);
            })
        );
        this.registerEvent(
            this.app.vault.on('delete', async (file) => {
                await this.removeOwnership(file.path).catch(reportApplyError);
            })
        );

        // --- Centralized Command Registration ---

        // Headings
        this.addCommand({
            id: 'configure-headings',
            name: t('command.configureHeadings'),
            callback: () => {
                if (this.settings.myHeadings.enabled) this.headingsManager.openControlModal();
            }
        });

        // Formulas
        this.addCommand({
            id: 'configure-formulas',
            name: t('command.configureFormulas'),
            callback: () => {
                if (this.settings.myFormulas.enabled) this.formulasManager.openControlModal();
            }
        });

        if (Platform.isDesktopApp) {
            try {
                const { ExportManager } = await import('./export/manager');
                this.exportManager = new ExportManager(this);
                this.exportManager.onload();
            } catch (error) {
                console.error('Could not initialize Note Assistant export', error);
            }
        }
        this.addSettingTab(new NoteAssistantSettingsTab(this.app, this));
    }

    onunload() {
        this.exportManager?.onunload();
        void this.settingsWriter.stop().catch(reportApplyError);
        console.log('Unloading Note Assistant...');
        this.headingsManager?.onunload();
        this.formulasManager?.onunload();
        this.autoNumberingController?.onunload();
    }

    async loadSettings() {
        this.settings = normalizeSettings(await this.loadData());
        try {
            await this.saveSettings();
        } catch (error) {
            console.error('Note Assistant could not persist normalized settings', error);
        }
    }

    saveSettings(restore?: () => void): Promise<void> {
        return this.settingsWriter.request(0, restore);
    }

    getOwnershipRecords(module: NumberingModule, filePath: string): ManagedNumberRecord[] {
        return [...(this.settings.ownership[module][filePath] ?? [])];
    }

    async setOwnershipRecords(
        module: NumberingModule,
        filePath: string,
        records: ManagedNumberRecord[]
    ): Promise<void> {
        const current = this.settings.ownership[module][filePath] ?? [];
        if (JSON.stringify(current) === JSON.stringify(records)) return;
        if (records.length === 0) delete this.settings.ownership[module][filePath];
        else this.settings.ownership[module][filePath] = records;
        await this.saveSettings();
    }

    private async moveOwnership(oldPath: string, newPath: string): Promise<void> {
        let changed = false;
        for (const module of ['headings', 'formulas'] as NumberingModule[]) {
            for (const path of Object.keys(this.settings.ownership[module])) {
                if (path !== oldPath && !path.startsWith(`${oldPath}/`)) continue;
                const destination = `${newPath}${path.slice(oldPath.length)}`;
                this.settings.ownership[module][destination] = this.settings.ownership[module][path];
                delete this.settings.ownership[module][path];
                changed = true;
            }
        }
        if (changed) await this.saveSettings();
    }

    private async removeOwnership(path: string): Promise<void> {
        let changed = false;
        for (const module of ['headings', 'formulas'] as NumberingModule[]) {
            for (const ownedPath of Object.keys(this.settings.ownership[module])) {
                if (ownedPath !== path && !ownedPath.startsWith(`${path}/`)) continue;
                delete this.settings.ownership[module][ownedPath];
                changed = true;
            }
        }
        if (changed) await this.saveSettings();
    }
}

class NoteAssistantSettingsTab extends SearchableTab {
    plugin: NoteAssistantPlugin;

    constructor(app: App, plugin: NoteAssistantPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    protected defineSettings(): SettingsTree {
        const tree = new SettingsTree(
            (key) => t(key as keyof typeof en),
            (key) => en[key as keyof typeof en]
        );
        this.renderSections(tree);
        return tree;
    }
    private renderSections(containerEl: SettingsTree) {
        const general = containerEl.group(containerEl.items, 'general');
        fieldsFor(general, settingsOf(this.plugin)).field({
            name: 'settings.refreshInterval',
            desc: 'settings.refreshIntervalDescription',
            control: { type: 'number', min: 100, max: 60000, step: 1, placeholder: '1000' },
            path: 'refreshInterval',
            validate: value => Number.isSafeInteger(value) && value >= 100 && value <= 60000,
            validationMessage: t('settings.refreshRange')
        });

        // MyHeadings Section
        this.addPluginSection(
            containerEl,
            'module.headings',
            () => this.plugin.settings.myHeadings.enabled,
            async (value) => {
                this.plugin.settings.myHeadings.enabled = value;
                await this.plugin.saveSettings();
                if (this.plugin.settingsWriter.isClosed() || this.plugin.settings.myHeadings.enabled !== value) return;

                this.plugin.autoNumberingController.settingsChanged();
            },
            (el) => {
                renderHeadingsSettings(el, this.plugin.headingsManager, () => this.refreshSettings());
            }
        );

        // MyFormulas Section
        this.addPluginSection(
            containerEl,
            'module.formulas',
            () => this.plugin.settings.myFormulas.enabled,
            async (value) => {
                this.plugin.settings.myFormulas.enabled = value;
                await this.plugin.saveSettings();
                if (this.plugin.settingsWriter.isClosed() || this.plugin.settings.myFormulas.enabled !== value) return;

                this.plugin.autoNumberingController.settingsChanged();
            },
            (el) => {
                renderFormulasSettings(
                    el,
                    this.plugin.formulasManager,
                    () => this.refreshSettings()
                );
            }
        );

        this.addPluginSection(
            containerEl,
            'module.toc',
            () => this.plugin.settings.myToc.enabled,
            async enabled => {
                this.plugin.settings.myToc.enabled = enabled;
                await this.plugin.saveSettings();
                if (this.plugin.settingsWriter.isClosed() || this.plugin.settings.myToc.enabled !== enabled) return;
                this.plugin.tocManager.settingsChanged();
            },
            el => renderTocSettings(el, this.plugin.tocManager, () =>
                this.refreshSettings())
        );

        const exporter = this.plugin.exportManager;
        if (exporter) this.addPluginSection(
            containerEl, 'module.export',
            () => exporter.settings.enabled,
            async enabled => {
                exporter.settings.enabled = enabled;
                await this.plugin.saveSettings();
            },
            el => exporter.renderSettings(el, () => this.refreshSettings())
        );
    }

    addPluginSection(
        containerEl: SettingsTree,
        key: Parameters<typeof t>[0],
        isEnabled: () => boolean,
        onToggle: (value: boolean) => Promise<void>,
        renderBody: (target: Fields) => void
    ) {
        const section = containerEl.group(containerEl.page(key), key);
        const aliases: Record<string, string[]> = {
            'module.export': ['Pandoc', 'PDF', 'Word', 'Export'],
            'module.headings': [t('headings.autoNumber'), t('shifter.title'), 'heading numbering'],
            'module.formulas': [t('formulas.autoNumber'), t('formulas.mode'), 'formula numbering', 'equation'],
            'module.toc': ['TOC', 'Inline TOC', 'table of contents', t('toc.command.insert')]
        };
        section.field(
            key,
            undefined,
            { type: 'toggle' },
            isEnabled,
            async (enabled) => {
                await onToggle(enabled);
                this.refreshSettings();
            },
            aliases[key]
        );
        if (isEnabled()) renderBody(section);
    }
}
