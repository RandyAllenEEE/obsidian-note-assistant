import type { Editor, EditorSelection } from "obsidian";
import { maskLines, parseHeadingLines, tocLineMask } from "../../../toc/headings";
import { checkHeading } from "./markdown";

// A nonempty selection ending at column zero has no text on its last line.
// Keep independent starts even for adjacent ranges (smart insert uses each start).
function lineRange({ anchor, head }: EditorSelection) {
    const [start, end] = anchor.line <= head.line ? [anchor, head] : [head, anchor];
    return {
        first: start.line,
        last: end.line > start.line && end.ch === 0 ? end.line - 1 : end.line,
    };
}

export function headingContext(editor: Editor) {
    const source = editor.getValue();
    const lines = source.split("\n");
    const blocked = maskLines(lines);
    const toc = tocLineMask(lines, blocked);
    const headings = parseHeadingLines(lines, blocked, toc);
    const setext = new Set<number>();
    for (const heading of headings) {
        if (!checkHeading(lines[heading.line])) {
            setext.add(heading.line);
            blocked[heading.line + 1] = true; // the underline belongs to its title
        }
    }
    const ranges = editor.listSelections().map(lineRange);
    const selected = new Set<number>();
    const starts = new Set<number>();
    for (const { first, last } of ranges) {
        for (let n = first; n <= last; n++) {
            if (blocked[n] || toc[n] || /^\s*<!--.*-->\s*$/.test(lines[n])) continue;
            selected.add(n);
            if (n === first) starts.add(n);
        }
    }
    return { source, lines, headings, setext, selected, starts, blocked, toc };
}

export type HeadingContext = ReturnType<typeof headingContext>;
