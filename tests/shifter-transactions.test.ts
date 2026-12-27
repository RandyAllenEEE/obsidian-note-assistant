import { describe, expect, it, vi } from 'vitest';
import { ApplyHeading } from '../src/headings/shifter/features/apply';
import { InsertHeadingAtCurrentLevel, InsertHeadingAtDeeperLevel, InsertHeadingAtHigherLevel } from '../src/headings/shifter/features/insert';
import { DecreaseHeading, IncreaseHeading, ShiftSection } from '../src/headings/shifter/features/shift';
import { dispatchHeadingChanges } from '../src/headings/shifter/utils/editorChange';
import { getEditorTabSize, rememberEditorTabSize } from '../src/headings/shifter/utils/tabSize';
import { DEFAULT_MY_HEADINGS_SETTINGS } from '../src/settings';

import { EditorState, EditorSelection } from '@codemirror/state';
import type { EditorPosition as Position, EditorChange as Change, EditorTransaction } from 'obsidian';

const pos = (line: number, ch = 0) => ({ line, ch });
const range = (anchor: Position, head = anchor) => ({ anchor, head });

class MockEditor {
    state: EditorState;
    transactions: Change[][] = [];
    setCursor = vi.fn(() => { throw new Error('no second cursor write'); });

    constructor(source: string, from = pos(0), to = from) {
        this.state = EditorState.create({ doc: source, extensions: EditorState.allowMultipleSelections.of(true) });
        this.select(range(from, to));
    }

    private offset = (p: Position) => this.state.doc.line(p.line + 1).from + p.ch;
    private position = (n: number) => {
        const line = this.state.doc.lineAt(n);
        return pos(line.number - 1, n - line.from);
    };
    select(...ranges: ReturnType<typeof range>[]) {
        const selection = EditorSelection.create(ranges.map(({ anchor, head }) =>
            EditorSelection.range(this.offset(anchor), this.offset(head))));
        this.state = this.state.update({ selection }).state;
        return this;
    }
    listSelections() {
        return this.state.selection.ranges.map(r => range(this.position(r.anchor), this.position(r.head)));
    }
    getValue() { return this.state.doc.toString(); }
    getCursor(which: 'from' | 'to' | 'head' | 'anchor' = 'head') {
        return this.position(this.state.selection.main[which]);
    }
    transaction(tx: EditorTransaction) {
        const edits = tx.changes ?? [];
        this.transactions.push(edits);
        this.state = this.state.update({ changes: edits.map(c => ({
            from: this.offset(c.from), to: this.offset(c.to ?? c.from), insert: c.text,
        })) }).state;
        if (tx.selections) this.select(...tx.selections.map(s => range(s.from, s.to)));
    }
}

const settings = {
    ...DEFAULT_MY_HEADINGS_SETTINGS,
    list: { ...DEFAULT_MY_HEADINGS_SETTINGS.list },
};

