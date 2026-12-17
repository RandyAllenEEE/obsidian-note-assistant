import { observe } from "../utils/settings/lifecycle";
import { fieldsFor, settingsOf } from "../utils/settings/fields";
import { rows, type Target } from '../setting-rows';
import { HeadingsManager } from './manager';
import { t } from '../i18n/helpers';
import { snapshotHeadingNumberingConfig } from '../utils/reconcile-context';

export function renderHeadingsSettings(containerEl: Target, manager: HeadingsManager) {
    const settings = manager.plugin.settings.myHeadings;

    // === Auto Numbering Section ===
    const section = (key: 'headings.autoNumbering' | 'shifter.title') => {
        if ('field' in containerEl) return containerEl.section(key);
        const details = containerEl.createEl('details', { cls: 'assistant-module-frame' });
        details.createEl('summary', { cls: 'assistant-settings-section-header', text: t(key) });
        return details.createEl('div');
    };
    const autoNumberingContent = section('headings.autoNumbering');

    rows(autoNumberingContent).field(
        'headings.autoNumber',
        'headings.autoNumberDescription',
        { type: 'toggle' },
        () => settings.auto,
        async (value) => {
            const previous = snapshotHeadingNumberingConfig(settings);
            settings.auto = value;
            await manager.plugin.saveSettings();
            manager.plugin.autoNumberingController.headingConfigurationChanged(previous);
        }
    );

    rows(autoNumberingContent).field(
        'headings.firstLevel',
        undefined,
        { type: 'slider', min: 1, max: 6, step: 1 },
        () => settings.firstLevel,
        async (value) => {
            const previous = snapshotHeadingNumberingConfig(settings);
            settings.firstLevel = value;
            if (settings.maxLevel < value) settings.maxLevel = value;
            await manager.plugin.saveSettings();
            manager.plugin.autoNumberingController.headingConfigurationChanged(previous);
        }
    );

    rows(autoNumberingContent).field(
        'headings.maxLevel',
        undefined,
        { type: 'slider', min: 1, max: 6, step: 1 },
        () => settings.maxLevel,
        async (value) => {
            const previous = snapshotHeadingNumberingConfig(settings);
            settings.maxLevel = value;
            if (settings.firstLevel > value) settings.firstLevel = value;
            await manager.plugin.saveSettings();
            manager.plugin.autoNumberingController.headingConfigurationChanged(previous);
        }
    );

    // Style Grid
    if ('field' in autoNumberingContent) {
        autoNumberingContent.custom(
            'headings.styles',
            'headings.stylesCaseNote',
            (row) => {
                row.settingEl.addClass('note-assistant-styles');
                renderGrid(row.settingEl);
            },
            [
                t('common.separator'),
                t('common.startAt'),
                'separator',
                'start at',
                'H1',
                'H2',
                'H3',
                'H4',
                'H5',
                'H6'
            ]
        );
    } else {
        autoNumberingContent.createEl('h3', { text: t('headings.styles') });
        autoNumberingContent.createEl('p', { text: t('headings.stylesCaseNote') });
        renderGrid(autoNumberingContent);
    }
    function renderGrid(host: HTMLElement) {
        const stylesContainer = host.createEl('div', { cls: 'assistant-heading-grid' });

        // Headers
        stylesContainer.createEl('div', { text: t('common.level') });
        stylesContainer.createEl('div', { text: t('common.style') });
        stylesContainer.createEl('div', { text: t('common.separator') });
        stylesContainer.createEl('div', { text: t('common.startAt') });

        const styleOptions = {
            '1': '1, 2, 3',
            a: 'a, b, c',
            A: 'A, B, C',
            I: 'I, II, III',
            一: '一, 二, 三',
            '①': '①, ②, ③'
        };
        const separatorOptions = { '': t('common.none'), '.': '.', '-': '-', ':': ':', '—': '—' };

        for (let i = 0; i < 6; i++) {
            stylesContainer.createEl('div', { text: `H${i + 1}`, attr: { style: 'align-self: center;' } });

            // Style Dropdown
            const styleSelect = stylesContainer.createEl('select');
            Object.entries(styleOptions).forEach(([key, label]) => {
                styleSelect.createEl('option', { value: key, text: label });
            });
            styleSelect.value = settings.headingStyles[i];
            styleSelect.onchange = observe(async () => {
                const previous = snapshotHeadingNumberingConfig(settings);
                settings.headingStyles[i] = styleSelect.value;
                await manager.plugin.saveSettings();
                manager.plugin.autoNumberingController.headingConfigurationChanged(previous);
            });

            // Separator Dropdown
            const sepSelect = stylesContainer.createEl('select');
            Object.entries(separatorOptions).forEach(([key, label]) => {
                sepSelect.createEl('option', { value: key, text: label });
            });
            sepSelect.value = settings.headingSeparators[i];
            sepSelect.onchange = observe(async () => {
                const previous = snapshotHeadingNumberingConfig(settings);
                settings.headingSeparators[i] = sepSelect.value;
                await manager.plugin.saveSettings();
                manager.plugin.autoNumberingController.headingConfigurationChanged(previous);
            });

            // Start Value Input
            const startInput = stylesContainer.createEl('input', { type: 'text' });
            startInput.style.width = '100%';
            startInput.value = settings.headingStartValues[i];
            startInput.onchange = observe(async () => {
                const previous = snapshotHeadingNumberingConfig(settings);
                settings.headingStartValues[i] = startInput.value;
                await manager.plugin.saveSettings();
                manager.plugin.autoNumberingController.headingConfigurationChanged(previous);
            });
        }
    }
    if (!('field' in containerEl)) containerEl.createEl('br');
    let shifterContent = section('shifter.title');

    rows(shifterContent).custom('shifter.lowerLimit', 'shifter.lowerLimitDescription', (row) => {
        row.addDropdown((dropdown) => {
            const headingOptions: Record<string, string> = {};
            [0, 1, 2, 3, 4, 5, 6].forEach((h) => (headingOptions[String(h)] = String(h)));
            dropdown
                .addOptions(headingOptions)
                .setValue(String(settings.limitHeadingFrom))
                .onChange(observe(async (value) => {
                    settings.limitHeadingFrom = Number(value);
                    await manager.plugin.saveSettings();
                }));
        });
    });

    fieldsFor(rows(shifterContent), settingsOf(manager.plugin)).field({
        name: 'shifter.overrideTab',
        desc: 'shifter.overrideTabDescription',
        control: { type: 'toggle' },
        path: "myHeadings.overrideTab"
    });

    // Style to remove
    if ('field' in shifterContent)
        shifterContent.custom('shifter.styleToRemove', 'shifter.styleToRemoveDescription', () => {});
    else {
        shifterContent.createEl('h3', { text: t('shifter.styleToRemove') });
        shifterContent.createEl('p', { text: t('shifter.styleToRemoveDescription') });
    }

    if ('field' in shifterContent) shifterContent = shifterContent.section('shifter.beginning');
    else shifterContent.createEl('b', { text: t('shifter.beginning') });
    fieldsFor(rows(shifterContent), settingsOf(manager.plugin)).field({
        name: 'shifter.unorderedList',
        desc: 'shifter.unorderedListExample',
        control: { type: 'toggle' },
        path: "myHeadings.styleToRemove.beginning.ul"
    });
    fieldsFor(rows(shifterContent), settingsOf(manager.plugin)).field({
        name: 'shifter.orderedList',
        desc: 'shifter.orderedListExample',
        control: { type: 'toggle' },
        path: "myHeadings.styleToRemove.beginning.ol"
    });
    rows(shifterContent).field(
        'shifter.userDefined',
        'shifter.regexDescription',
        { type: 'textarea' },
        () => settings.styleToRemove.beginning?.userDefined?.join('\n'),
        async (str) => {
            settings.styleToRemove.beginning.userDefined = str.split('\n');
            await manager.plugin.saveSettings();
        }
    );

    if ('field' in shifterContent) shifterContent = shifterContent.section('shifter.surrounding');
    else shifterContent.createEl('b', { text: t('shifter.surrounding') });
    fieldsFor(rows(shifterContent), settingsOf(manager.plugin)).field({
        name: 'shifter.bold',
        desc: 'shifter.boldExample',
        control: { type: 'toggle' },
        path: "myHeadings.styleToRemove.surrounding.bold"
    });
    fieldsFor(rows(shifterContent), settingsOf(manager.plugin)).field({
        name: 'shifter.italic',
        desc: 'shifter.italicExample',
        control: { type: 'toggle' },
        path: "myHeadings.styleToRemove.surrounding.italic"
    });
    rows(shifterContent).field(
        'shifter.userDefined',
        'shifter.regexDescription',
        { type: 'textarea' },
        () => settings.styleToRemove?.surrounding?.userDefined?.join('\n'),
        async (str) => {
            settings.styleToRemove.surrounding.userDefined = str.split('\n');
            await manager.plugin.saveSettings();
        }
    );

    if ('field' in shifterContent) shifterContent = shifterContent.section('shifter.list');
    else shifterContent.createEl('h3', { text: t('shifter.list') });
    fieldsFor(rows(shifterContent), settingsOf(manager.plugin)).field({
        name: 'shifter.childrenBehavior',
        control: {
            type: 'dropdown',
            options: {
                'outdent to zero': t('shifter.outdentToZero'),
                'sync with headings': t('shifter.syncWithHeadings'),
                noting: t('shifter.nothing')
            }
        },
        path: "myHeadings.list.childrenBehavior"
    });
}
