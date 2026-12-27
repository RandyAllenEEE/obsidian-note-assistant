import { type Command, type Editor, Notice } from "obsidian";
import type { MyHeadingsSettings } from "../../../settings";
import { t } from "../../../i18n/helpers";
import { TABSIZE } from "../utils/constants";
import { dispatchHeadingChanges, type HeadingChangeDispatcher } from "../utils/editorChange";
import { headingContext } from "../utils/range";
import { levelChanges } from "./apply";

interface InsertDependencies {
    dispatch?: HeadingChangeDispatcher;
    getTabSize?: (editor: Editor) => number;
}

class InsertHeading {
    constructor(
        private readonly settings: MyHeadingsSettings,
        private readonly relative: -1 | 0 | 1,
        private readonly dependencies: InsertDependencies,
    ) {}

    editorCallback = (editor: Editor): boolean => {
        const doc = headingContext(editor);
        const targets = new Map<number, number>();
        // Use the original hierarchy for every cursor, even on adjacent lines.
        let previous = 0, index = 0;
        for (const line of [...doc.starts].sort((a, b) => a - b)) {
            while (index < doc.headings.length && doc.headings[index].line < line) {
                previous = doc.headings[index++].level;
            }
            const level = Math.max(1, previous + this.relative);
            if (level > 6) {
                new Notice(t("notice.cannotIncreasePastH6"));
                return true;
            }
            targets.set(line, level);
        }
        const { dispatch = dispatchHeadingChanges, getTabSize } = this.dependencies;
        const changes = levelChanges(doc, targets, this.settings, getTabSize?.(editor) ?? TABSIZE);
        return dispatch(editor, changes, doc.source) === "applied";
    };

    createCommand = (): Command => {
        const kind = this.relative === 0 ? "current" : this.relative === 1 ? "deeper" : "higher";
        return {
            id: "heading-shifter-insert-heading-" + kind,
            name: t(this.relative === 0 ? "command.insertHeadingCurrent" :
                this.relative === 1 ? "command.insertHeadingDeeper" : "command.insertHeadingHigher"),
            icon: "heading",
            editorCallback: this.editorCallback,
        };
    };
}

export class InsertHeadingAtCurrentLevel extends InsertHeading {
    constructor(settings: MyHeadingsSettings, dependencies: InsertDependencies = {}) {
        super(settings, 0, dependencies);
    }
}

export class InsertHeadingAtDeeperLevel extends InsertHeading {
    constructor(settings: MyHeadingsSettings, dependencies: InsertDependencies = {}) {
        super(settings, 1, dependencies);
    }
}

export class InsertHeadingAtHigherLevel extends InsertHeading {
    constructor(settings: MyHeadingsSettings, dependencies: InsertDependencies = {}) {
        super(settings, -1, dependencies);
    }
}
