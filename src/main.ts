import { fieldsFor, settingsOf } from "./utils/settings/fields";
import { observe, settingsWriter, watchExit, reportApplyError } from "./utils/settings/lifecycle";
import { App, Plugin, Setting } from 'obsidian';
import { ManagedNumberRecord, normalizeSettings, NoteAssistantSettings, NumberingModule } from './settings';
import { SearchableTab, SettingsTree } from './searchable-settings';
import { rows, type Target } from './setting-rows';
import en from './i18n/locales/en';
import { t } from './i18n/helpers';

import { HeadingsManager } from './headings/manager';
import { renderHeadingsSettings } from './headings/settings-ui';
import { FormulasManager } from './formulas/manager';
import { renderFormulasSettings } from './formulas/settings-ui';
import { AutoNumberingController } from './auto-numbering';
import { TocManager } from './toc/manager';
import { renderTocSettings } from './toc/settings-ui';

import { createSettingsList } from './settings-list';

export default class NoteAssistantPlugin extends Plugin {
    readonly settingsWriter = settingsWriter(this, () => this.settings, data => this.saveData(data));
    settings: NoteAssistantSettings;
    headingsManager: HeadingsManager;
    formulasManager: FormulasManager;
    autoNumberingController: AutoNumberingController;
    tocManager: TocManager;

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

        this.addSettingTab(new NoteAssistantSettingsTab(this.app, this));
    }

    onunload() {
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

    saveSettings(): Promise<void> {
        return this.settingsWriter.request();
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
    display(): void {
        const { containerEl } = this;

        containerEl.empty();
        containerEl.addClass('note-assistant-settings');
        this.renderSections(containerEl);
    }
    private renderSections(containerEl: HTMLElement | SettingsTree) {
        const general =
            'page' in containerEl
                ? containerEl.group(containerEl.items, 'general')
                : createSettingsList(containerEl);

        fieldsFor(rows(general), settingsOf(this.plugin)).field({
            name: 'settings.refreshInterval',
            desc: 'settings.refreshIntervalDescription',
            control: { type: 'text', placeholder: '1000' },
            path: "refreshInterval",
            fromStorage: String,
            toStorage: value => parseInt(value),
            validate: value => parseInt(value) > 0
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
                renderHeadingsSettings(el, this.plugin.headingsManager);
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
                    'field' in el ? () => this.refreshSettings() : undefined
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
                'field' in el ? this.refreshSettings() : this.display())
        );
    }

    addPluginSection(
        containerEl: HTMLElement | SettingsTree,
        key: Parameters<typeof t>[0],
        isEnabled: () => boolean,
        onToggle: (value: boolean) => Promise<void>,
        renderBody: (target: Target) => void
    ) {
        const title = t(key);
        if ('page' in containerEl) {
            const section = containerEl.group(containerEl.page(key), key);
            const aliases: Record<string, string[]> = {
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
            return;
        }
        const details = createSettingsList(containerEl).createEl('details', { cls: 'assistant-module-frame' });
        details.open = false;

        const summary = details.createEl('summary', { cls: 'assistant-settings-section-header' });

        const titleContainer = summary.createEl('div', { cls: 'settings-section-title' });
        titleContainer.createEl('strong', { text: title });

        // Toggle Switch Container
        const toggleContainer = summary.createEl('div');
        toggleContainer.onclick = (e) => e.stopPropagation();

        const toggleSetting = new Setting(toggleContainer).addToggle((toggle) =>
            toggle.setValue(isEnabled()).onChange(observe(async (value) => {
                await onToggle(value);
                this.display();
            }))
        );
        // Remove default setting padding/border to fit in header
        toggleSetting.settingEl.style.border = 'none';
        toggleSetting.settingEl.style.padding = '0';
        toggleSetting.infoEl.remove(); // Remove empty info

        const content = details.createEl('div');

        if (isEnabled()) {
            renderBody(content);
        } else {
            content.createEl('i', { text: t('settings.moduleDisabled') });
        }
    }
}
