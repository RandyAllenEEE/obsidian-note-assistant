// Exercise registered commands in a real Editor. The runner verifies the isolated vault first.
module.exports = async ({ ev, assert, sleep, until, call, sessionId }) => {
  await call('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
  await ev('(' + (async () => {
    na.settings.myHeadings.enabled = true;
    na.settings.myHeadings.auto = false;
    na.settings.myToc.autoRefresh = false;
    na.settings.outline.enabled = false;
    await leaf.openFile(await app.vault.create('Shifter.md', ''));
    app.workspace.setActiveLeaf(leaf, { focus: true });
    window.ed = leaf.view.editor;
    window.runShift = id => app.commands.executeCommandById('obsidian-note-assistant:heading-shifter-' + id);
    window.snap = () => ({ text: ed.getValue(), main: ed.getCursor('head'), ranges: ed.listSelections() });
    return true;
  }).toString() + ')()');
  const caret = (line, ch) => ({ anchor: { line, ch }, head: { line, ch } });
  const reverse = (line, a, b) => ({ anchor: {line, ch: a}, head: {line, ch: b} });
  const load = async (text, selections) => {
    await ev('ed.setValue(' + JSON.stringify(text) + ');ed.setSelections(' + JSON.stringify(selections) + ');ed.focus();true');
    await sleep(100);
    return ev('snap()');
  };
  const run = id => ev("runShift('" + id + "');snap()");
  const original = await load('## 电机控制\n### 电流环\n正文\n### 电压环\n## 结果',
    [caret(1, 5), reverse(0, 6, 4)]);
  const shifted = await run('increase-heading-with-subheadings');
  assert.equal(shifted.text, '### 电机控制\n#### 电流环\n正文\n#### 电压环\n## 结果');
  assert.deepEqual(shifted.main, { line: 1, ch: 6 });
  assert.deepEqual(shifted.ranges, [reverse(0, 7, 5), caret(1, 6)]);
  assert.deepEqual(await ev('ed.undo();snap()'), original);
  await ev('ed.redo()');
  assert.deepEqual(await run('decrease-heading-with-subheadings'), original);

  const plain = await load('## 硬件设计\n电流采样\n说明\n### 控制算法\n参数整定',
    [caret(4, 0), { anchor: {line: 2, ch: 2}, head: {line: 1, ch: 1} }]);
  const inserted = await run('insert-heading-deeper');
  assert.equal(inserted.text, '## 硬件设计\n### 电流采样\n说明\n### 控制算法\n#### 参数整定');
  assert.deepEqual(inserted.main, { line: 4, ch: 5 });
  assert.deepEqual(inserted.ranges[0], { anchor: {line: 2, ch: 2}, head: {line: 1, ch: 5} });
  assert.deepEqual(await ev('ed.undo();snap()'), plain);
  const unsafe = await load('## 甲\n## 乙\n###### 子标题', [caret(0, 3), caret(1, 3)]);
  assert.deepEqual(await run('increase-heading-with-subheadings'), unsafe);

  const fenced = await load('~~~js\n## comment\n~~~\n## 正文', [caret(1, 3)]);
  assert.deepEqual(await run('increase-heading-with-subheadings'), fenced);
  await ev('na.settings.myHeadings.enabled = false;ed.setCursor({line:3,ch:3})');
  assert.equal((await run('increase-heading-with-subheadings')).text, fenced.text);
  await ev('na.settings.myHeadings.enabled = true');

  const tab = async modifiers => {
    for (const type of ['keyDown', 'keyUp']) {
      await call('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers }, sessionId);
    }
    await sleep(80);
    return ev('ed.getValue()');
  };
  await ev('na.settings.myHeadings.overrideTab = true');
  const single = await load('## 标题\n### 子标题', [caret(0, 4)]);
  assert.equal(await tab(0), '### 标题\n### 子标题');
  assert.equal(await tab(8), single.text);
  await ev('na.settings.myHeadings.overrideTab = false');

  // Start a real Chromium IME composition in the isolated renderer.
  await call('Input.imeSetComposition', { text: '待', selectionStart: 1, selectionEnd: 1 }, sessionId);
  await until(() => ev("ed.getValue().includes('待')"));
  const composing = await ev('ed.getValue()');
  assert.equal((await run('increase-heading-with-subheadings')).text, composing);
  await call('Input.insertText', { text: '定' }, sessionId);
  await until(() => ev("ed.getValue().includes('定')"));
  await sleep(100);
  assert((await run('increase-heading-with-subheadings')).text.startsWith('### '));
  console.log('Passed Tab, Shift+Tab and Chinese input composition');

  const long = ['## 开头', ...Array.from({length: 180}, (_, i) => 'Line ' + i)].join('\n');
  await load(long, [caret(0, 4)]);
  await ev('leaf.view.currentMode.applyScroll(105)');
  await sleep(220);
  const before = await ev('leaf.view.currentMode.getScroll()');
  await run('increase-heading');
  await sleep(220);
  const after = await ev('leaf.view.currentMode.getScroll()');
  console.log('Detached viewport', before, after);
  assert(Math.abs(before - after) < 2);
  console.log('Passed editor sections, native multi-cursor insert, primary and reversed selections, undo/redo, bounds and viewport');

  const auto = [
    '---', 'number headings: auto, 1-6, 111111, ....., 011111',
    'number formulas: auto, heading-based(4)', '---', '',
    '<!-- inline-toc -->', 'stale', '<!-- /inline-toc -->', '',
    '# 电机', '## 控制', '## 采样', '$$x=1$$', '## 对照',
  ].join('\n');
  await ev("na.settings.myFormulas.enabled=true;na.settings.myToc.inline=na.settings.myToc.autoRefresh=true;" +
    "app.vault.create('Numbering.md'," + JSON.stringify(auto) + ").then(f=>leaf.openFile(f)).then(()=>true)");
  await until(() => ev("!!app.metadataCache.getFileCache(leaf.view.file)?.frontmatter"));
  await ev('window.ed=leaf.view.editor;ed.focus();ed.setCursor({line:11,ch:4})');
  const structural = await run('increase-heading-with-subheadings');
  assert.equal(structural.text, auto.replace('## 采样', '### 采样'));
  await sleep(100);
  await ev("window.dispatchEvent(new Event('blur'))");
  await until(() => ev("ed.getValue().includes('\\\\tag') && !ed.getValue().includes('stale')"));
  const numbered = await ev('ed.getValue()');
  assert(numbered.includes('### 0.1.1 采样'), numbered);
  assert(numbered.includes('\\tag{0.1.1-1}'), numbered);
  assert(numbered.includes('[0.1.1 采样]'), numbered);
  assert.equal(await ev('ed.undo();ed.getValue()'), structural.text);
  assert.equal(await ev('ed.undo();ed.getValue()'), auto);
  console.log('Passed delayed heading, equation and TOC refresh and independent undo');
};
