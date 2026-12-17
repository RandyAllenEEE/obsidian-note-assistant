import { rows, type Target } from '../setting-rows';
import { t } from '../i18n/helpers';
import { FormulasManager } from './manager';
import { snapshotFormulaNumberingConfig } from '../utils/reconcile-context';

export function renderFormulasSettings(containerEl: Target, manager: FormulasManager, refresh?: () => void) {
    const settings = manager.plugin.settings.myFormulas;

    rows(containerEl).field(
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

    rows(containerEl).field(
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
            if (refresh) refresh();
            else if (!('field' in containerEl)) {
                containerEl.empty();
                renderFormulasSettings(containerEl, manager);
            }
        }
    );

    if (settings.mode !== 'heading-based') return;
    rows(containerEl).field(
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
