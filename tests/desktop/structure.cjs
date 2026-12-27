// Use real Obsidian metadata and command history, including a closed referring note.
module.exports = async ({ ev, assert, until }) => {
  const source = [
    '# Parent', '## Old title', 'See [[#Old title|here]].', '## Other', '',
    '<!-- inline-toc -->', 'stale', '<!-- /inline-toc -->',
  ].join('\n');
  const references = [
    '[[Target|See #Old title]]',
    '![[Target#Parent#Old title|Old title]]',
    '[Old title](Target.md#Old%20title "See #Old title")',
    '[angle](<Target.md#Old title>)',
    '[[Unrelated#Old title]]',
  ];
  const expected = [
    references[0],
    '![[Target#Parent#New title|Old title]]',
    '[Old title](Target.md#New%20title "See #Old title")',
    '[angle](<Target.md#New%20title>)',
    references[4],
  ].join('\n\n');
  await ev('(' + (async (text, links) => {
    na.settings.outline.enabled = true;
    na.settings.myToc.inline = na.settings.myToc.autoRefresh = true;
    na.settings.myToc.linkFormat = 'markdown';
    na.tocManager.settingsChanged();
    const target = await app.vault.create('Target.md', text);
    await app.vault.create('Unrelated.md', '# Old title');
    window.refNote = await app.vault.create('References.md', links);
    await leaf.openFile(target);
    leaf.view.editor.setCursor({ line: 2, ch: 0 });
    window.panel = await na.outline.open();
    return true;
  }).toString() + ')(' + JSON.stringify(source) + ',' + JSON.stringify(references.join('\n\n')) + ')');
  await until(() => ev("panel.tree[1]?.title === 'Old title' && !!app.metadataCache.getFileCache(refNote)?.embeds?.length && !!app.metadataCache.getFileCache(leaf.view.file)?.links?.length"));
  await ev("panel.edit(panel.tree[1], 'rename')");
  await until(() => ev("!!document.querySelector('.modal input[type=text]')"));
  await ev("(() => { const field = document.querySelector('.modal input[type=text]');" +
    "field.value = 'New title'; field.dispatchEvent(new Event('input', { bubbles: true }));" +
    "field.closest('.modal').querySelector('button.mod-cta').click(); })()");
  await until(() => ev("leaf.view.editor.getValue().includes('## New title')"));
  await until(() => ev("app.vault.read(refNote).then(s => s.includes('New title'))"));
  const updated = await ev('leaf.view.editor.getValue()');
  assert(updated.includes('[[#New title|here]]') && updated.includes('](#New%20title)'));
  assert(!updated.includes('stale'));
  assert.equal(await ev('app.vault.read(refNote)'), expected);
  await ev('leaf.view.editor.undo()');
  assert.equal(await ev('leaf.view.editor.getValue()'), source);
  assert.equal(await ev('app.vault.read(refNote)'), expected);
  console.log('Passed heading rename, local TOC and links, cross-note targets, aliases and single undo');
};
