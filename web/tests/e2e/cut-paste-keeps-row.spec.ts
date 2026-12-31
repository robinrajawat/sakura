import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Cutting a row and pasting it back lost its note, tables, tags, status and heading.
const seed = (page: Page) => page.evaluate(() => {
  // @ts-expect-error -- bare globals from index.html
  nodes = [
    { id: 1, text: '**Full** row', depth: 0, note: '<p>Important <b>note</b></p>', tables: ['<table data-table-display="cards"><tbody><tr><th>A</th></tr><tr><td>1</td></tr></tbody></table>'], tags: ['wms'], marker: 'followup', markerAt: 5000, styles: { heading: 2 }, marks: [{ s: 0, e: 4, k: 'b' }], noExport: true },
    { id: 2, text: '', depth: 1, note: '<p>On an empty row</p>' },
    { id: 3, text: 'Ticked', depth: 1, isCheckbox: true, checked: true },
    { id: 4, text: 'Target', depth: 0 },
    // @ts-expect-error -- bare globals from index.html
  ].map((n) => normalizeNode(n));
  // @ts-expect-error -- bare globals from index.html
  nextId = 5; rebuildParentIds(); render();
  const w = window as unknown as { __clip?: Record<string, Blob>; ClipboardItem: unknown };
  w.ClipboardItem = class { constructor(public data: Record<string, Blob>) {} };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async (items: { data: Record<string, Blob> }[]) => { w.__clip = items[0].data; } } });
});
const rows = (page: Page) => page.evaluate(() => {
  // @ts-expect-error -- bare globals from index.html
  return nodes.map((n) => ({ text: n.text, depth: n.depth, note: n.note, tables: n.tables, tags: n.tags, marker: n.marker || '', markerAt: n.markerAt, heading: n.styles.heading, marks: n.marks, box: n.isCheckbox && n.checked, noExport: !!n.noExport }));
});
const paste = (page: Page, over?: string) => page.evaluate(async (over) => {
  const c = (window as unknown as { __clip: Record<string, Blob> }).__clip;
  const html = over ?? await c['text/html'].text(), text = over ? 'x' : await c['text/plain'].text();
  const ev = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'clipboardData', { value: { getData: (t: string) => (t === 'text/html' ? html : t === 'text/plain' ? text : ''), files: [], items: [] } });
  (document.activeElement || document.body).dispatchEvent(ev);
}, over);
const select = (page: Page, id: number) => page.evaluate((id) => {
  // @ts-expect-error -- bare globals from index.html
  editingId = null; setSingleSelection(id); render(); (document.activeElement as HTMLElement)?.blur?.();
}, id);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); });
  await page.goto('file://' + indexPath);
  await seed(page);
});

test('cut and paste moves a branch whole', async ({ page }) => {
  const before = await rows(page);
  await select(page, 1);
  await page.keyboard.press('Control+x');
  await expect.poll(async () => (await rows(page)).length).toBe(1);
  await paste(page);
  const after = await rows(page);
  expect(after).toEqual([before[3], before[0], before[1], before[2]]);
});

test('one row with a note pastes as a row while another row is being edited', async ({ page }) => {
  const before = await rows(page);
  await select(page, 2);
  await page.keyboard.press('Control+x');
  await expect.poll(async () => (await rows(page)).length).toBe(3);
  await page.locator('.node-row[data-id="4"] .node-label').click();
  await paste(page);
  const after = await rows(page);
  expect(after.map((r) => r.text)).toEqual(['**Full** row', 'Ticked', 'Target', '']);
  expect(after[3].note).toBe(before[1].note);
});

test('rows put on the clipboard by a web page are cleaned', async ({ page }) => {
  await select(page, 4);
  await paste(page, '<p>x</p><!--sakura-dl:' + Buffer.from(JSON.stringify({ v: 1, extras: [], rows: [{ t: 'Row', d: 9, n: '<img src=x onerror="window.__ran=1">hi', tb: ['<table><tr><td><script>window.__ran=1</script>a</td></tr></table>', 7], tg: [1, 'ok'], st: 'nonsense' }] })).toString('base64') + '-->');
  const last = (await rows(page)).pop()!;
  expect(last).toMatchObject({ text: 'Row', depth: 0, tags: ['ok'], marker: '' });
  expect(last.note + last.tables.join('')).not.toMatch(/onerror|<script/i);
  expect(await page.evaluate(() => (window as unknown as { __ran?: number }).__ran)).toBeUndefined();
});
