import { t } from '../i18n/helpers';
import type { Fields } from '../searchable-settings';
import { fieldsFor, settingsOf } from '../utils/settings/fields';
import type { TocManager } from './manager';

export function renderTocSettings(target: Fields, manager: TocManager, refresh: () => void) {
  const settings = settingsOf(manager.plugin);
  const changed = () => manager.settingsChanged();
  const levels = { '1': t('toc.option.level1'), '2': t('toc.option.level2'), '3': t('toc.option.level3'),
    '4': t('toc.option.level4'), '5': t('toc.option.level5'), '6': t('toc.option.level6') };
  const range = (min: number, max: number) => Object.fromEntries(
    Object.entries(levels).filter(([key]) => Number(key) >= min && Number(key) <= max));
  const general = fieldsFor(target.section('toc.heading.general'), settings);
  general.field({
    name: 'toc.setting.title.name', desc: 'toc.setting.title.desc', path: 'myToc.title',
    control: { type: 'text' }, onChanged: changed
  });
  general.field({
    name: 'toc.setting.min.name', path: 'myToc.min',
    control: { type: 'dropdown', options: range(1, manager.settings.max) },
    fromStorage: String, toStorage: Number, validationMessage: t('common.invalidRange'), validate: v => Number(v) <= manager.settings.max, refresh, onChanged: changed
  });
  general.field({
    name: 'toc.setting.max.name', path: 'myToc.max',
    control: { type: 'dropdown', options: range(manager.settings.min, 6) },
    fromStorage: String, toStorage: Number, validationMessage: t('common.invalidRange'), validate: v => Number(v) >= manager.settings.min, refresh, onChanged: changed
  });
  general.field({
    name: 'toc.setting.style.name', path: 'myToc.style',
    control: { type: 'dropdown', options: { list: t('toc.choice.bullets'), numbered: t('toc.choice.numbers'), inline: t('toc.choice.inline') } }, onChanged: changed
  });
  general.field({
    name: 'toc.setting.format.name', desc: 'toc.setting.format.desc', path: 'myToc.format',
    control: { type: 'dropdown', options: { '1.2': '1.2', '1.2.': '1.2.', '1.': t('toc.choice.plainList') } }, onChanged: changed
  });
  general.field({
    name: 'toc.setting.skipH1.name', desc: 'toc.setting.skipH1.desc', path: 'myToc.skipH1',
    control: { type: 'dropdown', options: { auto: t('toc.choice.auto'), yes: t('toc.choice.alwaysSkip'), no: t('toc.choice.never') } }, onChanged: changed
  });
  general.field({
    name: 'toc.setting.exclude.name', desc: 'toc.setting.exclude.desc', path: 'myToc.exclude',
    control: { type: 'text' }, onChanged: changed
  });
  general.field({
    name: 'toc.setting.stripNumbers.name', desc: 'toc.setting.stripNumbers.desc', path: 'myToc.stripNumbers',
    control: { type: 'toggle' }, onChanged: changed
  });

  const live = fieldsFor(target.section('toc.heading.live'), settings);
  live.field({ name: 'toc.setting.math.name', path: 'myToc.math', control: { type: 'toggle' }, onChanged: changed });
  live.field({
    name: 'toc.setting.highlight.name', path: 'myToc.highlight',
    control: { type: 'toggle' }, onChanged: changed
  });
  live.field({
    name: 'toc.setting.startCollapsed.name', path: 'myToc.startCollapsed',
    control: { type: 'toggle' }, onChanged: changed
  });
  live.field({
    name: 'toc.setting.framed.name', desc: 'toc.setting.framed.desc', path: 'myToc.framed',
    control: { type: 'toggle' }, onChanged: changed
  });

  const markdown = fieldsFor(target.section('toc.heading.markdown'), settings);
  markdown.field({
    name: 'toc.setting.autoRefresh.name', desc: 'toc.setting.autoRefresh.desc', path: 'myToc.autoRefresh',
    control: { type: 'toggle' }, onChanged: changed
  });
  markdown.field({
    name: 'toc.setting.linkFormat.name', path: 'myToc.linkFormat',
    control: { type: 'dropdown', options: { wiki: t('toc.choice.wiki'), markdown: t('toc.choice.mdLinks') } }, onChanged: changed
  });
  markdown.field({
    name: 'toc.setting.titleLine.name', path: 'myToc.titleLine',
    control: { type: 'dropdown', options: { bold: t('toc.choice.bold'), plain: t('toc.choice.plain'), none: t('toc.choice.none') } }, onChanged: changed
  });
  markdown.field({
    name: 'toc.setting.insertFormat.name', desc: 'toc.setting.insertFormat.desc', path: 'myToc.insertFormat',
    control: { type: 'dropdown', options: { live: t('toc.choice.liveBlock'), markdown: t('toc.choice.markdown') } }, onChanged: changed
  });
  if (manager.blockedLanguages.length) {
    target.section('toc.heading.compat', false).custom('toc.heading.compat', undefined, setting => {
      setting.setDesc(t('toc.compat.blocked', { languages: manager.blockedLanguages.join(', ') }));
    });
  }
}
