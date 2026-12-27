// Run against the native settings window in the runner's disposable vault.
module.exports = async ({ ev, assert, until, sleep, call, sessionId, fs, path, root, dest, plugin }) => {
  const disk = () => JSON.parse(fs.readFileSync(path.join(dest, 'manifest.json'), 'utf8'));
  const original = disk();
  const identity = async (language, expected, capture = false) => {
    const result = await ev(`(async () => {
      const id = ${JSON.stringify(plugin)};
      const owner = app.plugins.plugins[id];
      await app.setting.open();
      await app.setting.openTabById(id);
      const tab = app.setting.pluginTabs.find(t => t.id === id);
      window.settingsDoc = tab.containerEl.ownerDocument;
      return { tab: tab.name, id: owner.manifest.id, name: owner.manifest.name,
        description: owner.manifest.description };
    })()`);
    assert.equal(result.id, plugin);
    assert.equal(result.tab, expected);
    assert.equal(result.name, expected);
    if (language === 'zh') assert(result.description.includes('标题和公式'));
    else assert.equal(result.description, original.description);
    await until(() => ev("settingsDoc.body.innerText.includes(" + JSON.stringify(expected) + ")"));
    await ev("app.setting.openTabById('community-plugins');true");
    await until(() => ev("settingsDoc.body.innerText.includes(" + JSON.stringify(result.description) + ")"));
    const text = await ev("settingsDoc.body.innerText");
    assert(text.includes(expected + ' v' + original.version), text);
    assert.deepEqual(disk(), original);
    if (capture) {
      const sidebar = await ev(`(() => {
        const label = [...settingsDoc.querySelectorAll('.vertical-tab-nav-item-title')]
          .find(el => el.textContent.trim() === ${JSON.stringify(expected)});
        label?.scrollIntoView({block:'nearest'});
        return !!label;
      })()`);
      assert(sidebar, 'Missing localized entry in the settings sidebar');
      const title = await ev("settingsDoc.title");
      const target = (await call('Target.getTargets')).targetInfos.find(t => t.type === 'page' && t.title === title);
      const sid = target && await ev('settingsDoc !== document')
        ? (await call('Target.attachToTarget', {targetId:target.targetId, flatten:true})).sessionId : sessionId;
      await sleep(400);
      const snap = await call('Page.captureScreenshot', {format:'png'}, sid);
      fs.writeFileSync(path.join(root, 'plugins-' + language + '.png'), Buffer.from(snap.data,'base64'));
    }
    await ev("app.setting.close();true");
    console.log('Passed native sidebar and installed list', language, result.name);
  };
  await identity('zh', '笔记助手', true);
  const disabled = await ev(`(async () => {
    const id = na.manifest.id;
    await app.plugins.disablePlugin(id);
    const {name, description} = app.plugins.manifests[id];
    await app.plugins.enablePlugin(id);
    return {name, description};
  })()`);
  assert.deepEqual(disabled, {name: original.name, description: original.description});
  await identity('zh', '笔记助手');
  await ev("localStorage.setItem('language','en');true");
  await call('Page.reload', {}, sessionId);
  await sleep(1200);
  await until(() => ev("!!window.app?.workspace?.layoutReady && !!app.plugins.plugins[" + JSON.stringify(plugin) + "]"));
  await identity('en', original.name, true);
};
