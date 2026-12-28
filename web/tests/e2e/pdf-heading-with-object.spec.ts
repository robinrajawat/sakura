import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// PDF (owner 2026-12-28: "keep headings with their charts"): a chart, or any other object printed
// whole, that doesn't fit the rest of a page takes its row with it, and that row's section heading,
// instead of leaving them alone at the bottom of the page before.

const T = (attrs: string, head: string[], rows: string[][]) =>
  `<table ${attrs}><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
const QUARTERS = [['Q1', '120'], ['Q2', '150'], ['Q3', '90']];
const IMG = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="260"><rect width="500" height="260" fill="#9ab"/></svg>').toString('base64');
const OBJECTS: { name: string; tables?: string[]; images?: object[] }[] = [
  { name: 'chart', tables: [T('data-feature-chart="1" data-chart-type="bar"', ['Quarter', 'Revenue'], QUARTERS)] },
  { name: 'cards', tables: [T('data-feature-chart="1" data-chart-type="cards"', ['Metric', 'Value'], [...QUARTERS, ['Q4', '80'], ['Q5', '70'], ['Q6', '60'], ['Q7', '50'], ['Q8', '40']])] },
  { name: 'gantt', tables: [T('data-table-display="gantt"', ['Task', 'Start', 'End'], [1, 2, 3, 4, 5].map((i) => [`Task ${i}`, `2026-0${i}-01`, `2026-0${i + 1}-15`]))] },
  { name: 'quadrant', tables: [T('data-table-display="quadrant"', ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'], [['Fast', 'Small', 'New market', 'Rivals'], ['Private', 'Unknown', 'Partners', 'Costs']])] },
  { name: 'picture', images: [{ id: 'im1', src: IMG, caption: '', annotations: [], createdAt: 1 }] }
];
const BLOCKS = 32;

for (const o of OBJECTS) {
  test(`PDF: a ${o.name} that moves to the next page takes its row and section heading along`, async ({ page }) => {
    await page.addInitScript(({ tables, images, blocks }) => {
      try {
        localStorage.setItem('sakura_welcome_seen', '1');
        sessionStorage.setItem('sakura_landing_dismissed', 'true');
        const nodes: object[] = []; let id = 1;
        const add = (depth: number, text: string, parentId: number | null, extra = {}) => {
          nodes.push({ id, depth, text, parentId, isCheckbox: false, checked: false, note: '', tables: [], tags: [], styles: {}, ...extra }); return id++;
        };
        // A different number of filler rows each time, so the objects meet page ends at many heights.
        for (let b = 0; b < blocks; b++) {
          const f = add(0, 'Filler ' + b, null);
          for (let i = 0; i < (b * 5) % 13; i++) add(1, 'Filler row', f);
          add(1, 'Object row', add(0, 'Section ' + b, null), { tables, images });
        }
        localStorage.setItem('sakura_doc_v1_ho', JSON.stringify({ nodes, nextId: id, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'HO', author: '' }));
        localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: 'ho', title: 'HO', updatedAt: Date.now() }]));
        localStorage.setItem('sakura_current_doc_v1', 'ho');
        localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: ['ho'], pinned: [], active: 'ho' }));
      } catch { /* storage unavailable */ }
    }, { tables: o.tables || [], images: o.images || [], blocks: BLOCKS });
    await page.goto('file://' + indexPath);
    await page.waitForFunction(() => typeof (window as any).exportPdfDirect === 'function');
    // Read pages from the column layout the app itself uses to number the Contents (one column = one page).
    const r = await page.evaluate(async () => {
      const w = window as any;
      const found: { section: number; row: number; object: number }[][] = [];
      const remove = HTMLIFrameElement.prototype.remove;
      HTMLIFrameElement.prototype.remove = function () {
        const doc = this.contentDocument;
        if (doc?.querySelector('#preview-doc')) {
          const colW = parseFloat(this.style.width), origin = doc.body.getBoundingClientRect().left;
          const pageOf = (e: Element) => { const c = e.getClientRects()[0]; return Math.floor((c.left + c.width / 2 - origin) / (colW + 40)); };
          found.push([...doc.querySelectorAll('#preview-doc .pv-row')].filter((e) => e.textContent?.includes('Object row')).map((row) => ({
            section: pageOf(row.previousElementSibling!), row: pageOf(row), object: pageOf(row.nextElementSibling!.querySelector('figure')!)
          })));
        }
        remove.call(this);
      };
      w.print = () => { w.__printed = true; };
      w.exportPdfDirect();
      const t0 = Date.now();
      while (!w.__printed && Date.now() - t0 < 10000) await new Promise((res) => setTimeout(res, 50));
      return { found: found[0], kind: document.querySelector('#preview-doc figure')?.className };
    });
    expect(r.found).toHaveLength(BLOCKS);
    if (o.tables) expect(r.kind).toContain('pv-table-chart-figure');
    expect(new Set(r.found.map((f) => f.object)).size).toBeGreaterThan(3); // spans several pages
    expect(r.found.filter((f) => f.section !== f.object || f.row !== f.object)).toEqual([]);
  });
}
