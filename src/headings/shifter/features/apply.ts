import type { Command, Editor, EditorChange } from "obsidian";
import type { MyHeadingsSettings } from "../../../settings";
import { t } from "../../../i18n/helpers";
import { TABSIZE } from "../utils/constants";
import { dispatchHeadingChanges, lineChange, type HeadingChangeDispatcher } from "../utils/editorChange";
import { countIndentLevel, removeUsingRegexpStrings } from "../utils/markdown";
import { headingContext, type HeadingContext } from "../utils/range";
import { RegExpExample } from "../utils/regExp";

const listItem = /^([ \t]*)((?:[-*+]|\d+[.)])[ \t]+(?:\[[^\]]\][ \t]+)?)(.*)$/;

function patterns(options: Record<string, boolean | string[]>, examples: Record<string, string>) {
    return Object.entries(options).flatMap(([key, value]) =>
        Array.isArray(value) ? value : value && examples[key] ? [examples[key]] : []);
}

function applyLine(n: number, line: string, level: number, settings: MyHeadingsSettings): EditorChange[] {
    const marker = "#".repeat(level);
    const atx = /^( {0,3})#{1,6}([ \t]+|$)/.exec(line);
    if (atx) return [lineChange(n, line, atx[1] + marker + (level ? atx[2] : "") + line.slice(atx[0].length))];

    const prefix = level ? marker + " " : "";
    const item = settings.list.childrenBehavior === "sync with headings" && listItem.exec(line);
    if (item) {
        const body = item[3].replace(/^#{1,6}(?:[ \t]+|$)/, "");
        return [lineChange(n, line, "\t".repeat(Math.max(0, level - 1)) + item[2] + prefix + body)];
    }
    const { beginning, surrounding } = settings.styleToRemove;
    const body = removeUsingRegexpStrings(line, {
        beginning: patterns(beginning, RegExpExample.beginning),
        surrounding: patterns(surrounding, RegExpExample.surrounding),
    });
    // When removing surrounding emphasis, keep the title itself out of both edits.
    const start = line.indexOf(body);
    const end = start + body.length;
    if (body && start >= 0 && end < line.length) {
        return [
            lineChange(n, line.slice(0, start), prefix),
            { from: { line: n, ch: end }, to: { line: n, ch: line.length }, text: "" },
        ];
    }
    return [lineChange(n, line, prefix + body)];
}

// Work only on a contiguous list, and never let one selected parent edit another.
function adjustChildren(
    doc: HeadingContext, targets: Map<number, number>, parent: number, level: number,
    settings: MyHeadingsSettings, tabSize: number, changes: EditorChange[],
) {
    const behavior = settings.list.childrenBehavior;
    if (behavior !== "sync with headings" && behavior !== "outdent to zero") return;
    const indent = countIndentLevel(doc.lines[parent], tabSize);
    const first = countIndentLevel(doc.lines[parent + 1] ?? "", tabSize);
    for (let n = parent + 1; n < doc.lines.length && !targets.has(n); n++) {
        if (doc.blocked[n] || doc.toc[n] || doc.selected.has(n)) break;
        const line = doc.lines[n];
        const match = listItem.exec(line);
        if (!match) break;
        const depth = countIndentLevel(line, tabSize);
        if (depth <= indent) break;
        if (behavior === "outdent to zero") {
            // Remove only leading whitespace. A literal #tag or ### must survive.
            let removed = 0, columns = first * tabSize;
            while (columns > 0 && removed < match[1].length) {
                columns -= match[1][removed++] === "\t" ? tabSize : 1;
            }
            changes.push(lineChange(n, line, " ".repeat(Math.max(0, -columns)) + line.slice(removed)));
        } else {
            const next = depth - indent + Math.max(0, level - 1);
            const body = match[3].replace(/^#{1,6}(?=[ \t]|$)/, "#".repeat(Math.min(6, next + 1)));
            changes.push(lineChange(n, line, "\t".repeat(next) + match[2] + body));
        }
    }
}

export function levelChanges(
    doc: HeadingContext, targets: Map<number, number>, settings: MyHeadingsSettings, tabSize?: number,
): EditorChange[] {
    const changes: EditorChange[] = [];
    for (const [n, level] of targets) {
        const line = doc.lines[n];
        if (doc.setext.has(n)) {
            if (level) changes.push({ from: { line: n, ch: 0 }, text: "#".repeat(level) + " " });
            changes.push({
                from: { line: n, ch: line.length }, to: { line: n + 1, ch: doc.lines[n + 1].length }, text: "",
            });
        } else {
            changes.push(...applyLine(n, line, level, settings));
        }
        if (tabSize && !targets.has(n + 1)) adjustChildren(doc, targets, n, level, settings, tabSize, changes);
    }
    return changes;
}

export class ApplyHeading {
    constructor(
        private readonly settings: MyHeadingsSettings,
        private readonly headingSize: number,
        private readonly dispatch: HeadingChangeDispatcher = dispatchHeadingChanges,
        private readonly getTabSize: (editor: Editor) => number = () => TABSIZE,
    ) {}

    editorCallback = (editor: Editor): boolean => {
        const doc = headingContext(editor);
        const targets = new Map<number, number>();
        for (const n of doc.selected) targets.set(n, this.headingSize);
        const changes = levelChanges(doc, targets, this.settings, this.getTabSize(editor));
        return this.dispatch(editor, changes, doc.source) === "applied";
    };

    createCommand = (): Command => {
        return {
            id: `heading-shifter-apply-heading-${this.headingSize}`,
            name: `${t('command.applyHeading')} ${this.headingSize}`,
            icon: this.headingSize ? `heading-${this.headingSize}` : "pilcrow",
            editorCallback: this.editorCallback,
        };
    };
}
