// Exercise the host's declarative sub-pages, including re-rendering the current page.
module.exports = async ({ ev, assert, sleep, until, call, sessionId, fs, path, root }) => {
  await ev(`(async () => {
    await app.setting.open();
    await app.setting.openTabById(na.manifest.id);
    const tab = app.setting.pluginTabs.find(t => t.id === na.manifest.id);
    window.settingsDoc = tab.containerEl.ownerDocument;
    window.row = label => [...settingsDoc.querySelectorAll('.setting-item-name')]
      .findLast(el => el.textContent.trim() === label && el.getClientRects().length)?.closest('.setting-item');
    return true;
  })()`);
  await until(() => ev("!!row('我的目录')"));
  // The settings window can be separate from the note window on desktop.
  const title = await ev('settingsDoc.title');
  const target = (await call('Target.getTargets')).targetInfos.find(t => t.type === 'page' && t.title === title);
  const settingsSession = target && await ev('settingsDoc !== document')
    ? (await call('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId
    : sessionId;
  const shot = async name => {
    const snap = await call('Page.captureScreenshot', { format: 'png' }, settingsSession);
    fs.writeFileSync(path.join(root, name + '.png'), Buffer.from(snap.data, 'base64'));
  };
  const inspect = () => ev(`settingsDoc.body.innerText.split('Note Assistant').at(-1).slice(-420)`);
  const click = async (name, selector = '') => {
    const clicked = await ev(`(() => {
      const el = row(${JSON.stringify(name)});
      const item = ${JSON.stringify(selector)} ? el?.querySelector(${JSON.stringify(selector)}) : el;
      item?.click();
      return !!item;
    })()`);
    assert(clicked, name + ' missing on ' + JSON.stringify(await inspect()));
    await sleep(420);
  };
  const back = async () => {
    await ev(`[...settingsDoc.querySelectorAll('.setting-page-back-button')].findLast(e=>e.getClientRects().length).click()`);
    await sleep(420);
  };
  const toggle = name => click(name, '.checkbox-container');
  const status = () => ev(`['文内目录','侧边栏大纲'].map(k=>row(k)?.querySelector('.setting-item-control').innerText)`);
  await click('我的目录');
  assert.deepEqual(await status(), ['已启用', '已关闭']);
  await shot('settings-contents');
  await click('侧边栏大纲');
  await toggle('启用侧边栏大纲');
  assert.equal(await ev("na.outline.enabled && !!row('默认展开层级')"), true);
  await shot('settings-sidebar');
  await click('外观');
  await toggle('自定义各级标题颜色');
  assert.equal(await ev("!!row('深色主题 · H6')"), true);
  await shot('settings-appearance');
  await back();
  await click('白板');
  assert.equal(await ev("!!row('联网获取网页标题') && !na.settings.outline.fetch"), true);
  await back();
  await back();
  assert.deepEqual(await status(), ['已启用', '已启用']);
  await click('文内目录');
  await shot('settings-inline');
  await toggle('启用文内目录');
  assert.equal(await ev("na.outline.enabled && !na.tocManager.inlineEnabled && !row('基本设置')"), true);
  await back();
  assert.deepEqual(await status(), ['已关闭', '已启用']);
  const search = async (query, label = query) => {
    await ev(`(() => {
      const input = settingsDoc.querySelector('input[type=search]');
      input.focus();
      input.value = ${JSON.stringify(query)};
      input.dispatchEvent(new settingsDoc.defaultView.Event('input', {bubbles:true}));
    })()`);
    await sleep(520);
    if (!label) return;
    const found = await ev(`(() => {
      const hit = [...settingsDoc.querySelectorAll('.setting-search-result-item .vertical-tab-nav-item-title')]
        .find(el => el.getClientRects().length && el.textContent.trim() === ${JSON.stringify(label)});
      hit?.click();
      return !!hit;
    })()`);
    assert(found, 'Missing search result ' + label);
    await sleep(560);
    assert(await ev(`!!row(${JSON.stringify(label)})`), 'Failed to navigate to ' + label + ' on ' + await inspect());
  };
  await search('默认展开层级');
  await search('H6', '深色主题 · H6');
  await shot('settings-search');
  await search('');
  await back();
  await toggle('启用侧边栏大纲');
  await back();
  assert.deepEqual(await status(), ['已关闭', '已关闭']);
  await click('文内目录');
  await toggle('启用文内目录');
  await back();
  assert.deepEqual(await status(), ['已启用', '已关闭']);
  await ev('app.setting.close(); true');
  await ev('na.settingsWriter.flush().then(() => true)');
  const saved = await ev('na.loadData()');
  assert(!Object.hasOwn(saved.myToc, 'enabled'));
  assert(saved.myToc.inline && !saved.outline.enabled && saved.outline.custom);
  // Simulate an upgrade where the old master switch hid two enabled features.
  const upgraded = await ev(`(async () => {
    const data = await na.loadData();
    data.myToc.enabled = false;
    data.outline.enabled = true;
    data.position.reading = true;
    await na.saveData(data);
    const id = na.manifest.id;
    await app.plugins.disablePlugin(id);
    await app.plugins.enablePlugin(id);
    window.na = app.plugins.plugins[id];
    return na.loadData();
  })()`);
  assert(!Object.hasOwn(upgraded.myToc, 'enabled'));
  assert(!upgraded.myToc.inline && !upgraded.outline.enabled);
  assert(upgraded.outline.custom && upgraded.position.reading);
  assert(await ev('!na.tocManager.inlineEnabled && !na.outline.enabled'));
  console.log('Passed native navigation, status, all switch states, settings search, persistence and upgrade.');
};
