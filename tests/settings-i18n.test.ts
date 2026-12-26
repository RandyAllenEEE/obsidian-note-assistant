import { beforeEach, describe, expect, it, vi } from 'vitest';

const uiState = vi.hoisted(() => ({
    language: 'en',
    strings: [] as string[],
}));

vi.mock('obsidian', () => ({
    PluginSettingTab: class {}, Modal: class {},
    getLanguage: () => uiState.language,
    parseFrontMatterEntry: (frontmatter: Record<string, unknown>, key: string) => frontmatter[key],
}));
import { SettingsTree } from '../src/searchable-settings';
import { t } from '../src/i18n/helpers';

import { renderFormulasSettings } from '../src/formulas/settings-ui';
import { renderHeadingsSettings } from '../src/headings/settings-ui';
import { renderTocSettings } from '../src/toc/settings-ui';
import { DEFAULT_TOC_SETTINGS } from '../src/toc/options';
import { DEFAULT_MY_FORMULAS_SETTINGS, DEFAULT_MY_HEADINGS_SETTINGS } from '../src/settings';

function renderSettings(language: string): string[] {
    uiState.language = language;
    uiState.strings = [];
    const tree = new SettingsTree(k => t(k as Parameters<typeof t>[0]), k => k);
    const group = (key: string) => tree.group(tree.items, key);
    const headingsManager = {
        plugin: {
            settings: { myHeadings: DEFAULT_MY_HEADINGS_SETTINGS },
            saveSettings: vi.fn(),
        },
    };
    const formulasManager = {
        plugin: {
            settings: { myFormulas: DEFAULT_MY_FORMULAS_SETTINGS },
            saveSettings: vi.fn(),
        },
    };
    renderHeadingsSettings(group('headings'), headingsManager as never, vi.fn());
    renderFormulasSettings(group('formulas'), formulasManager as never, vi.fn());
    const tocManager = {
        settings: DEFAULT_TOC_SETTINGS,
        plugin: { settings: { myToc: DEFAULT_TOC_SETTINGS }, saveSettings: vi.fn() },
        blockedLanguages: [],
    };
    renderTocSettings(group('toc'), tocManager as never, vi.fn());
    JSON.stringify(tree.items, (key, value) => {
        if (['name', 'desc', 'heading'].includes(key)) uiState.strings.push(value);
        return value;
    });
    return uiState.strings;
}

describe('localized settings rendering', () => {
    beforeEach(() => {
        uiState.strings = [];
        uiState.language = 'en';
    });

    it('renders the English settings surface and the heading case clarification', () => {
        const strings = renderSettings('en');
        expect(strings).toContain('Auto Number Headings');
        expect(strings).toContain('Auto Number Formulas');
        expect(strings).toContain('Render inline math in live headings');
        expect(strings).toContain('Keep up to date while editing');
        expect(strings).not.toContain('Tab size');
        expect(strings).toContain('Letter case affects numbering only (A, B, C / a, b, c); heading text is never changed.');
    });

    it('renders the Chinese settings surface without stale English labels', () => {
        const strings = renderSettings('zh-TW');
        expect(strings).toContain('自动标题编号');
        expect(strings).toContain('自动公式编号');
        expect(strings).toContain('渲染实时目录中的行内公式');
        expect(strings).toContain('编辑时保持最新');
        expect(strings).not.toContain('Render inline math in live headings');
        expect(strings).not.toContain('Tab 宽度');
        expect(strings).toContain('大小写仅影响编号（A、B、C / a、b、c），不会修改标题文字。');
        expect(strings).not.toContain('Auto Number Headings');
        expect(strings).not.toContain('Heading Shifter');
        expect(strings).not.toContain('None');
    });
});
