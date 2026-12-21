import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Show as › Quadrant (owner 2026-12-21): a 2×2 from four list columns (a SWOT) or from items placed
// by two High / Low columns (Idea | Impact | Effort).

const KNOWN_NOISE = /ServiceWorker|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|embed\.diagrams\.net|CORS policy|Failed to load resource|net::ERR/i;
const SWOT = '<table><tr><th>Strengths</th><th>Weaknesses</th><th>Opportunities</th><th>Threats</th></tr>'
  + '<tr><td><b>Brand</b></td><td>Cost</td><td>EU market</td><td>New rival</td></tr><tr><td>Team</td><td></td><td>Partners</td><td>–</td></tr></table>';
const IE = '<table data-table-display="quadrant"><tr><th>Idea</th><th>Impact</th><th>Effort</th></tr>'
  + '<tr><td>QR to app</td><td>High</td><td>Low</td></tr><tr><td>New ERP</td><td>High</td><td>High</td></tr><tr><td>Logo</td><td>Low</td><td>Low</td></tr></table>';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ swot, ie }) => {
    try {
      localStorage.setItem('sakura_welcome_seen', '1');
      sessionStorage.setItem('sakura_landing_dismissed', 'true');
      const n = (id: number, text: string, t: string) => ({ id, depth: 0, text, parentId: null, isCheckbox: false, checked: false, note: '', tables: [t], tags: [], styles: {} });
      localStorage.setItem('sakura_doc_v1_qd', JSON.stringify({
        nodes: [n(1, 'SWOT', swot), n(2, 'Ideas', ie)],
        nextId: 3, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'QD', author: ''
      }));
      localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: 'qd', title: 'QD', updatedAt: Date.now() }]));
      localStorage.setItem('sakura_current_doc_v1', 'qd');
      localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: ['qd'], pinned: [], active: 'qd' }));
    } catch { /* storage unavailable */ }
  }, { swot: SWOT, ie: IE });
});

test('Show as › Quadrant: a SWOT as four lists, and ideas placed by impact and effort', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => { if (!KNOWN_NOISE.test(err.message)) errors.push(err.message); });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('file://' + indexPath);
  const first = page.locator('.node-table-line').first();
  await first.click({ button: 'right', position: { x: 5, y: 5 } });
  await page.locator('.sb-context-menu').getByText('Show as', { exact: true }).hover();
  await page.locator('.sb-context-submenu').getByText('Quadrant', { exact: true }).click();

  const swot = page.locator('.pv-quadrant').first();
  const cells = swot.locator('.pv-qd-cell');
  await expect(cells.locator('.pv-qd-title')).toHaveText(['Strengths', 'Weaknesses', 'Opportunities', 'Threats']);
  await expect(cells.nth(0).locator('li')).toHaveText(['Brand', 'Team']);
  await expect(cells.nth(0).locator('li b')).toHaveText('Brand');
  await expect(cells.nth(3).locator('li')).toHaveText(['New rival']);
  expect(await cells.evaluateAll((els) => els.map((e) => e.getAttribute('data-tone')))).toEqual(['green', 'orange', 'blue', 'red']);
  // 2×2: two cells per row.
  const tops = await cells.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(tops[0]).toBe(tops[1]); expect(tops[2]).toBe(tops[3]); expect(tops[2]).toBeGreaterThan(tops[0]);
  // @ts-expect-error -- bare global from index.html
  expect(await page.evaluate(() => nodes[0].tables[0])).toContain('data-table-display="quadrant"');

  const ideas = page.locator('.pv-quadrant.mode-placed');
  await expect(ideas.locator('.pv-qd-title')).toHaveText(['Quick wins', 'Big bets', 'Fill-ins', 'Time sinks']);
  await expect(ideas.locator('.pv-qd-cell').nth(0).locator('li')).toHaveText(['QR to app']);
  await expect(ideas.locator('.pv-qd-cell').nth(3).locator('.pv-qd-empty')).toHaveCount(1);
  await expect(ideas.locator('.pv-qd-y')).toContainText('Impact');
  await expect(ideas.locator('.pv-qd-x')).toContainText('Effort');
  expect(errors).toEqual([]);
});
