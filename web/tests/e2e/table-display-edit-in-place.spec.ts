import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Double-clicking a line in the middle of a long register opened its table at the first cell (owner
// 2026-12-28). It now opens in the cell that was double-clicked, at the place in its text, with the
// line still under the pointer; leaving the table keeps that line where it is.

const TEXT = 'The QR on the transport label opens that <b>delivery note</b>: in the app if installed, otherwise on the web.';
const rows = (n: number, cells: (i: number) => string[]) =>
  Array.from({ length: n }, (_, i) => `<tr>${cells(i).map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
const table = (display: string, head: string[], body: string) =>
  `<table data-table-display="${display}"><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr>${body}</table>`;
const REGISTER = table('register', ['#', 'Requirement', 'What it means', 'Owner', 'Notes'],
  '<tr><td><b>A</b></td><td><b>First group</b></td><td></td><td></td><td></td></tr>'
  + rows(40, (i) => [`DN-${i + 10}`, `Requirement ${i}`, TEXT, i % 2 ? 'Sam' : '', i % 3 ? '' : `First line ${i}.<br>Second line.`]));

async function open(page: Page, html: string) {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('sakura_welcome_seen', '1');
      sessionStorage.setItem('sakura_landing_dismissed', 'true');
      const n = (id: number, text: string, tables: string[]) => ({ id, depth: 0, text, parentId: null, isCheckbox: false, checked: false, note: '', tables, tags: [], styles: {} });
      localStorage.setItem('sakura_doc_v1_ip', JSON.stringify({ nodes: [n(1, 'Requirements', [t]), n(2, 'After', [])], nextId: 3, selectedId: null, multiSelectedIds: [], selectionAnchorId: null, collapsed: [], title: 'IP', author: '' }));
      localStorage.setItem('sakura_docs_index_v1', JSON.stringify([{ id: 'ip', title: 'IP', updatedAt: Date.now() }]));
      localStorage.setItem('sakura_current_doc_v1', 'ip');
      localStorage.setItem('sakura_open_tabs_v1', JSON.stringify({ tabs: ['ip'], pinned: [], active: 'ip' }));
    } catch { /* storage unavailable */ }
  }, html);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('file://' + indexPath);
}
// Where the caret is: its cell, the text before it, and its height on screen.
const caret = (page: Page) => page.evaluate(() => {
  const s = window.getSelection()!, r = s.getRangeAt(0);
  const a = r.startContainer, cell = (a.nodeType === 1 ? a as Element : a.parentElement!).closest('td,th') as HTMLTableCellElement;
  const before = document.createRange(); before.setStart(cell, 0); before.setEnd(r.startContainer, r.startOffset);
  return { row: (cell.parentElement as HTMLTableRowElement).rowIndex, col: cell.cellIndex, before: before.toString(), y: (r.getClientRects()[0] || cell.getBoundingClientRect()).top, focused: document.activeElement === cell };
});
const centre = async (l: import('@playwright/test').Locator) => { const b = (await l.boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };

test('Register: double-click in the middle edits that cell at that word, and Esc comes back to the line', async ({ page }) => {
  await open(page, REGISTER);
  const item = page.locator('.pv-rg-item').nth(24);
  const word = item.locator('.pv-rg-body b');
  await word.scrollIntoViewIfNeeded();
  const p = await centre(word);
  await page.mouse.dblclick(p.x, p.y);
  await expect(page.locator('.node-table-line.editing')).toHaveCount(1);
  const c = await caret(page);
  expect([c.row, c.col, c.focused]).toEqual([26, 2, true]); // header, group heading, then DN-34
  expect(c.before).toMatch(/^The QR on the transport label opens that deliv/);
  expect(Math.abs(c.y - p.y)).toBeLessThan(25);

  await page.keyboard.type('XYZ');
  const cellTop = await page.evaluate(() => document.activeElement!.getBoundingClientRect().top);
  await page.keyboard.press('Escape');
  await expect(page.locator('.pv-register')).toHaveCount(1);
  await expect(item.locator('.pv-rg-body')).toContainText('XYZ');
  expect(Math.abs((await item.locator('.pv-rg-body').boundingBox())!.y - cellTop)).toBeLessThan(3);
});

test('Register: every part opens its own cell — ID, title, detail, note, a label, a group heading, the gap', async ({ page }) => {
  await open(page, REGISTER);
  const it = (n: number) => page.locator('.pv-rg-item').nth(n);
  const cases: [import('@playwright/test').Locator, number, number][] = [
    [it(21).locator('.pv-rg-id'), 23, 0], [it(21).locator('.pv-rg-title'), 23, 1], [it(21).locator('.pv-rg-meta-item > [data-cell]'), 23, 3],
    [it(21).locator('.pv-rg-note-text'), 23, 4], [it(21).locator('.pv-rg-label'), 23, 4], [page.locator('.pv-rg-group .pv-rg-title'), 1, 1]
  ];
  for (const [target, row, col] of cases) {
    await target.scrollIntoViewIfNeeded();
    const p = await centre(target);
    await page.mouse.dblclick(p.x, p.y);
    const c = await caret(page);
    expect([c.row, c.col]).toEqual([row, col]);
    await page.keyboard.press('Escape');
    await expect(page.locator('.pv-register')).toHaveCount(1);
  }
  // The empty right-hand end of an item's title line: still that item.
  await it(12).scrollIntoViewIfNeeded();
  const b = (await it(12).locator('.pv-rg-head').boundingBox())!;
  await page.mouse.dblclick(b.x + b.width - 4, b.y + b.height / 2);
  expect(await caret(page)).toMatchObject({ row: 14, col: 1 });
});

test('Register: right-click a line, Edit data opens that line; a click outside keeps the line in place', async ({ page }) => {
  await open(page, REGISTER);
  const body = page.locator('.pv-rg-item').nth(20).locator('.pv-rg-body');
  await body.scrollIntoViewIfNeeded();
  const p = await centre(body);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.locator('.sb-context-menu').getByText('Edit data', { exact: true }).click();
  await expect(page.locator('.node-table-line.editing')).toHaveCount(1);
  expect(await caret(page)).toMatchObject({ row: 22, col: 2 });
  const top = await page.evaluate(() => document.activeElement!.getBoundingClientRect().top);
  await page.mouse.click(1385, 450); // the empty margin beside the document
  await expect(page.locator('.pv-register')).toHaveCount(1);
  expect(Math.abs((await body.boundingBox())!.y - top)).toBeLessThan(3);
});

test('Register: while editing, the column headings stay in view and selected words get the formatting bar', async ({ page }) => {
  await open(page, REGISTER);
  const body = page.locator('.pv-rg-item').nth(24).locator('.pv-rg-body');
  // The line sits right at the top of the view: the headings must not end up over it.
  await body.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  const b = (await body.boundingBox())!;
  await page.mouse.dblclick(b.x + 30, b.y + 10);
  await expect(page.locator('.node-table-line.editing')).toHaveCount(1);
  const r = await page.evaluate(() => {
    const th = document.querySelector('.node-table-line.editing th')!.getBoundingClientRect(), pane = document.getElementById('editor-pane')!.getBoundingClientRect();
    return { headOffset: th.top - pane.top, headBottom: th.bottom, hint: getComputedStyle(document.querySelector('.node-table-line.editing')!, '::before').content };
  });
  expect(Math.abs(r.headOffset)).toBeLessThan(3);
  expect((await caret(page)).y).toBeGreaterThan(r.headBottom);
  expect(r.hint).not.toContain('hart');
  await page.keyboard.press('Shift+Control+ArrowRight');
  await expect(page.locator('#selection-fmt-popover')).toBeVisible();
});

const day = (i: number) => `2027-${String(1 + Math.floor(i / 25)).padStart(2, '0')}-${String(1 + (i % 25)).padStart(2, '0')}`;
const OTHERS = [
  { name: 'rowcards', pick: '.pv-rc-value', html: table('rowcards', ['Name', 'Role', 'Scope'], rows(40, (i) => [`Person ${i}`, 'Architect', `Scope of ${i}`])), nth: 25, row: 26, col: 2 },
  { name: 'timeline', pick: '.pv-tl-detail', html: table('timeline', ['Date', 'Event', 'Detail'], rows(40, (i) => [day(39 - i), `Milestone ${i}`, `Detail ${i}`])), nth: 25, row: 15, col: 2 },
  { name: 'progress', pick: '.pv-progress-label', html: table('progress', ['Task', 'Progress'], rows(60, (i) => [`Task ${i}`, `${i}%`])), nth: 45, row: 46, col: 0 },
  { name: 'board', pick: '.pv-board-item', html: table('board', ['Task', 'Status', 'Owner'], rows(60, (i) => [`Task ${i}`, ['To do', 'Done'][i % 2], 'Sam'])), nth: 20, row: 41, col: 0 },
  { name: 'matrix', pick: '.pv-matrix td:first-child', html: table('matrix', ['Task', 'Sam', 'Ann'], rows(60, (i) => [`Task ${i}`, 'R', 'A'])), nth: 45, row: 46, col: 0 },
  { name: 'quadrant', pick: '.pv-qd-list li', html: table('quadrant', ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'], rows(3, (i) => [`S${i}`, `W${i}`, `O${i}`, `T${i}`])), nth: 4, row: 2, col: 1 }
];
for (const d of OTHERS) {
  test(`${d.name}: double-click edits the cell that was clicked`, async ({ page }) => {
    await open(page, d.html);
    const t = page.locator(d.pick).nth(d.nth);
    await t.scrollIntoViewIfNeeded();
    const b = (await t.boundingBox())!, p = { x: b.x + Math.min(20, b.width / 2), y: b.y + b.height / 2 };
    await page.mouse.dblclick(p.x, p.y);
    await expect(page.locator('.node-table-line.editing')).toHaveCount(1);
    expect(await caret(page)).toMatchObject({ row: d.row, col: d.col, focused: true });
  });
}
