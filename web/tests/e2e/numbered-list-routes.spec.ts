import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// The ways to number a row (owner 2026-12-14; per row since 2026-12-17): Ctrl/Cmd+Shift+7 (as in
// Google Docs and Word), "/numbered" in the Insert list, or typing "1. " in an empty row. Each acts
// on the row itself (or the selected rows), and switches back the same way.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');
const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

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
    const n = (id, depth, text) => normalizeNode({ id, depth, text, parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {} });
    nodes = [n(1, 0, 'Steps'), n(2, 1, 'Open the file'), n(3, 1, 'Edit it'), n(4, 1, ''), n(5, 0, 'Loose row')];
    rebuildParentIds(); nextId = 6; collapsedIds = new Set(); selectedId = null; multiSelectedIds = []; editingId = null; undoStack = []; redoStack = []; render();`));
}
const numberedAt = (page: Page, i: number) => page.evaluate((i) => !!(window as any).eval(`nodes[${i}].numberedItem`), i);
const nums = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('.node-row')).map((r) => (r.querySelector('.is-num') as HTMLElement | null)?.dataset.num || ''));
const editRow = (page: Page, id: number) => page.locator(`.node-row[data-id="${id}"] .node-label`).click();

test('Ctrl/Cmd+Shift+7 in a row numbers that row, keeps editing, and switches back', async ({ page }) => {
  await open(page);
  await editRow(page, 3);
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await numberedAt(page, 2)).toBe(true);
  expect(await nums(page)).toEqual(['', '', '1.', '', '']);
  // Still typing in the same row.
  expect(await page.evaluate(() => (window as any).eval('editingId'))).toBe(3);
  await page.keyboard.type('!');
  expect(await page.evaluate(() => (window as any).eval('nodes[2].text'))).toContain('!');
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await numberedAt(page, 2)).toBe(false);
});

test('the shortcut works on a selected row too, top-level rows included, and Undo takes it back', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).eval('setSingleSelection(2); render();'));
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await numberedAt(page, 1)).toBe(true);
  await page.evaluate(() => (window as any).eval('setSingleSelection(5); render();'));
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await nums(page)).toEqual(['', '1.', '', '', '1.']);
  await page.keyboard.press(`${mod}+z`);
  expect(await nums(page)).toEqual(['', '1.', '', '', '']);
});

test('"/num" in a row offers Numbered list; "/bul" switches it back', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('/num');
  const menu = page.locator('#insert-menu');
  await expect(menu.locator('.sb-context-active')).toContainText('Numbered list');
  await page.keyboard.press('Enter');
  expect(await numberedAt(page, 3)).toBe(true);
  expect(await page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('');
  await page.keyboard.type('/bul');
  await expect(menu.locator('.sb-context-active')).toContainText('Bulleted list');
  await page.keyboard.press('Enter');
  expect(await numberedAt(page, 3)).toBe(false);
});

test('the short "/" list offers the one that would change it', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('/');
  const menu = page.locator('#insert-menu');
  await expect(menu.getByText('Numbered list', { exact: true })).toHaveCount(1);
  await expect(menu.getByText('Bulleted list', { exact: true })).toHaveCount(0);
});

test('typing "1. " in an empty row numbers it; undo gives the "1. " back as text', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('1. ');
  expect(await numberedAt(page, 3)).toBe(true);
  expect(await page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('');
  expect(await page.evaluate(() => (window as any).eval('editingId'))).toBe(4);
  await page.keyboard.type('Save it');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('Save it');
  expect(await nums(page)).toEqual(['', '', '', '1.', '']);
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+z`);
  expect(await numberedAt(page, 3)).toBe(false);
  expect(await page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('1. ');
});

test('"1. " stays as typed in a row with words; in an empty top-level row it numbers that row, and Enter goes on numbering', async ({ page }) => {
  await open(page);
  // A row with words: typed at the start.
  await editRow(page, 2);
  await page.keyboard.press('Home');
  await page.keyboard.type('1. ');
  expect(await numberedAt(page, 1)).toBe(false);
  expect(await page.evaluate(() => (window as any).eval('nodes[1].text'))).toBe('1. Open the file');
  await page.keyboard.press('Escape');
  // An empty top-level row (owner 2026-12-17: it showed a dot and "1.").
  await page.evaluate(() => (window as any).eval(`nodes.push(normalizeNode({ id: 6, depth: 0, text: '', parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {} })); rebuildParentIds(); nextId = 7; render();`));
  await editRow(page, 6);
  await page.keyboard.type('1. ');
  expect(await page.evaluate(() => (window as any).eval('nodes[5].text'))).toBe('');
  expect(await nums(page)).toEqual(['', '', '', '', '', '1.']);
  // Enter gives the next numbered row; typing its number there is taken as already numbered.
  await page.keyboard.type('First');
  await page.keyboard.press('Enter');
  expect(await nums(page)).toEqual(['', '', '', '', '', '1.', '2.']);
  await page.keyboard.type('2. ');
  expect(await page.evaluate(() => (window as any).eval('nodes[6].text'))).toBe('');
  await expect(page.locator('#toast')).toContainText('Already numbered');
});

