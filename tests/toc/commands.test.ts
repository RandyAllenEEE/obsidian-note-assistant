import { test, expect, vi, afterEach } from 'vitest';
import type { Command } from 'obsidian';
import { MarkdownView } from 'obsidian';
import { TocManager } from '../../src/toc/manager';
import { normalizeSettings } from '../../src/settings';
import { applyChanges, type Change } from '../../src/toc/marked';

function note(initial: string, conflicts: string[] = []) {
  vi.stubGlobal('document', {});
  window.setTimeout = globalThis.setTimeout as typeof window.setTimeout;
  window.clearTimeout = globalThis.clearTimeout as typeof window.clearTimeout;
  let text = initial;
  let line = 0;
  const file = { path: 'course.md' };
  const editor = {
    getValue: () => text,
    getCursor: () => ({line, ch: 0}),
    listSelections: () => [{head:{line,ch:0},anchor:{line,ch:0}}],
    transaction: vi.fn(({ changes }: { changes: Change[] }) => { text = applyChanges(text, changes); }),
  };
  const view = Object.assign(new MarkdownView(), { file, editor });
  const commands = new Map<string, Command>();
  const events = new Map<string, (...args:any[])=>void>();
  const on = (name:string, cb:(...args:any[])=>void) => events.set(name,cb);
  const app = {
    workspace: { on, getActiveViewOfType: () => view, getLeavesOfType: () => [{view}] },
    metadataCache: { on, getFileCache: () => ({frontmatter:{}}) }, vault: {on}
  };
  const plugin = {
    app, settings:normalizeSettings(null),
    addCommand: (command:Command)=>commands.set(command.id,command),
    registerMarkdownCodeBlockProcessor: vi.fn((lang:string)=>{ if(conflicts.includes(lang))throw Error('taken'); }),
    register:vi.fn(),registerEvent:vi.fn(),registerDomEvent:vi.fn(),registerHoverLinkSource:vi.fn(),registerEditorExtension:vi.fn()
  };
  const toc=new TocManager(plugin as never);
  toc.onload();
  function run(id:string, at=0, checking=false) {
    line = at;
    const command=commands.get(id)!;
    if (command.editorCheckCallback) return command.editorCheckCallback(checking,editor as never,view);
    if (command.checkCallback) return command.checkCallback(checking);
    if (!checking) command.editorCallback!(editor as never,view);
  }
  return { plugin, commands, run, editor, view, toc, events, replace(value:string) {text=value;}, move(to:number) {line=to;} };
}

afterEach(()=>{ vi.useRealTimers(); vi.unstubAllGlobals(); });

