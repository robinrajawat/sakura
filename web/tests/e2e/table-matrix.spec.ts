import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Show as › Compare & decide › Matrix: cells holding a few short repeated values (RACI letters,
// High / Medium / Low, Yes / No) tinted by value, free-text columns left plain, and a legend.
// Column and colour rules: src/utils/matrix.ts.

const KNOWN_NOISE = /ServiceWorker|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|embed\.diagrams\.net|CORS policy|Failed to load resource|net::ERR/i;
const RISKS = '<table><thead><tr><th>Risk</th><th>Likelihood</th><th>Impact</th><th>Mitigation</th></tr></thead><tbody>'
  + '<tr><td>Cutover overruns</td><td>High</td><td>Medium</td><td>Rehearse the cutover twice before go-live</td></tr>'
  + '<tr><td>Data loss</td><td>Low</td><td>High</td><td>Full backup the night before</td></tr>'
  + '<tr><td>Training gaps</td><td>Medium</td><td>Low</td><td></td></tr></tbody></table>';

test.beforeEach(async ({ page }) => {
  await page.addInitScript((tbl) => {
    try {
      localStorage.setItem('sakura_welcome_seen', '1');
      sessionStorage.setItem('sakura_landing_dismissed', 'true');
      const docId = 'matrixdoc';
      localStorage.setItem('sakura_doc_v1_' + docId, JSON.stringify({
        nodes: [{ id: 1, depth: 0, text: 'Risks', parentId: null, isCheckbox: false, checked: false, note: '', tables: [tbl], tags: [], styles: {} }],
        nextId: 2, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'Matrix', author: ''
      }));
      localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: docId, title: 'Matrix', updatedAt: Date.now() }]));
      localStorage.setItem('sakura_current_doc_v1', docId);
      localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: [docId], pinned: [], active: docId }));
    } catch { /* storage unavailable */ }
  }, RISKS);
});

test('Show as › Matrix tints level cells, leaves free text plain and adds a legend', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => { if (!KNOWN_NOISE.test(err.message)) errors.push(err.message); });
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('file://' + indexPath);
  await page.locator('.node-table-line').click({ button: 'right', position: { x: 5, y: 5 } });
  await page.locator('.sb-context-menu').getByText('Show as', { exact: true }).hover();
  await page.locator('.sb-context-submenu').getByText('Matrix', { exact: true }).click();

  const cells = await page.locator('.pv-matrix-table tbody tr').evaluateAll((rows) => rows.map((r) =>
    [...(r as HTMLTableRowElement).cells].map((c) => c.getAttribute('data-mx') || '')));
  expect(cells).toEqual([
    ['', 'red', 'orange', ''],
    ['', 'green', 'red', ''],
    ['', 'orange', 'green', '']
  ]);
  const legend = await page.locator('.pv-mx-key').evaluateAll((els) => els.map((e) => e.textContent));
  expect(legend).toEqual(['High2', 'Medium2', 'Low2']);
  // @ts-expect-error -- bare global from index.html
  expect(await page.evaluate(() => nodes[0].tables[0])).toContain('data-table-display="matrix"');
  // Back to a table: the colours go.
  await page.locator('.node-table-line').click({ button: 'right', position: { x: 5, y: 5 } });
  await page.locator('.sb-context-menu').getByText('Show as', { exact: true }).hover();
  await page.locator('.sb-context-submenu').getByText('Table', { exact: true }).click();
  await expect(page.locator('.node-table-line td[data-mx]')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a RACI chart from Markdown shows as a matrix with the letters spelled out', async ({ page }) => {
  await page.goto('file://' + indexPath);
  await page.waitForFunction(() => typeof (window as unknown as { importMarkdownText?: unknown }).importMarkdownText === 'function');
  await page.evaluate(() => (window as any).importMarkdownText('# Plan\n\n- Who does what\n\n<!-- show as: RACI -->\n| Task | Ana | Raj |\n| --- | --- | --- |\n| Scope | A | R |\n| Build | C | A/R |\n| Launch | A | R |\n', 'plan.md'));
  await expect(page.locator('.pv-matrix td[data-mx]')).toHaveCount(6);
  const legend = await page.locator('.pv-mx-key').evaluateAll((els) => els.map((e) => e.textContent));
  // Role order (A, R, S, C, I), a combined cell after its strongest letter -- not first-seen order.
  expect(legend).toEqual(['AAccountable', 'A/RAccountable and Responsible', 'RResponsible', 'CConsulted']);
});
