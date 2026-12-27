import type { EditorView } from '@codemirror/view';
import { Editor, EditorChange } from 'obsidian';
import { normalizeEdits, TextEdit } from './reconcile';

export function applyEditorEdits(editor: Editor, source: string, edits: TextEdit[]): boolean {
    if (editor.getValue() !== source) return false;
    const normalized = normalizeEdits(source, edits);
    if (normalized.length === 0) return false;
    // Obsidian's editor.transaction unconditionally scrolls to the primary
    // selection. Map the viewport through the same ChangeSet as every cursor.
    const cm = (editor as Editor & { cm?:EditorView }).cm;
    if (cm?.composing) return false;
    if (cm?.state?.doc && cm.dispatch && cm.state.doc.toString() === source) {
        const changes = cm.state.changes(normalized.map(({from,to,text}) => ({from,to,insert:text})));
        cm.dispatch({
            changes,
            effects:cm.scrollSnapshot?.().map(changes),
            scrollIntoView:false,
            userEvent:'note-assistant.edit',
        });
        return true;
    }
    const changes: EditorChange[] = normalized.map(edit => ({
        from: editor.offsetToPos(edit.from),
        to: editor.offsetToPos(edit.to),
        text: edit.text,
    }));
    editor.transaction({ changes });
    return true;
}

export function refreshEditor(editor:Editor,source:string,changes:EditorChange[]) {
    if (!editor.posToOffset) {
        editor.transaction({changes});
        return true;
    }
    return applyEditorEdits(editor,source,changes.map(c=>({
        from:editor.posToOffset(c.from),to:editor.posToOffset(c.to ?? c.from),text:c.text
    })));
}
