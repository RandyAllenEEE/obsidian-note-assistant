import {
  MarkdownView,
  Modal,
  Notice,
  Setting,
  parseLinktext,
  type TFile,
  type App,
  type FileView,
} from 'obsidian';
import type NoteAssistantPlugin from '../../main';
import { t } from '../../i18n/helpers';
import { confirmAction } from '../../utils/confirm';
import { applyEditorEdits } from '../../utils/editor-reconcile';
import { applyEditsToText, type TextEdit } from '../../utils/reconcile';
import { canRefresh } from '../refresh';
import { composeRefresh, renameReference, sectionEdits, type Operation } from '../core/sections';
import type { Branch } from '../core/tree';

function promptName(app: App, row: Branch) {
  return new Promise<string>((resolve) => {
    const modal = new Modal(app).setTitle(t('outline.rename'));
    let name = row.title;
    const submit = () => {
      resolve(name.trim());
      modal.close();
    };
    new Setting(modal.contentEl)
      .addText((field) => {
        field.setValue(name).onChange((value) => {
          name = value;
        });
        field.inputEl.addEventListener('keydown', (event) => {
          if (event.key === 'Enter' && !event.isComposing) {
            event.preventDefault();
            submit();
          }
        });
        field.inputEl.select();
      })
      .addButton((b) => b.setButtonText(t('outline.rename')).setCta().onClick(submit));
    modal.onClose = () => resolve('');
    modal.open();
  });
}

function references(app: App, target: TFile, old: string, name: string) {
  const result = new Map<TFile, Array<TextEdit & { original: string }>>();
  for (const file of app.vault.getMarkdownFiles()) {
    const cache = app.metadataCache.getFileCache(file);
    if (!cache) continue;
    for (const ref of [...(cache.links || []), ...(cache.embeds || [])]) {
      const text = renameReference(ref.original, old, name);
      if (!text) continue;
      const path = parseLinktext(ref.link).path;
      if ((path ? app.metadataCache.getFirstLinkpathDest(path, file.path) : file) !== target) continue;
      if (!result.has(file)) result.set(file, []);
      result
        .get(file)!
        .push({ text, original: ref.original, from: ref.position.start.offset, to: ref.position.end.offset });
    }
  }
  return result;
}

function matches(source: string, edits: (TextEdit & { original: string })[]) {
  return edits.every((e) => source.slice(e.from, e.to) === e.original);
}

export async function editSection(
  plugin: NoteAssistantPlugin,
  view: FileView,
  source: string,
  row: Branch,
  op: Operation,
  stillCurrent: () => boolean,
  dest?: Branch
) {
  const file = view.file;
  if (!file) return;
  const app = plugin.app;
  const reject = () => {
    new Notice(t('outline.unsafe'));
  };
  if (
    op === 'remove' &&
    !(await confirmAction(app, t('outline.remove'), t('outline.confirm'), t('outline.remove'), [row.title]))
  )
    return;
  const name = op === 'rename' ? await promptName(app, row) : '';
  if (op === 'rename' && (!name || name === row.title)) return;
  if (!stillCurrent() || view.file !== file) return reject();
  let edits = sectionEdits(source, row, op, name, dest);
  if (!edits.length) return reject();
  const links = name
    ? references(app, file, row.title, name)
    : new Map<TFile, Array<TextEdit & { original: string }>>();
  const local = links.get(file) || [];
  links.delete(file);
  if (!matches(source, local)) return reject();
  edits.push(...local);
  const editor =
    view.getViewType() === 'markdown' && view instanceof MarkdownView && view.getMode() === 'source'
      ? view.editor
      : null;
  if (plugin.tocManager.auto && (!editor || canRefresh(editor, source))) {
    edits = composeRefresh(source, edits, plugin.tocManager.renderCtx(file));
  }
  if (!edits.length) return reject();
  if (editor) {
    if (!applyEditorEdits(editor, source, edits)) return reject();
  } else {
    await app.vault.process(file, (current) => {
      if (current !== source || !stillCurrent() || view.file !== file) throw Error('Stale document');
      return applyEditsToText(source, edits);
    });
  }
  const failed: string[] = [];
  for (const [other, updates] of links) {
    try {
      const open = app.workspace
        .getLeavesOfType('markdown')
        .map((leaf) => leaf.view)
        .find(
          (v): v is MarkdownView => v instanceof MarkdownView && v.file === other && v.getMode() === 'source'
        );
      if (open) {
        const doc = open.editor.getValue();
        if (!matches(doc, updates) || !applyEditorEdits(open.editor, doc, updates)) failed.push(other.path);
      } else
        await app.vault.process(other, (current) => {
          if (!matches(current, updates)) throw Error('Stale reference');
          return applyEditsToText(current, updates);
        });
    } catch {
      failed.push(other.path);
    }
  }
  if (failed.length) new Notice([t('outline.missed'), ...failed].join('\n'), 0);
}
