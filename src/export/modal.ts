import { ConfirmationModal, Modal, Notice, Setting, type App } from 'obsidian';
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
    let field!: HTMLInputElement;
    row.addText(input => {
        field = input.inputEl;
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
                if (result.filePaths[0] && field.isConnected && !field.disabled) {
                    input.setValue(result.filePaths[0]);
                    update(result.filePaths[0]);
                }
            });
        }));
    });
    return field;
}

export function confirmAction(app: App, title: string, description: string, action: string,
    files: string[] = [], signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise(resolve => {
        let accepted = false;
        const modal = new ConfirmationModal(app).setTitle(title);
        const content = modal.contentEl.ownerDocument.createDocumentFragment();
        if (description) content.createEl('p', { text: description, cls: 'mod-warning na-export-warning' });
        if (files.length) {
            const list = content.createEl('ul', { cls: 'na-export-paths' });
            for (const file of files) list.createEl('li', { text: file });
        }
        const close = () => modal.close();
        modal.setContent(content)
            .addButton(b => b.setButtonText(t('common.cancel')).setCancel().setInitialFocus())
            .addButton(b => b.setButtonText(action).setDestructive().onClick(() => { accepted = true; }))
            .setCloseCallback(() => {
                signal?.removeEventListener('abort', close);
                resolve(accepted && !signal?.aborted);
            });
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
        const rows: Setting[] = [];
        const addRow = () => {
            const row = new Setting(el);
            rows.push(row);
            return row;
        };
        const targets: Partial<Record<Issue['field'], HTMLElement>> = {};
        addRow().setName(t('export.format')).addDropdown(menu => {
            targets.preset = targets.settings = menu.selectEl;
            for (const p of this.settings.presets) menu.addOption(p.id, p.name);
            menu.setValue(current.preset.id).onChange(id => {
                const next = this.settings.presets.find(p => p.id === id);
                if (!next) return;
                this.current = switchPreset(current, next, this.drafts);
                this.issue = undefined;
                this.render();
            });
        });
        addRow().setName(t('export.filename')).addText(input => {
            targets.filename = input.inputEl;
            input.setValue(current.filename).onChange(value => {
                current.filename = value;
                if (this.issue?.field === 'filename') warning.empty();
            });
        });
        targets.directory = pathField(addRow().setName(t('export.directory')), current.directory, true, value => {
            current.directory = value;
            if (this.issue?.field === 'directory') warning.empty();
        });
        if (current.preset.layout) {
            const layouts: Record<string, string> = {
                '': t('common.none'), 'dissertation.tex': t('export.thesis'), 'neurips.tex': t('export.paper')
            };
            const custom = this.customLayouts.has(current.preset.id) || !Object.prototype.hasOwnProperty.call(layouts, current.layout);
            addRow().setName(t('export.layout')).addDropdown(menu => {
                targets.layout = menu.selectEl;
                menu.addOptions(layouts).addOption('custom', t('export.otherFile'));
                menu.setValue(custom ? 'custom' : current.layout).onChange(value => {
                    if (value === 'custom') this.customLayouts.add(current.preset.id);
                    else this.customLayouts.delete(current.preset.id);
                    current.layout = value === 'custom' ? '' : value;
                    this.issue = undefined;
                    this.render();
                });
            });
            if (custom) targets.layout = pathField(addRow().setName(t('export.otherFile')), current.layout.trim(), false,
                value => { current.layout = value; warning.empty(); });
        }
        for (const opt of current.preset.options) {
            const row = addRow().setName(opt.label);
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
            addRow().setName(t('export.extra')).setDesc(t('export.once'))
                .addText(input => input.setValue(current.extra).onChange(value => current.extra = value));
        }
        addRow()
            .addButton(b => b.setButtonText(t('common.cancel')).onClick(() => this.close()))
            .addButton(b => b.setCta().setButtonText(t('export.start')).onClick(() => {
                if (this.busy) return;
                if (this.customLayouts.has(current.preset.id) && !current.layout.trim()) {
                    warning.setText(t('export.missingLayout', { path: '' }));
                    targets.layout?.focus();
                    return;
                }
                this.busy = true;
                for (const row of rows) row.setDisabled(true);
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
        const focus = this.issue && targets[this.issue.field];
        // Obsidian initially focuses the first control after onOpen returns.
        if (focus) el.ownerDocument.defaultView?.requestAnimationFrame(() => {
            if (focus.isConnected) focus.focus();
        });
    }

    onClose() {
        this.controller.abort();
        this.closed();
        this.contentEl.empty();
    }
}