test('Ctrl/Cmd+Z right after "1. " (still in the row) gives the text back', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('1. ');
  expect(await numberedAt(page, 3)).toBe(true);
  await page.keyboard.press(`${mod}+z`);
  expect(await numberedAt(page, 3)).toBe(false);
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('1. ');
});

test('where Shift+7 types "/" (Danish, German), Ctrl/Cmd+Shift+7 stays Open Search', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).eval('setSingleSelection(2); render();'));
  await page.evaluate((m) => document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Digit7', shiftKey: true, ctrlKey: m === 'Control', metaKey: m === 'Meta', bubbles: true, cancelable: true })), mod);
  expect(await numberedAt(page, 1)).toBe(false);
  await expect(page.locator('#qa-dropdown')).toHaveClass(/\bopen\b/);
});

// Owner 2026-12-15: after numbered rows, typing the number the row would get ("3. " after 1 and 2)
// numbers it, so it doesn't show twice ("3. 3. Analyse"). Any other number stays as typed.
test('after numbered rows, typing the next number numbers the row; another number stays', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).eval('nodes[1].numberedItem = true; nodes[2].numberedItem = true; render();'));
  await editRow(page, 4);
  await page.keyboard.type('3. ');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('');
  expect(await page.evaluate(() => (window as any).eval('editingId'))).toBe(4);
  await page.keyboard.type('Save it');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('Save it');
  expect(await nums(page)).toEqual(['', '1.', '2.', '3.', '']);
  // Ctrl/Cmd+Z right away gives the typed number back as text.
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as any).eval(`nodes[3].text = ''; delete nodes[3].numberedItem; render();`));
  await editRow(page, 4);
  await page.keyboard.type('3. ');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('');
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('3. ');
  expect(await numberedAt(page, 3)).toBe(false);
  // A number that isn't the one it would get stays as typed.
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as any).eval(`nodes[3].text = ''; render();`));
  await editRow(page, 4);
  await page.keyboard.type('5. ');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('5. ');
});

test('with no numbered rows before it, "2. " stays as typed', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('2. ');
  expect(await numberedAt(page, 3)).toBe(false);
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('2. ');
});

// Owner 2026-12-17: an older document whose rows were typed "1. Plan", "2. Build" kept showing a dot
// and "1." -- numbering the first row takes its typed number off, and the rows right after it typed
// as the next numbers join it, formatting kept, as one Undo step.
test('numbering a row with a typed number takes it off, the typed run after it joins, and Undo puts them back', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).eval(`
    const n = (id, depth, text, extra = {}) => normalizeNode({ id, depth, text, parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {}, ...extra });
    nodes = [n(1, 0, '1. Plan', { marks: [{ s: 3, e: 7, k: 'b' }], marksText: '1. Plan' }), n(2, 1, 'Detail'), n(3, 0, '2. Build'), n(4, 0, 'Notes'), n(5, 0, '9. Odd')];
    rebuildParentIds(); nextId = 6; undoStack = []; setSingleSelection(1); render();`));
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await page.evaluate(() => (window as any).eval('nodes.map(n => n.text)'))).toEqual(['Plan', 'Detail', 'Build', 'Notes', '9. Odd']);
  expect(await page.evaluate(() => (window as any).eval('JSON.stringify(rowMarksOf(nodes[0]))'))).toBe(JSON.stringify([{ s: 0, e: 4, k: 'b' }]));
  expect(await nums(page)).toEqual(['1.', '', '2.', '', '']);
  await expect(page.locator('#toast')).toContainText('took the typed numbers off 2 rows');
  await page.keyboard.press(`${mod}+z`);
  expect(await page.evaluate(() => (window as any).eval('nodes.map(n => n.text)'))).toEqual(['1. Plan', 'Detail', '2. Build', 'Notes', '9. Odd']);
  expect(await nums(page)).toEqual(['', '', '', '', '']);
});