describe('Heading Shifter transactions', () => {
    it('shifts one or many headings without a second cursor write', () => {
        const single = new MockEditor('## Title', pos(0, 5));
        expect(new IncreaseHeading(settings, false).editorCallback(single as never)).toBe(true);
        expect(single.getValue()).toBe('### Title');
        expect(single.getCursor()).toEqual(pos(0, 6));
        expect(single.setCursor).not.toHaveBeenCalled();

        expect(new DecreaseHeading(settings).editorCallback(single as never)).toBe(true);
        expect(single.getValue()).toBe('## Title');
        expect(single.getCursor()).toEqual(pos(0, 5));
        expect(single.setCursor).not.toHaveBeenCalled();

        const multiple = new MockEditor(
            '# First\n## Second',
            { line: 0, ch: 0 },
            { line: 1, ch: 9 },
        );
        expect(new IncreaseHeading(settings, false).editorCallback(multiple as never)).toBe(true);
        expect(multiple.getValue()).toBe('## First\n### Second');
        expect(multiple.transactions).toHaveLength(1);
        expect(multiple.setCursor).not.toHaveBeenCalled();
    });

    it('changes only heading structure and leaves numbering for the later blur reconcile', () => {
        const editor = new MockEditor('## 1.1 Stability', pos(0, 10));
        expect(new IncreaseHeading(settings, false).editorCallback(editor as never)).toBe(true);
        expect(editor.getValue()).toBe('### 1.1 Stability');
        expect(editor.transactions).toHaveLength(1);
        expect(editor.getCursor()).toEqual(pos(0, 11));
    });

    it('does not dispatch a no-op or access a line beyond the end of the document', () => {
        const editor = new MockEditor('## Title', { line: 0, ch: 8 });
        expect(new ApplyHeading(settings, 2).editorCallback(editor as never)).toBe(false);
        expect(editor.transactions).toEqual([]);

        expect(new ApplyHeading(settings, 3).editorCallback(editor as never)).toBe(true);
        expect(editor.getValue()).toBe('### Title');
        expect(editor.setCursor).not.toHaveBeenCalled();
    });

    it('uses the same safe dispatcher for inserted headings', () => {
        const editor = new MockEditor('# Parent\nChild', { line: 1, ch: 5 });
        expect(new InsertHeadingAtCurrentLevel(settings).editorCallback(editor as never)).toBe(true);
        expect(editor.getValue()).toBe('# Parent\n# Child');
        expect(editor.transactions).toHaveLength(1);
        expect(editor.setCursor).not.toHaveBeenCalled();

        const deeper = new MockEditor('# Parent\nChild', { line: 1, ch: 5 });
        expect(new InsertHeadingAtDeeperLevel(settings).editorCallback(deeper as never)).toBe(true);
        expect(deeper.getValue()).toBe('# Parent\n## Child');
        expect(deeper.setCursor).not.toHaveBeenCalled();
    });

    it('deduplicates identical edits and rejects invalid or overlapping batches atomically', () => {
        const deduplicated = new MockEditor('Title');
        const replacement: Change = {
            text: '# Title',
            from: { line: 0, ch: 0 },
            to: { line: 0, ch: 5 },
        };
        expect(dispatchHeadingChanges(deduplicated as never, [replacement, replacement]))
            .toBe('applied');
        expect(deduplicated.transactions[0]).toHaveLength(1);

        const invalid = new MockEditor('Title');
        expect(dispatchHeadingChanges(invalid as never, [{
            text: 'Invalid',
            from: { line: 1, ch: 0 },
            to: { line: 1, ch: 0 },
        }])).toBe('rejected');
        expect(invalid.getValue()).toBe('Title');
        expect(invalid.transactions).toEqual([]);

        const overlapping = new MockEditor('Title');
        expect(dispatchHeadingChanges(overlapping as never, [
            { text: 'A', from: { line: 0, ch: 0 }, to: { line: 0, ch: 3 } },
            { text: 'B', from: { line: 0, ch: 2 }, to: { line: 0, ch: 5 } },
        ])).toBe('rejected');
        expect(overlapping.getValue()).toBe('Title');
        expect(overlapping.transactions).toEqual([]);
    });

    it('uses the live editor tab size and safely falls back when none was captured', () => {
        const fallback = new MockEditor('Title');
        expect(getEditorTabSize(fallback as never)).toBe(4);

        for (const tabSize of [2, 4, 8]) {
            rememberEditorTabSize(fallback as never, tabSize);
            expect(getEditorTabSize(fallback as never)).toBe(tabSize);
        }
    });
});

