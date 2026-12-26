import { commitSettings } from '../utils/settings/save-queue';
import { Modal, Notice, Setting } from 'obsidian';
import { t } from '../i18n/helpers';
import en from '../i18n/locales/en';
import type { Fields } from '../searchable-settings';
import { handleChange, observe } from '../utils/settings/lifecycle';
import { builtins, normalizeExport, validName, type Env, type Option, type Preset } from './config';
import { checkPandoc } from './executor';
import type { ExportManager } from './manager';
import { confirmAction, pathField } from './modal';
import { platform } from './resolver';

type Refresh = () => void;

export function renderExportSettings(fields: Fields, manager: ExportManager, refresh: Refresh) {
    const { settings, plugin } = manager;
    const save = () => plugin.saveSettings();
    const main = fields.section('export.general');
    main.custom('export.pandoc', 'export.pandocHint', row => {
        pathField(row, settings.pandoc[platform] ?? '', false, value => {
            settings.pandoc[platform] = value;
            handleChange(save);
        });
        row.addButton(b => b.setButtonText(t('export.detect')).onClick(async () => {
            b.setDisabled(true);
            try {
                const version = await checkPandoc(settings, manager.signal);
                if (manager.signal.aborted || !b.buttonEl.isConnected) return;
                const parts = version.match(/(\d+)\.(\d+)(?:\.(\d+))?/);
                const old = parts && (+parts[1] < 3 || (+parts[1] === 3 &&
                    (+parts[2] < 1 || (+parts[2] === 1 && +(parts[3] ?? 0) < 7))));
                new Notice(old ? t('export.oldVersion', { version }) : version);
            } catch (error) { if (!manager.signal.aborted && b.buttonEl.isConnected) new Notice(String(error)); }
            finally { b.setDisabled(false); }
        }));
    });
    const directories = { auto: t('export.auto'), same: t('export.same'), custom: t('export.customDir') };
    main.field('export.directory', undefined, { type: 'dropdown', options: directories },
        () => settings.directoryMode, async value => {
            if (value !== 'same' && value !== 'custom' && value !== 'auto') return;
            settings.directoryMode = value;
            await save();
            refresh();
        });
    if (settings.directoryMode === 'custom') {
        main.custom('export.customDir', undefined, row =>
            pathField(row, settings.directory[platform] ?? '', true, value => {
                settings.directory[platform] = value;
                handleChange(save);
            }));
    }
    for (const key of ['open', 'reveal', 'progress'] as const) {
        main.field('export.' + key, undefined, { type: 'toggle' }, () => settings[key], async value => {
            settings[key] = value;
            await save();
        });
    }
    let deleting = false;
    function deleteFrom<T extends Preset | Env>(items: T[]) {
        // The native list reports an index in the rendered snapshot, even after a refresh.
        const displayed = items.slice();
        return observe(async (index: number) => {
            const item = displayed[index];
            if (!item || deleting || !items.includes(item) || manager.settings !== settings) return;
            deleting = true;
            try {
                const name = 'platform' in item ? [item.name, platformNames()[item.platform]].join(' · ') : item.name;
                // After Delete/Backspace the native list refocuses its row. Open after that event.
                await new Promise<void>(resolve => setTimeout(resolve, 0));
                if (manager.signal.aborted || manager.settings !== settings || !items.includes(item)) return;
                if (!await confirmAction(plugin.app, t('export.deleteConfirm'), name, t('export.delete'), [], manager.signal)) return;
                if (manager.settings !== settings || plugin.settingsWriter.isClosed()) return;
                const current = items.indexOf(item);
                if (current < 0) return;
                items.splice(current, 1);
                await commitSettings(undo => plugin.saveSettings(undo), () => {
                    if (!items.includes(item)) items.splice(current, 0, item);
                });
                if (manager.signal.aborted || manager.settings !== settings) return;
                refresh();
            } finally {
                deleting = false;
            }
        });
    }
    main.items.push({
        name: t('export.commandsAndEnv'), desc: [t('export.trust'), t('export.envHint')].join(' '),
        aliases: [t('export.addPreset'), en['export.addPreset'], t('export.addEnv'), en['export.addEnv']]
    });
    fields.parent.push({
        type: 'list', heading: t('export.presets'),
        addItem: { name: t('export.addPreset'), action: () => new PresetEditor(manager, refresh).open() },
        emptyState: t('export.noPresets'),
        onDelete: deleteFrom(settings.presets),
        items: settings.presets.map(item => ({
            name: item.name, desc: [item.type === 'custom' ? t('export.custom') : 'Pandoc', item.extension].join(' · '),
            aliases: [t('export.presets'), item.extension],
            action: () => new PresetEditor(manager, refresh, item).open()
        }))
    });
    fields.parent.push({
        type: 'list', heading: t('export.environment'),
        addItem: { name: t('export.addEnv'), action: () => new EnvEditor(manager, refresh).open() },
        emptyState: t('export.noEnv'),
        onDelete: deleteFrom(settings.env),
        items: settings.env.map(item => ({
            name: item.name, desc: platformNames()[item.platform],
            aliases: [t('export.environment')],
            action: () => new EnvEditor(manager, refresh, item).open()
        }))
    });
    let resetting = false;
    fields.section('export.reset').custom('export.resetAll', undefined, row => row.addButton(b =>
        b.setButtonText(t('export.reset')).setDestructive().onClick(observe(async () => {
            if (resetting || manager.signal.aborted || manager.settings !== settings) return;
            resetting = true;
            b.setDisabled(true);
            try {
                if (!await confirmAction(plugin.app, t('export.resetAll'), t('export.resetHint'), t('export.reset'), [], manager.signal)) return;
                if (manager.signal.aborted || manager.settings !== settings) return;
                const reset = normalizeExport(null);
                plugin.settings.myExport = reset;
                await commitSettings(undo => plugin.saveSettings(undo), () => {
                    if (plugin.settings.myExport === reset) plugin.settings.myExport = settings;
                });
                if (!manager.signal.aborted) refresh();
            } finally {
                resetting = false;
                b.setDisabled(false);
            }
        }))));
}

