import type { Vault } from 'obsidian';

// Query only. Export must not create an attachment folder or reserve a file name.
export function vaultPreferences(vault: Vault) {
    const api = vault as Vault & { getConfig?(key: string): unknown };
    function read(key: string) {
        try { return api.getConfig?.(key); }
        catch { return undefined; }
    }
    const path = read('attachmentFolderPath');
    return {
        attachmentFolder: typeof path === 'string' && path ? path : '/',
        markdown: read('useMarkdownLinks') === true
    };
}
