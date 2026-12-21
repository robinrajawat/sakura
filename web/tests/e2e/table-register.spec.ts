import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Show as › Register (owner 2026-12-21): a requirements table read top to bottom, each row a
// full-width block (ID · title, main text, labelled notes), group rows as small headings.

const KNOWN_NOISE = /ServiceWorker|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|embed\.diagrams\.net|CORS policy|Failed to load resource|net::ERR/i;
const T = '<table><tr><th>#</th><th>Requirement</th><th>What it means</th><th>Workshop notes</th></tr>'
  + '<tr><td><b>A</b></td><td><b>Getting to the delivery</b></td><td>–</td><td></td></tr>'
  + '<tr><td>DN-01</td><td>Deliveries to receive</td><td>The customer sees the deliveries waiting.</td><td></td></tr>'
  + '<tr><td>DN-02</td><td>Open a delivery from the label</td><td>The QR opens that delivery note.</td><td><b>Workshop 2:</b> agreed, web and app both.</td></tr>'
  + '<tr><td>B</td><td>RECEIVING</td><td></td><td></td></tr>'
  + '<tr><td>DN-04</td><td>Receive line by line</td><td>Each line is marked received.</td><td>Serial numbers? Ask the warehouse.</td></tr></table>';

test.beforeEach(async ({ page }) => {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('sakura_welcome_seen', '1');
      sessionStorage.setItem('sakura_landing_dismissed', 'true');
      const docId = 'rgdoc';
      localStorage.setItem('sakura_doc_v1_' + docId, JSON.stringify({
        nodes: [{ id: 1, depth: 0, text: 'Requirements', parentId: null, isCheckbox: false, checked: false, note: '', tables: [t], tags: [], styles: {} }],
        nextId: 2, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'RG', author: ''
      }));
      localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: docId, title: 'RG', updatedAt: Date.now() }]));
      localStorage.setItem('sakura_current_doc_v1', docId);
      localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: [docId], pinned: [], active: docId }));
    } catch { /* storage unavailable */ }
  }, T);
});

async function showAs(page: import('@playwright/test').Page, name: string) {
  await page.locator('.node-table-line').first().click({ button: 'right', position: { x: 5, y: 5 } });
  await page.locator('.sb-context-menu').getByText('Show as', { exact: true }).hover();
  await page.locator('.sb-context-submenu').getByText(name, { exact: true }).click();
}

test('Show as › Register: groups as headings, each requirement a block with its notes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => { if (!KNOWN_NOISE.test(err.message)) errors.push(err.message); });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('file://' + indexPath);
  await expect(page.locator('.pv-register')).toHaveCount(0);
  await showAs(page, 'Register');

  const reg = page.locator('.pv-register');
  await expect(reg.locator('.pv-rg-group')).toHaveText(['A·Getting to the delivery', 'B·RECEIVING']);
  const items = reg.locator('.pv-rg-item');
  await expect(items.locator('.pv-rg-id')).toHaveText(['DN-01', 'DN-02', 'DN-04']);
  await expect(items.locator('.pv-rg-title')).toHaveText(['Deliveries to receive', 'Open a delivery from the label', 'Receive line by line']);
  await expect(items.nth(1).locator('.pv-rg-body')).toHaveText('The QR opens that delivery note.');
  // Later columns are labelled notes, formatting kept; an empty one is left out.
  await expect(items.first().locator('.pv-rg-note')).toHaveCount(0);
  await expect(items.nth(1).locator('.pv-rg-label')).toHaveText('Workshop notes');
  await expect(items.nth(1).locator('.pv-rg-note-text b')).toHaveText('Workshop 2:');
  // In order, top to bottom: B's heading sits between DN-02 and DN-04.
  const top = (l: import('@playwright/test').Locator) => l.evaluate((e) => e.getBoundingClientRect().top);
  const [t2, tb, t4] = [await top(items.nth(1)), await top(reg.locator('.pv-rg-group').nth(1)), await top(items.nth(2))];
  expect(t2 < tb && tb < t4).toBe(true);
  // @ts-expect-error -- bare global from index.html
  expect(await page.evaluate(() => nodes[0].tables[0])).toContain('data-table-display="register"');

  await showAs(page, 'Table');
  await expect(page.locator('.pv-register')).toHaveCount(0);
  await expect(page.locator('.node-table-line table')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('Register: an unfinished item with only an ID and title stays an item', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('file://' + indexPath);
  await page.evaluate(() => {
    // @ts-expect-error -- bare globals from index.html
    nodes[0].tables[0] = nodes[0].tables[0].replace('</table>', '<tr><td>DN-05</td><td>Returns</td><td></td><td></td></tr></table>'); render();
  });
  await showAs(page, 'Register');
  // Bold (A) and capitals (B) make headings; DN-05 is plain, so it stays a requirement.
  await expect(page.locator('.pv-rg-group .pv-rg-id')).toHaveText(['A', 'B']);
  await expect(page.locator('.pv-rg-item .pv-rg-id')).toHaveText(['DN-01', 'DN-02', 'DN-04', 'DN-05']);
});

test('Register: short columns as a detail line; double-click edits the table, then it shows as Register again', async ({ page }) => {
  const R = '<table data-table-display="register"><tr><th>Risk</th><th>Title</th><th>Impact</th><th>Owner</th><th>Mitigation</th></tr>'
    + '<tr><td>R-1</td><td>Customer has no app</td><td>High</td><td>Jann</td><td>Web fallback for every QR code.</td></tr>'
    + '<tr><td>R-2</td><td>Serial numbers missing</td><td>Medium</td><td></td><td>Ask the warehouse.</td></tr></table>';
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('file://' + indexPath);
  // @ts-expect-error -- bare globals from index.html
  await page.evaluate((t) => { nodes[0].tables[0] = t; render(); }, R);
  const items = page.locator('.pv-register .pv-rg-item');
  await expect(items.first().locator('.pv-rg-meta-label')).toHaveText(['Impact', 'Owner']);
  await expect(items.first().locator('.pv-rg-meta')).toContainText('High');
  await expect(items.first().locator('.pv-rg-body')).toHaveText('Web fallback for every QR code.');
  // An empty detail is left out.
  await expect(items.nth(1).locator('.pv-rg-meta-label')).toHaveText(['Impact']);

  await page.locator('.pv-register').dblclick();
  await expect(page.locator('.node-table-line.editing table td').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await page.mouse.click(5, 5);
  await expect(page.locator('.pv-register')).toHaveCount(1);
});
