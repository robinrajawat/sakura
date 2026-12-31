import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// From the 2026-12-31 audit: a line break in a table cell vanished in the displays ("Oslo" and
// "Bergen" on two lines read "OsloBergen"), and Replace read "$" as a pattern and counted rows.
const run = (page: Page, code: string) => page.evaluate((c) => (window as unknown as { eval: (c: string) => unknown }).eval(c), code);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); });
  await page.goto('file://' + indexPath);
  await run(page, 'ensureDocumentForEditing()');
});

const TWO = 'Oslo<br>Bergen';
const show = (page: Page, attrs: string, rows: string[][]) => run(page, `(() => {
  const d = document.createElement('div');
  d.innerHTML = '<table ${attrs}>' + ${JSON.stringify(rows)}.map((r, i) => '<tr>' + r.map((c) => i ? '<td>' + c + '</td>' : '<th>' + c + '</th>').join('') + '</tr>').join('') + '</table>';
  return tableFeatureDisplayHtml(d.firstChild);
})()`) as Promise<string | null>;

test('displays keep the line breaks of a cell', async ({ page }) => {
  const cases: [string, string[][], number][] = [
    ['data-table-display="timeline"', [['Date', 'Event', 'Detail'], ['Oct 14', TWO, TWO], ['Oct 20', 'x', '<div>Oslo</div><div>Bergen</div>']], 3],
    ['data-table-display="gantt"', [['Task', 'Start', 'End', 'Detail'], [TWO, '2026-10-01', '2026-10-09', TWO], ['b', '2026-10-03', '2026-10-12', '']], 2],
    ['data-table-display="board"', [['Item', 'Status', 'Note'], [TWO, 'Open', TWO], ['b', 'Done', '']], 2],
    ['data-table-display="proscons"', [['Pros', 'Cons'], [TWO, TWO]], 2],
    ['data-table-display="progress"', [['Task', 'Done'], [TWO, '50%'], ['b', '20%']], 1],
    ['data-feature-chart="1" data-chart-type="cards"', [['Name', 'Value', 'Note'], ['a', '5', TWO], ['b', '6', 'x']], 1]
  ];
  for (const [attrs, rows, count] of cases) {
    const html = await show(page, attrs, rows);
    expect(html, attrs).toBeTruthy();
    expect(html!.split('Oslo<br>Bergen').length - 1, attrs).toBe(count);
    expect(html, attrs).not.toContain('OsloBergen');
  }
});

test('chips, one-line text and lane names put a space at the break; the words still match', async ({ page }) => {
  for (const d of ['chips', 'inline']) expect(await show(page, `data-table-display="${d}"`, [['Code', 'Text'], ['A<br>1', TWO], ['B', 'x']]), d).toContain('Oslo Bergen');
  const board = await show(page, 'data-table-display="board"', [['Item', 'Status'], ['a', 'In<br>progress'], ['b', 'Done']]);
  expect(board).toContain('data-group="progress"');
  expect(board).toContain('In progress');
});

test('a cell cannot bring HTML in through its line breaks', async ({ page }) => {
  expect(await show(page, 'data-table-display="proscons"', [['Pros', 'Cons'], ['a<br>&lt;img src=x onerror=alert(1)&gt;', 'b']])).toContain('a<br>&lt;img');
});

test('Replace puts "$" in as typed, keeps formatting and counts matches', async ({ page }) => {
  await run(page, `nodes = [{ id: 1, depth: 0, text: 'cost and cost now' }, { id: 2, depth: 0, text: 'the cost' }].map((n) => normalizeNode(n)); nextId = 3;
    setRowMarksOn(nodes[0], [{ s: 5, e: 8, k: 'b' }, { s: 14, e: 17, k: 'i' }]); rebuildParentIds(); selectedId = 1; render();`);
  await page.keyboard.press('ControlOrMeta+f');
  await page.locator('#search-input').fill('cost');
  await expect(page.locator('#search-count')).toHaveText(/\/2$/);
  await page.keyboard.press('ControlOrMeta+h');
  await page.locator('#replace-input').fill("$& $1 $'5");
  await page.locator('#replace-all').click();
  await expect(page.locator('#toast')).toContainText('Replaced 3 matches');
  expect(await run(page, 'nodes.map((n) => [n.text, rowMarksOf(n).map((m) => m.k + ":" + n.text.slice(m.s, m.e))])')).toEqual([
    ["$& $1 $'5 and $& $1 $'5 now", ['b:and', 'i:now']], ["the $& $1 $'5", []]
  ]);
  await run(page, 'contextualUndo()');
  expect(await run(page, 'nodes.map((n) => n.text)')).toEqual(['cost and cost now', 'the cost']);
});
