import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// Owner 2026-12-15: typing in a row, scrolling away and folding (or opening) something in another
// row made the screen jump back to the row being typed in. The caret stays in that row, but the
// screen stays where the person scrolled to.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

async function open(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('sakura_welcome_seen', '1');
    sessionStorage.setItem('sakura_landing_dismissed', 'true');
  });
  await page.setViewportSize({ width: 1200, height: 700 });
  await page.goto('file://' + indexPath);
  await page.waitForFunction('typeof render === "function" && typeof nodes !== "undefined"');
  await page.evaluate(() => { document.getElementById('sakura-landing-overlay')?.remove(); document.getElementById('welcome-overlay')?.remove(); });
  await page.evaluate(() => (window as any).eval(`
    const n = (id, depth, text) => normalizeNode({ id, depth, text, parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {} });
    nodes = []; for (let i = 1; i <= 60; i++) nodes.push(n(i, i === 51 ? 1 : 0, 'Row ' + i));
    rebuildParentIds(); nextId = 61; collapsedIds = new Set(); selectedId = null; multiSelectedIds = []; editingId = null; render();`));
}

test('folding a row far below the one being typed in keeps the screen where it is', async ({ page }) => {
  await open(page);
  await page.locator('.node-row[data-id="2"] .node-label').click();
  await page.keyboard.type('!');
  expect(await page.evaluate(() => (window as any).eval('editingId'))).toBe(2);
  const pane = page.locator('#editor-pane');
  await page.mouse.move(600, 400);
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(100);
  const before = await pane.evaluate((p) => p.scrollTop);
  expect(before).toBeGreaterThan(300);
  await page.locator('.node-row[data-id="50"] .fold-dot').click();
  expect(await page.evaluate(() => Array.from((window as any).eval('collapsedIds')))).toEqual([50]);
  await page.waitForTimeout(150);
  const after = await pane.evaluate((p) => p.scrollTop);
  expect(Math.abs(after - before)).toBeLessThan(40);
  // Still typing in row 2.
  expect(await page.evaluate(() => (window as any).eval('editingId'))).toBe(2);
});

test('Enter at the bottom of the screen still scrolls to the new row', async ({ page }) => {
  await open(page);
  const pane = page.locator('#editor-pane');
  // Type in the last row on screen, then press Enter until the new row is below the screen edge.
  const lastOnScreen = await page.evaluate(() => {
    const b = document.getElementById('editor-pane')!.getBoundingClientRect();
    const rows = Array.from(document.querySelectorAll('.node-row')) as HTMLElement[];
    return Number(rows.filter((r) => r.getBoundingClientRect().bottom <= b.bottom).pop()!.dataset.id);
  });
  await page.locator(`.node-row[data-id="${lastOnScreen}"] .node-label`).click();
  await page.keyboard.press('End');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Enter');
  const id = await page.evaluate(() => (window as any).eval('editingId'));
  const visible = await page.evaluate((rid) => {
    const b = document.getElementById('editor-pane')!.getBoundingClientRect();
    const r = document.querySelector(`.node-row[data-id="${rid}"]`)!.getBoundingClientRect();
    return r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
  }, id);
  expect(visible).toBe(true);
  void pane;
});