test('the original seven commands respect the inline switch even when the sidebar is enabled', () => {
  const h=note('\n# 1 A\n## 1.1 B\n# 2 C');
  expect(h.commands.size).toBe(7);
  h.run('insert-live-toc');
  expect(h.editor.getValue()).toMatch(/^```toc\n```/);
  h.run('toggle-toc-mode',1);
  expect(h.editor.getValue()).toContain('- [1.1 B](#1.1%20B)');
  h.run('refresh-markdown-toc');
  expect(h.editor.transaction).toHaveBeenCalledTimes(2);
  h.run('toggle-toc-mode');
  expect(h.editor.getValue()).toMatch(/^```toc/);
  h.plugin.settings.outline.enabled=true;
  h.plugin.settings.myToc.inline=false;
  for(const id of h.commands.keys()) expect(h.run(id,0,true)).toBe(false);
  h.run('insert-markdown-toc');
  expect(h.editor.transaction).toHaveBeenCalledTimes(3);
});

const stale = '# 1 A\n\n<!-- inline-toc skipH1=no -->\n- stale\n<!-- /inline-toc -->\n\n## Sub';

test('another TOC renderer owns both aliases: use na-toc and never compete for auto edits', () => {
  vi.useFakeTimers();
  const h = note(stale,['toc','table-of-contents']);
  h.events.get('editor-change')!(h.editor,h.view);
  vi.advanceTimersByTime(2500);
  expect(h.editor.getValue()).toBe(stale);
  h.run('insert-live-toc',6);
  expect(h.editor.getValue()).toContain('```na-toc');
});

test('refresh is debounced and respects selections, note switches and unload', () => {
  vi.useFakeTimers();
  const h = note(stale);
  const change=()=>h.events.get('editor-change')!(h.editor,h.view);
  change();
  vi.advanceTimersByTime(1500);
  change();
  vi.advanceTimersByTime(1500);
  expect(h.editor.transaction).not.toHaveBeenCalled();
  vi.advanceTimersByTime(500);
  expect(h.editor.getValue()).toContain('[Sub](#Sub)');
  h.replace(stale); h.move(3); change(); vi.advanceTimersByTime(2000);
  expect(h.editor.getValue()).toBe(stale);
  h.move(0); change(); h.view.file={path:'other.md'}; vi.advanceTimersByTime(2000);
  expect(h.editor.getValue()).toBe(stale);
  change(); h.plugin.register.mock.calls.at(-1)![0](); vi.advanceTimersByTime(2200);
  expect(h.editor.transaction).toHaveBeenCalledTimes(1);
});

test('malformed static options cannot silently replace the contents of an existing TOC', () => {
  vi.useFakeTimers();
  const bad = stale.replace('skipH1=no', 'max=99 future=option');
  const h=note(bad);
  h.events.get('editor-change')!(h.editor,h.view);
  vi.advanceTimersByTime(2100);
  h.run('refresh-markdown-toc');
  expect(h.editor.getValue()).toBe(bad);
});

test('section insertion, adopting an ordinary list and copying Markdown work without numbering', async () => {
  const h = note('# A\n## B\n### First\n## C\n### Other');
  h.plugin.settings.myHeadings.enabled = h.plugin.settings.myFormulas.enabled = false;
  h.plugin.settings.myToc.insertFormat = 'markdown';
  h.run('insert-section-toc',1);
  expect(h.editor.getValue()).toContain('[First](#First)');
  expect(h.editor.getValue()).not.toContain('[Other]');
  h.replace('- [A](#A)\n- [B](#B)\n\n# A\n# B');
  h.run('adopt-toc');
  expect(h.editor.getValue()).toMatch(/^<!-- inline-toc/);
  expect(h.run('adopt-toc',1,true)).toBe(false);
  const writeText=vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator',{clipboard:{writeText}});
  h.run('copy-toc');
  await Promise.resolve();
  expect(writeText).toHaveBeenCalledWith('**Contents**\n\n- [A](#A)\n- [B](#B)');
});

test('examples inside longer fences are not converted and a broken marker does not consume later text', () => {
  const doc = '````md\n```toc\n```\n````\n<!-- inline-toc -->\n# Keep';
  const h=note(doc);
  expect(h.run('toggle-toc-mode',1)).toBe(false);
  h.run('refresh-markdown-toc');
  expect(h.editor.getValue()).toBe(doc);
});

test('user edits to ordinary paragraphs and undo do not rewrite a static list', () => {
  vi.useFakeTimers();
  const h = note(stale);
  const update = h.plugin.registerEditorExtension.mock.calls[0][0].value;
  function edit(value: string, event = 'input') {
    const before = h.editor.getValue();
    h.replace(value);
    update({docChanged:true, state:{field:()=>h.view}, startState:{doc:{toString:()=>before}},
      transactions:[{isUserEvent:(name:string)=>event===name}]});
    h.events.get('editor-change')!(h.editor,h.view);
    vi.advanceTimersByTime(2100);
  }
  edit(stale + '\n正文');
  expect(h.editor.transaction).not.toHaveBeenCalled();
  edit(stale.replace('Sub','New'));
  expect(h.editor.getValue()).toContain('[New](#New)');
  edit(stale, 'undo');
  edit(stale + '\n正文');
  expect(h.editor.transaction).toHaveBeenCalledTimes(1);
});

test('the section command includes deeper descendants under an H3 with the default H1-H3 filter', () => {
  const h = note('### Parent\n#### Child\n##### Detail\n### Other\n#### Skip');
  h.plugin.settings.myToc.insertFormat = 'markdown';
  h.run('insert-section-toc');
  expect(h.editor.getValue()).toContain('[Child](#Child)');
  expect(h.editor.getValue()).toContain('[Detail](#Detail)');
  expect(h.editor.getValue()).not.toContain('[Skip]');
});
