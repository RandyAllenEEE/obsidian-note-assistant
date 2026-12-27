import { type Command, type Editor, Notice } from "obsidian";
import type { MyHeadingsSettings } from "../../../settings";
import { t } from "../../../i18n/helpers";
import { buildTree } from "../../../toc/core/tree";
import { dispatchHeadingChanges, type HeadingChangeDispatcher } from "../utils/editorChange";
import { headingContext, type HeadingContext } from "../utils/range";
import { levelChanges } from "./apply";

type Mode = "headings" | "forced" | "section";

function targetLevels(doc: HeadingContext, mode: Mode): Map<number, number> {
    const levels = new Map<number, number>();
    if (mode === "section") {
        const tree = buildTree(doc.headings.map(h => ({ title: h.raw, level: h.level, line: h.line })));
        // Each subtree is a contiguous interval. Walk their union once.
        let end = 0;
        for (const node of tree) {
            const line = node.line!;
            if (doc.selected.has(line)) end = Math.max(end, node.end);
            if (node.index < end) levels.set(line, node.level);
        }
    } else {
        if (mode === "forced") for (const n of doc.selected) levels.set(n, 0);
        for (const h of doc.headings) {
            if (doc.selected.has(h.line)) levels.set(h.line, h.level);
        }
    }
    return levels;
}

class ShiftHeading {
    constructor(
        private readonly settings: MyHeadingsSettings,
        private readonly direction: 1 | -1,
        private readonly mode: Mode,
        private readonly dispatch: HeadingChangeDispatcher,
    ) {}

    editorCallback = (editor: Editor): boolean => {
        const doc = headingContext(editor);
        const targets = targetLevels(doc, this.mode);
        // H0 is a supported single-heading operation, never a section level.
        const minimum = Math.max(this.mode === "section" ? 1 : 0, this.settings.limitHeadingFrom);
        for (const [line, level] of targets) {
            const next = level + this.direction;
            if (next > 6) {
                new Notice(t("notice.cannotIncreasePastH6"));
                return true;
            }
            if (this.direction < 0 && next < minimum) {
                new Notice(t("notice.cannotDecreasePastLimit", { level: minimum }));
                return true;
            }
            targets.set(line, next);
        }
        const changes = levelChanges(doc, targets, this.settings);
        return this.dispatch(editor, changes, doc.source) === "applied";
    };

    createCommand = (): Command => {
        const increase = this.direction === 1;
        const section = this.mode === "section";
        const forced = this.mode === "forced";
        return {
            id: "heading-shifter-" + (increase ? "increase" : "decrease") + "-heading" +
                (section ? "-with-subheadings" : forced ? "-forced" : ""),
            name: t(section ? (increase ? "command.demoteSection" : "command.promoteSection") :
                forced ? "command.increaseHeadingsForced" :
                increase ? "command.increaseHeadings" : "command.decreaseHeadings"),
            icon: section ? (increase ? "chevrons-down" : "chevrons-up") : (increase ? "arrow-down" : "arrow-up"),
            editorCallback: this.editorCallback,
        };
    };
}

export class IncreaseHeading extends ShiftHeading {
    constructor(settings: MyHeadingsSettings, forced: boolean, dispatch = dispatchHeadingChanges) {
        super(settings, 1, forced ? "forced" : "headings", dispatch);
    }
}

export class DecreaseHeading extends ShiftHeading {
    constructor(settings: MyHeadingsSettings, dispatch = dispatchHeadingChanges) {
        super(settings, -1, "headings", dispatch);
    }
}

export class ShiftSection extends ShiftHeading {
    constructor(settings: MyHeadingsSettings, direction: 1 | -1) {
        super(settings, direction, "section", dispatchHeadingChanges);
    }
}
