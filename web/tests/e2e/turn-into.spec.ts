import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// Turn into (owner 2026-12-18: "basic editing has to follow standard practices"): a row's text
// style (Body text, Heading 1–3) and list kind (bulleted, numbered, checkbox) can be chosen with
// the mouse — the floating bar's Text ▾ and the right-click menu's Turn into › — and by typing
// # , - , [ ] at the start of a row, or with Ctrl/Cmd+Shift+8 / 9, as in Google Docs and Notion.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); } catch { /* storage unavailable */ } });
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.goto('file://' + indexPath);
  await page.waitForFunction('typeof render === "function"');
  await page.evaluate(() => (window as any).eval(`
    const n = (id, depth, text) => ({ id, depth, text, parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {} });
    nodes = [n(1, 0, 'Plan the cutover'), n(2, 0, 'Freeze changes'), n(3, 0, 'Load data'), n(4, 0, 'Go live')].map(normalizeNode);
    rebuildParentIds(); nextId = 5; collapsedIds = new Set(); selectedId = null; editingId = null; undoStack = []; render();`));
});

const state = (page) => page.evaluate(() => (window as any).eval('nodes.map(n => [n.text, n.styles.heading || 0, n.isCheckbox ? (n.checked ? "x" : "cb") : n.numberedItem ? "num" : "bul"])'));
const select = (page, ids: number[]) => page.evaluate((ids) => (window as any).eval(`selectedId = ${ids[0]}; multiSelectedIds = ${JSON.stringify(ids)}; selectionAnchorId = ${ids[0]}; selectAllMode = false; render(); updateSelectionFmtPopover();`), ids);

async function editRow(page, id: number) {
  await page.locator(`.node-row[data-id="${id}"] .node-label`).click();
  await expect(page.locator('.node-input')).toBeVisible();
}

