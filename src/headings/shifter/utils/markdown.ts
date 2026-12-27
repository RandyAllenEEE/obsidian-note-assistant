import { TABSIZE } from "./constants";

export const checkHeading = (content: string): number =>
    /^ {0,3}(#{1,6})(?=[ \t]|$)/.exec(content)?.[1].length ?? 0;

/** Returns the result of the substitution only when the substitution is performed, otherwise undefined */
const replaceFunc = (str: string, regExp: RegExp): string | undefined => {
    try {
        const replaced = str.replace(regExp, "$1");
        if (replaced !== str) {
            return replaced;
        }
    } catch (error) {
        console.error(error);
    }
    return undefined;
};

export const removeUsingRegexpStrings = (
    str: string,
    regExpStrings: { beginning?: string[]; surrounding?: string[] },
): string => {
    let removed = str;

    // beginning
    for (const regExpStr of regExpStrings.beginning ?? []) {
        const regExp = new RegExp(`^\\s*${regExpStr}(.*)`);
        const result = replaceFunc(removed, regExp);
        if (result !== undefined) {
            removed = result;
            break;
        }
    }

    // surrounding
    for (const regExpStr of regExpStrings.surrounding ?? []) {
        const regExp = new RegExp(`${regExpStr}(.*)${regExpStr}`);
        const result = replaceFunc(removed, regExp);
        if (result !== undefined) {
            removed = result;
            break;
        }
    }

    return removed;
};

export const countIndentLevel = (line: string, tabSize = TABSIZE): number => {
    const leadingContent = line.match(/^(\s*)/)?.[0];
    if (!leadingContent) return 0;

    const tabCount = (leadingContent.match(/\t/g) || []).length;
    const spaceCount = (leadingContent.match(/ /g) || []).length;

    return tabCount + Math.floor(spaceCount / tabSize);
};