const platformNames = () => ({ '*': t('export.all'), win32: 'Windows', darwin: 'macOS', linux: 'Linux' });

abstract class ListEditor<T> extends Modal {
    constructor(protected manager: ExportManager, private refresh: Refresh,
        protected items: T[], protected existing?: T) {
        super(manager.plugin.app);
    }

    protected actions(item: T, validate: () => string | undefined) {
        const { plugin, settings } = this.manager;
        let saving = false;
        const row = new Setting(this.contentEl);
        row.addButton(b => b.setButtonText(t('common.cancel')).onClick(() => this.close()))
            .addButton(b => b.setCta().setButtonText(t('common.save')).onClick(observe(async () => {
                if (saving || plugin.settingsWriter.isClosed() || this.manager.settings !== settings) return;
                const issue = validate();
                if (issue) { new Notice(issue); return; }
                const index = this.existing ? this.items.indexOf(this.existing) : this.items.length;
                if (index < 0) return;
                saving = true;
                row.setDisabled(true);
                const updated = structuredClone(item);
                this.items[index] = updated;
                try {
                    await commitSettings(undo => plugin.saveSettings(undo), () => {
                        const at = this.items.indexOf(updated);
                        if (at < 0) return;
                        if (this.existing) this.items[at] = this.existing;
                        else this.items.splice(at, 1);
                    });
                } finally {
                    saving = false;
                    row.setDisabled(false);
                }
                if (plugin.settingsWriter.isClosed() || this.manager.settings !== settings) return;
                this.close();
                this.refresh();
            })));
    }

    protected text(name: string, value: string, update: (value: string) => void, multiline = false) {
        const row = new Setting(this.contentEl).setName(name);
        if (multiline) row.addTextArea(c => {
            c.setValue(value).onChange(update);
            c.inputEl.rows = 4;
            c.inputEl.spellcheck = false;
        });
        else row.addText(c => c.setValue(value).onChange(update));
    }
}

class EnvEditor extends ListEditor<Env> {
    constructor(manager: ExportManager, refresh: Refresh, existing?: Env) {
        super(manager, refresh, manager.settings.env, existing);
    }

    onOpen() {
        this.setTitle(t('export.environment'));
        const item: Env = this.existing ? { ...this.existing } : { platform, name: '', value: '' };
        new Setting(this.contentEl).setName(t('export.platform')).setDesc(t('export.envHint')).addDropdown(menu =>
            menu.addOptions(platformNames()).setValue(item.platform).onChange(value => item.platform = value as Env['platform']));
        this.text(t('export.name'), item.name, value => item.name = value.trim());
        this.text(t('export.value'), item.value, value => item.value = value, true);
        this.actions(item, () => {
            if (!validName(item.name) || this.items.some(other => other !== this.existing &&
                other.name === item.name && other.platform === item.platform)) return t('export.invalidEnv');
        });
    }
}

