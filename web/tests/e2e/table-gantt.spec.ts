import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Show as › Timeline › Gantt: Task | Start | End (or a Duration) rows as bars on one shared time
// axis -- done / in progress / upcoming against today, a one-day row as a milestone diamond, rows
// without dates listed under the chart. Column detection and layout: src/utils/gantt.ts.

const KNOWN_NOISE = /ServiceWorker|cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|embed\.diagrams\.net|CORS policy|Failed to load resource|net::ERR/i;
const GANTT = '<table><thead><tr><th>Task</th><th>Owner</th><th>Start</th><th>End</th></tr></thead><tbody>'
  + '<tr><td>Discovery</td><td>Ana</td><td>2001-01-10</td><td>2001-02-01</td></tr>'
  + '<tr><td>Build</td><td>Raj</td><td>2001-02-01</td><td>2099-06-30</td></tr>'
  + '<tr><td>Launch</td><td>Mo</td><td>2099-07-01</td><td>2099-07-01</td></tr>'
  + '<tr><td>Retro</td><td>Ana</td><td>TBD</td><td></td></tr></tbody></table>';

test.beforeEach(async ({ page }) => {
  await page.addInitScript((tbl) => {
    try {
      localStorage.setItem('sakura_welcome_seen', '1');
      sessionStorage.setItem('sakura_landing_dismissed', 'true');
      const docId = 'ganttdoc';
      localStorage.setItem('sakura_doc_v1_' + docId, JSON.stringify({
        nodes: [{ id: 1, depth: 0, text: 'Plan', parentId: null, isCheckbox: false, checked: false, note: '', tables: [tbl], tags: [], styles: {} }],
        nextId: 2, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'Gantt', author: ''
      }));
      localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: docId, title: 'Gantt', updatedAt: Date.now() }]));
      localStorage.setItem('sakura_current_doc_v1', docId);
      localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: [docId], pinned: [], active: docId }));
    } catch { /* storage unavailable */ }
  }, GANTT);
});

test('Show as › Gantt draws bars on a shared axis with phases, a milestone and today', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => { if (!KNOWN_NOISE.test(err.message)) errors.push(err.message); });
  await page.setViewportSize({ width: 1200, height: 800 });
  await page.goto('file://' + indexPath);
  await page.locator('.node-table-line').click({ button: 'right', position: { x: 5, y: 5 } });
  await page.locator('.sb-context-menu').getByText('Show as', { exact: true }).hover();
  const sub = page.locator('.sb-context-submenu');
  // Vertical / Horizontal need one date column; this table has two, so only Gantt fits.
  await expect(sub.locator('.sb-context-item', { hasText: 'Gantt' })).toBeEnabled();
  await sub.getByText('Gantt', { exact: true }).click();

  const rows = await page.locator('.pv-gantt .pv-gantt-row:not(.pv-gantt-axis)').evaluateAll((els) => els.map((e) => [
    e.querySelector('.pv-gantt-name')?.textContent,
    e.querySelector('.pv-gantt-detail')?.textContent,
    e.className.replace('pv-gantt-row', '').trim()
  ]));
  expect(rows).toEqual([
    ['Discovery', 'Ana', 'done'],
    ['Build', 'Raj', 'active'],
    ['Launch', 'Mo', 'upcoming milestone']
  ]);
  await expect(page.locator('.pv-gantt-milestone')).toHaveCount(1);
  await expect(page.locator('.pv-gantt-axis .pv-gantt-tick').first()).toBeVisible();
  await expect(page.locator('.pv-gantt-today')).toHaveCount(3);
  await expect(page.locator('.pv-gantt-undated')).toHaveText('Not on the chart (no dates): Retro');
  // Bars line up: Build starts where Discovery ends (a short bar keeps a 4px minimum width), and
  // Launch sits at the far right.
  const box = async (sel: string) => (await page.locator(sel).boundingBox())!;
  const disc = await box('.pv-gantt-row.done .pv-gantt-bar');
  const build = await box('.pv-gantt-row.active .pv-gantt-bar');
  expect(Math.abs(build.x - disc.x)).toBeLessThan(5);
  const track = await box('.pv-gantt-row.active .pv-gantt-track');
  const ms = await box('.pv-gantt-milestone');
  expect(track.x + track.width - (ms.x + ms.width / 2)).toBeLessThan(8);
  // No sideways scroll: axis labels, the end milestone and long task names all stay inside the chart,
  // at a wide and a narrow width.
  const overflow = () => page.locator('.pv-gantt').evaluate((g) => {
    const fig = g.closest('.pv-table-figure') as HTMLElement;
    return fig.scrollWidth - fig.clientWidth;
  });
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 800, height: 800 });
  expect(await overflow()).toBeLessThanOrEqual(0);
  // @ts-expect-error -- bare global from index.html
  expect(await page.evaluate(() => nodes[0].tables[0])).toContain('data-table-display="gantt"');
  expect(errors).toEqual([]);
});

test('Gantt is greyed out with the reason for a table without start and end dates', async ({ page }) => {
  await page.goto('file://' + indexPath);
  const r = await page.evaluate(() => {
    const d = document.createElement('div');
    d.innerHTML = '<table><tr><th>Task</th><th>Start</th></tr><tr><td>A</td><td>2026-10-01</td></tr><tr><td>B</td><td>2026-10-05</td></tr></table>';
    const item = (window as any).buildChartFeatureItems(d.querySelector('table'), () => {}).find((i: any) => i.label === 'Show as').submenu.find((i: any) => i.label === 'Gantt');
    return { disabled: item.disabled, title: item.title };
  });
  expect(r).toEqual({ disabled: true, title: 'A Gantt needs an end date or a duration column (e.g. End, or Duration: 5 days).' });
});
