import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// The floating bar in a table cell (owner 2026-12-18: "we don't have popover in table cell editing?
// Like rewrite/formatting options?"): selected words in a cell get Bold, Italic, Underline, Strike,
// Clear and Rewrite; the formatting is saved with the table and shown in its display.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); } catch { /* storage unavailable */ } });
  await page.setViewportSize({ width: 1100, height: 600 });
  await page.goto('file://' + indexPath);
  await page.waitForFunction('typeof render === "function"');
  await page.evaluate(() => (window as any).eval(`nodes=[normalizeNode({id:1,depth:0,text:'Areas',parentId:null,isCheckbox:false,checked:false,note:'',tags:[],styles:{},tables:['<table><thead><tr><th>Area</th><th>Change</th></tr></thead><tbody><tr><td>Pricing setup work</td><td>Fee</td></tr></tbody></table>']}), normalizeNode({id:2,depth:0,text:'Next',parentId:null,isCheckbox:false,checked:false,note:'',tags:[],styles:{}})]; rebuildParentIds(); nextId=3; render();`));
});

test('selecting words in a cell shows the bar; Bold is saved with the table and shown after editing', async ({ page }) => {
  const cell = page.locator('#editor-pane td', { hasText: 'Pricing' });
  await cell.click();
  await cell.dblclick();
  const pop = page.locator('#selection-fmt-popover');
  await expect(pop).toHaveClass(/open/);
  await expect(pop).toHaveAttribute('data-cell', '');
  await expect(pop.locator('[data-cmd="bold"]')).toBeVisible();
  await expect(pop.locator('#sfmt-rewrite')).toBeVisible();
  await expect(pop.locator('#sfmt-colors')).toBeHidden();
  await expect(pop.locator('#sfmt-link')).toBeHidden();
  await pop.locator('[data-cmd="bold"]').click();
  await page.locator('.node-row[data-id="2"]').click();
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[0].tables[0]'))).toContain('<b>');
  const stored = await page.evaluate(() => (window as any).eval('nodes[0].tables[0]'));
  expect(stored).not.toContain('tbl-cell-fmt');
  await expect(page.locator('#editor-pane td b')).toHaveCount(1);
});

test("a row's own words keep the row's bar", async ({ page }) => {
  await page.locator('.node-row[data-id="2"] .node-label').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Shift+Home');
  const pop = page.locator('#selection-fmt-popover');
  await expect(pop).toHaveClass(/open/);
  expect(await pop.getAttribute('data-cell')).toBeNull();
});

test('Rewrite replaces the selected words in the cell and the table keeps them', async ({ page }) => {
  await page.evaluate(() => (window as any).eval("callAiRaw = async () => 'Fee setup'"));
  const cell = page.locator('#editor-pane td', { hasText: 'Pricing' });
  await cell.click();
  await cell.dblclick();
  await page.locator('#selection-fmt-popover #sfmt-rewrite').click();
  await expect(cell).toContainText('Pricing Fee setup work');
  await page.locator('.node-row[data-id="2"]').click();
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[0].tables[0]'))).toContain('Pricing Fee setup work');
});

// owner 2026-12-18: "When we don't have some of the functions not applicable in popover, you still
// see the separators" -- a divider shows only between two groups that both have buttons showing.
const strayDividers = (page) => page.evaluate(() => {
  const kids = [...document.querySelectorAll('#selection-fmt-popover .sfmt-main > *')].filter((c) => getComputedStyle(c).display !== 'none');
  const isSep = (c: Element) => [...c.classList].some((k) => k === 'sfmt-sep' || k.startsWith('sfmt-sep-'));
  const bad: number[] = [];
  kids.forEach((c, i) => { if (isSep(c) && (i === 0 || i === kids.length - 1 || isSep(kids[i - 1]))) bad.push(i); });
  return { bad, shown: kids.map((c) => (isSep(c) ? '|' : (c as HTMLElement).dataset.cmd || c.id)).join(' ') };
});

test('no stray dividers in the bar: in a cell, a row, several rows, and with AI off', async ({ page }) => {
  const pop = page.locator('#selection-fmt-popover');
  const cell = page.locator('#editor-pane td', { hasText: 'Pricing' });
  await cell.click(); await cell.dblclick();
  await expect(pop).toHaveClass(/open/);
  expect((await strayDividers(page)).bad).toEqual([]);
  expect((await strayDividers(page)).shown).toBe('bold italic underline strikeThrough | clear | rewrite');
  // A row's words.
  await page.locator('.node-row[data-id="2"] .node-label').click();
  await page.keyboard.press('End'); await page.keyboard.press('Shift+Home');
  await expect(pop).toHaveClass(/open/);
  expect((await strayDividers(page)).bad).toEqual([]);
  // AI off: Rewrite goes, and its divider with it.
  await page.keyboard.press('End');
  await expect(pop).not.toHaveClass(/open/);
  await page.evaluate(() => document.body.classList.add('feature-off-ai'));
  await page.keyboard.press('Shift+Home');
  await expect(pop).toHaveClass(/open/);
  await expect(pop.locator('#sfmt-rewrite')).toBeHidden();
  expect((await strayDividers(page)).bad).toEqual([]);
  // Several rows selected.
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as any).eval('selectedId = 1; multiSelectedIds = [1, 2]; selectAllMode = false; render(); updateRowsFmtBar();'));
  await expect(pop).toHaveClass(/open/);
  expect((await strayDividers(page)).bad).toEqual([]);
});
