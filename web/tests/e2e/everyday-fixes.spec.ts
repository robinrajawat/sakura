import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Four everyday bugs from the 2026-12-31 audit.
const run = (page: Page, code: string) => page.evaluate((c) => (window as unknown as { eval: (c: string) => unknown }).eval(c), code);
const texts = (page: Page) => run(page, 'commitEdit(); nodes.map((n) => n.text)');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); });
  await page.goto('file://' + indexPath);
  await run(page, `ensureDocumentForEditing(); nodes = [{ id: 1, depth: 0, text: 'Beta ' }, { id: 2, depth: 0, text: 'example row' }].map((n) => normalizeNode(n)); nextId = 3; rebuildParentIds(); render();`);
  await page.locator('.node-row[data-id="1"] .node-label').click();
  await expect(page.locator('.node-row[data-id="1"] .node-input')).toBeFocused();
  await page.keyboard.press('End');
});

test('keys that belong to an input method do not reach the app; the next Enter does', async ({ page }) => {
  const send = (init: object) => page.evaluate((i) => {
    const ev = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...i });
    document.activeElement!.dispatchEvent(ev);
    return ev.defaultPrevented;
  }, init);
  for (const key of ['Enter', 'Tab', 'ArrowDown', 'Escape', 'Backspace']) expect(await send({ key, isComposing: true, keyCode: 229 })).toBe(false);
  expect(await send({ key: 'Enter', keyCode: 229 })).toBe(false); // Safari's confirming Enter
  expect(await run(page, '[nodes.length, editingId]')).toEqual([2, 1]);
  await page.keyboard.press('Enter');
  expect(await run(page, 'nodes.length')).toBe(3);
});

test('an email address opens no row suggestions; @ after a space still does', async ({ page }) => {
  await page.keyboard.type('ana@exa');
  await expect(page.locator('#at-suggest')).not.toHaveClass(/open/);
  await page.keyboard.press('Enter');
  expect(await texts(page)).toEqual(['Beta ana@exa', '', 'example row']);
  await page.locator('.node-row[data-id="1"] .node-label').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' @exa');
  await expect(page.locator('#at-suggest')).toHaveClass(/open/);
});

const paste = (page: Page, html: string, text: string) => page.evaluate(([html, text]) => {
  const dt = new DataTransfer(); dt.setData('text/html', html); dt.setData('text/plain', text);
  const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
  document.activeElement!.dispatchEvent(ev);
  return ev.defaultPrevented;
}, [html, text]);
const marked = (page: Page) => run(page, `commitEdit(); render(); nodes.map((n) => [n.text, (n.marks || []).map((m) => m.k + ':' + n.text.slice(m.s, m.e) + (m.k === 'a' ? '>' + m.v : ''))])`);

test('pasted paragraphs keep links and formatting, on the rows they had before', async ({ page }) => {
  await paste(page, '<p>See <a href="https://a.example/x">the plan</a> and <b>act</b></p><p>- See <i>this</i></p><p><a href="javascript:alert(1)">See</a> it</p>', 'See the plan and act\n\n- See this\n\nSee it');
  expect(await marked(page)).toEqual([
    ['Beta ', []],
    ['See the plan and act', ['a:the plan>https://a.example/x', 'b:act']],
    ['See this', ['i:this']],
    ['See it', []],
    ['example row', []]
  ]);
});

test('words with a link go in at the caret with the link and their spaces; without one the browser pastes them', async ({ page }) => {
  expect(await paste(page, '<span>&nbsp;read <a href="https://a.example/">docs</a>&nbsp;</span>', ' read docs ')).toBe(true);
  await page.keyboard.type('now');
  expect(await marked(page)).toEqual([['Beta  read docs now', ['a:docs>https://a.example/']], ['example row', []]]);
  await page.locator('.node-row[data-id="1"] .node-label').click();
  expect(await paste(page, '<b>bold</b> words', 'bold words')).toBe(false);
  // One formatted line copied with its line break: no break ends up in the row.
  await page.keyboard.press('End');
  expect(await paste(page, '<p><b>bold</b> words</p>', 'bold words\n')).toBe(true);
  expect(await marked(page)).toEqual([['Beta  read docs nowbold words', ['a:docs>https://a.example/', 'b:bold']], ['example row', []]]);
});

test('bulk Complete moves repeating tasks on, completes subtasks, and Undo puts it all back', async ({ page }) => {
  await run(page, 'commitEdit()');
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('sakura_todos_v1') || '[]').map((t: any) => [t.id, t.done, t.dueDate, t.subtasks.map((s: any) => s.done)]));
  await page.evaluate(() => {
    localStorage.setItem('sakura_todos_v1', JSON.stringify([
      { id: 'r', text: 'Weekly report', repeat: 'weekly', dueDate: '2027-01-04', createdAt: 1 },
      { id: 'p', text: 'Parent', subtasks: [{ id: 's1', text: 'a', done: true }, { id: 's2', text: 'b', done: false }], createdAt: 1 },
      { id: 'q', text: 'Plain', createdAt: 1 }
    ]));
  });
  await run(page, 'window.sakuraTodosReloadFromStorage()');
  await page.evaluate(() => (window as unknown as { toggleTodosPanel: () => void }).toggleTodosPanel());
  await expect(page.locator('#todos-input')).toBeFocused();
  // An email address opens no suggestions here either; @ after a space does.
  await page.keyboard.type('ana@to');
  await expect(page.locator('#at-suggest')).not.toHaveClass(/open/);
  await page.keyboard.type(' @to');
  await expect(page.locator('#at-suggest')).toHaveClass(/open/);
  await page.locator('#todos-input').fill('');
  await page.locator('#todos-more-trigger').click();
  await page.getByText('Select or reorder tasks').click();
  for (const id of ['r', 'p', 'q']) await page.locator(`.todo-select-check[data-id="${id}"]`).click();
  await page.locator('#todos-bulk-complete-btn').click();
  expect(await stored()).toEqual([['r', false, '2027-01-11', []], ['p', true, null, [true, true]], ['q', true, null, []]]);
  const toast = page.getByText('Completed 2 tasks, 1 repeating task moved to the next date');
  await expect(toast).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
  expect(await stored()).toEqual([['r', false, '2027-01-04', []], ['p', false, null, [true, false]], ['q', false, null, []]]);
});
