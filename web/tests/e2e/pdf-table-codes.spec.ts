import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// PDF (owner 2026-12-21): a column is narrower on the page than on screen, and a short code such as
// "DN-01" used to break at its hyphen. A cell holding one short code keeps it on one line in print.

const KNOWN_NOISE = /ServiceWorker|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|embed\.diagrams\.net|CORS policy|Failed to load resource|net::ERR/i;
const TABLE = '<table><colgroup><col style="width:105px"><col style="width:215px"><col style="width:505px"><col style="width:620px"></colgroup>'
  + '<thead><tr><th>#</th><th>Requirement</th><th>What it means</th><th>Notes</th></tr></thead><tbody>'
  + '<tr><td>DN-01</td><td>Deliveries to receive</td><td>' + 'The customer sees the deliveries waiting for receipt, newest first. '.repeat(3) + '</td><td>' + 'Agreed in workshop two, web and app both. '.repeat(3) + '</td></tr>'
  + '<tr><td>DN-02</td><td>Open a delivery from the transport label</td><td>Short.</td><td></td></tr>'
  + '</tbody></table>';

test.beforeEach(async ({ page }) => {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('sakura_welcome_seen', '1');
      sessionStorage.setItem('sakura_landing_dismissed', 'true');
      const n = (id: number, depth: number, text: string, parentId: number | null, extra = {}) =>
        ({ id, depth, text, parentId, isCheckbox: false, checked: false, note: '', tables: [], tags: [], styles: {}, ...extra });
      localStorage.setItem('sakura_doc_v1_codes', JSON.stringify({
        nodes: [n(1, 0, 'Requirements', null), n(2, 1, 'Functional', 1, { tables: [t] })],
        nextId: 3, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'Codes', author: ''
      }));
      localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: 'codes', title: 'Codes', updatedAt: Date.now() }]));
      localStorage.setItem('sakura_current_doc_v1', 'codes');
      localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: ['codes'], pinned: [], active: 'codes' }));
    } catch { /* storage unavailable */ }
  }, TABLE);
});

test('PDF: a short code in a table cell stays on one line', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => { if (!KNOWN_NOISE.test(err.message)) errors.push(err.message); });
  // About an A4 page's printable width, so the columns are squeezed as in the PDF.
  await page.setViewportSize({ width: 720, height: 900 });
  await page.goto('file://' + indexPath);
  await page.waitForFunction(() => typeof (window as any).exportPdfDirect === 'function');
  await page.evaluate(async () => {
    const w = window as any;
    w.__printed = false; w.print = () => { w.__printed = true; };
    w.exportPdfDirect();
    const t0 = Date.now();
    while (!w.__printed && Date.now() - t0 < 10000) await new Promise((res) => setTimeout(res, 50));
  });
  await page.emulateMedia({ media: 'print' });
  const r = await page.evaluate(() => {
    const cells = [...document.querySelectorAll('#preview-doc .pv-table-figure table tbody tr')].map((row) => (row as HTMLTableRowElement).cells);
    const lines = (c: Element) => { const rg = document.createRange(); rg.selectNodeContents(c); return new Set([...rg.getClientRects()].map((x) => Math.round(x.top))).size; };
    return {
      token: cells.map((c) => c[0].classList.contains('tbl-token')),
      codeLines: cells.map((c) => lines(c[0])),
      // Longer words in other cells are untouched.
      sentence: cells[0][1].classList.contains('tbl-token')
    };
  });
  expect(r.token).toEqual([true, true]);
  expect(r.codeLines).toEqual([1, 1]);
  expect(r.sentence).toBe(false);
  expect(errors).toEqual([]);
});
