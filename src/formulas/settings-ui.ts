import type { Fields } from '../searchable-settings';
import { t } from '../i18n/helpers';
import { FormulasManager } from './manager';
import { snapshotFormulaNumberingConfig } from '../utils/reconcile-context';

export function renderFormulasSettings(containerEl: Fields, manager: FormulasManager, refresh: () => void) {
    const settings = manager.plugin.settings.myFormulas;

    containerEl.field(
        'formulas.autoNumber',
        'formulas.autoNumberDescription',
        { type: 'toggle' },
        () => settings.auto,
        async (value) => {
            const previous = snapshotFormulaNumberingConfig(settings);
            settings.auto = value;
            await manager.plugin.saveSettings();
            manager.plugin.autoNumberingController.formulaConfigurationChanged(previous);
        }
    );

    containerEl.field(
        'formulas.mode',
        'formulas.modeDescription',
        {
            type: 'dropdown',
            options: { continuous: t('formulas.continuous'), 'heading-based': t('formulas.headingBased') }
        },
        () => settings.mode,
        async (rawValue) => {
            const value = rawValue as 'continuous' | 'heading-based';
            const previous = snapshotFormulaNumberingConfig(settings);
            settings.mode = value;
            await manager.plugin.saveSettings();
            manager.plugin.autoNumberingController.formulaConfigurationChanged(previous);
            refresh();
        }
    );

    if (settings.mode !== 'heading-based') return;
    containerEl.field(
        'formulas.maxHeadingDepth',
        'formulas.maxHeadingDepthSettingsDescription',
        { type: 'slider', min: 1, max: 6, step: 1 },
        () => settings.maxDepth,
        async (value) => {
            const previous = snapshotFormulaNumberingConfig(settings);
            settings.maxDepth = value;
            await manager.plugin.saveSettings();
            manager.plugin.autoNumberingController.formulaConfigurationChanged(previous);
        }
    );
}
