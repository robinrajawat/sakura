import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// Starting a numbered list from inside it (owner 2026-12-14): the right-click entry sits on the row
// above the list, so it was hard to find. Now, from any row in the list: Ctrl/Cmd+Shift+7 (as in
// Google Docs and Word), "/numbered" in the Insert list, or typing "1. " in an empty row.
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
const numbered = (page: Page) => page.evaluate(() => !!(window as any).eval('nodes[0].numbered'));
const nums = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll('.node-row')).map((r) => (r.querySelector('.is-num') as HTMLElement | null)?.dataset.num || ''));
const editRow = (page: Page, id: number) => page.locator(`.node-row[data-id="${id}"] .node-label`).click();

test('Ctrl/Cmd+Shift+7 in a child row numbers its list, keeps editing, and switches back', async ({ page }) => {
  await open(page);
  await editRow(page, 3);
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await numbered(page)).toBe(true);
  expect(await nums(page)).toEqual(['', '1.', '2.', '3.', '']);
  // Still typing in the same row.
  expect(await page.evaluate(() => (window as any).eval('editingId'))).toBe(3);
  await page.keyboard.type('!');
  expect(await page.evaluate(() => (window as any).eval('nodes[2].text'))).toContain('!');
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await numbered(page)).toBe(false);
});

test('the shortcut works on a selected row too, and on a top-level row it numbers the top level', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).eval('setSingleSelection(2); render();'));
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await numbered(page)).toBe(true);
  // A top-level row is in the document's own list (owner 2026-12-17).
  await page.evaluate(() => (window as any).eval('setSingleSelection(5); render();'));
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await page.evaluate(() => (window as any).eval('topNumbered'))).toBe(true);
  expect(await nums(page)).toEqual(['1.', '1.', '2.', '3.', '2.']);
  await page.keyboard.press(`${mod}+z`);
  expect(await page.evaluate(() => (window as any).eval('topNumbered'))).toBe(false);
  expect(await nums(page)).toEqual(['', '1.', '2.', '3.', '']);
});

test('"/num" in a child row offers Numbered list; "/bul" switches it back', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('/num');
  const menu = page.locator('#insert-menu');
  await expect(menu.locator('.sb-context-active')).toContainText('Numbered list');
  await page.keyboard.press('Enter');
  expect(await numbered(page)).toBe(true);
  expect(await page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('');
  await page.keyboard.type('/bul');
  await expect(menu.locator('.sb-context-active')).toContainText('Bulleted list');
  await page.keyboard.press('Enter');
  expect(await numbered(page)).toBe(false);
});

test('the short "/" list offers the one that would change it', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('/');
  const menu = page.locator('#insert-menu');
  await expect(menu.getByText('Numbered list', { exact: true })).toHaveCount(1);
  await expect(menu.getByText('Bulleted list', { exact: true })).toHaveCount(0);
});

test('typing "1. " in an empty child row numbers the list; undo gives the "1. " back as text', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('1. ');
  expect(await numbered(page)).toBe(true);
  expect(await page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('');
  expect(await page.evaluate(() => (window as any).eval('editingId'))).toBe(4);
  await page.keyboard.type('Save it');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('Save it');
  expect(await nums(page)).toEqual(['', '1.', '2.', '3.', '']);
  await page.keyboard.press('Escape');
  await page.keyboard.press(`${mod}+z`);
  await page.keyboard.press(`${mod}+z`);
  expect(await numbered(page)).toBe(false);
  expect(await page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('1. ');
});

test('"1. " stays as typed in a row with words; in an empty top-level row it numbers the top level', async ({ page }) => {
  await open(page);
  // A row with words: typed at the start.
  await editRow(page, 2);
  await page.keyboard.press('Home');
  await page.keyboard.type('1. ');
  expect(await numbered(page)).toBe(false);
  expect(await page.evaluate(() => (window as any).eval('nodes[1].text'))).toBe('1. Open the file');
  await page.keyboard.press('Escape');
  // An empty top-level row: the document's own list (owner 2026-12-17: it showed a dot and "1.").
  await page.evaluate(() => (window as any).eval(`nodes.push(normalizeNode({ id: 6, depth: 0, text: '', parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {} })); rebuildParentIds(); nextId = 7; render();`));
  await editRow(page, 6);
  await page.keyboard.type('1. ');
  expect(await page.evaluate(() => (window as any).eval('nodes[5].text'))).toBe('');
  expect(await page.evaluate(() => (window as any).eval('topNumbered'))).toBe(true);
  expect(await nums(page)).toEqual(['1.', '', '', '', '2.', '3.']);
  // The next number typed in a new top-level row is taken as already numbered.
  await page.keyboard.type('Third');
  await page.keyboard.press('Enter');
  await page.keyboard.type('4. ');
  expect(await page.evaluate(() => (window as any).eval('nodes[6].text'))).toBe('');
  await expect(page.locator('#toast')).toContainText('Already numbered');
});

test('Ctrl/Cmd+Z right after "1. " (still in the row) gives the text back', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('1. ');
  expect(await numbered(page)).toBe(true);
  await page.keyboard.press(`${mod}+z`);
  expect(await numbered(page)).toBe(false);
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('1. ');
});

