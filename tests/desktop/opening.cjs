// Delay only the test file's initial read. A new leaf can announce its file
// before Obsidian has replaced the editor contents, even with a warm index.
module.exports = async ({ ev, assert, sleep, until }) => {
  const run = (fn, ...args) => ev('(' + fn + ')(...' + JSON.stringify(args) + ')');
  await run(async () => {
    Object.assign(na.settings.outline, { enabled: true, level: 3, track: true });
    na.settings.position.reading = true;
    await na.position.configure();
    window.panel = await na.outline.open();
    app.workspace.setActiveLeaf(leaf, { focus: true });
    window.notes = {};
    for (const name of ['Tab', 'Reused', 'Split', 'Preview', 'Plain']) {
      const text = name === 'Plain' ? 'No headings' : '# ' + name + '\n## Child of ' + name;
      notes[name] = await app.vault.create(name + '.md', text);
    }
  });
  await until(() => ev('Object.values(notes).every(f => app.metadataCache.getFileCache(f))'));
  const labels = () => ev("[...panel.list.querySelectorAll('.na-outline-label')].map(e => e.textContent)");
  for (const [name, kind] of [['Tab', 'tab'], ['Reused', 'same'], ['Split', 'split'], ['Preview', 'tab']]) {
    await run((name, kind) => {
      const ws = app.workspace;
      window.target = kind === 'same' ? ws.activeLeaf : ws.getLeaf(kind);
      const file = notes[name];
      const read = app.vault.read;
      const gate = new Promise(resolve => { window.finishRead = resolve; });
      app.vault.read = async function (f, ...args) {
        if (f === file) {
          app.vault.read = read;
          if (kind === 'same') ws.trigger('layout-change');
          await gate;
        }
        return read.call(this, f, ...args);
      };
      const mode = name === 'Preview' ? 'preview' : 'source';
      window.opened = target.openFile(file, { active: true, state: { mode } });
    }, name, kind);
    await until(() => run(name => panel.target === target.view && panel.file === notes[name], name));
    assert.equal(await run(name => target.view.editor.getValue().startsWith('# ' + name), name), false);
    await ev('finishRead(); opened.then(() => true)');
    await sleep(450);
    assert.equal(await ev('app.workspace.activeLeaf === target && panel.target === target.view'), true);
    assert.deepEqual(await labels(), [name, 'Child of ' + name], name + ' without a second leaf switch');
    console.log('Passed first open', name);
  }
  // An asynchronous preview read must not overwrite the next file.
  await run(() => {
    const cachedRead = app.vault.cachedRead;
    app.vault.cachedRead = async function (file) {
      app.vault.cachedRead = cachedRead;
      await new Promise(resolve => { window.resumePreview = resolve; });
      return cachedRead.call(this, file);
    };
    window.lateRead = panel.reload();
  });
  await ev("target.openFile(notes.Plain, { state: { mode: 'source' } }).then(() => true)");
  await until(() => ev("panel.file === notes.Plain && !!panel.list.querySelector('.na-outline-empty')"));
  await ev('resumePreview(); lateRead');
  assert.deepEqual(await labels(), []);
  await ev("target.view.editor.setValue('# Unsaved')");
  await until(() => ev("panel.tree[0]?.title === 'Unsaved'"));
  await ev("target.view.editor.setValue(''); app.workspace.trigger('layout-change')");
  await sleep(300);
  assert.deepEqual(await labels(), []);
  console.log('Passed heading-free note and unsaved edits');
};
