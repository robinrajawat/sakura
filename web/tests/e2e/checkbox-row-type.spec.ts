import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// Checkbox as a row type (owner 2026-12-15): the box takes the dot's place, as in Google Docs and
// Notion; in a numbered list a checkbox row shows its box and the numbering skips it (1, ☐, 2);
// a checkbox row with rows under it folds with a chevron left of its box.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

async function open(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('sakura_welcome_seen', '1');
    sessionStorage.setItem('sakura_landing_dismissed', 'true');
  });
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto('file://' + indexPath);
  await page.waitForFunction('typeof render === "function" && typeof nodes !== "undefined"');
  await page.evaluate(() => { document.getElementById('sakura-landing-overlay')?.remove(); document.getElementById('welcome-overlay')?.remove(); });
  await page.evaluate(() => (window as any).eval(`
    const n = (id, depth, text, cb) => normalizeNode({ id, depth, text, parentId: null, isCheckbox: !!cb, checked: false, note: '', tags: [], styles: {} });
    nodes = [n(1, 0, 'Steps'), n(2, 1, 'First'), n(3, 1, 'Check it', 1), n(4, 1, 'Second'), n(5, 0, 'Tasks', 1), n(6, 1, 'Sub task', 1), n(7, 0, 'Plain')];
    nodes[0].numbered = true;
    rebuildParentIds(); nextId = 8; collapsedIds = new Set(); selectedId = null; multiSelectedIds = []; editingId = null; render();`));
}
const row = (page: Page, id: number) => page.locator(`.node-row[data-id="${id}"]`);

test('a checkbox row shows its box and no dot; other rows keep their dot', async ({ page }) => {
  await open(page);
  await expect(row(page, 6).locator('.node-cb')).toHaveCount(1);
  await expect(row(page, 6).locator('.node-dot, .fold-dot')).toHaveCount(0);
  await expect(row(page, 7).locator('.node-dot')).toHaveCount(1);
  await expect(row(page, 7).locator('.node-cb')).toHaveCount(0);
});

test('in a numbered list a checkbox row is skipped: 1, box, 2', async ({ page }) => {
  await open(page);
  const nums = await page.evaluate(() => [2, 3, 4].map((id) => (document.querySelector(`.node-row[data-id="${id}"] .is-num`) as HTMLElement | null)?.dataset.num || ''));
  expect(nums).toEqual(['1.', '', '2.']);
  await expect(row(page, 3)).toHaveClass(/cb-in-num/);
  // The words of all three rows start at the same place.
  const lefts = await page.evaluate(() => [2, 3, 4].map((id) => Math.round(document.querySelector(`.node-row[data-id="${id}"] .node-label`)!.getBoundingClientRect().left)));
  expect(Math.max(...lefts) - Math.min(...lefts)).toBeLessThanOrEqual(1);
});

test('a checkbox row with rows under it folds with its chevron; its box still ticks', async ({ page }) => {
  await open(page);
  await row(page, 5).locator('.node-label').hover();
  await row(page, 5).locator('.fold-chev').click();
  expect(await page.evaluate(() => Array.from((window as any).eval('collapsedIds')))).toEqual([5]);
  await expect(row(page, 6)).toHaveCount(0);
  await row(page, 5).locator('.fold-chev').click();
  await expect(row(page, 6)).toHaveCount(1);
  await row(page, 6).locator('.node-cb').click();
  expect(await page.evaluate(() => (window as any).eval('nodes[5].checked'))).toBe(true);
});
