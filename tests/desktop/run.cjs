const { spawn } = require('node:child_process');
const path = require('node:path'),
  fs = require('node:fs');
const assert = require('node:assert/strict');
// Opt-in Windows integration tests. Use a dedicated instance and a synthetic vault.
const exe = process.env.OBSIDIAN_EXECUTABLE;
if (process.platform !== 'win32' || !exe || !path.isAbsolute(exe) || !fs.existsSync(exe))
  throw Error('Set OBSIDIAN_EXECUTABLE to the Windows Obsidian executable.');
const scenario = process.argv[2];
const scenarios = ['matrix', 'reading', 'opening', 'toolbar', 'locate', 'settings', 'structure', 'adapters', 'shifter', 'locale'];
if (!scenarios.includes(scenario)) throw Error('Choose one of ' + scenarios.join(', '));
const root = path.resolve(__dirname, '../../build/outline-lab');
fs.mkdirSync(root, { recursive: true });
const profile = fs.mkdtempSync(path.join(root, 'profile-'));
const update = process.env.OBSIDIAN_ASAR;
if (update && fs.existsSync(update) && /^obsidian-[\d.]+\.asar$/.test(path.basename(update)))
  fs.copyFileSync(update, path.join(profile, path.basename(update)));
const vault = path.join(profile, 'test-vault');
const plugin = 'obsidian-note-assistant';
const vid = 'ab52416031fab283';
const dot = path.join(vault, '.obsidian');
const dest = path.join(dot, 'plugins', plugin);
fs.mkdirSync(dest, { recursive: true });
const put = (file, data) => fs.writeFileSync(file, JSON.stringify(data));
put(path.join(profile, 'obsidian.json'), {
  updateDisabled: true,
  vaults: { [vid]: { path: vault, ts: Date.now(), open: true } },
});
put(path.join(dot, 'community-plugins.json'), [plugin]);
put(path.join(dot, 'app.json'), {
  livePreview: true,
  defaultViewMode: 'source',
  showInlineTitle: false,
  propertiesInDocument: 'hidden',
});
for (const f of ['styles.css', 'manifest.json', 'main.js'])
  fs.copyFileSync(path.join(root, '..', f), path.join(dest, f));
const content = [
  '---',
  'number headings: auto, 1-6, 111111, ....., 011111',
  'number formulas: auto, heading-based(4)',
  '---',
  '',
  '~~~toc',
  'title: 目录',
  '~~~',
  '',
  '# 电机',
  '',
  '## 转速',
  '',
  '~~~table-of-contents',
  'scope: section',
  'title: 本节目录',
  '~~~',
  '',
  '### 模型 $x_{ad}$',
  '',
  '$$x=1$$',
  '',
  '### 小结',
  '',
  '## 对照',
  '',
  '### 小结',
  '',
  '# 结论',
  '',
].join('\n');
fs.writeFileSync(path.join(vault, 'Test.md'), content);
const app = spawn(
  exe,
  [
    '--user-data-dir=' + profile,
    '--disk-cache-dir=' + path.join(profile, 'cache'),
    '--no-first-run',
    '--disable-background-networking',
    // Off-screen windows still need real layout and scroll events for viewport assertions.
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-gpu',
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
    '--window-position=-3000,-3000',
    '--window-size=1150,920',
  ],
  {
    cwd: root,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, TEMP: root, TMP: root, APPDATA: profile, LOCALAPPDATA: profile },
  }
);
let endpoint,
  closed = false,
  id = 0,
  socket,
  sessionId;
const logs = [],
  waits = new Map();
const sleep = (n) => new Promise((r) => setTimeout(r, n));
app.once('exit', () => {
  closed = true;
});
for (const p of [app.stdout, app.stderr])
  p.on('data', (s) => {
    const l = String(s);
    logs.push(l);
    const m = l.match(/ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[\da-z-]+/);
    if (m) endpoint = m[0];
  });
