import { commitSettings } from '../utils/settings/save-queue';
import { Modal, Setting } from 'obsidian';
import { observe } from "../utils/settings/lifecycle";
import { fieldsFor, settingsOf } from "../utils/settings/fields";
import type { Fields } from '../searchable-settings';
import { HeadingsManager } from './manager';
import { t } from '../i18n/helpers';
import { snapshotHeadingNumberingConfig } from '../utils/reconcile-context';

export function renderHeadingsSettings(containerEl: Fields, manager: HeadingsManager, refresh: () => void) {
    const settings = manager.plugin.settings.myHeadings;

    // === Auto Numbering Section ===
    const section = (key: string) => containerEl.section(key);
    const autoNumberingContent = section('headings.autoNumbering');

    autoNumberingContent.field(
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

    autoNumberingContent.field(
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

    autoNumberingContent.field(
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

    autoNumberingContent.items.push({name: t('headings.styles'), desc: t('headings.stylesCaseNote')});
    autoNumberingContent.parent.push({
        type: 'list',
        items: settings.headingStyles.map((style, index) => ({
            name: 'H' + (index + 1),
            desc: [style, settings.headingSeparators[index] || t('common.none'), settings.headingStartValues[index]].join(' · '),
            aliases: [t('headings.styles'), t('common.separator'), t('common.startAt'), 'separator', 'start at'],
            action: () => new HeadingLevelModal(manager, index, refresh).open()
        }))
    });
    let shifterContent = section('shifter.title');
    fieldsFor(shifterContent, settingsOf(manager.plugin)).field({
        name: 'shifter.lowerLimit', desc: 'shifter.lowerLimitDescription',
        control: {type: 'dropdown', options: Object.fromEntries(Array.from({length: 7}, (_, i) => [String(i), String(i)]))},
        path: 'myHeadings.limitHeadingFrom', fromStorage: String, toStorage: Number
    });
    fieldsFor(shifterContent, settingsOf(manager.plugin)).field({
        name: 'shifter.overrideTab',
        desc: 'shifter.overrideTabDescription',
        control: { type: 'toggle' },
        path: "myHeadings.overrideTab"
    });

    shifterContent.items.push({name: t('shifter.styleToRemove'), desc: t('shifter.styleToRemoveDescription')});
    shifterContent = shifterContent.section('shifter.beginning');
    fieldsFor(shifterContent, settingsOf(manager.plugin)).field({
        name: 'shifter.unorderedList',
        desc: 'shifter.unorderedListExample',
        control: { type: 'toggle' },
        path: "myHeadings.styleToRemove.beginning.ul"
    });
    fieldsFor(shifterContent, settingsOf(manager.plugin)).field({
        name: 'shifter.orderedList',
        desc: 'shifter.orderedListExample',
        control: { type: 'toggle' },
        path: "myHeadings.styleToRemove.beginning.ol"
    });
    shifterContent.field(
        'shifter.userDefined',
        'shifter.regexDescription',
        { type: 'textarea' },
        () => settings.styleToRemove.beginning?.userDefined?.join('\n'),
        async (str) => {
            settings.styleToRemove.beginning.userDefined = str.split('\n');
            await manager.plugin.saveSettings();
        }
    );

    shifterContent = shifterContent.section('shifter.surrounding');
    fieldsFor(shifterContent, settingsOf(manager.plugin)).field({
        name: 'shifter.bold',
        desc: 'shifter.boldExample',
        control: { type: 'toggle' },
        path: "myHeadings.styleToRemove.surrounding.bold"
    });
    fieldsFor(shifterContent, settingsOf(manager.plugin)).field({
        name: 'shifter.italic',
        desc: 'shifter.italicExample',
        control: { type: 'toggle' },
        path: "myHeadings.styleToRemove.surrounding.italic"
    });
    shifterContent.field(
        'shifter.userDefined',
        'shifter.regexDescription',
        { type: 'textarea' },
        () => settings.styleToRemove?.surrounding?.userDefined?.join('\n'),
        async (str) => {
            settings.styleToRemove.surrounding.userDefined = str.split('\n');
            await manager.plugin.saveSettings();
        }
    );

    shifterContent = shifterContent.section('shifter.list');
    fieldsFor(shifterContent, settingsOf(manager.plugin)).field({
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

class HeadingLevelModal extends Modal {
    constructor(private manager: HeadingsManager, private index: number, private refresh: () => void) {
        super(manager.plugin.app);
    }

    onOpen() {
        const { plugin } = this.manager;
        const i = this.index;
        const settings = plugin.settings.myHeadings;
        let saving = false;
        let style = settings.headingStyles[i];
        let separator = settings.headingSeparators[i];
        let start = settings.headingStartValues[i];
        this.setTitle(t('headings.styles') + ' · H' + (i + 1));
        new Setting(this.contentEl).setName(t('common.style')).setDesc(t('headings.stylesCaseNote'))
            .addDropdown(c => c.addOptions({'1':'1, 2, 3',a:'a, b, c',A:'A, B, C',I:'I, II, III','一':'一, 二, 三','①':'①, ②, ③'})
                .setValue(style).onChange(v => style = v));
        new Setting(this.contentEl).setName(t('common.separator')).addDropdown(c =>
            c.addOptions({'': t('common.none'), '.':'.', '-':'-', ':':':', '—':'—'}).setValue(separator).onChange(v => separator = v));
        new Setting(this.contentEl).setName(t('common.startAt')).addText(c => c.setValue(start).onChange(v => start = v));
        new Setting(this.contentEl)
            .addButton(b => b.setButtonText(t('common.cancel')).onClick(() => this.close()))
            .addButton(b => b.setButtonText(t('common.save')).setCta().onClick(observe(async () => {
                if (saving || plugin.settingsWriter.isClosed() || plugin.settings.myHeadings !== settings) return;
                saving = true;
                b.setDisabled(true);
                const applied = { style, separator, start };
                const previous = snapshotHeadingNumberingConfig(settings);
                const before = [settings.headingStyles[i], settings.headingSeparators[i], settings.headingStartValues[i]];
                settings.headingStyles[i] = style;
                settings.headingSeparators[i] = separator;
                settings.headingStartValues[i] = start;
                try {
                    await commitSettings(undo => plugin.saveSettings(undo), () => {
                        if (settings.headingStyles[i] === applied.style) settings.headingStyles[i] = before[0];
                        if (settings.headingSeparators[i] === applied.separator) settings.headingSeparators[i] = before[1];
                        if (settings.headingStartValues[i] === applied.start) settings.headingStartValues[i] = before[2];
                    });
                } finally {
                    saving = false;
                    b.setDisabled(false);
                }
                if (plugin.settingsWriter.isClosed() || plugin.settings.myHeadings !== settings) return;
                this.close();
                plugin.autoNumberingController.headingConfigurationChanged(previous);
                this.refresh();
            })));
    }
}
