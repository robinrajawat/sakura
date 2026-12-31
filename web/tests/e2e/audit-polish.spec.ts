import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// The last, smaller findings of the 2026-12-31 audit.
const run = (page: Page, code: string) => page.evaluate((c) => (window as unknown as { eval: (c: string) => unknown }).eval(c), code);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); });
  await page.goto('file://' + indexPath);
  await run(page, 'ensureDocumentForEditing()');
});

test('the @ list opens above the row when there is no room below it', async ({ page }) => {
  await run(page, `nodes = Array.from({ length: 60 }, (_, i) => normalizeNode({ id: i + 1, depth: 0, text: 'Row ' + (i + 1) })); nextId = 61; rebuildParentIds(); render();`);
  await page.locator('.node-row[data-id="40"] .node-label').click();
  await page.evaluate(() => document.querySelector('.node-row[data-id="40"]')!.scrollIntoView({ block: 'end' }));
  await page.keyboard.press('End');
  await page.keyboard.type(' @Row');
  const list = page.locator('#at-suggest');
  await expect(list).toHaveClass(/open/);
  const box = (await list.boundingBox())!, row = (await page.locator('.node-row[data-id="40"]').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(box.y + box.height <= row.y + 8 || box.y >= row.y + row.height - 8).toBe(true);
});

test('names with letters such as ø are one mention in To-Dos', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('sakura_todos_v1', JSON.stringify([{ id: 'a', text: 'Ask @Søren and @Łukasz today', createdAt: 1 }])));
  await run(page, 'window.sakuraTodosReloadFromStorage(); toggleTodosPanel()');
  await expect(page.locator('#todos-panel .todo-at')).toHaveText(['@Søren', '@Łukasz']);
});

test('status words on a light page have enough contrast, and N/A is not drawn as people', async ({ page }) => {
  await run(page, `setTheme('light'); nodes = [normalizeNode({ id: 1, depth: 0, text: 'T', tables: ['<table><tr><th>Item</th><th>Owner</th><th>Status</th></tr>' + [['a', 'N/A', 'In progress'], ['b', 'Ana', 'Blocked'], ['c', 'Raj', 'Done'], ['d', 'Mo', 'Open']].map((r) => '<tr><td>' + r.join('</td><td>') + '</td></tr>').join('') + '</table>'] })]; nextId = 2; render();`);
  await expect(page.locator('.tbl-status-pill')).toHaveCount(4);
  await expect(page.locator('.tbl-person')).toHaveText(['Ana', 'Raj', 'Mo']);
  const ratios = await page.evaluate(() => {
    const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const px = (...layers: string[]) => { cv.clearRect(0, 0, 1, 1); for (const l of layers) { cv.fillStyle = l; cv.fillRect(0, 0, 1, 1); } return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lum = (c: number[]) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    return [...document.querySelectorAll('.tbl-status-pill')].map((e) => {
      const a = lum(px(getComputedStyle(e).color)), b = lum(px(getComputedStyle(document.body).backgroundColor, getComputedStyle(e, '::before').backgroundColor));
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
  });
  for (const r of ratios) expect(r).toBeGreaterThanOrEqual(4.5);
});

test('every icon-only button on the page has a name', async ({ page }) => {
  const unnamed = await page.evaluate(() => [...document.querySelectorAll('button,[role="button"]')]
    .filter((b) => b.querySelector('svg') && !b.textContent!.trim() && !b.getAttribute('aria-label') && !b.getAttribute('aria-labelledby') && !b.getAttribute('title') && !b.closest('[aria-hidden="true"]'))
    .map((b) => b.id || b.className));
  expect(unnamed).toEqual([]);
});