async function until(f, n = 70) {
  for (let i = 0; i < n; i++) {
    let x = await f();
    if (x) return x;
    if (closed) break;
    await sleep(150);
  }
  throw Error('Timed out: ' + f.toString().slice(0, 110));
}
function call(method, params = {}, session) {
  return new Promise((resolve, reject) => {
    const i = ++id;
    const timer = setTimeout(() => reject(Error(method)), 15000);
    waits.set(i, (a) => {
      clearTimeout(timer);
      if (a.error) reject(Error(a.error.message));
      else resolve(a.result);
    });
    socket.send(JSON.stringify({ id: i, method, params, sessionId: session }));
  });
}
async function ev(expression) {
  const ret = await call(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true, userGesture: true },
    sessionId
  );
  if (ret.exceptionDetails)
    throw Error(ret.exceptionDetails.exception?.description ?? ret.exceptionDetails.text);
  return ret.result.value;
}
async function shot(name) {
  const snap = await call('Page.captureScreenshot', { format: 'png' }, sessionId);
  fs.writeFileSync(path.join(root, name + '.png'), Buffer.from(snap.data, 'base64'));
}
const run = async () => {
  await until(() => {
    if (endpoint) return true;
    const p = path.join(profile, 'DevToolsActivePort');
    if (fs.existsSync(p)) {
      const [port, addr] = fs.readFileSync(p, 'utf8').trim().split(/\r?\n/);
      if (/^\d+$/.test(port) && addr) endpoint = 'ws://127.0.0.1:' + port + addr;
    }
    return endpoint;
  });
  socket = new WebSocket(endpoint);
  await new Promise((yes, no) => {
    socket.onopen = yes;
    socket.onerror = no;
  });
  socket.onmessage = (e) => {
    const v = JSON.parse(e.data);
    if (v.id && waits.has(v.id)) {
      waits.get(v.id)(v);
      waits.delete(v.id);
    }
    if (
      v.method === 'Runtime.exceptionThrown' ||
      (v.method === 'Runtime.consoleAPICalled' && v.params.type === 'error')
    )
      logs.push(JSON.stringify(v).slice(0, 900));
  };
  const target = await until(async () =>
    (
      await call('Target.getTargets')
    ).targetInfos.find((t) => t.type === 'page' && t.url.includes('obsidian.md'))
  );
  sessionId = (await call('Target.attachToTarget', { targetId: target.targetId, flatten: true })).sessionId;
  await call('Runtime.enable', {}, sessionId);
  await until(() => ev('!!window.app?.workspace?.layoutReady'));
  const base = await ev('app.vault.adapter.getBasePath()');
  assert.equal(path.resolve(base), path.resolve(vault));
  console.log(
    'Isolated vault',
    base,
    logs.find((s) => s.includes('Loaded '))
  );
  await ev("localStorage.setItem('language','zh');localStorage.setItem('enable-plugin-" + vid + "','true')");
  await call('Page.reload', {}, sessionId);
  await sleep(1200);
  await until(() => ev('!!window.app?.workspace?.layoutReady'));
  assert.equal(path.resolve(await ev('app.vault.adapter.getBasePath()')), path.resolve(vault));
  await until(() => ev("!!app.plugins.plugins['obsidian-note-assistant']"));
  await ev(
    "window.na=app.plugins.plugins['obsidian-note-assistant'];window.leaf=app.workspace.getLeaf(false);leaf.openFile(app.vault.getAbstractFileByPath('Test.md')).then(()=>true)"
  );
  await sleep(950);

  const host = {
    ev,
    shot,
    call,
    sessionId,
    assert,
    plugin,
    path,
    fs,
    vault,
    profile,
    dest,
    root,
    until,
    sleep,
    logs,
  };
  await require('./' + scenario + '.cjs')(host);
  assert.equal(logs.filter((s) => s.includes('Runtime.exceptionThrown')).length, 0);
};
run()
  .catch((e) => {
    console.error(e);
    console.log(logs.join('\n').slice(-1800));
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.writeFileSync(path.join(root, 'app-log.txt'), logs.join('\n'));
    if (socket?.readyState === 1) {
      try {
        await Promise.race([call('Browser.close'), sleep(350)]);
      } catch {}
      socket.close();
    }
    for (let i = 0; i < 14 && !closed; i++) await sleep(200);
    if (!closed) app.kill();
    process.exit(process.exitCode || 0);
  });
