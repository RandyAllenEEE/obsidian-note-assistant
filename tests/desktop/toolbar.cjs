// Exercise native controls through real pointer and keyboard events on the isolated instance.
module.exports = async ({ ev, call, sessionId, assert, sleep, until }) => {
  const input = '.na-outline-search input', slider = 'input[type=range]';
  const all = '.na-outline-level .clickable-icon';
  const bar = '.na-outline-tools .clickable-icon';
  const open = () => ev('[...panel.expanded].sort((a, b) => a - b)');
  const action = () => ev("panel.contentEl.querySelector('.na-outline-level .clickable-icon').ariaLabel");
  const send = (name, params) => call('Input.' + name, params, sessionId);
  const point = (selector, ratio = 0.5) => ev(
    `(() => {
      const box = panel.contentEl.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: box.x + box.width * ${ratio}, y: box.y + box.height / 2 };
    })()`
  );
  const mouse = (type, p) => send('dispatchMouseEvent', {
    type, ...p, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1,
  });
  const click = async (selector, ratio) => {
    const p = await point(selector, ratio);
    await mouse('mousePressed', p);
    await mouse('mouseReleased', p);
    await sleep(90);
  };
  const key = async (key) => {
    const codes = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ' ': 32, ArrowLeft: 37, ArrowRight: 39 };
    for (const type of ['keyDown', 'keyUp'])
      await send('dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: codes[key] });
    await sleep(80);
  };
  const search = async (text) => {
    await click(input);
    await send('insertText', { text });
    await sleep(150);
  };
  const length = () => ev('panel.visible.length');
  const at = (index) => '.na-outline-row[data-index="' + index + '"]';
  const text = ['# One', '## A', '### Match', '# Two', '## B', '### Match'].join('\n');
  await ev(`(async () => {
    Object.assign(na.settings.outline, {enabled:true,search:true,slider:true,regex:true,filter:true,keep:true,level:0});
    na.settings.myToc.inline = false;
    na.tocManager.settingsChanged();
    na.settings.position.reading = na.settings.position.branches = true;
    await na.position.configure();
    const note = await app.vault.create('Outline.md', ${JSON.stringify(text)});
    await leaf.openFile(note);
    window.panel = await na.outline.open();
    panel.configure();
    return true;
  })()`);
  await until(() => ev('panel.tree.length === 6'));
  await sleep(340);
  assert.deepEqual(await ev("[...panel.contentEl.querySelectorAll('.na-outline-tools > *')].map(e => e.ariaLabel || e.className)"),
    ['跳到文末', '清空搜索并恢复默认层级', '定位当前标题', 'na-outline-search']);
  assert.equal(await ev("panel.contentEl.querySelectorAll('.na-outline-ticks span').length"), 6);
  assert.equal(await action(), '全部展开');
  const { root } = await call('DOM.getDocument', {}, sessionId);
  const hoverLabel = async (selector) => {
    const p = await point(selector);
    await send('dispatchMouseEvent', { type: 'mouseMoved', ...p });
    await sleep(100);
    return ev(`document.elementFromPoint(${p.x}, ${p.y}).closest('[aria-label]')?.ariaLabel ?? null`);
  };
  assert.equal(await hoverLabel(all), '全部展开');
  for (const [selector, name] of [
    ['.na-outline-tree', '侧边栏大纲'], [input, '在大纲中搜索'], [slider, '大纲展开层级'],
  ]) {
    const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '.na-outline ' + selector }, sessionId);
    const { nodes } = await call('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false }, sessionId);
    assert.equal(nodes[0].name.value, name);
    assert.equal(await hoverLabel(selector), null, 'no duplicate hover text for ' + name);
  }
  assert.equal(await ev("panel.contentEl.querySelector('.slider-value').offsetWidth"), 0);
  await click(all);
  assert.equal(await length(), 6);
  assert.equal(await action(), '全部折叠');
  await click(at(0) + ' .na-outline-arrow');
  await click(at(3) + ' .na-outline-arrow');
  assert.equal(await length(), 2);
  assert.equal(await action(), '全部展开', 'hidden open descendants must not affect the button');
  await click(all);
  assert.equal(await length(), 6);
  await click(all);
  await ev('panel.track(false)');
  await sleep(180);
  assert.equal(await length(), 2, 'tracking the same section must respect a manual collapse');
  await click(slider, 0.6);
  assert.equal(await ev("panel.contentEl.querySelector('.slider-value').textContent"), 'H3 · 2 个标题');
  await click(bar + '[aria-label*="恢复默认"]');
  assert.equal(await length(), 2);
  await click(slider, 0.99);
  assert.equal(await length(), 6);
  await mouse('mousePressed', await point(slider, 0.99));
  await mouse('mouseMoved', await point(slider, 0.01));
  await sleep(100);
  assert(await ev("panel.contentEl.querySelector('.slider-value').offsetWidth > 0"), 'level visible while dragging');
  assert.equal(await length(), 2, 'drag must update before release');
  await mouse('mouseReleased', await point(slider, 0.01));
  await search('Match');
  assert.equal(await length(), 6);
  assert(await ev("panel.results.lastElementChild === panel.count"));
  assert(await ev("panel.contentEl.querySelector('.na-outline-track').offsetWidth > 0"));
  await click(all);
  assert.equal(await length(), 2);
  await click(slider, 0.21);
  assert.equal(await length(), 4);
  await click(slider, 0.99);
  assert.equal(await length(), 6);
  assert.deepEqual(await open(), [], 'search does not update the saved expansion');
  assert.equal(await ev('panel.level'), 0);
  assert.deepEqual(await ev('na.position.branches(panel.file.path)'), []);
  await click(at(0) + ' .na-outline-arrow');
  assert.equal(await length(), 4, 'folding a search path');
  await key('Escape');
  assert.equal(await length(), 2, 'restore original folds');
  await click(at(0) + ' .na-outline-arrow');
  assert.match(await ev('panel.levels.slider.sliderEl.getAttribute("aria-valuetext")'), /已手动调整/);
  assert.equal(await ev("panel.contentEl.querySelector('.slider-value').offsetWidth"), 0);
  await click(at(0) + ' .na-outline-arrow');
  assert.equal(await ev('panel.levels.slider.sliderEl.getAttribute("aria-valuetext")'), '只显示顶层');
  await search('Match');
  await click(all);
  assert.equal(await length(), 2);
  await key('ArrowDown');
  await key('ArrowDown');
  assert.equal(await ev('panel.selected'), 5, 'skip parents when choosing the second match');
  const cursor = await ev('leaf.view.editor.getCursor()');
  await key('Enter');
  assert(await ev('document.activeElement === panel.list && panel.selected === 5'));
  assert.deepEqual(await ev('leaf.view.editor.getCursor()'), cursor);
  await key(' ');
  assert(await ev("document.activeElement === panel.list && panel.query === 'Match'"));
  await key('Enter');
  assert.equal(await ev('leaf.view.editor.getCursor().line'), 5);
  assert.equal(await ev('panel.query'), '');
  await search('Match');
  await click('.na-outline-results [aria-label*="上一条"]');
  assert.equal(await ev('panel.selected'), 5);
  await click('.na-outline-results [aria-label*="下一条"]');
  assert.equal(await ev('panel.selected'), 2);
  await click('.na-outline-search .search-input-clear-button');
  assert.equal(await ev('panel.query'), '');
  await search('[');
  await key('Enter');
  assert(await ev('document.activeElement === panel.search.inputEl'));
  await key('Escape');
  await search('Match');
  await key('Enter');
  assert(await ev('document.activeElement === panel.list && panel.selected === 2'));
  await key('ArrowUp');
  await key('ArrowLeft');
  assert(await ev('panel.selected === 1 && !panel.openRows.has(1)'));
  await key('ArrowRight');
  await key('ArrowDown');
  await key('Enter');
  assert.equal(await ev('leaf.view.editor.getCursor().line'), 2, 'second Enter opens the selected result');
  await search('Match');
  await click(at(5) + ' .na-outline-label');
  assert.equal(await ev('leaf.view.editor.getCursor().line'), 5);
  assert.equal(await ev('panel.query'), '');
  assert.equal(await ev('leaf.view.editor.getValue()'), text);
  await ev(`(async () => {
    app.workspace.setActiveLeaf(leaf, {focus:true});
    const second = await app.vault.create('Other.md', '# New\\n## Child');
    await leaf.openFile(second);
    return true;
  })()`);
  await until(() => ev("panel.file?.path === 'Other.md' && panel.tree.length === 2"));
  await click(slider, 0.99);
  await search('Match');
  await ev("leaf.openFile(app.vault.getAbstractFileByPath('Outline.md')).then(()=>true)");
  await until(() => ev("panel.tree.length === 6 && panel.query === 'Match'"));
  await click('.na-outline-search .search-input-clear-button');
  assert.equal(await length(), 6, 'clearing a retained search must not overwrite restored branches');
  console.log('Passed toolbar, toggle, live drag, filtered levels, restored folds, keyboard and click');
};
