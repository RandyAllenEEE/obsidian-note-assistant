import { expect, test } from 'vitest';
import { normalizeSettings } from '../../src/settings';
import { planHeadingReconcile } from '../../src/headings/reconcile';
import { planFormulaReconcile } from '../../src/formulas/reconcile';
import { applyEditsToText } from '../../src/utils/reconcile';
import { layout, parseHeadings, BUILTIN, refreshChanges } from '../../src/toc/logic';
import { withTocRefresh } from '../../src/toc/refresh';

const settings = normalizeSettings({
  myHeadings: { headingStyles: [...'111111'], headingSeparators: ['', ...'.....'] },
  myFormulas: { mode: 'heading-based' }
});
const ctx = { stripNumbers: true, style: { linkFormat: 'markdown' as const, titleLine: 'bold' as const } };
const number = (text: string) => applyEditsToText(text, [
  ...planHeadingReconcile(text, settings.myHeadings, 'number').edits,
  ...planFormulaReconcile(text, settings.myFormulas, settings.myHeadings, 'number').edits,
]);

test('both numbering engines leave the TOC title and math in generated labels alone', () => {
  const prefix = '<!-- inline-toc title="目录" -->\n# 目录\n- [$$x$$](#x)\n<!-- /inline-toc -->\n\n';
  const doc = '# 电机\n## 转速\n$$x=1$$';
  expect(number(prefix + doc)).toBe(prefix + number(doc));
  expect(parseHeadings(prefix + doc).map(h => h.raw)).toEqual(['电机', '转速']);
});

test('inherit real numbers once and retain original targets when an independent list is requested', () => {
  const headings = parseHeadings(number('# 电机\n## 转速\n# 模型'));
  expect(layout(headings, BUILTIN).items.map(i => i.text)).toEqual(['0 电机','0.1 转速','1 模型']);
  const result = layout(headings, { ...BUILTIN, style: 'numbered' }, { stripNumbers: true, headingSettings: settings.myHeadings });
  expect(result.items.map(i => [i.number, i.text, i.target])).toEqual([
    ['1','电机','0 电机'], ['1.1','转速','0.1 转速'], ['2','模型','1 模型']
  ]);
});

test('normalizing old data turns on TOC with the preview defaults and leaves existing numbering alone', () => {
  const initial = normalizeSettings({ dataVersion: 2, myHeadings: { enabled: false } });
  expect(initial.myToc).toMatchObject({inline:true,max:3,linkFormat:'markdown',style:'list',math:true});
  expect(initial.outline.enabled).toBe(false);
  expect(initial.myHeadings.enabled).toBe(false);
  const saved = normalizeSettings({myToc:{min:4,max:2,math:false,style:'bad',enabled:false}});
  expect(saved.myToc).toMatchObject({min:4,max:4,math:false,style:'list',inline:false});
});

test('one transaction uses the post-numbering heading targets even for a TOC after a changed title', () => {
  const note = '# 电机\n\n<!-- inline-toc scope=section title="本节" -->\n- stale\n<!-- /inline-toc -->\n\n## 转速\n$$x=1$$\n# 模型';
  const edits = [...planHeadingReconcile(note, settings.myHeadings, 'number').edits,
    ...planFormulaReconcile(note, settings.myFormulas, settings.myHeadings, 'number').edits];
  const result = applyEditsToText(note, withTocRefresh(note, edits, ctx));
  expect(result).toContain('- [0.1 转速](#0.1%20%E8%BD%AC%E9%80%9F)');
  expect(result).toContain('$$x=1 \\tag{0.1-1}$$');
  expect(result).not.toContain('1 模型](');
  expect(number(result)).toBe(result);
  expect(refreshChanges(result,ctx).changes).toEqual([]);
});

test('custom separators, Chinese and circled numbering are kept in targets and never doubled', () => {
  const custom = normalizeSettings({ myHeadings: {
    headingStyles: [...'一①A111'], headingStartValues: [...'111111'], headingSeparators: ['','-','.',...':..']
  } }).myHeadings;
  const note = '# 电机\n## 变流器\n### $i_{d} + i_{q}$\n# 控制';
  const headings = parseHeadings(applyEditsToText(note, planHeadingReconcile(note, custom, 'number').edits));
  const items = layout(headings, { ...BUILTIN, style: 'numbered' }, {stripNumbers:true,headingSettings:custom}).items;
  expect(items.map(i=>i.text)).toEqual(['电机','变流器','$i_{d} + i_{q}$','控制']);
  expect(items[1].target).toBe('一-① 变流器');
});

test('CRLF and both counters survive a refresh followed by clearing the generated numbers', () => {
  const source = ['<!-- inline-toc skipH1=no title="" -->','- stale','<!-- /inline-toc -->',
    '# 电机','## 转速','$$x=1$$'].join('\r\n');
  const { records } = planFormulaReconcile(source,settings.myFormulas,settings.myHeadings,'number');
  const numbered = number(source);
  const clear = [...planHeadingReconcile(numbered,settings.myHeadings,'clear').edits,
    ...planFormulaReconcile(numbered,settings.myFormulas,settings.myHeadings,'clear',records).edits];
  const after = applyEditsToText(numbered, withTocRefresh(numbered,clear,ctx));
  expect(after).toContain('- [电机](');
  expect(after.endsWith('# 电机\r\n## 转速\r\n$$x=1$$')).toBe(true);
  expect(after.replace(/\r\n/g,'')).not.toContain('\n');
  expect(refreshChanges(after,ctx).changes).toEqual([]);
});
