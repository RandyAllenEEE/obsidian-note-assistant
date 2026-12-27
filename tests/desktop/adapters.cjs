module.exports = async ({ ev, until, assert }) => {
  const run = (fn, ...args) => ev('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
  await run(async () => {
    Object.assign(na.settings.outline, { enabled: true, sort: 'asc', level: 5, drag: true });
    window.panel = await na.outline.open();
    const nodes = [
      { id: 'group', type: 'group', label: 'Z group', x: 0, y: 0, width: 780, height: 880 },
      { id: 'text', type: 'text', text: '# Foo\nhello\n## Bar', x: 50, y: 50, width: 250, height: 280 },
      { id: 'file', type: 'file', file: 'Test.md', x: 380, y: 80, width: 320, height: 570 },
    ];
    await leaf.openFile(await app.vault.create('Map.canvas', JSON.stringify({ nodes, edges: [] })));
    return true;
  });
  const overview = () => until(() => ev("panel.tree[0]?.id === 'group' && panel.tree.length === 3"));
  await overview();
  assert.deepEqual(await ev('panel.tree.map(r => [r.id, r.parent])'), [['group', -1], ['text', 0], ['file', 0]]);
  for (const [id, expected] of [['text', ['Foo', 'Bar']], ['file', ['电机', '转速']]]) {
    await run(id => { const cv = leaf.view.canvas; cv.selectOnly(cv.nodes.get(id)); }, id);
    await until(() => ev('panel.tree[1]?.line !== undefined'));
    assert.deepEqual(await ev('panel.tree.slice(0, 2).map(r => r.title)'), expected);
    await ev('panel.jump(panel.tree[1], false)');
    await ev('leaf.view.canvas.deselectAll()');
    await overview();
  }
  console.log('Passed Canvas grouping, text and Markdown cards, and deselection');

  await run(async () => {
    for (let i = 0; i < 130; i++) await app.vault.create('P' + i + '.md', '# H' + i);
    return true;
  });
  for (const type of ['table', 'cards', 'list']) {
    await run(async type => {
      const data = "filters: 'file.ext == \"md\"'\nviews:\n  - type: " + type +
        '\n    name: ' + type + '\n    order:\n      - file.name\n';
      await leaf.openFile(await app.vault.create(type + '.base', data));
      return true;
    }, type);
    await until(() => run(type => panel.path === type + '.base' &&
      leaf.view.controller?.view?.type === type && panel.tree.some(r => r.id === 'P129.md') &&
      leaf.view.controller.viewContainerEl.scrollHeight > leaf.view.controller.viewContainerEl.clientHeight, type));
    await ev("panel.jump(panel.tree.find(r => r.id === 'P129.md'), false)");
    await until(() => ev("leaf.view.contentEl.querySelector('.na-bases-flash')?.textContent.includes('P129')"));
    console.log('Passed Bases navigation and highlight in', type);
  }

  await run(async () => {
    const board = await app.vault.create('Board.md', '## Todo\n- [ ] A\n\n## Done\n- [x] B');
    const contentEl = document.createElement('div');
    window.seen = [];
    for (let i = 0; i < 2; i++) {
      const lane = contentEl.createDiv('kanban-plugin__lane-wrapper');
      lane.scrollIntoView = () => seen.push(i);
    }
    panel.bind({ file: board, contentEl, getViewType: () => 'kanban' }, true);
    return true;
  });
  await until(() => ev("panel.tree[1]?.title === 'Done'"));
  await ev('panel.jump(panel.tree[1], false)');
  assert.deepEqual(await ev('seen'), [1]);
  assert.equal(await ev('panel.nodes.get(1).draggable'), false);
  console.log('Passed simulated Kanban lane selection with drag disabled');
};
