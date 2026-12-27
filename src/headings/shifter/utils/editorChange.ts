import { Notice, type Editor, type EditorChange, type EditorPosition } from "obsidian";
import { t } from "../../../i18n/helpers";
import { isEditorComposing } from "./tabSize";

export type HeadingChangeDispatchStatus = "applied" | "unchanged" | "rejected";
export type HeadingChangeDispatcher = typeof dispatchHeadingChanges;

// Keep the body out of the replacement so native selection tracking can follow it.
export function lineChange(line: number, before: string, after: string): EditorChange {
    let start = 0;
    while (start < before.length && before[start] === after[start]) start++;
    let end = before.length;
    let newEnd = after.length;
    while (end > start && newEnd > start && before[end - 1] === after[newEnd - 1]) {
        end--;
        newEnd--;
    }
    return { from: { line, ch: start }, to: { line, ch: end }, text: after.slice(start, newEnd) };
}

function compare(a: EditorPosition, b: EditorPosition) {
    return a.line - b.line || a.ch - b.ch;
}

function valid(p: EditorPosition, lines: string[]) {
    return Number.isInteger(p.line) && Number.isInteger(p.ch) &&
        p.line >= 0 && p.line < lines.length && p.ch >= 0 && p.ch <= lines[p.line].length;
}

function prepare(lines: string[], changes: EditorChange[]) {
    const sorted = changes.map(c => ({ ...c, to: c.to ?? c.from })).sort((a, b) => compare(a.from, b.from));
    const result: typeof sorted = [];
    for (const change of sorted) {
        const { from, to, text } = change;
        if (!valid(from, lines) || !valid(to, lines) || compare(from, to) > 0 ||
            typeof text !== "string" || /[\r\n]/.test(text)) return;
        if (from.line === to.line && lines[from.line].slice(from.ch, to.ch) === text) continue;
        const last = result[result.length - 1];
        if (last) {
            if (!compare(last.from, from) && !compare(last.to, to) && last.text === text) continue;
            if (compare(last.to, from) > 0 || !compare(last.from, from) ||
                (!compare(last.to, from) && (!compare(from, to) || !compare(last.from, last.to)))) return;
        }
        result.push(change);
    }
    return result;
}

// Editor.transaction normally tracks selections for us. At an insertion exactly
// under an empty cursor, however, Obsidian keeps the cursor BEFORE the new prefix.
// Map the endpoints in document order in that case, including reverse selections.
function prefixSelections(editor: Editor, changes: NonNullable<ReturnType<typeof prepare>>) {
    const ranges = editor.listSelections();
    const insertions = new Set(changes.filter(c => !compare(c.from, c.to)).map(c => c.from.line + ":" + c.from.ch));
    if (!ranges.some(({ anchor, head }) => !compare(anchor, head) && insertions.has(head.line + ":" + head.ch))) return;

    const main = editor.getCursor("head");
    const primary = ranges.findIndex(r => !compare(r.head, main));
    if (primary > 0) ranges.unshift(...ranges.splice(primary, 1));
    const selections = ranges.map(({ anchor, head }) => ({ from: { ...anchor }, to: { ...head } }));
    const points = selections.flatMap(({ from, to }) => [
        { pos: from, right: compare(from, to) <= 0 },
        { pos: to, right: compare(to, from) <= 0 },
    ]).sort((a, b) => compare(a.pos, b.pos) || Number(a.right) - Number(b.right));

    // Edits never insert newlines. Only removal of Setext underlines joins lines.
    let index = 0, lineDelta = 0, columnDelta = 0, lastLine = -1;
    for (const { pos, right } of points) {
        while (index < changes.length) {
            const { from, to, text } = changes[index];
            if (compare(to, pos) > 0 || (!right && !compare(from, pos))) break;
            if (from.line !== lastLine) columnDelta = 0;
            columnDelta += from.ch + text.length - to.ch;
            lineDelta += from.line - to.line;
            lastLine = to.line;
            index++;
        }
        const current = changes[index];
        if (current && compare(current.from, pos) < 0) {
            pos.line = current.from.line;
            pos.ch = current.from.ch + current.text.length;
        }
        if (pos.line === lastLine) pos.ch += columnDelta;
        pos.line += lineDelta;
    }
    return selections;
}

export function dispatchHeadingChanges(
    editor: Editor,
    changes: EditorChange[],
    source = editor.getValue(),
): HeadingChangeDispatchStatus {
    const batch = prepare(source.split("\n"), changes);
    if (!batch || editor.getValue() !== source || isEditorComposing(editor)) {
        new Notice(t("notice.headingEditCancelled"));
        return "rejected";
    }
    if (!batch.length) return "unchanged";
    try {
        const selections = prefixSelections(editor, batch);
        const scroll = editor.getScrollInfo?.();
        editor.transaction({ changes: batch, selections });
        // Obsidian scrolls to the main selection during layout, even if the user
        // scrolled away from it. An immediate scrollTo is overwritten by layout.
        if (scroll) {
            const updated = editor.getValue();
            const head = editor.getCursor("head");
            activeWindow.requestAnimationFrame(() => {
                if (editor.getValue() !== updated || compare(head, editor.getCursor("head"))) return;
                const now = editor.getScrollInfo();
                if (now.top !== scroll.top || now.left !== scroll.left) editor.scrollTo(scroll.left, scroll.top);
            });
        }
        return "applied";
    } catch (error) {
        console.error("Note Assistant rejected a heading edit transaction", error);
        new Notice(t("notice.headingEditCancelled"));
        return "rejected";
    }
}