test('where Shift+7 types "/" (Danish, German), Ctrl/Cmd+Shift+7 stays Open Search', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).eval('setSingleSelection(2); render();'));
  await page.evaluate((m) => document.dispatchEvent(new KeyboardEvent('keydown', { key: '/', code: 'Digit7', shiftKey: true, ctrlKey: m === 'Control', metaKey: m === 'Meta', bubbles: true, cancelable: true })), mod);
  expect(await numbered(page)).toBe(false);
  await expect(page.locator('#qa-dropdown')).toHaveClass(/\bopen\b/);
});

// Owner 2026-12-15: in a list that's already numbered, typing the row's own number would show it
// twice ("2. 2. Analyse"); it's taken as the number instead. Any other number stays as typed.
test('in a numbered list, typing the row\'s own number is absorbed; another number stays', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).eval('nodes[0].numbered = true; render();'));
  await editRow(page, 4);
  await page.keyboard.type('3. ');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('');
  expect(await page.evaluate(() => (window as any).eval('editingId'))).toBe(4);
  await page.keyboard.type('Save it');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('Save it');
  expect(await numbered(page)).toBe(true);
  // Ctrl/Cmd+Z right away gives the typed number back as text, list still numbered.
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as any).eval(`nodes[3].text = ''; render();`));
  await editRow(page, 4);
  await page.keyboard.type('3. ');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('');
  await page.keyboard.press(`${mod}+z`);
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('3. ');
  expect(await numbered(page)).toBe(true);
  // A number that isn't the row's own stays as typed.
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as any).eval(`nodes[3].text = ''; render();`));
  await editRow(page, 4);
  await page.keyboard.type('5. ');
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('5. ');
});

test('in a list that isn\'t numbered, "2. " stays as typed', async ({ page }) => {
  await open(page);
  await editRow(page, 4);
  await page.keyboard.type('2. ');
  expect(await numbered(page)).toBe(false);
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes[3].text'))).toBe('2. ');
});

// Owner 2026-12-17: an older document whose rows were typed "1. Plan", "2. Build" kept showing a dot
// and "1." -- numbering the list takes the typed numbers off, formatting kept, as one Undo step.
test('numbering a list whose rows have typed numbers takes them off, and Undo puts them back', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as any).eval(`
    const n = (id, depth, text, extra = {}) => normalizeNode({ id, depth, text, parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {}, ...extra });
    nodes = [n(1, 0, '1. Plan', { marks: [{ s: 3, e: 7, k: 'b' }], marksText: '1. Plan' }), n(2, 1, 'Detail'), n(3, 0, '2. Build'), n(4, 0, 'Notes'), n(5, 0, '9. Odd')];
    rebuildParentIds(); nextId = 6; undoStack = []; setSingleSelection(3); render();`));
  await page.keyboard.press(`${mod}+Shift+7`);
  expect(await page.evaluate(() => (window as any).eval('topNumbered'))).toBe(true);
  expect(await page.evaluate(() => (window as any).eval('nodes.map(n => n.text)'))).toEqual(['Plan', 'Detail', 'Build', 'Notes', '9. Odd']);
  expect(await page.evaluate(() => (window as any).eval('JSON.stringify(rowMarksOf(nodes[0]))'))).toBe(JSON.stringify([{ s: 0, e: 4, k: 'b' }]));
  expect(await nums(page)).toEqual(['1.', '', '2.', '3.', '4.']);
  await expect(page.locator('#toast')).toContainText('took the typed numbers off 2 rows');
  await page.keyboard.press(`${mod}+z`);
  expect(await page.evaluate(() => (window as any).eval('nodes.map(n => n.text)'))).toEqual(['1. Plan', 'Detail', '2. Build', 'Notes', '9. Odd']);
  expect(await page.evaluate(() => (window as any).eval('topNumbered'))).toBe(false);
});