test('the floating bar has Text ▾ for a row: picking Heading 2 makes it a heading', async ({ page }) => {
  await editRow(page, 1);
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  const bar = page.locator('#selection-fmt-popover');
  await expect(bar).toHaveClass(/open/);
  await expect(page.locator('#sfmt-turn')).toBeVisible();
  await expect(page.locator('#sfmt-turn')).toContainText('Text');
  await page.locator('#sfmt-turn').click();
  await expect(page.locator('#sfmt-swatches [data-sw="h2"]')).toBeVisible();
  await expect(page.locator('#sfmt-swatches [data-sw="h0"]')).toHaveClass(/active/);
  await expect(page.locator('#sfmt-swatches [data-sw="bulleted"]')).toHaveClass(/active/);
  await page.screenshot({ path: test.info().outputPath('bar-turn-into.png') });
  await page.locator('#sfmt-swatches [data-sw="h2"]').click();
  expect((await state(page))[0]).toEqual(['Plan the cutover', 2, 'bul']);
  // still editing the same row
  await expect(page.locator(`.node-row[data-id="1"] .node-input`)).toBeVisible();
  // Ctrl/Cmd+Z takes it back
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${MOD}+z`);
  expect((await state(page))[0]).toEqual(['Plan the cutover', 0, 'bul']);
});

test('Text ▾ over several selected rows numbers them all; it is not in notes', async ({ page }) => {
  await select(page, [2, 3, 4]);
  await expect(page.locator('#selection-fmt-popover')).toHaveClass(/open/);
  await page.locator('#sfmt-turn').click();
  await page.locator('#sfmt-swatches [data-sw="numbered"]').click();
  expect((await state(page)).map((r) => r[2])).toEqual(['bul', 'num', 'num', 'num']);
  await expect(page.locator('.node-row[data-id="4"] .is-num')).toHaveAttribute('data-num', '3.');
  // the same choice again gives the rows back their dots, as in Google Docs
  await select(page, [2, 3, 4]);
  await page.locator('#sfmt-turn').click();
  await expect(page.locator('#sfmt-swatches [data-sw="numbered"]')).toHaveClass(/active/);
  await page.locator('#sfmt-swatches [data-sw="numbered"]').click();
  expect((await state(page)).map((r) => r[2])).toEqual(['bul', 'bul', 'bul', 'bul']);
  // In a note the bar has no Text ▾ (it is about whole rows).
  await page.evaluate(() => (window as any).eval('updateSelectionFmtButtonStates.call(null); _selectionFmtEditorId = "note-x"; updateSelectionFmtButtonStates();'));
  await expect(page.locator('#sfmt-turn')).toBeHidden();
});

test('right-click → More → Turn into › sets a heading and a checkbox, current ones ticked', async ({ page }) => {
  await page.locator('.node-row[data-id="2"]').click({ button: 'right' });
  // The menu is one quick row; Turn into › leads More's flyouts, before Insert › and Row ›.
  await page.locator('#context-more-toggle').click();
  const turn = page.locator('#context-menu [data-flyout="turn-into"]');
  expect(await page.locator('#context-more-panel [data-flyout]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.flyout))).toEqual(['turn-into', 'insert', 'row']);
  await expect(turn).toBeVisible();
  await turn.hover();
  const sub = page.locator('.sb-context-submenu');
  await expect(sub.locator('[data-turn="h0"]')).toHaveAttribute('aria-checked', 'true');
  await expect(sub.locator('[data-turn="bulleted"]')).toHaveAttribute('aria-checked', 'true');
  await page.screenshot({ path: test.info().outputPath('menu-turn-into.png') });
  await sub.locator('[data-turn="h1"]').click();
  expect((await state(page))[1]).toEqual(['Freeze changes', 1, 'bul']);
  await page.locator('.node-row[data-id="2"]').click({ button: 'right' });
  await page.locator('#context-more-toggle').click();
  await page.locator('#context-menu [data-flyout="turn-into"]').hover();
  await expect(page.locator('.sb-context-submenu [data-turn="h1"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('.sb-context-submenu [data-turn="checkbox"]').click();
  expect((await state(page))[1]).toEqual(['Freeze changes', 1, 'cb']);
  // Numbered list now lives only in Turn into, not in Row ›
  await page.locator('.node-row[data-id="2"]').click({ button: 'right' });
  await page.locator('#context-more-toggle').click();
  await page.locator('#context-more-panel [data-flyout="row"]').hover();
  await expect(page.locator('.sb-context-submenu [data-action="numbered"]')).toHaveCount(0);
});

test('typing # , ## , - and [ ] at the start formats the row; Ctrl/Cmd+Z keeps them as text', async ({ page }) => {
  await editRow(page, 1);
  await page.keyboard.press('Home');
  await page.keyboard.type('## ');
  expect((await state(page))[0]).toEqual(['Plan the cutover', 2, 'bul']);
  await expect(page.locator('.node-row[data-id="1"] .node-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${MOD}+z`);
  expect((await state(page))[0]).toEqual(['## Plan the cutover', 0, 'bul']);

  await editRow(page, 3);
  await page.keyboard.press('Home');
  await page.keyboard.type('[ ] ');
  expect((await state(page))[2]).toEqual(['Load data', 0, 'cb']);
  await page.keyboard.type('x');
  await page.keyboard.press('Escape');
  expect((await state(page))[2]).toEqual(['xLoad data', 0, 'cb']);

  await editRow(page, 4);
  await page.keyboard.press('Home');
  await page.keyboard.type('[x] ');
  expect((await state(page))[3]).toEqual(['Go live', 0, 'x']);
  await page.keyboard.press('Escape');

  // "- " turns a checkbox row back into a bulleted one
  await editRow(page, 3);
  await page.keyboard.press('Home');
  await page.keyboard.type('- ');
  expect((await state(page))[2]).toEqual(['xLoad data', 0, 'bul']);
  await page.keyboard.press('Escape');

  // a marker typed anywhere but the start stays text
  await editRow(page, 2);
  await page.keyboard.press('End');
  await page.keyboard.type(' # - [ ] ok');
  await page.keyboard.press('Escape');
  expect((await state(page))[1]).toEqual(['Freeze changes # - [ ] ok', 0, 'bul']);
});

test('Ctrl/Cmd+Shift+9 makes a checkbox and Ctrl/Cmd+Shift+8 a bulleted row again', async ({ page }) => {
  await editRow(page, 2);
  await page.keyboard.press(`${MOD}+Shift+9`);
  expect((await state(page))[1]).toEqual(['Freeze changes', 0, 'cb']);
  await expect(page.locator('.node-row[data-id="2"] .node-input')).toBeVisible();
  await page.keyboard.press(`${MOD}+Shift+7`);
  await page.keyboard.press('Escape');
  await page.locator('.node-row[data-id="2"] .node-label').click();
  await page.keyboard.press('Escape');
  await select(page, [2]);
  await page.keyboard.press(`${MOD}+Shift+8`);
  expect((await state(page))[1]).toEqual(['Freeze changes', 0, 'bul']);
});
