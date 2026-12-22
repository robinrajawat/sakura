import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Find (Ctrl/Cmd+F) also looks in what a row carries -- its tables, note, picture captions, threads
// and diagram titles (owner 2026-12-21). A match there lands on the row and opens that part;
// Replace changes row text only and says how many matches it left.

const KNOWN_NOISE = /ServiceWorker|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|embed\.diagrams\.net|CORS policy|Failed to load resource|net::ERR/i;
const TABLE = '<table><tr><th>ID</th><th>System</th></tr><tr><td>DN-01</td><td>Keycloak</td></tr></table>';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ table }) => {
    try {
      localStorage.setItem('sakura_welcome_seen', '1');
      sessionStorage.setItem('sakura_landing_dismissed', 'true');
      const n = (id: number, text: string, extra: object) => ({ id, depth: 0, text, parentId: null, isCheckbox: false, checked: false, note: '', tables: [], tags: [], styles: {}, ...extra });
      localStorage.setItem('sakura_doc_v1_fd', JSON.stringify({
        nodes: [n(1, 'Plan', { tables: [table] }), n(2, 'Invoice flow', {}), n(3, 'Reminders', { note: '<p>Send the invoice early</p>' })],
        nextId: 4, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'FD', author: ''
      }));
      localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: 'fd', title: 'FD', updatedAt: Date.now() }]));
      localStorage.setItem('sakura_current_doc_v1', 'fd');
      localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: ['fd'], pinned: [], active: 'fd' }));
    } catch { /* storage unavailable */ }
  }, { table: TABLE });
});

test('Find reaches into tables and notes, opens them, and Replace leaves them alone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => { if (!KNOWN_NOISE.test(err.message)) errors.push(err.message); });
  await page.goto('file://' + indexPath);
  await expect(page.locator('.node-table-line')).toHaveCount(1);
  // Fold the table away: Find has to open it again.
  await page.evaluate(() => { (window as any).eval('collapsedTableNodeIds.add(1); render()'); });
  await expect(page.locator('.node-table-line')).toHaveCount(0);

  await page.locator('.node-row').first().click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+f');
  await page.keyboard.type('keycloak');
  await expect(page.locator('#search-count')).toHaveText('1/1');
  await page.keyboard.press('Enter');
  await expect(page.locator('.node-table-line')).toHaveCount(1);
  // The word in the cell is marked (current match), not the row.
  const marks = () => page.evaluate(() => ['find-current', 'find-hit'].map((k) => [...((CSS as any).highlights.get(k) || [])].map((r: Range) => r.toString())));
  await expect.poll(marks).toEqual([['Keycloak'], []]);
  await expect(page.locator('.node-row[data-id="1"]')).not.toHaveClass(/search-current|search-match/);
  await expect(page.locator('.node-row.selected[data-id="1"], .node-row[data-id="1"].selected')).toHaveCount(1);

  // "invoice": one in row text, one in a note (closed until Find lands there).
  await page.locator('#search-input').fill('invoice');
  await expect(page.locator('#search-count')).toHaveText(/\/2$/);
  await page.keyboard.press('ControlOrMeta+h');
  await page.locator('#replace-input').fill('bill');
  await page.locator('#replace-all').click();
  await expect(page.locator('#toast')).toContainText('Replaced 1 match · 1 in notes, tables or threads left as is');
  const after = await page.evaluate(() => (window as any).eval('nodes.map(n=>[n.text,n.note])'));
  expect(after[1][0]).toBe('bill flow');
  expect(after[2][1]).toContain('invoice');

  // The note match is still found, and landing on it opens the note.
  await expect(page.locator('#search-count')).toHaveText('1/1');
  await page.locator('#search-input').press('Enter');
  await expect(page.locator('.node-note-line[data-node-id="3"]')).toBeVisible();
  await expect.poll(marks).toEqual([['invoice'], []]);
  // Closing Find clears the marks.
  await page.locator('#search-input').press('Escape');
  await expect.poll(marks).toEqual([[], []]);
  expect(errors).toEqual([]);
});
