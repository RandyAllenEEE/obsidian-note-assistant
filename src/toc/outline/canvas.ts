// Adapted from Quiet Outline. See licenses/Quiet-Outline-MIT.txt.
import { Component, requestUrl, type Editor, type FileView } from 'obsidian';
import type { AllCanvasNodeData } from 'obsidian/canvas';
import { markdownRows, type Entry } from '../core/tree';
import { watch } from './watch';
import type { OutlineOptions } from './options';

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}
interface CanvasNode {
  id: string;
  bbox: BBox;
  unknownData: { type: string };
  getData(): AllCanvasNodeData;
  child?: {
    getMode(): string;
    editMode: { editor: Editor };
    previewMode: { renderer: { applyScroll(line: number, opts: object): void }; containerEl: HTMLElement };
  };
  startEditing(): void;
}
interface Canvas {
  selection: Set<CanvasNode>;
  data: { nodes: AllCanvasNodeData[] };
  nodes: Map<string, CanvasNode>;
  edges: Map<string, unknown>;
  getContainingNodes(box: BBox): CanvasNode[];
  getViewportBBox(): BBox;
  zoomToBbox(box: BBox): void;
  zoomToFit(): void;
  panIntoView(box: BBox): void;
  selectOnly(node: CanvasNode): void;
  deselectAll(): void;
}
export type CanvasFile = FileView & { canvas: Canvas };
export class CanvasNav extends Component {
  private titles = new Map<string, string>();
  private selected?: CanvasNode;
  private live = false;
  constructor(readonly view: CanvasFile, readonly config: OutlineOptions, readonly refresh: () => void) {
    super();
  }
  onload() {
    this.live = true;
    const { canvas, scope } = this.view;
    if (!canvas) return;
    this.register(() => {
      this.live = false;
      this.titles.clear();
    });
    for (const event of ['requestSave', 'updateSelection']) this.register(watch(canvas, event, this.refresh));
    // file-open can precede the Canvas import. Its initial import need not emit requestSave.
    const deadline = Date.now() + 10000;
    const pending = window.setInterval(() => {
      if (canvas.data?.nodes?.length || canvas.nodes.size || Date.now() >= deadline) {
        window.clearInterval(pending);
        this.refresh();
      }
    }, 180);
    this.register(() => window.clearInterval(pending));
    if (!scope || !this.config.vim) return;
    let until = 0;
    const directions = { H: 'left', J: 'down', K: 'up', L: 'right' } as const;
    for (const key of ['Escape', 'H', 'J', 'K', 'L', 'I', 'Z', 'A']) {
      const ref = scope.register([], key, (e) => {
        if (e.isComposing || (e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable=true]'))
          return;
        const node = onlyOneNodeSelected(canvas);
        if (key in directions) move(canvas, directions[key as keyof typeof directions]);
        else if (key === 'Escape') canvas.deselectAll();
        else if (key === 'I') node?.startEditing();
        else if (key === 'Z' && Date.now() > until) {
          until = Date.now() + 400;
          return false;
        } else if (key === 'Z' && node) canvas.zoomToBbox(node.bbox);
        else if (key === 'A' && Date.now() <= until) canvas.zoomToFit();
        else return;
        until = 0;
        return false;
      });
      this.register(() => scope.unregister(ref));
    }
  }
  private title(node: AllCanvasNodeData) {
    switch (node.type) {
      case 'file':
        return node.file.split('/').pop()!;
      case 'group':
        return node.label || '…';
      case 'text': {
        const text = node.text
          .trim()
          .split('\n')[0]
          .replace(/^#+\s*/, '');
        const limit = this.config.limit;
        return (text.length > limit ? text.slice(0, limit) + '…' : text) || '…';
      }
      case 'link': {
        const url = node.url;
        if (!this.config.fetch || !/^https?:\/\//i.test(url)) return url;
        if (!this.titles.has(url)) {
          this.titles.set(url, url);
          void requestUrl({ url, throw: false })
            .then((response) => {
              if (!this.live || !this.config.fetch || response.status >= 400) return;
              const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(response.text)?.[1].trim();
              if (title) {
                this.titles.set(url, title);
                this.refresh();
              }
            })
            .catch(() => {
              /* retain the URL offline */
            });
        }
        return this.titles.get(url)!;
      }
    }
  }
  async getHeaders(): Promise<Entry[]> {
    const canvas = this.view.canvas,
      cfg = this.config;
    if (!canvas) return [];
    const node = onlyOneNodeSelected(canvas);
    const data = node?.getData?.();
    this.selected = undefined;
    if (node && (data?.type === 'text' || (data?.type === 'file' && data.file.endsWith('.md')))) {
      this.selected = node;
      if (node.child?.getMode?.() === 'source') return markdownRows(node.child.editMode.editor.getValue());
      if (data.type === 'text') return markdownRows(data.text);
      const file = this.view.app.vault.getFileByPath(data.file);
      return file ? markdownRows(await this.view.app.vault.cachedRead(file)) : [];
    }
    const trees: TreeNode[] = [];
    const allowed = { text: cfg.texts, file: cfg.files, group: cfg.groups, link: cfg.links };
    for (const item of (canvas.data?.nodes?.length
      ? canvas.data.nodes
      : Array.from(canvas.nodes.values(), (node) => node.getData())
    )
      .filter((n) => allowed[n.type])
      .sort((a, b) => cmpArea(b, a)))
      insert(trees, item);
    // Establish containment by area first. Name sorting must not orphan a child.
    const sort = (list: TreeNode[]) => {
      if (cfg.sort !== 'area')
        list.sort(
          (a, b) =>
            this.title(a.node).localeCompare(this.title(b.node), undefined, { numeric: true }) *
            (cfg.sort === 'asc' ? 1 : -1)
        );
      list.forEach((n) => sort(n.children));
    };
    sort(trees);
    const rows: Entry[] = [];
    traverse(trees, 1, (n, level) => rows.push({ title: this.title(n), id: n.id, icon: chooseIcon(n), level }));
    return rows;
  }
  jump(row: Entry, focus: boolean) {
    const canvas = this.view.canvas;
    if (row.line !== undefined) {
      const child = this.selected?.child;
      if (!child || onlyOneNodeSelected(canvas) !== this.selected) return;
      if (child.getMode() === 'source') {
        const editor = child.editMode.editor;
        const p = { line: row.line, ch: 0 };
        editor.setCursor(p);
        editor.scrollIntoView({ from: p, to: p }, true);
        if (focus) editor.focus();
      } else {
        child.previewMode.renderer.applyScroll(row.line, { highlight: true, center: true });
        if (focus) child.previewMode.containerEl.focus();
      }
      return;
    }
    const node = canvas.nodes.get(row.id!);
    if (!node) return;
    canvas.zoomToBbox(node.bbox);
    if (focus) {
      canvas.selectOnly(node);
      this.view.setEphemeralState({ focus: true });
    }
  }
}

function chooseIcon(node: AllCanvasNodeData): string {
  if (node.type === 'group') {
    return 'create-group';
  }
  if (node.type === 'text') {
    return 'lucide-sticky-note';
  }
  if (node.type === 'link') {
    return 'lucide-globe-2';
  }
  if (node.type === 'file') {
    if (node.file.endsWith('.md')) {
      return 'lucide-file-text';
    }
    if (node.file.endsWith('.mp3')) {
      return 'lucide-music-2';
    }
    if (node.file.endsWith('.mp4')) {
      return 'lucide-film';
    }
    if (node.file.endsWith('.png') || node.file.endsWith('.jpg')) {
      return 'lucide-file-image';
    }
  }
  return 'lucide-link';
}

const area = (node: AllCanvasNodeData) => node.height * node.width;
function cmpArea(a: AllCanvasNodeData, b: AllCanvasNodeData) {
  return area(a) - area(b);
}

type TreeNode = { node: AllCanvasNodeData; children: TreeNode[] };
function traverse(
  trees: TreeNode[],
  level: number,
  callback: (node: AllCanvasNodeData, level: number) => void
) {
  for (let i = 0; i < trees.length; i++) {
    callback(trees[i].node, level);
    traverse(trees[i].children, level + 1, callback);
  }
}
function insert(trees: TreeNode[], node: AllCanvasNodeData) {
  let insertToChildren = false;

  for (let i = 0; i < trees.length; i++) {
    if (trees[i].node.type === 'group' && isInside(node, trees[i].node)) {
      insertToChildren = true;
      insert(trees[i].children, node);
      break;
    }
  }
  if (!insertToChildren) {
    trees.push({
      node,
      children: [],
    });
  }
}

type Node = {
  x: number;
  y: number;
  width: number;
  height: number;
};
/**
 * a inside b
 **/
function isInside(a: Node, b: Node): boolean {
  return a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height;
}

function onlyOneNodeSelected(canvas: Canvas): CanvasNode | null {
  const selection = [...canvas.selection];
  if (selection.length !== 1 || canvas.edges.has(selection[0].id)) return null;
  return selection[0] as CanvasNode;
}

// move to another node
function move(canvas: Canvas, dir: 'up' | 'down' | 'left' | 'right') {
  if (canvas.selection.size > 1) return;
  if (canvas.selection.size === 0) {
    const nodes = canvas.getContainingNodes(canvas.getViewportBBox());
    if (nodes.length > 0) {
      canvas.selectOnly(nodes[0]);
    }
    return;
  }

  const selected = [...canvas.selection.values()][0];
  if (canvas.edges.has(selected.id)) return;

  const node = selected as CanvasNode;
  const box = node.bbox;

  let nodes = [...canvas.nodes.values()].filter((n) => n !== node && n.unknownData.type !== 'group');

  switch (dir) {
    case 'up': {
      const set1 = nodes.filter((n) => n.bbox.maxY < box.minY);
      const set2 = set1.filter((n) => intersect(n.bbox, box, 'x'));
      nodes =
        set2.length > 0
          ? set2.sort((a, b) => b.bbox.maxY - a.bbox.maxY)
          : set1.sort((a, b) => dist(a.bbox, box) - dist(b.bbox, box));
      break;
    }
    case 'down': {
      const set1 = nodes.filter((n) => n.bbox.minY > box.maxY);
      const set2 = set1.filter((n) => intersect(n.bbox, box, 'x'));
      nodes =
        set2.length > 0
          ? set2.sort((a, b) => a.bbox.minY - b.bbox.minY)
          : set1.sort((a, b) => dist(a.bbox, box) - dist(b.bbox, box));
      break;
    }
    case 'left': {
      const set1 = nodes.filter((n) => n.bbox.maxX < box.minX);
      const set2 = set1.filter((n) => intersect(n.bbox, box, 'y'));
      nodes =
        set2.length > 0
          ? set2.sort((a, b) => b.bbox.maxX - a.bbox.maxX)
          : set1.sort((a, b) => dist(a.bbox, box) - dist(b.bbox, box));
      break;
    }
    case 'right': {
      const set1 = nodes.filter((n) => n.bbox.minX > box.maxX);
      const set2 = set1.filter((n) => intersect(n.bbox, box, 'y'));
      nodes =
        set2.length > 0
          ? set2.sort((a, b) => a.bbox.minX - b.bbox.minX)
          : set1.sort((a, b) => dist(a.bbox, box) - dist(b.bbox, box));
      break;
    }
  }

  const target = nodes[0];
  if (!target) return;

  canvas.selectOnly(target);
  canvas.panIntoView(target.bbox);
}

function intersect(a: BBox, b: BBox, dimension: 'x' | 'y') {
  return dimension === 'x' ? a.minX < b.maxX && a.maxX > b.minX : a.minY < b.maxY && a.maxY > b.minY;
}

function dist(a: BBox, b: BBox) {
  const centerA = { x: a.minX + (a.maxX - a.minX) / 2, y: a.minY + (a.maxY - a.minY) / 2 };
  const centerB = { x: b.minX + (b.maxX - b.minX) / 2, y: b.minY + (b.maxY - b.minY) / 2 };
  return Math.sqrt(Math.pow(centerA.x - centerB.x, 2) + Math.pow(centerA.y - centerB.y, 2));
}