describe('section and selection boundaries', () => {
    it('shifts each descendant once across overlapping roots and stops at the next peer', () => {
        const ed = new MockEditor('## A\n### B\nbody\n#### C\n## D\n### E\n# F')
            .select(range(pos(1, 5)), range(pos(0, 3)), range(pos(4, 3)));
        new ShiftSection(settings, 1).editorCallback(ed as never);
        expect(ed.getValue()).toBe('### A\n#### B\nbody\n##### C\n### D\n#### E\n# F');
        expect(ed.getCursor()).toEqual(pos(1, 6));
        expect(ed.transactions).toHaveLength(1);
        expect(ed.transactions[0].map(c => c.text)).toEqual(['#', '#', '#', '#', '#']);
    });

    it.each([true, false])('excludes the last line when a range ends at column zero, reverse=%s', reverse => {
        const a = pos(0, 2), b = pos(1, 0);
        const ed = new MockEditor('## A\n## B\n### C', reverse ? b : a, reverse ? a : b);
        new ShiftSection(settings, 1).editorCallback(ed as never);
        expect(ed.getValue()).toBe('### A\n## B\n### C');
        expect(ed.getCursor('head').line).toBe(reverse ? 0 : 1);
    });

    it('leaves ordinary shifts local and preserves skipped levels, tabs and closing hashes', () => {
        const ed = new MockEditor('  ##\tA ###\n#### B\n## C').select(range(pos(0,5)), range(pos(2,0)));
        new IncreaseHeading(settings, false).editorCallback(ed as never);
        expect(ed.getValue()).toBe('  ###\tA ###\n#### B\n### C');
    });

    it('does not infer a section from a cursor in its body', () => {
        const ed = new MockEditor('## A\ntext\n### B', pos(1, 2));
        expect(new ShiftSection(settings, 1).editorCallback(ed as never)).toBe(false);
        expect(ed.transactions).toHaveLength(0);
    });

    it.each([
        ['## A\n## B\n###### C', 1, 1],
        ['# A\n## B', -1, 0],
        ['## A\n### B', -1, 2],
    ] as const)('rejects the whole section batch at its limit: %s', (source, dir, limit) => {
        const ed = new MockEditor(source).select(range(pos(0)), range(pos(1)));
        new ShiftSection({ ...settings, limitHeadingFrom: limit }, dir).editorCallback(ed as never);
        expect(ed.getValue()).toBe(source);
        expect(ed.transactions).toHaveLength(0);
    });

    it('supports H0 for regular shifts only if enabled', () => {
        const ed = new MockEditor('# A\n## B');
        new DecreaseHeading({ ...settings, limitHeadingFrom: 0 }).editorCallback(ed as never);
        expect(ed.getValue()).toBe('A\n## B');
    });

    it('converts Setext titles without consuming text below them or losing a later cursor', () => {
        const ed = new MockEditor('Title\n=====\nBody\n\nSub\n---\n## Last')
            .select(range(pos(0)), range(pos(6, 4)));
        new ShiftSection(settings, 1).editorCallback(ed as never);
        expect(ed.getValue()).toBe('## Title\nBody\n\n### Sub\n### Last');
        expect(ed.listSelections()).toEqual([range(pos(0,3)), range(pos(4,5))]);
    });

    it('protects front matter, fences, math, comments and managed TOC in every command', () => {
        const source = ['---', '## yaml', '---', '~~~js', '## code', '~~~', '$$', '## math', '$$',
            '%%', '## comment', '%%', '<!-- inline-toc -->', '## links', '<!-- /inline-toc -->',
            '<!--', '## html', '-->', '## real'].join('\n');
        for (const action of [new ShiftSection(settings, 1), new IncreaseHeading(settings, false),
            new IncreaseHeading(settings, true), new ApplyHeading(settings, 3)]) {
            const ed = new MockEditor(source).select(...[1,4,7,10,13,16,18].map(n => range(pos(n))));
            action.editorCallback(ed as never);
            expect(ed.getValue()).toBe(source.replace('## real','### real'));
        }
        const protectedEd = new MockEditor(source, pos(4));
        new InsertHeadingAtDeeperLevel(settings).editorCallback(protectedEd as never);
        expect(protectedEd.transactions).toHaveLength(0);
    });

    it('uses the opening fence before the selection and resumes after its closing delimiter', () => {
        const src = ['## A','~~~','## fake','~~~','### B','## C'].join('\n');
        const ed = new MockEditor(src, pos(2), pos(5));
        new IncreaseHeading(settings, false).editorCallback(ed as never);
        expect(ed.getValue()).toBe(src.replace('### B', '#### B'));
    });

    it('rejects a batch computed from a stale note even if the offsets still fit', () => {
        const ed = new MockEditor('## B');
        expect(dispatchHeadingChanges(ed as never, [{ from: pos(0), text: '#' }], '## A')).toBe('rejected');
        expect(ed.getValue()).toBe('## B');
    });
});

