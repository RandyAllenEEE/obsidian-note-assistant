// Two bookmarks on page one and another on page two. All PDF offsets are ASCII bytes.
function bookmarkFixture() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Outlines 5 0 R /PageMode /UseOutlines >>',
    '<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>',
    ...Array(2).fill('<< /Type /Page /Parent 2 0 R /Resources << >> /MediaBox [0 0 620 2400] >>'),
    '<< /Type /Outlines /First 6 0 R /Last 8 0 R /Count 3 >>',
    '<< /Title (Chapter A) /Parent 5 0 R /Next 8 0 R /First 7 0 R /Last 7 0 R /Count 1 /Dest [3 0 R /XYZ 0 2390 null] >>',
    '<< /Title (Part B) /Parent 6 0 R /Dest [3 0 R /XYZ 0 1540 null] >>',
    '<< /Title (Second Page) /Parent 5 0 R /Prev 6 0 R /Dest [4 0 R /XYZ 0 2380 null] >>',
  ];
  let doc = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f '];
  objects.forEach((obj, i) => {
    offsets.push(String(doc.length).padStart(10, '0') + ' 00000 n ');
    doc += i + 1 + ' 0 obj\n' + obj + '\nendobj\n';
  });
  return doc + 'xref\n0 9\n' + offsets.join('\n') +
    '\ntrailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n' + doc.length + '\n%%EOF\n';
}

