import { describe, expect, it, vi, afterEach } from 'vitest';
import { MarkdownView, WorkspaceLeaf } from 'obsidian';
import { PositionManager } from '../src/position/manager';
import { directed, mergeProgress, movePaths, readProgress, restoreValues } from '../src/position/state';
import { readingDefaults } from '../src/toc/outline/options';

const cursor = { from: { line: 9, ch: 1 }, to: { line: 4, ch: 0 } };
const options = { ...readingDefaults, reading: true };
const saved = { scroll: 30.5, cursor, expandedKeys: [] };
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const running: PositionManager[] = [];
afterEach(() => {
  running.splice(0).forEach((m) => m.stop());
  vi.useRealTimers();
});

function harness(json = JSON.stringify({ 'A.md': saved, 'B.md': { scroll: 10.5 } })) {
  const position = { ...options },
    writes: string[] = [];
  const adapter = {
    exists: async () => true,
    read: async () => json,
    write: async (_: string, s: string) => {
      writes.push(s);
    },
  };
  let active: any;
  const app = { workspace: { getActiveViewOfType: () => active, on: vi.fn() }, vault: { adapter } };
  const plugin: any = { settings: { position }, manifest: { dir: 'test' }, app, registerEvent: vi.fn() };
  const manager = new PositionManager(plugin);
  running.push(manager);
  const create = (file = 'A.md') => {
    let scroll = 30.5;
    const leaf: any = new WorkspaceLeaf();
    const editor = {
      lineCount: () => 100,
      getLine: () => 'line',
      listSelections: () => [{ anchor: cursor.from, head: cursor.to }],
      cm: { state: { doc: {} } },
    };
    const view = Object.assign(new MarkdownView(), {
      file: { path: file },
      app,
      leaf,
      editor,
      containerEl: {
        closest: () => false,
        isConnected: true,
        ownerDocument: { defaultView: { requestAnimationFrame: (cb: () => void) => setTimeout(cb, 4) } },
      },
      currentMode: {
        getScroll: () => scroll,
        applyScroll: vi.fn((v: number) => {
          scroll = v;
        }),
      },
      getMode: () => 'source',
      setEphemeralState: vi.fn((s: any) => {
        scroll = s.scroll - 1;
      }),
    });
    leaf.view = view;
    const open = (path: string, ms: number, data?: object) =>
      (manager as any).open(leaf, { type: 'markdown', state: { file: path } }, data, async () => {
        view.file = { path };
        await delay(ms);
      });
    return {
      view,
      open,
      editor,
      focus: () => {
        active = view;
      },
      scroll: (v: number) => {
        scroll = v;
        manager.capture(view as any);
      },
    };
  };
  return { manager, create, position, writes, adapter, rows: () => (manager as any).rows };
}

describe('independent progress fields', () => {
  for (let mask = 0; mask < 16; mask++)
    it('honors switch mask ' + mask, () => {
      const flags = {
        ...options,
        reading: !!(mask & 8),
        cursor: !!(mask & 4),
        scroll: !!(mask & 2),
        branches: !!(mask & 1),
      };
      const row: any = {};
      mergeProgress(row, saved, flags);
      expect(!!row.cursor).toBe(flags.reading && flags.cursor);
      expect(row.scroll).toBe(flags.reading && flags.scroll ? 30.5 : undefined);
      expect(row.expandedKeys).toEqual(flags.reading && flags.branches ? [] : undefined);
      expect(mergeProgress(row, saved, flags)).toBe(false);
    });
  it('preserves explicit zero, reverse selection and empty expansions, rejects corrupt containers', () => {
    const state = readProgress(
      JSON.stringify({ 'A.md': { ...saved, scroll: 0 }, 'B.md': { scroll: -1, cursor: { from: 0 } } })
    );
    expect(state['A.md']).toEqual({ ...saved, scroll: 0 });
    expect(state['B.md']).toEqual({});
    expect(restoreValues(state['A.md'], options, 1, () => 0)).toEqual({ scroll: 0 });
    expect(restoreValues(saved, options, 12, () => 2)).toEqual({ cursor });
    for (const value of ['[', '[]', 'null', '{"note.md":null}']) expect(() => readProgress(value)).toThrow();
    for (const field of ['line', 'cursor', 'startLoc', 'scroll', 'match', 'propertyMatches'])
      expect(directed({ [field]: 0 })).toBe(true);
    expect(directed({ subpath: '#part' })).toBe(true);
    expect(directed({ focus: true })).toBe(false);
  });
  it('moves whole folders on a component boundary and drops deleted paths', () => {
    const rows = { 'a/n.md': saved, 'aa/n.md': saved };
    movePaths(rows, 'a', 'b');
    expect(Object.keys(rows)).toEqual(['aa/n.md', 'b/n.md']);
    movePaths(rows, 'b/n.md');
    expect(Object.keys(rows)).toEqual(['aa/n.md']);
  });
  it('does not overwrite unreadable records on exit or start', async () => {
    const h = harness('{');
    await h.manager.configure();
    h.manager.save('A.md', saved);
    h.manager.stop();
    expect(h.writes).toHaveLength(0);
  });
  it('keeps other notes readable after a file changes extension, including within a renamed folder', async () => {
    vi.useFakeTimers();
    const h = harness();
    await h.manager.configure();
    h.manager.move('A.md', 'A.txt');
    h.manager.move('B.md', 'Notes/B.MD');
    h.manager.move('Notes', 'Renamed');
    await vi.runAllTimersAsync();
    expect(Object.keys(JSON.parse(h.writes.at(-1)!))).toEqual(['Renamed/B.MD']);
    expect(readProgress(h.writes.at(-1)!)).toEqual({ 'Renamed/B.MD': { scroll: 10.5 } });
  });
  it('recovers Markdown records from old state containing a converted file', () => {
    expect(readProgress(JSON.stringify({ 'A.txt': saved, 'B.md': saved }))).toEqual({ 'B.md': saved });
    expect(() => readProgress('{"unrelated":{}}')).toThrow();
  });
  it('uses the latest delay, flushes even at zero, and preserves untouched fields', async () => {
    vi.useFakeTimers();
    const h = harness();
    await h.manager.configure();
    h.manager.save('A.md', { scroll: 40 });
    await vi.advanceTimersByTimeAsync(199);
    expect(h.writes).toHaveLength(0);
    h.position.delay = 0;
    h.manager.save('A.md', { scroll: 41 });
    await vi.advanceTimersByTimeAsync(1);
    expect(h.writes).toHaveLength(1);
    expect(JSON.parse(h.writes[0])['A.md']).toEqual({ ...saved, scroll: 41 });
  });
});

