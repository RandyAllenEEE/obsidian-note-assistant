import { Modal, Notice, Setting, type App } from 'obsidian';
import * as path from 'path';
import { t } from '../i18n/helpers';
import { switchPreset, type Draft, type ExportSettings } from './config';
import type { Issue } from './executor';
import { handleChange } from '../utils/settings/lifecycle';

interface Desktop {
    remote?: {
        app?: { getPath(value: string): string };
        dialog?: { showOpenDialog(options: { properties: string[]; defaultPath?: string }): Promise<{ filePaths: string[] }> };
    };
    shell: { openPath(path: string): Promise<string>; showItemInFolder(path: string): void };
}

export function desktop(): Desktop {
    return require('electron') as Desktop;
}

export function pathField(row: Setting, value: string, folder: boolean, change: (value: string) => void) {
    return row.addText(input => {
        const update = (path: string) => {
            input.inputEl.title = path;
            change(path);
        };
        input.inputEl.title = value;
        input.setValue(value).onChange(update);
        input.inputEl.addClass('na-export-path');
        row.addExtraButton(button => button.setIcon('folder').setTooltip(t('export.browse')).onClick(() => {
            handleChange(async () => {
                const dialog = desktop().remote?.dialog;
                if (!dialog) {
                    input.inputEl.focus();
                    new Notice(t('export.enterPath'));
                    return;
                }
                const result = await dialog.showOpenDialog({
                    properties: folder ? ['openDirectory', 'createDirectory'] : ['openFile'],
                    defaultPath: input.getValue() || undefined
                });
                if (result.filePaths[0]) {
                    input.setValue(result.filePaths[0]);
                    update(result.filePaths[0]);
                }
            });
        }));
    });
}

export function confirmAction(app: App, title: string, description: string, action: string,
    files: string[] = [], signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
        class Confirmation extends Modal {
            onOpen() {
                this.setTitle(title);
                const el = this.contentEl;
                if (description) el.createEl('p', { text: description, cls: 'mod-warning na-export-warning' });
                if (files.length) {
                    const list = el.createEl('ul', { cls: 'na-export-paths' });
                    for (const file of files) list.createEl('li', { text: file });
                }
                new Setting(el)
                    .addButton(b => b.setButtonText(t('common.cancel')).onClick(() => this.close()))
                    .addButton(b => b.setWarning().setButtonText(action).onClick(() => {
                        resolve(true);
                        this.close();
                    }));
            }
            onClose() {
                signal?.removeEventListener('abort', close);
                resolve(false);
            }
        }
        const modal = new Confirmation(app);
        const close = () => modal.close();
        signal?.addEventListener('abort', close, { once: true });
        modal.open();
    });
}

export function confirmFiles(app: App, files: string[], source: string, signal: AbortSignal) {
    const same = files.some(file => path.relative(source, file) === '');
    return confirmAction(app, t('export.conflicts', { count: files.length }),
        same ? t('export.sourceWarning', { file: source }) : '', t('export.overwrite'), files, signal);
}

export function showText(app: App, title: string, text: string) {
    const modal = new Modal(app);
    modal.setTitle(title);
    modal.contentEl.createEl('pre', { cls: 'na-export-details', text });
    modal.open();
}

export class ExportModal extends Modal {
    private readonly drafts = new Map<string, Draft>();
    private readonly controller = new AbortController();
    private busy = false;
    private readonly customLayouts = new Set<string>();

    constructor(app: App, private readonly source: string, private readonly settings: ExportSettings,
        private current: Draft | undefined, private readonly submit: (request: Draft, signal: AbortSignal) => Promise<boolean | Issue>,
        private readonly closed: () => void, private issue?: Issue) {
        super(app);
    }

    onOpen() {
        this.setTitle(t('export.normal'));
        this.render();
    }