class PresetEditor extends ListEditor<Preset> {
    private readonly bases = builtins();
    private base = 'custom';
    private item: Preset;

    constructor(manager: ExportManager, refresh: Refresh, existing?: Preset) {
        super(manager, refresh, manager.settings.presets, existing);
        this.item = existing ? structuredClone(existing) : this.create();
    }

    private create() {
        const preset = this.bases.find(p => p.id === this.base);
        const value: Preset = preset ?? {
            ...this.bases[0], type: 'custom', command: '', arguments: '', extension: '.ext'
        };
        return { ...value, options: [], name: '', id: crypto.randomUUID() };
    }

    onOpen() {
        this.contentEl.addClass('na-export');
        this.setTitle(t(this.existing ? 'export.editPreset' : 'export.addPreset'));
        this.render();
    }

    private render() {
        const el = this.contentEl;
        el.empty();
        const p = this.item;
        if (!this.existing) new Setting(el).setName(t('export.base')).addDropdown(menu => {
            menu.addOption('custom', t('export.custom'));
            for (const base of this.bases) menu.addOption(base.id, base.name);
            menu.setValue(this.base).onChange(value => {
                this.base = value;
                this.item = { ...this.create(), name: p.name };
                this.render();
            });
        });
        this.text(t('export.name'), p.name, v => p.name = v);
        this.text(t('export.extension'), p.extension, v => p.extension = v);
        if (p.type === 'pandoc') {
            this.text(t('export.arguments'), p.arguments, v => p.arguments = v, true);
            this.text(t('export.fixed'), p.extra, v => p.extra = v, true);
            new Setting(el).setName(t('export.layout')).addToggle(c => c.setValue(p.layout).onChange(v => p.layout = v));
            new Setting(el).setName(t('export.after')).addToggle(c => c.setValue(p.after).onChange(v => {
                p.after = v;
                this.render();
            }));
        } else {
            new Setting(el).setName(t('export.showOutput')).addToggle(c => c.setValue(p.showOutput).onChange(v => p.showOutput = v));
        }
        if (p.type === 'custom' || p.after) this.text(t('export.command'), p.command, v => p.command = v, true);
        for (const key of ['open', 'reveal'] as const) {
            new Setting(el).setName(t(key === 'open' ? 'export.open' : 'export.reveal')).addDropdown(menu =>
                menu.addOptions({ inherit: t('export.inherit'), yes: t('export.yes'), no: t('export.no') })
                    .setValue(p[key]).onChange(v => p[key] = v as Preset['open']));
        }
        new Setting(el).setName(t('export.options')).setDesc(t('export.optionsHint')).addButton(b =>
            b.setButtonText(t('export.add')).onClick(() => {
                p.options.push({ key: '', label: '', kind: 'text', choices: [] });
                this.render();
            }));
        p.options.forEach((opt, index) => {
            new Setting(el).setName(t('export.kind')).addDropdown(menu => menu.addOptions({
                text: t('export.text'), checkbox: t('export.checkbox'), dropdown: t('export.dropdown'), file: t('export.file')
            }).setValue(opt.kind).onChange(v => { opt.kind = v as Option['kind']; this.render(); }))
                .addExtraButton(b => b.setIcon('trash').setTooltip(t('export.delete')).onClick(() => {
                    p.options.splice(index, 1);
                    this.render();
                }));
            this.text(t('export.optionKey'), opt.key, v => opt.key = v.trim());
            this.text(t('export.label'), opt.label, v => opt.label = v);
            if (opt.kind === 'dropdown') this.text(t('export.choices'), opt.choices.join('\n'),
                v => opt.choices = v.split(/\r?\n/).map(s => s.trim()).filter(Boolean), true);
        });
        el.createEl('p', { text: t('export.trust'), cls: 'setting-item-description' });
        this.actions(p, () => {
            p.name = p.name.trim();
            if (!p.name || this.items.some(item => item.id !== p.id && item.name === p.name)) return t('export.invalidName');
            if ((p.type === 'custom' || p.after) && !p.command.trim()) return t('export.missingCommand');
            if ((p.type === 'pandoc' && (!p.arguments.trim() || !p.extension.trim())) ||
                /[\\/\r\n]/.test(p.extension)) return t('export.invalidArgs');
            const keys = new Set(['textemplate']);
            for (const opt of p.options) {
                if (!validName(opt.key) || !opt.label.trim() || keys.has(opt.key) ||
                    (opt.kind === 'dropdown' && !opt.choices.length)) return t('export.invalidOption');
                keys.add(opt.key);
            }
        });
    }
}
