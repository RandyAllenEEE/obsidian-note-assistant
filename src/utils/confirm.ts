import { ConfirmationModal, type App } from 'obsidian';
import { t } from '../i18n/helpers';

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
