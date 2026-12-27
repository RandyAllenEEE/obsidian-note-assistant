// Adapted from Quiet Outline. See licenses/Quiet-Outline-MIT.txt.
import { Component, type FileView } from 'obsidian';
import type { Entry } from '../core/tree';

interface Bookmark {
  title: string;
  dest?: unknown;
  items?: Bookmark[];
}
interface PdfOutline {
  outline: Bookmark[] | null;
  allItems?: { item: Bookmark; getPageNumber(): Promise<number> }[];
  linkService: { goToDestination(dest: unknown): void };
}
type Turn = (event: { pageNumber: number }) => void;
interface Child {
  pdfViewer?: { pdfOutlineViewer?: PdfOutline; page?: number; currentPageNumber?: number };
  on(event: string, cb: Turn): void;
  off(event: string, cb: Turn): void;
}
export type PdfFile = FileView & { viewer?: { child?: Child } };
export class PdfNav extends Component {
  private outline?: PdfOutline;
  private rows: Entry[] = [];
  private marks: { page: number; index: number }[] = [];
  private selected = -1;
  constructor(private view: PdfFile, private refresh: () => void, private track: (index: number) => void) {
    super();
  }
  onload() {
    let child: Child | undefined, data: Bookmark[] | null | undefined;
    const change: Turn = (e) => this.page(e.pageNumber);
    const detach = () => {
      try {
        child?.off('pagechanging', change);
      } catch {
        /* already disposed */
      }
    };
    const check = () => {
      const current = this.view.viewer?.child;
      const outline = current?.pdfViewer?.pdfOutlineViewer;
      // During a view switch the child may exist before its page event bus.
      // Wait for bookmarks before subscribing, then read the actual page below.
      const ready = outline?.outline?.length ? current : undefined;
      if (child === ready && this.outline === outline && data === outline?.outline) return;
      detach();
      child = ready;
      child?.on('pagechanging', change);
      this.outline = outline;
      data = outline?.outline;
      this.rows = [];
      this.marks = [];
      const indices = new Map<Bookmark, number>();
      const walk = (list: Bookmark[], level: number) => {
        for (const item of list) {
          indices.set(item, this.rows.length);
          this.rows.push({ title: item.title, level, dest: item.dest });
          if (item.items) walk(item.items, level + 1);
        }
      };
      if (data) walk(data, 1);
      this.refresh();
      const generation = this.rows;
      void Promise.all(
        (outline?.allItems ?? []).map(async (item, i) => ({
          index: indices.get(item.item) ?? i,
          page: await Promise.resolve()
            .then(() => item.getPageNumber())
            .catch(() => 0),
        }))
      ).then((pages) => {
        if (generation !== this.rows) return;
        this.marks = pages.filter((p) => p.page > 0).sort((a, b) => a.page - b.page || a.index - b.index);
        const first = window.setTimeout(() => {
          if (generation !== this.rows) return;
          // Reopening the outline on an existing PDF does not emit pagechanging.
          const viewer = current?.pdfViewer;
          this.page(viewer?.page || viewer?.currentPageNumber || 1);
        }, 150);
        this.register(() => window.clearTimeout(first));
      });
    };
    check();
    // Obsidian may replace viewer.child in place after file-open, including on slow PDFs.
    this.registerInterval(window.setInterval(check, 400));
    this.register(() => {
      detach();
      this.rows = [];
      this.outline = undefined;
    });
  }
  getHeaders() {
    return this.rows;
  }
  private page(page: number) {
    const exact =
      this.marks.find((p) => p.page === page && p.index === this.selected) ||
      this.marks.find((p) => p.page === page);
    this.selected = (exact ?? this.marks.filter((p) => p.page < page).pop())?.index ?? -1;
    this.track(this.selected);
  }
  jump(row: Entry & { index: number }) {
    if (
      row.dest == null ||
      !this.outline ||
      this.view.viewer?.child?.pdfViewer?.pdfOutlineViewer !== this.outline
    )
      return;
    this.selected = row.index;
    this.outline.linkService.goToDestination(row.dest);
  }
}