    private render() {
        const el = this.contentEl;
        el.empty();
        el.addClass('na-export');
        const current = this.current;
        el.createEl('p', { text: this.source, cls: 'setting-item-description' });
        const warning = el.createEl('div', { cls: 'na-export-warning', attr: { role: 'alert' } });
        if (!current) {
            warning.setText(t('export.empty'));
            new Setting(el).addButton(button => button.setButtonText(t('common.cancel')).onClick(() => this.close()));
            return;
        }
        warning.setText(this.issue?.message ?? '');
        const preset = new Setting(el).setName(t('export.format')).addDropdown(menu => {
            for (const p of this.settings.presets) menu.addOption(p.id, p.name);
            menu.setValue(current.preset.id).onChange(id => {
                const next = this.settings.presets.find(p => p.id === id);
                if (!next) return;
                this.current = switchPreset(current, next, this.drafts);
                this.issue = undefined;
                this.render();
            });
        });
        const filename = new Setting(el).setName(t('export.filename'))
            .addText(input => input.setValue(current.filename).onChange(value => {
                current.filename = value;
                if (this.issue?.field === 'filename') warning.empty();
            }));
        const directory = pathField(new Setting(el).setName(t('export.directory')), current.directory, true, value => {
            current.directory = value;
            if (this.issue?.field === 'directory') warning.empty();
        });
        let layout: Setting | undefined;
        if (current.preset.layout) {
            const layouts: Record<string, string> = {
                '': t('common.none'), 'dissertation.tex': t('export.thesis'), 'neurips.tex': t('export.paper')
            };
            const custom = this.customLayouts.has(current.preset.id) || !Object.prototype.hasOwnProperty.call(layouts, current.layout);
            layout = new Setting(el).setName(t('export.layout')).addDropdown(menu => {
                menu.addOptions(layouts).addOption('custom', t('export.otherFile'));
                menu.setValue(custom ? 'custom' : current.layout).onChange(value => {
                    if (value === 'custom') this.customLayouts.add(current.preset.id);
                    else this.customLayouts.delete(current.preset.id);
                    current.layout = value === 'custom' ? '' : value;
                    this.issue = undefined;
                    this.render();
                });
            });
            if (custom) pathField(new Setting(el).setName(t('export.otherFile')), current.layout.trim(), false,
                value => { current.layout = value; warning.empty(); });
        }
        for (const opt of current.preset.options) {
            const row = new Setting(el).setName(opt.label);
            const value = current.options[opt.key];
            const update = (v: string | boolean) => { current.options[opt.key] = v; };
            if (opt.kind === 'checkbox') row.addToggle(toggle => toggle.setValue(!!value).onChange(update));
            else if (opt.kind === 'dropdown') row.addDropdown(menu => {
                for (const item of opt.choices) menu.addOption(item, item);
                menu.setValue(String(value)).onChange(update);
            });
            else if (opt.kind === 'file') pathField(row, String(value), false, update);
            else row.addText(input => input.setValue(String(value)).onChange(update));
        }
        if (current.preset.type === 'pandoc') {
            new Setting(el).setName(t('export.extra')).setDesc(t('export.once'))
                .addText(input => input.setValue(current.extra).onChange(value => current.extra = value));
        }
        new Setting(el)
            .addButton(b => b.setButtonText(t('common.cancel')).onClick(() => this.close()))
            .addButton(b => b.setCta().setButtonText(t('export.start')).onClick(() => {
                if (this.busy) return;
                if (this.customLayouts.has(current.preset.id) && !current.layout.trim()) {
                    warning.setText(t('export.missingLayout', { path: '' }));
                    return;
                }
                this.busy = true;
                for (const control of el.querySelectorAll<HTMLInputElement>('input, select, button')) control.disabled = true;
                handleChange(async () => {
                    try {
                        const result = await this.submit(current, this.controller.signal);
                        if (result === true) this.close();
                        else this.issue = result || undefined;
                    } finally {
                        this.busy = false;
                        if (!this.controller.signal.aborted) this.render();
                    }
                });
            }));
        const focus = this.issue && { filename, directory, layout, preset, settings: preset }[this.issue.field];
        // Obsidian initially focuses the first control after onOpen returns.
        if (focus) el.ownerDocument.defaultView?.requestAnimationFrame(() => {
            if (focus.controlEl.isConnected) focus.controlEl.querySelector<HTMLElement>('input,select')?.focus();
        });
    }

    onClose() {
        this.controller.abort();
        this.closed();
        this.contentEl.empty();
    }
}
