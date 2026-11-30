import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Phone audit (2026-11-30): finger-sized top-line buttons and menu rows, no stray selection tint on
// the first row, and Settings fitting a 320px phone.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sakura_welcome_seen', '1');
    sessionStorage.setItem('sakura_landing_dismissed', 'true');
    const n = (id: number, text: string) =>
      ({ id, depth: 0, text, parentId: null, isCheckbox: false, checked: false, note: '', tables: [], images: [], tags: [], styles: {} });
    localStorage.setItem('sakura_doc_v1_p', JSON.stringify({ nodes: [n(1, 'First'), n(2, 'Second')], nextId: 3, collapsed: [], title: 'Polish' }));
    localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: 'p', title: 'Polish', updatedAt: 1 }]));
    localStorage.setItem('sakura_current_doc_v1', 'p');
  });
  await page.goto('file://' + indexPath);
  await page.waitForFunction(() => typeof (window as unknown as { createDoc?: unknown }).createDoc === 'function');
  await expect(page.locator('#editor-pane')).toContainText('Second');
});

const box = (page: import('@playwright/test').Page, sel: string) =>
  page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { w: r.width, h: r.height, right: r.right }; });

test('top-line buttons and the document menu rows are finger-sized', async ({ page }) => {
  for (const sel of ['#phone-menu-btn', '#doc-help-btn', '#phone-doc-menu-btn', '#doc-share-chip']) {
    expect((await box(page, sel)).h, sel).toBeGreaterThanOrEqual(40);
  }
  await page.locator('#phone-doc-menu-btn').tap();
  const items = page.locator('.sb-context-menu .sb-context-item');
  await expect(items.first()).toBeVisible();
  for (const h of await items.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) expect(h).toBeGreaterThanOrEqual(44);
});

test('the row selected when a document opens is not tinted; the row being typed in is', async ({ page }) => {
  const first = page.locator('.node-row', { hasText: 'First' }).first();
  await expect(first).toHaveClass(/primary-selection/);
  expect(await first.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  await first.locator('.node-label').tap();
  await expect(page.locator('#phone-edit-bar')).toBeVisible();
  expect(await page.locator('.node-row:has(.node-input)').evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
});

test('Settings fits a 320px phone: no card past the edge, the title clear of the search box', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.locator('#phone-menu-btn').tap();
  await page.locator('#rail-settings-btn').tap();
  await expect(page.locator('#settings-panel')).toHaveClass(/open/);
  const over = await page.locator('#settings-panel .settings-section').evaluateAll((els) =>
    els.filter((e) => (e as HTMLElement).offsetParent && e.getBoundingClientRect().right > window.innerWidth + 0.5).length);
  expect(over).toBe(0);
  const title = await box(page, '#settings-header .settings-header-title h3');
  const search = await page.locator('#settings-search-wrap').evaluate((e) => e.getBoundingClientRect().left);
  expect(search).toBeGreaterThan(title.right);
});
