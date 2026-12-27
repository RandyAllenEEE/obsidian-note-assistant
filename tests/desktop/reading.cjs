module.exports = async ({
  ev,
  shot,
  sleep,
  assert,
  fs,
  vault,
  path,
  root,
  logs,
  dest,
  call,
  sessionId,
  until,
}) => {
  // This isolated renderer receives synthetic blur/focus pairs. Keep OS focus changes
  // from queuing a second, unrelated blur while an assertion is waiting for the timer.
  await call('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
  const out = async (x) => console.log(JSON.stringify(await ev(x)));
  const act = async (x, ms = 240) => {
    await ev('(async()=>{' + x + ';return true})()');
    await sleep(ms);
  };
  await act(
    'window.ws=app.workspace;window.ed=leaf.view.editor;window.fA=leaf.view.file;na.settings.outline.enabled=true;na.settings.position.reading=true;await na.position.configure();window.panel=await na.outline.open();panel.setLevel(5)'
  );

  const rows = [];
  let round = 0;
  async function test(group, fn) {
    const result = await ev('(' + fn.toString() + ')()');
    console.log(round, group, JSON.stringify(result));
    rows.push({ round, group, ...result });
    fs.writeFileSync(path.join(root, 'live-rounds.json'), JSON.stringify(rows, null, 2));
  }
  await act(
    "ws.setActiveLeaf(leaf,{focus:true});window.sleep=n=>new Promise(r=>setTimeout(r,n));window.first=ed.getValue().split('\\n').slice(0,4);window.long=Array.from({length:250},(_,i)=>i%30===0?'## Chapter '+i:i%2===1?'':'Line '+i+' body words');window.A=leaf.view.file;window.B=await app.vault.create('Other.md',long.join('\\n'));window.openN=async (file,eState)=>{await leaf.openFile(file,{eState});window.ed=leaf.view.editor;await sleep(220)};window.pos=()=>leaf.view.currentMode.getScroll();window.goto=async n=>{leaf.view.currentMode.applyScroll(n);await sleep(220)};na.settings.refreshInterval=150;na.settings.myToc.autoRefresh=true;await na.saveSettings()",
    450
  );
  for (round = 1; round <= 3; round++) {
    await act(
      'window.iter=' +
        round +
        ";ws.setActiveLeaf(leaf,{focus:true});window.raw=[...first,...long].join('\\n').replace('Line 44 body words',()=>'$$a=2$$');ed.setValue(raw);await leaf.view.save();",
      1180
    );
    await test('blur', async () => {
      ed.setSelection({ line: 28, ch: 3 }, { line: 22, ch: 1 });
      await sleep(160);
      await goto(147 + iter);
      const y = pos();
      const detail = {
        policy: na.autoNumberingController.getPolicies(A),
        dirty: [...na.autoNumberingController.dirtyFiles],
        active: ws.activeLeaf.view.getViewType(),
      };
      window.dispatchEvent(new Event('blur'));
      await sleep(1150);
      const x = pos(),
        sel = ed.listSelections()[0],
        changed = ed.getValue().includes('tag');
      await openN(B);
      await openN(A);
      return {
        detail,
        y,
        x,
        after: pos(),
        changed,
        ok:
          changed &&
          sel.head.line === 22 &&
          ed.listSelections()[0].anchor.line === 28 &&
          Math.abs(y - x) < 1 &&
          Math.abs(pos() - y) < 1,
      };
    });
    await test('cancel', async () => {
      const events = [];
      const capture = (event) => events.push([event.type, event.isTrusted]);
      window.addEventListener('blur', capture);
      window.addEventListener('focus', capture);
      ed.setValue(raw);
      await sleep(420);
      const before = ed.getValue() === raw;
      window.dispatchEvent(new Event('blur'));
      const scheduled = na.autoNumberingController.scheduled.size;
      window.dispatchEvent(new Event('focus'));
      const pending = na.autoNumberingController.scheduled.size;
      await sleep(350);
      window.removeEventListener('blur', capture);
      window.removeEventListener('focus', capture);
      const cancelled = ed.getValue() === raw;
      const applied = await na.headingsManager.reconcileView(leaf.view, undefined, 'number');
      await sleep(180);
      return {
        before, scheduled, pending, events, cancelled,
        ok: before && scheduled > 0 && pending === 0 && cancelled && applied.changed,
      };
    });
    await test('math', async () => {
      const text = '$$' + Array.from({ length: 34 }, (_, i) => 'a_' + i).join('+') + '$$';
      ed.setValue(raw.replace('$$a=2$$', () => text).replace('Line 160 body words', () => text));
      await sleep(360);
      ed.setCursor({ line: 26, ch: 4 });
      await sleep(130);
      await goto(158);
      const before = pos();
      await na.formulasManager.reconcileView(leaf.view, undefined, undefined, 'number');
      await sleep(400);
      const after = pos();
      return {
        before,
        after,
        ok: Math.abs(after - before) < 1.01 && ed.getCursor().line === 26 && ed.getValue().includes('tag'),
      };
    });
    await test('static-undo', async () => {
      const src = raw
        .replace('Line 6 body words', '<!-- inline-toc -->\nstale\n<!-- /inline-toc -->')
        .replace('Line 46 body words', '<!-- inline-toc scope=section -->\nstale\n<!-- /inline-toc -->');
      ed.setValue(src);
      await sleep(170);
      ed.setSelection({ line: 180, ch: 1 }, { line: 180, ch: 4 });
      await sleep(100);
      await goto(116);
      const y = pos(),
        n = ed.lineCount(),
        prior = ed.getValue();
      app.commands.executeCommandById('obsidian-note-assistant:refresh-markdown-toc');
      await sleep(160);
      const changed = ed.getValue(),
        delta = ed.lineCount() - n,
        x = pos(),
        s = ed.getCursor().line;
      ed.undo();
      const immediate = ed.getValue();
      await sleep(100);
      const recovered = ed.getValue(),
        undo = recovered === src;
      ed.redo();
      await sleep(110);
      return {
        y,
        x,
        s,
        delta,
        undo,
        previous: prior === src,
        lens: [src, prior, changed, immediate, recovered, ed.getValue()].map((t) => t.length),
        ok:
          undo &&
          ed.getValue() === changed &&
          !changed.includes('stale') &&
          s === 180 + delta &&
          Math.abs(x - y - delta) < 1.01,
      };
    });
    await test('multi-edit', async () => {
      ed.setValue(raw);
      await sleep(280);
      ed.cm.dispatch({
        selection: ed.cm.state.selection.constructor.create([
          ed.cm.state.selection.constructor.range(
            ed.cm.state.doc.line(25).from + 4,
            ed.cm.state.doc.line(25).from + 1
          ),
          ed.cm.state.selection.constructor.range(
            ed.cm.state.doc.line(61).from + 1,
            ed.cm.state.doc.line(61).from + 4
          ),
        ]),
      });
      const before = ed.cm.state.selection.ranges.map((r) => ed.cm.state.doc.sliceString(r.from, r.to));
      await na.headingsManager.reconcileView(leaf.view, undefined, 'number');
      await sleep(130);
      const after = ed.cm.state.selection.ranges.map((r) => ed.cm.state.doc.sliceString(r.from, r.to)),
        sels = ed.listSelections();
      return {
        before,
        after,
        ok:
          sels.length === 2 &&
          JSON.stringify(before) === JSON.stringify(after) &&
          sels[0].head.ch < sels[0].anchor.ch,
      };
    });
    await test('jump', async () => {
      await openN(B);
      await openN(A, { line: 0 });
      const zero = ed.getCursor().line;
      const y0 = pos();
      await openN(B, { line: 0 });
      const start = ed.getCursor().line;
      await openN(A);
      await openN(B, { subpath: '#Chapter 90' });
      const heading = ed.getCursor().line;
      await openN(A, { line: 142 });
      const line = ed.getCursor().line;
      panel.setLevel(5);
      panel.jump(panel.tree[2], true);
      await sleep(160);
      return {
        zero,
        heading,
        line,
        sidebar: ed.getCursor().line,
        start,
        y0,
        ok:
          start === 0 && y0 < 5 && heading === 90 && line === 142 && ed.getCursor().line === panel.tree[2].line,
      };
    });
    await test('modes', async () => {
      ed.setSelection({ line: 88, ch: 3 }, { line: 86, ch: 1 });
      await sleep(100);
      await goto(102);
      const visibility = document.visibilityState;
      const v = leaf.getViewState(),
        xs = [pos()];
      for (const [mode, source] of [
        ['preview', false],
        ['source', true],
        ['source', false],
      ]) {
        await leaf.setViewState({ ...v, state: { ...v.state, mode, source } });
        await sleep(260);
        xs.push(pos());
        if (mode === 'preview') {
          await openN(B);
          await openN(A);
          xs.push(pos());
        }
      }
      window.ed = leaf.view.editor;
      const { anchor, head } = ed.listSelections()[0];
      const reverse = anchor.line === 88 && anchor.ch === 3 && head.line === 86 && head.ch === 1;
      return {
        xs,
        reverse,
        visibility,
        ok: reverse && xs.every((y) => Math.abs(y - xs[0]) < 3) && leaf.view.getMode() === 'source',
      };
    });
    await test('split', async () => {
      const other = ws.getLeaf('split', 'vertical');
      await other.openFile(A, { eState: { line: 40 } });
      await sleep(260);
      ws.setActiveLeaf(leaf, { focus: true });
      ed.setCursor({ line: 98, ch: 1 });
      await sleep(150);
      await goto(168);
      const first = pos();
      other.view.currentMode.applyScroll(45);
      await sleep(200);
      const progress = na.position.rows[A.path].scroll;
      const gap = Math.abs(other.view.currentMode.getScroll() - pos());
      other.detach();
      await sleep(180);
      return {
        visibility: document.visibilityState,
        first,
        progress,
        gap,
        ok: gap > 60 && Math.abs(first - progress) < 1,
      };
    });
    await test('plugin-restart', async () => {
      ws.setActiveLeaf(leaf, { focus: true });
      ed.setCursor({ line: 60, ch: 3 });
      await sleep(100);
      await goto(147);
      const id = na.manifest.id;
      na.settings.position.delay = 1;
      await na.saveSettings();
      ed.setCursor({ line: 58, ch: 2 });
      await sleep(80);
      await goto(149);
      const y = pos();
      await app.plugins.disablePlugin(id);
      await sleep(300);
      const data = JSON.parse(
        await app.vault.adapter.read('.obsidian/plugins/' + id + '/markdown-states.json')
      )[A.path];
      await app.plugins.enablePlugin(id);
      window.na = app.plugins.plugins[id];
      window.panel = await na.outline.open();
      ws.setActiveLeaf(leaf, { focus: true });
      await sleep(300);
      await openN(B);
      await openN(A);
      return {
        y,
        stored: data.scroll,
        after: pos(),
        cursor: ed.getCursor().line,
        ok:
          Math.abs(y - pos()) < 1 &&
          Math.abs(y - data.scroll) < 1 &&
          data.cursor.from.line === 58 &&
          ed.getCursor().line === 58,
      };
    });
    await test('late', async () => {
      const id = na.manifest.id;
      await app.plugins.disablePlugin(id);
      await openN(B, { subpath: '#Chapter 90' });
      await goto(119);
      const before = pos();
      await sleep(3000);
      await app.plugins.enablePlugin(id);
      window.na = app.plugins.plugins[id];
      await sleep(300);
      const after = pos(),
        cursor = ed.getCursor().line;
      window.panel = await na.outline.open();
      ws.setActiveLeaf(leaf, { focus: true });
      await openN(A);
      return { before, after, cursor, ok: Math.abs(after - before) < 1 && cursor === 90 };
    });
    await test('fold-disable', async () => {
      ed.setValue('# Root\n## Repeat\n#### Skip\n## Repeat\n### Third\n' + raw);
      await sleep(520);
      panel.setLevel(5);
      panel.setLevel(0);
      await openN(B);
      await openN(A);
      const folded = panel.expanded.size;
      na.settings.myToc.inline = na.settings.outline.enabled = false;
      na.tocManager.settingsChanged();
      na.outline.configure();
      ed.setCursor({ line: 89, ch: 1 });
      await sleep(100);
      await goto(139);
      const y = pos();
      await openN(B);
      await openN(A);
      const x = pos(),
        cursor = ed.getCursor().line;
      na.settings.myToc.inline = na.settings.outline.enabled = true;
      na.tocManager.settingsChanged();
      window.panel = await na.outline.open();
      await sleep(250);
      return {
        folded,
        y,
        x,
        cursor,
        ok: folded === 0 && cursor === 89 && Math.abs(x - y) < 1 && panel.expanded.size === 0,
      };
    });
    await test('shrink-move', async () => {
      const temp = await app.vault.create('temp' + iter + '.md', long.join('\n'));
      await openN(temp);
      ws.setActiveLeaf(leaf, { focus: true });
      ed.setCursor({ line: 190, ch: 6 });
      await sleep(80);
      await goto(170);
      await openN(A);
      const old = temp.path;
      const tempBefore = JSON.stringify(na.position.rows[old]);
      await app.vault.rename(temp, 'renamed' + iter + '.md');
      await sleep(200);
      const moved = !!na.position.rows[temp.path] && !na.position.rows[old];
      const tempAfter = JSON.stringify(na.position.rows[temp.path]);
      await app.vault.modify(temp, 'ab');
      await openN(temp);
      const line = ed.getCursor().line;
      await openN(A);
      await app.vault.delete(temp);
      await sleep(130);
      return {
        moved,
        line,
        tempBefore,
        tempAfter,
        ok: moved && tempBefore === tempAfter && line === 0 && !na.position.rows[temp.path],
      };
    });
  }
  assert.equal(rows.length, 36);
  assert.deepEqual(
    rows.filter((i) => !i.ok),
    []
  );
  console.log(
    'passed',
    rows.filter((r) => r.ok).length,
    logs
      .filter((s) => s.includes('Runtime.'))
      .join('\n')
      .slice(-1000)
  );
};