describe('native multi-cursor insertion and lists', () => {
    it('can shift a freshly inserted empty heading before its title is typed', () => {
        const ed = new MockEditor('## ', pos(0, 3));
        new IncreaseHeading(settings, false).editorCallback(ed as never);
        expect(ed.getValue()).toBe('### ');
        expect(ed.getCursor()).toEqual(pos(0, 4));
    });

    it('tracks the same characters when emphasis and list markers are removed', () => {
        const ed = new MockEditor('- **采样设置**', pos(0, 6));
        new ApplyHeading(settings, 1).editorCallback(ed as never);
        expect(ed.getValue()).toBe('# 采样设置');
        expect(ed.getCursor()).toEqual(pos(0, 4));
    });

    it('does not adjust selected child lines when inserting only at the start of a selection', () => {
        const ed = new MockEditor('# A\n- Parent\n    - Child', pos(1), pos(2, 8));
        new InsertHeadingAtDeeperLevel(settings).editorCallback(ed as never);
        expect(ed.getValue()).toBe('# A\n## Parent\n    - Child');
    });

    it('inserts per original section and only on the first line of each selection', () => {
        const ed = new MockEditor('## A\n导言\n正文\n### B\n设置\n参数')
            .select(range(pos(4)), range(pos(2, 2), pos(1, 1)), range(pos(5)));
        new InsertHeadingAtDeeperLevel(settings).editorCallback(ed as never);
        expect(ed.getValue()).toBe('## A\n### 导言\n正文\n### B\n#### 设置\n#### 参数');
        expect(ed.listSelections()).toEqual([
            range(pos(2, 2), pos(1, 5)), range(pos(4, 5)), range(pos(5,5)),
        ]);
        expect(ed.getCursor()).toEqual(pos(4,5));
        expect(ed.transactions).toHaveLength(1);
    });

    it('does not treat the first heading as its own predecessor', () => {
        for (const Insert of [InsertHeadingAtCurrentLevel, InsertHeadingAtDeeperLevel, InsertHeadingAtHigherLevel]) {
            const ed = new MockEditor('### First');
            new Insert(settings).editorCallback(ed as never);
            expect(ed.getValue()).toBe('# First');
        }
    });

    it('rejects an impossible insertion without editing earlier cursors', () => {
        const ed = new MockEditor('# A\nHeading\n###### B\nChild').select(range(pos(1)), range(pos(3)));
        new InsertHeadingAtDeeperLevel(settings).editorCallback(ed as never);
        expect(ed.transactions).toHaveLength(0);
    });

    it('preserves same-line cursors and places the empty cursor after a new prefix', () => {
        const ed = new MockEditor('Title\n\nText').select(range(pos(0, 3)), range(pos(0)), range(pos(1)));
        new ApplyHeading(settings, 2).editorCallback(ed as never);
        expect(ed.getValue()).toBe('## Title\n## \nText');
        expect(ed.transactions[0]).toHaveLength(2);
        expect(ed.listSelections()).toEqual([range(pos(0,3)), range(pos(0,6)), range(pos(1,3))]);
        expect(ed.getCursor()).toEqual(pos(0,6));
    });

    it('only removes the indentation of child items by default', () => {
        const ed = new MockEditor('- 父项\n    - ### 子项\n    - #标签\n        2.  #专题\n    * [ ] 文本\n- 同级');
        new ApplyHeading(settings, 2).editorCallback(ed as never);
        expect(ed.getValue()).toBe('## 父项\n- ### 子项\n- #标签\n    2.  #专题\n* [ ] 文本\n- 同级');
    });

    it('syncs real heading markers only and preserves tags and list markers', () => {
        const ed = new MockEditor('* 父项\n    - #### 子项\n    1. #标签\n    - [x] # 完成');
        new ApplyHeading({ ...settings, list: { childrenBehavior: 'sync with headings' } }, 2)
            .editorCallback(ed as never);
        expect(ed.getValue()).toBe('\t* ## 父项\n\t\t- ### 子项\n\t\t1. #标签\n\t\t- [x] ### 完成');
    });

    it('does not interpret punctuation inside a title as a bullet in sync mode', () => {
        const ed = new MockEditor('## 电机 - 控制');
        new IncreaseHeading({ ...settings, list: { childrenBehavior: 'sync with headings' } }, false)
            .editorCallback(ed as never);
        expect(ed.getValue()).toBe('### 电机 - 控制');
    });
});
