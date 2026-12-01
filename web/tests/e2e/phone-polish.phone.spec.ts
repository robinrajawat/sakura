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

// Second audit PR: Settings and Help show their sections as a row of labelled tabs, and search
// opens a screen of its own with Cancel.
test('Settings and Help show their sections as labelled tabs; Help hides AI', async ({ page }) => {
  await page.locator('#phone-menu-btn').tap();
  await page.locator('#rail-settings-btn').tap();
  const docs = page.locator('#settings-rail [data-cat="documents"]');
  await expect(docs.locator('span')).toBeVisible();
  const [g, d] = await Promise.all([page.locator('#settings-rail [data-cat="general"]'), docs].map((l) => l.boundingBox()));
  expect(Math.abs(g!.y - d!.y)).toBeLessThan(2); // side by side, not stacked
  await docs.tap();
  await expect(docs).toHaveClass(/active/);
  await page.locator('#settings-close-btn, #settings-panel [aria-label*="Close"]').first().tap();
  await page.locator('#doc-help-btn').tap();
  await expect(page.locator('#help-rail [data-cat="writing"] span')).toBeVisible();
  await expect(page.locator('#help-rail [data-cat="ai"]')).toBeHidden();
});

test('search fills the screen; Cancel goes back to the drawer, a result to the document', async ({ page }) => {
  await page.locator('#phone-menu-btn').tap();
  await page.locator('#appbar-qa-slot').tap();
  const cancel = page.locator('#qa-phone-cancel');
  await expect(cancel).toBeVisible();
  // Nothing of the drawer shows through: the point under the box's middle-left is the search screen.
  const covered = await page.evaluate(() => { const e = document.elementFromPoint(40, 400); return !!e && !e.closest('#sidebar'); });
  expect(covered).toBe(true);
  await cancel.tap();
  await expect(page.locator('#global-search-wrap')).not.toHaveClass(/qa-open/);
  await expect(page.locator('html')).toHaveClass(/phone-drawer-open/);
  await page.locator('#appbar-qa-slot').tap();
  await page.keyboard.type('Second');
  await page.locator('#qa-results').getByText('Second').first().tap();
  await expect(page.locator('#global-search-wrap')).not.toHaveClass(/qa-open/);
  await expect(page.locator('html')).not.toHaveClass(/phone-drawer-open/);
});

// Third audit PR: the checkbox stays while typing; tables without saved widths fit their words;
// Help speaks to a phone.
test('a checkbox row keeps its box while typed in, and the box still ticks', async ({ page }) => {
  await page.evaluate(() => { (window as any).eval('nodes[0].isCheckbox=true; render();'); });
  const row = page.locator('.node-row', { hasText: 'First' }).first();
  const x = await row.locator('.node-label').evaluate((e) => e.getBoundingClientRect().left);
  await row.locator('.node-label').tap();
  await expect(page.locator('#phone-edit-bar')).toBeVisible();
  const editing = page.locator('.node-row:has(.node-input)');
  await expect(editing.locator('.node-cb')).toBeVisible();
  expect(Math.abs(await editing.locator('.node-input').evaluate((e) => e.getBoundingClientRect().left) - x)).toBeLessThan(3);
  await editing.locator('.node-cb').tap();
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[0].checked'))).toBe(true);
});

test('a table without saved widths keeps short cells on one line; one with saved widths keeps them', async ({ page }) => {
  await page.evaluate(() => {
    const auto = '<table><thead><tr><th>Vendor</th><th>Cost</th><th>Notes</th></tr></thead><tbody><tr><td>Value 0</td><td>Value 1</td><td>A much longer note about this vendor that goes on for a while to test wrapping</td></tr></tbody></table>';
    const fixed = '<table><colgroup><col style="width:80px"><col style="width:60px"></colgroup><tbody><tr><td>One</td><td>Two</td></tr></tbody></table>';
    (window as any).__t = [auto, fixed];
    (window as any).eval('nodes[0].tables=[window.__t[0]]; nodes[1].tables=[window.__t[1]]; render();');
  });
  const tables = page.locator('.node-table-line table');
  await expect(tables).toHaveCount(2);
  const cell = tables.nth(0).locator('td').nth(1);
  // "Value 1" on one line (the row is as tall as the long note, so count the text's own lines).
  expect(await cell.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getClientRects().length; })).toBe(1);
  expect(await tables.nth(0).locator('td').nth(2).evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(261);
  expect(Math.round(await tables.nth(1).locator('td').first().evaluate((e) => e.getBoundingClientRect().width))).toBe(80);
});

test('Help shows the phone sections and leaves out the keyboard ones', async ({ page }) => {
  await page.locator('#doc-help-btn').tap();
  await page.locator('#help-rail [data-cat="writing"]').tap();
  await expect(page.locator('#help-panel h4', { hasText: 'Rows on a phone' })).toBeVisible();
  for (const t of ['Formatting', 'Right-click']) await expect(page.locator('#help-panel h4', { hasText: new RegExp(`^${t}$`) })).toBeHidden();
  await page.locator('#help-rail [data-cat="objects"]').tap();
  await expect(page.locator('#help-panel h4', { hasText: 'Tables, pictures and diagrams on a phone' })).toBeVisible();
  await expect(page.locator('#help-panel h4', { hasText: 'Rows on a phone' })).toBeHidden();
});