// Real manager and real save queue, with controlled leaf completion and layout clocks.
describe('reading event ordering', () => {
  const risks = [
    'A-B-A',
    'input during open',
    'unload with pending write',
    'undo before final measurement',
    'alternating splits',
  ];
  for (const risk of risks)
    for (const early of [true, false])
      for (let seed = 0; seed < 20; seed++) {
        it(risk + ' / ' + (early ? 'early ' : 'late ') + seed, async () => {
          vi.useFakeTimers();
          const h = harness();
          await h.manager.configure();
          const a = h.create(),
            b = h.create();
          a.focus();
          const t = seed + 1;
          const later = (fn: () => void) => setTimeout(fn, t);
          if (risk === risks[0]) {
            const first = a.open('B.md', early ? 0 : 2 * t + 20);
            await vi.advanceTimersByTimeAsync(t);
            const second = a.open('A.md', 2);
            await vi.runAllTimersAsync();
            await Promise.all([first, second]);
            expect(a.view.setEphemeralState.mock.calls.at(-1)?.[0].scroll).toBe(30.5);
            expect(a.view.currentMode.getScroll()).toBe(30.5);
            expect(a.view.setEphemeralState.mock.calls.length).toBe(early ? 2 : 1);
          } else if (risk === risks[1]) {
            const load = a.open('B.md', early ? t + 2 : Math.max(0, t - 1));
            later(() => {
              (h.manager as any).input++;
              a.scroll(80);
            });
            await vi.runAllTimersAsync();
            await load;
            expect(a.view.currentMode.getScroll()).toBe(80);
            expect(a.view.currentMode.applyScroll).not.toHaveBeenCalled();
          } else if (risk === risks[2]) {
            const write = h.adapter.write;
            h.adapter.write = async (p, s) => {
              await delay(early ? t : 3 * t);
              await write(p, s);
            };
            h.position.delay = 0;
            a.scroll(45);
            h.position.delay = 0.2;
            later(() => {
              a.scroll(55 + t);
              h.manager.stop();
            });
            await vi.runAllTimersAsync();
            expect(readProgress(h.writes.at(-1)!)['A.md'].scroll).toBe(55 + t);
            expect(h.writes).toHaveLength(2);
          } else if (risk === risks[3]) {
            const load = a.open('B.md', t);
            setTimeout(() => {
              a.editor.cm.state.doc = {};
              a.scroll(10);
            }, t + (early ? 1 : 18));
            await vi.runAllTimersAsync();
            await load;
            expect(a.view.currentMode.getScroll()).toBe(10);
            expect(a.view.currentMode.applyScroll).toHaveBeenCalledTimes(early ? 0 : 1);
          } else {
            a.scroll(21);
            setTimeout(() => {
              b.focus();
              b.scroll(70);
            }, t);
            setTimeout(() => a.scroll(36), early ? t - 1 : t + 1);
            await vi.runAllTimersAsync();
            expect(h.writes).toHaveLength(1);
            expect(readProgress(h.writes[0])['A.md'].scroll).toBe(70);
          }
        });
      }
});
