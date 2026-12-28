import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// A long register (or another display made of rows or cards) starts right under its heading in the
// PDF and runs across pages. It used to be held whole, like a chart, so it jumped to the next page
// and left the rest of the heading's page blank (owner 2026-12-28).

const TEXT = 'The QR on the transport label opens that delivery note: in the app if installed, otherwise on the web.';
const rows = (n: number, cells: (i: number) => string[]) =>
  Array.from({ length: n }, (_, i) => `<tr>${cells(i).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
const table = (display: string, head: string[], body: string) =>
  `<table data-table-display="${display}"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${body}</table>`;

// item: the unit that must never split; it is also what proves the first page is used.
const DISPLAYS = [
  { name: 'register', item: '.pv-rg-item', html: table('register', ['#', 'Requirement', 'What it means', 'Notes'], rows(24, (i) => [`DN-${i + 10}`, `Requirement ${i}`, TEXT, i % 2 ? 'One.<br>Two.<br>Three.' : ''])) },
  { name: 'rowcards', item: '.pv-rc-card', html: table('rowcards', ['Name', 'Role', 'Scope'], rows(24, (i) => [`Person ${i}`, 'Architect', TEXT])) },
  { name: 'timeline', item: '.pv-tl-body', html: table('timeline', ['Date', 'Event', 'Detail'], rows(60, (i) => [`2026-${String(1 + (i % 12)).padStart(2, '0')}-10`, `Milestone ${i}`, 'Detail'])) },
  { name: 'progress', item: '.pv-progress-label', html: table('progress', ['Task', 'Progress'], rows(70, (i) => [`Task ${i}`, `${i}%`])) },
  { name: 'board', item: '.pv-board-card', html: table('board', ['Task', 'Status', 'Owner'], rows(45, (i) => [`Task ${i}`, ['To do', 'In progress', 'Done'][i % 3], 'Sam'])) },
  { name: 'matrix', item: '.pv-matrix tr', html: table('matrix', ['Task', 'Sam', 'Ann', 'Joe'], rows(60, (i) => [`Task ${i}`, 'R', 'A', 'C'])) },
  { name: 'chips', item: '.pv-table-chip', html: table('chips', ['Key', 'Description'], rows(150, (i) => [`K${i}`, `Description of ${i}`])) }
];

for (const d of DISPLAYS) {
  test(`PDF: a long ${d.name} starts under its heading and never splits an item`, async ({ page }) => {
    await page.addInitScript((html) => {
      try {
        localStorage.setItem('sakura_welcome_seen', '1');
        sessionStorage.setItem('sakura_landing_dismissed', 'true');
        const n = (id: number, depth: number, text: string, parentId: number | null, tables: string[] = []) =>
          ({ id, depth, text, parentId, isCheckbox: false, checked: false, note: '', tables, tags: [], styles: {} });
        localStorage.setItem('sakura_doc_v1_ld', JSON.stringify({
          nodes: [n(1, 0, 'Business Requirement', null), n(2, 1, 'Functional Requirements', 1, [html]), n(3, 0, 'After', null)],
          nextId: 4, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'LD', author: ''
        }));
        localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: 'ld', title: 'LD', updatedAt: Date.now() }]));
        localStorage.setItem('sakura_current_doc_v1', 'ld');
        localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: ['ld'], pinned: [], active: 'ld' }));
      } catch { /* storage unavailable */ }
    }, d.html);
    await page.goto('file://' + indexPath);
    await page.waitForFunction(() => typeof (window as any).exportPdfDirect === 'function');
    // The app lays the document out in page-sized columns to number the Contents, with the same
    // break rules as printing: read which page each piece falls on from that same layout.
    const r = await page.evaluate(async (item) => {
      const w = window as any;
      const found: { heading: number; items: { page: number; split: boolean }[] }[] = [];
      const remove = HTMLIFrameElement.prototype.remove;
      HTMLIFrameElement.prototype.remove = function () {
        const doc = this.contentDocument;
        if (doc?.querySelector('#preview-doc')) {
          const colW = parseFloat(this.style.width), origin = doc.body.getBoundingClientRect().left;
          const pageOf = (x: number) => Math.floor((x - origin) / (colW + 40));
          const rects = (e: Element) => [...new Set([...e.getClientRects()].map((c) => pageOf(c.left + c.width / 2)))];
          const row = [...doc.querySelectorAll('#preview-doc .pv-row')].find((e) => e.textContent?.includes('Functional'))!;
          found.push({ heading: rects(row)[0], items: [...doc.querySelectorAll('#preview-doc ' + item)].map((e) => ({ page: rects(e)[0], split: rects(e).length > 1 })) });
        }
        remove.call(this);
      };
      w.print = () => { w.__printed = true; };
      w.exportPdfDirect();
      const t0 = Date.now();
      while (!w.__printed && Date.now() - t0 < 10000) await new Promise((res) => setTimeout(res, 50));
      return { found: found[0], heads: document.querySelectorAll('#preview-doc .pv-matrix thead').length };
    }, d.item);
    expect(r.found.items.length).toBeGreaterThan(20);
    expect(r.found.items[0].page).toBe(r.found.heading);
    expect(r.found.items.at(-1)!.page).toBeGreaterThan(r.found.heading);
    expect(r.found.items.filter((i) => i.split)).toEqual([]);
    // A matrix repeats its header row on each page, which needs a real <thead>.
    if (d.name === 'matrix') expect(r.heads).toBe(1);
  });
}
