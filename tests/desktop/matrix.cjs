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
  const out = async (x) => console.log(JSON.stringify(await ev(x)));
  const act = async (x, ms = 240) => {
    await ev('(async()=>{' + x + ';return true})()');
    await sleep(ms);
  };
  await act(
    'window.ws=app.workspace;window.ed=leaf.view.editor;window.fA=leaf.view.file;na.settings.outline.enabled=true;na.settings.position.reading=true;await na.position.configure();window.panel=await na.outline.open();panel.setLevel(5)'
  );

  await act(
    "ws.setActiveLeaf(leaf,{focus:true});na.settings.myToc.autoRefresh=false;na.settings.myToc.inline=true;na.settings.myHeadings.enabled=na.settings.myFormulas.enabled=true;window.ctl=na.autoNumberingController;window.wait=n=>new Promise(r=>setTimeout(r,n));window.first=ed.getValue().split('\\n').slice(0,4);window.result=[];window.sample=()=>({sel:ed.listSelections()[0],scroll:leaf.view.currentMode.getScroll(),n:ed.lineCount(),text:ed.getSelection(),top:ed.getLine(Math.floor(leaf.view.currentMode.getScroll()))})"
  );
  const run = async (kind, point, dir, memory) => {
    const lines = Array.from({ length: 205 }, (_, i) => 'T' + i + ' normal body');
    lines[40] = '# Section before';
    lines[85] = '## Heading here';
    lines[89] = '$$a=2$$';
    lines[114] = '## After';
    lines[117] = '$$b=3$$';
    na.settings.myToc.autoRefresh = kind === 'both';
    if (kind === 'toc' || kind === 'both')
      lines.splice(80, 3, '<!-- inline-toc -->', 'stale', '<!-- /inline-toc -->');
    const cursor =
      point === 'before'
        ? 24
        : point === 'after'
        ? 151
        : point === 'apart'
        ? 25
        : kind === 'toc'
        ? 85
        : kind === 'formula'
        ? 93
        : 89;
    const left = { line: cursor, ch: 3 },
      right = { line: cursor, ch: dir === 0 ? 3 : 5 };
    na.settings.position.reading = memory;
    await na.position.configure();
    const raw = [...first, ...lines].join('\n');
    ed.setValue(raw);
    ed.setSelection(dir < 0 ? right : left, dir < 0 ? left : right);
    await wait(48);
    const scroll = point === 'apart' ? 162.25 : cursor - 8;
    leaf.view.currentMode.applyScroll(scroll);
    await wait(86);
    const before = sample();
    if (kind === 'head') await na.headingsManager.reconcileView(leaf.view, undefined, 'number');
    if (kind === 'formula') await na.formulasManager.reconcileView(leaf.view, undefined, undefined, 'number');
    if (kind === 'toc') app.commands.executeCommandById('obsidian-note-assistant:refresh-markdown-toc');
    if (kind === 'both') await ctl.performReconcile(leaf.view, leaf.view.file.path, 'blur');
    await wait(92);
    const after = sample(),
      doc = ed.getValue(),
      delta = after.n - before.n;
    const expected = before.scroll + (Math.floor(before.scroll) > 86 ? delta : 0);
    const diff = after.scroll - expected;
    const within = point === 'inside' && kind === 'toc';
    const same = within
      ? after.sel.anchor.line >= 84 && after.sel.head.line <= 86 + delta
      : before.text === after.text &&
        Math.sign(after.sel.head.ch - after.sel.anchor.ch) === dir &&
        after.sel.anchor.line === cursor + (cursor > 86 ? delta : 0);
    const wrote =
      kind === 'toc'
        ? !doc.includes('stale')
        : kind === 'head'
        ? ed.getLine(89) !== '## Heading here'
        : kind === 'formula'
        ? doc.includes('\\tag')
        : !doc.includes('## Heading here') && doc.includes('\\tag') && !doc.includes('stale');
    return {
      kind,
      point,
      dir,
      memory,
      wrote,
      delta,
      same,
      diff,
      before,
      after,
      ok: wrote && same && Math.abs(diff) < 1.2,
    };
  };
  const results = [];
  for (const m of [false, true])
    for (const k of ['head', 'formula', 'toc', 'both']) {
      const a = await ev(
        '(async()=>{let r=[];for(const p of ["before","inside","after","apart"]) for(const d of [0,1,-1])r.push(await (' +
          run.toString() +
          ')(' +
          JSON.stringify(k) +
          ',p,d,' +
          m +
          '));return r;})()'
      );
      results.push(...a);
      const failed = a.filter((i) => !i.ok);
      console.log(k, m, a.length - failed.length, failed[0] ? JSON.stringify(failed[0]) : 'pass');
      fs.writeFileSync(path.join(root, 'joint-results.json'), JSON.stringify(results, null, 2));
    }
  assert.equal(results.length, 96);
  assert.deepEqual(
    results.filter((i) => !i.ok),
    []
  );
  console.log(
    '96 scenarios',
    results.filter((i) => i.ok).length,
    'passed',
    logs.filter((s) => s.includes('Runtime.')).length,
    'errors'
  );
};