// Check the toolbar, row menu and command with the cursor outside the viewport.
module.exports = async ({ ev, call, sessionId, assert, sleep, until }) => {
  const run = (fn, ...args) => ev('(' + fn + ')(...' + JSON.stringify(args) + ')');
  const click = async (point, button) => {
    await call('Input.dispatchMouseEvent', { ...point, type: 'mouseMoved' }, sessionId);
    for (const type of ['mousePressed', 'mouseReleased']) {
      const buttons = type === 'mouseReleased' ? 0 : button === 'right' ? 2 : 1;
      await call('Input.dispatchMouseEvent', { ...point, type, button, buttons, clickCount: 1 }, sessionId);
    }
  };
  const locate = async (source = 'toolbar') => {
    if (source === 'toolbar') {
      const point = await run(() => {
        const button = panel.contentEl.querySelector('.na-outline-tools [aria-label="定位当前标题"]');
        if (!button?.querySelector('svg.lucide-locate-fixed')) return null;
        const rect = button.getBoundingClientRect();
        if (!rect.width || rect.right > panel.search.inputEl.getBoundingClientRect().left) return null;
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      });
      assert(point, 'visible locator to the left of search');
      await click(point, 'left');
    } else if (source === 'menu') {
      const row = await run(() => {
        const rect = panel.list.querySelector('.na-outline-label').getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      });
      await click(row, 'right');
      await sleep(150);
      const actions = await run(() => [...document.querySelectorAll('.menu .menu-item-title')]
        .map(e => e.innerText));
      assert(actions.includes('折叠整个分支') && !actions.includes('展开整个分支'));
      assert(actions.includes('复制标题和子标题'));
      const item = await until(() => run(() => {
        const el = [...document.querySelectorAll('.menu .menu-item-title')]
          .find(e => e.innerText === '定位当前标题');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }));
      await click(item, 'left');
    } else {
      assert(await ev("app.commands.executeCommandById('obsidian-note-assistant:outline-locate')"));
    }
    await sleep(230);
  };
  const read = () => run(() => {
    const list = panel.list.getBoundingClientRect();
    const row = panel.list.querySelector('.is-active');
    const rect = row?.getBoundingClientRect();
    return {
      index: Number(row?.dataset.index),
      distance: rect ? (rect.top + rect.bottom - list.top - list.bottom) / 2 : null,
      open: [...panel.expanded].sort((a, b) => a - b),
      scroll: leaf.view.currentMode.getScroll(),
      selections: leaf.view.editor.listSelections(),
      query: panel.search?.inputEl.value,
    };
  });
  const verify = async (before, index, expected) => {
    const after = await read();
    console.log('locate', { index: after.index, distance: after.distance, delta: after.scroll - before.scroll });
    assert.equal(after.index, index);
    assert(after.distance != null && Math.abs(after.distance) < 2);
    assert.deepEqual(after.open, expected);
    assert(Math.abs(after.scroll - before.scroll) < 0.1);
    assert.deepEqual(after.selections, before.selections);
    assert.equal(after.query, '');
  };
  await run(async () => {
    Object.assign(na.settings.outline, {
      enabled: true, search: true, level: 0, expand: 'off', track: false, cursorMode: false,
    });
    na.settings.position.reading = na.settings.position.branches = true;
    await na.position.configure();
    const lines = Array.from({ length: 48 }, (_, i) => [
      '# Chapter ' + i, '', '### Repeated heading', '',
      ...Array.from({ length: 18 }, (_, j) => ['Paragraph ' + j, '']).flat(),
      '#### Child', '', '##### Grandchild', '',
    ]);
    window.source = lines.flat().join('\n');
    const note = await app.vault.create('Locate.md', window.source);
    await leaf.openFile(note);
    window.panel = await na.outline.open();
    panel.configure();
    app.workspace.setActiveLeaf(leaf, { focus: true });
    return true;
  });
  await until(() => ev('panel.tree.length === 192'));
  const go = async (chapter) => {
    await run((n) => {
      app.workspace.setActiveLeaf(leaf, { focus: true });
      leaf.view.currentMode.applyScroll(panel.tree[4 * n + 1].line + 4);
    }, chapter);
    await sleep(360);
  };
  await run(() => {
    leaf.view.editor.setSelection({ line: 8, ch: 5 }, { line: 4, ch: 1 });
    panel.toggle([panel.tree[0]], true);
  });
  await sleep(180);
  await go(24);
  const before = await read();
  assert.deepEqual(before.open, [0]);
  assert(before.selections[0].anchor.line > before.selections[0].head.line);
  await locate('menu');
  await verify(before, 97, [0, 96, 97]);
  await run(() => { panel.list.scrollTop = 0; });
  await locate('command');
  await verify(before, 97, [0, 96, 97]);
  await run(() => { panel.list.scrollTop = 0; });
  await locate();
  await verify(before, 97, [0, 96, 97]);

  await run(() => {
    Object.assign(na.settings.outline, { expand: 'only', track: true });
  });
  await go(27);
  await verify(await read(), 109, [0, 96, 97, 108, 109]);
  await run(() => {
    na.settings.outline.expand = 'default';
    panel.toggle([panel.tree[108]], false);
    panel.search.inputEl.focus();
  });
  await call('Input.insertText', { text: 'Chapter 0' }, sessionId);
  await sleep(170);
  const filtered = await read();
  assert.equal(filtered.query, 'Chapter 0');
  await locate();
  await verify(filtered, 109, [0, 96, 97, 108, 109]);
  await go(28);
  await verify(await read(), 113, [112, 113]);

  await run(async () => {
    na.settings.outline.expand = 'off';
    const state = leaf.getViewState();
    await leaf.setViewState({ ...state, state: { ...state.state, mode: 'preview' } });
  });
  await sleep(520);
  await go(21);
  await run(() => { panel.setLevel(0); });
  const preview = await read();
  await locate();
  await verify(preview, 85, [84, 85]);
  assert(await ev("leaf.view.getMode() === 'preview' && leaf.view.data === window.source"));
  console.log('Passed detached cursor, repeated locate, search, auto expansion and reading view');

  await run(async (pdf) => {
    const file = await app.vault.createBinary('Bookmarks.pdf', new TextEncoder().encode(pdf).buffer);
    await leaf.openFile(file);
  }, bookmarkFixture());
  await until(() => ev("panel.tree.length === 3 && panel.current === 0 && panel.nav?.marks.length === 3"));
  const pdfPosition = () => run(() => ({
    page: leaf.view.viewer.child.pdfViewer.pdfViewer.currentPageNumber,
    scroll: leaf.view.contentEl.querySelector('.pdf-viewer-container').scrollTop,
  }));
  for (const index of [0, 1, 2]) {
    if (index) await run((i) => { panel.jump(panel.tree[i], true); }, index);
    await sleep(520);
    await run(() => { panel.setLevel(0); });
    const before = await pdfPosition();
    assert.equal(before.page, index === 2 ? 2 : 1);
    if (index) assert(before.scroll > 0);
    await locate();
    assert.deepEqual(await pdfPosition(), before);
    assert.equal(await ev("Number(panel.list.querySelector('.is-active').dataset.index)"), index);
    assert.deepEqual(await ev('[...panel.expanded]'), index === 2 ? [] : [0]);
    console.log('PDF bookmark', index, before);
  }
  const secondPage = await pdfPosition();
  await run(() => { panel.configure(); });
  await until(() => ev('panel.tree.length === 3 && panel.current >= 0'));
  assert.equal(await ev('panel.current'), 2);
  await locate();
  assert.equal(await ev("Number(panel.list.querySelector('.is-active').dataset.index)"), 2);
  assert.deepEqual(await pdfPosition(), secondPage);
  console.log('Passed PDF outline reopened on page two');
};
