import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// Editing a table looks like the table as shown (owner 2026-12-18: "make the default table
// rendering as the default view for edit as well"): the same rules and quiet header; faint column
// lines only while the pointer is over it; an outline on the cell being typed in.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); } catch { /* storage unavailable */ } });
  await page.setViewportSize({ width: 1100, height: 600 });
  await page.goto('file://' + indexPath);
  await page.waitForFunction('typeof render === "function"');
  await page.evaluate(() => (window as any).eval(`nodes=[normalizeNode({id:1,depth:0,text:'Areas',parentId:null,isCheckbox:false,checked:false,note:'',tags:[],styles:{},tables:['<table><thead><tr><th>Area</th><th>Change</th></tr></thead><tbody><tr><td>Pricing</td><td>Fee</td></tr><tr><td>Webshop</td><td>Show it</td></tr></tbody></table>']})]; rebuildParentIds(); nextId=2; render();`));
});

const look = (page) => page.evaluate(() => {
  const t = document.querySelector('#editor-pane .node-table-line table')!;
  const td = t.querySelector('tbody td')!, th = t.querySelector('th')!;
  const r = t.getBoundingClientRect(), c = td.getBoundingClientRect();
  return { tdLeft: getComputedStyle(td).borderLeftColor, thBg: getComputedStyle(th).backgroundColor, thColor: getComputedStyle(th).color, w: Math.round(r.width), h: Math.round(r.height), cellX: Math.round(c.left), cellY: Math.round(c.top) };
});

test('clicking into a table keeps its look and layout; column lines show only on hover', async ({ page }) => {
  const view = await look(page);
  await page.locator('#editor-pane td', { hasText: 'Pricing' }).click();
  await expect(page.locator('.node-table-line.editing')).toHaveCount(1);
  await page.mouse.move(5, 5);
  const edit = await look(page);
  expect(edit.tdLeft).toBe(view.tdLeft);
  // No tint on the headings: the page's own colour, solid because they stay in view over the rows
  // while a long table is edited.
  expect(view.thBg).toBe('rgba(0, 0, 0, 0)');
  expect(edit.thBg).toBe(await page.evaluate(() => getComputedStyle(document.getElementById('editor-pane')!).backgroundColor));
  expect(edit.thColor).toBe(view.thColor);
  for (const k of ['w', 'h', 'cellX', 'cellY'] as const) expect(Math.abs(edit[k] - view[k])).toBeLessThanOrEqual(1);
  const focused = await page.evaluate(() => getComputedStyle(document.activeElement as Element).boxShadow);
  expect(focused).not.toBe('none');
  await page.locator('#editor-pane td', { hasText: 'Webshop' }).hover();
  expect((await look(page)).tdLeft).not.toBe(view.tdLeft);
});
