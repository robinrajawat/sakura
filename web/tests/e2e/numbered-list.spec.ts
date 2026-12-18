import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// Numbered lists, one row at a time (owner 2026-12-17: "convert to the per-row model, do it
// properly"). Turn into › Numbered list (right-click; owner 2026-12-18) makes the row (or the selected rows) numbered; numbered rows side
// by side under one parent count 1, 2, 3 in place of their dots. Nothing goes into the text, so
// moving a row renumbers the list.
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
    nodes = [n(1, 0, 'Summary'), n(2, 0, 'Runtime flow'), n(3, 1, 'Warehouse document is created'), n(4, 2, 'Inbound delivery or outbound order'),
      n(5, 1, 'EWM determines the storage process'), n(6, 1, 'EWM reads the POSC definition'), n(7, 0, 'Typical use cases')].map(normalizeNode);
    rebuildParentIds(); nextId = 8; collapsedIds = new Set(); selectedId = null; editingId = null; undoStack = []; render();`));
});

const nums = (page) => page.evaluate(() => Array.from(document.querySelectorAll('.node-row')).map((r) => (r.querySelector('.is-num') as HTMLElement | null)?.dataset.num || ''));
const flags = (page) => page.evaluate(() => (window as any).eval('nodes.map(n => !!n.numberedItem)'));
const select = (page, ids: number[]) => page.evaluate((ids) => (window as any).eval(`selectedId = ${ids[0]}; multiSelectedIds = ${JSON.stringify(ids)}; selectAllMode = false; render();`), ids);

async function openRowMenu(page, id: number) {
  await page.locator(`.node-row[data-id="${id}"]`).click({ button: 'right' });
  await page.locator('#context-more-toggle').click();
  await page.locator('#context-menu [data-flyout="turn-into"]').hover();
}
async function toggleFromMenu(page, id: number) {
  await openRowMenu(page, id);
  await page.locator('.sb-context-submenu [data-turn="numbered"]').click();
}

test('Turn into › Numbered list numbers that row; undo takes it back', async ({ page }) => {
  await toggleFromMenu(page, 3);
  expect(await nums(page)).toEqual(['', '', '1.', '', '', '', '']);
  expect(await flags(page)).toEqual([false, false, true, false, false, false, false]);
  // The words are untouched.
  expect(await page.evaluate(() => (window as any).eval('nodes[2].text'))).toBe('Warehouse document is created');
  await page.keyboard.press(MOD + '+z');
  expect(await nums(page)).toEqual(['', '', '', '', '', '', '']);
});

test('the shortcut numbers the selected rows; pressed again, they go back to bullets', async ({ page }) => {
  await select(page, [3, 5, 6]);
  await page.keyboard.press(MOD + '+Shift+7');
  expect(await nums(page)).toEqual(['', '', '1.', '', '2.', '3.', '']);
  await page.screenshot({ path: test.info().outputPath('numbered.png') });
  await select(page, [3, 5, 6]);
  await page.keyboard.press(MOD + '+Shift+7');
  expect(await nums(page)).toEqual(['', '', '', '', '', '', '']);
});

test('a top-level row numbers and goes back to a bullet from the menu (owner 2026-12-17)', async ({ page }) => {
  await select(page, [1, 2, 7]);
  await page.keyboard.press(MOD + '+Shift+7');
  expect(await nums(page)).toEqual(['1.', '2.', '', '', '', '', '3.']);
  // Row 2 has rows under it: its menu is about row 2 itself, ticked Numbered list.
  await page.evaluate(() => (window as any).eval('multiSelectedIds = []; selectedId = null; render();'));
  await openRowMenu(page, 2);
  await expect(page.locator('.sb-context-submenu [data-turn="numbered"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('.sb-context-submenu [data-turn="bulleted"]').click();
  // A bulleted row ends the run: the next numbered row starts again at 1.
  expect(await nums(page)).toEqual(['1.', '', '', '', '', '', '1.']);
});

test('moving a row renumbers; a bulleted row between starts the count again', async ({ page }) => {
  await select(page, [3, 5, 6]);
  await page.keyboard.press(MOD + '+Shift+7');
  await page.evaluate(() => (window as any).eval('multiSelectedIds = []; render();'));
  // Move the last step to the top: it becomes 1.
  for (let k = 0; k < 2; k++) {
    await page.locator('.node-row[data-id="6"]').click({ button: 'right' });
    await page.locator('#context-more-toggle').click();
    await page.locator('#context-more-panel [data-action="up"]').click();
  }
  expect(await page.evaluate(() => (window as any).eval('nodes.map(n => n.id)'))).toEqual([1, 2, 6, 3, 4, 5, 7]);
  expect(await nums(page)).toEqual(['', '', '1.', '2.', '', '3.', '']);
  await toggleFromMenu(page, 3);
  expect(await nums(page)).toEqual(['', '', '1.', '', '', '1.', '']);
});

test('Enter in a numbered row gives a numbered row; Enter in an empty one ends the list', async ({ page }) => {
  await toggleFromMenu(page, 5);
  await page.locator('.node-row[data-id="5"] .node-label').dblclick();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Next step');
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as any).eval('nodes.map(n => [n.text, !!n.numberedItem])'))).toEqual([
    ['Summary', false], ['Runtime flow', false], ['Warehouse document is created', false], ['Inbound delivery or outbound order', false],
    ['EWM determines the storage process', true], ['Next step', true], ['', true], ['EWM reads the POSC definition', false], ['Typical use cases', false],
  ]);
  // Enter in the empty numbered row: it gets its dot back, and stays.
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => (window as any).eval('[nodes[6].text, !!nodes[6].numberedItem]'))).toEqual(['', false]);
  expect(await page.evaluate(() => (window as any).eval('nodes.length'))).toBe(9);
});

test('it is saved with the document, and a document numbered the old way opens numbered', async ({ page }) => {
  // The rows were put in place without a document; saving needs one (saveToStorage skips without an id).
  await page.evaluate(() => (window as any).eval(`{ const keep = JSON.parse(JSON.stringify(nodes)); createDoc(); nodes = keep.map(normalizeNode); rebuildParentIds(); nextId = 8; render(); }`));
  await page.evaluate(() => (window as any).eval('setRowsNumbered([0, 1, 6], true);'));
  // Saved with the document, and read back when it opens again. (Not a page reload: headless
  // Chromium on file:// sometimes drops localStorage writes across a reload under load.)
  const id = await page.evaluate(() => (window as any).eval('saveToStorage(); currentDocId'));
  expect(await page.evaluate((id) => (window as any).eval(`JSON.parse(localStorage.getItem(docKey(${JSON.stringify(id)}))).nodes.map(n => !!n.numberedItem)`), id)).toEqual([true, true, false, false, false, false, true]);
  await page.evaluate(() => (window as any).eval('createDoc(); render();'));
  expect(await nums(page)).not.toContain('1.');
  await page.evaluate((id) => (window as any).eval(`switchDoc(${JSON.stringify(id)}); render();`), id);
  expect(await nums(page)).toEqual(['1.', '2.', '', '', '', '', '3.']);

});

test('a document saved the old way (parent and document switches) opens as numbered rows', async ({ page }) => {
  await page.evaluate(() => (window as any).eval(`{
    const id = 'dlegacynum1';
    const n = (id, depth, text, extra) => ({ id, depth, text, parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {}, ...extra });
    localStorage.setItem(docKey(id), JSON.stringify({ rowFormat: ROW_FORMAT, title: 'Old', topNumbered: true, nextId: 6,
      nodes: [n(1, 0, 'One', { numbered: true }), n(2, 1, 'a'), n(3, 1, 'b'), n(4, 0, 'Two'), n(5, 1, 'c')] }));
    touchDocIndex(id, 'Old'); switchDoc(id); render(); }`));
  expect(await page.evaluate(() => (window as any).eval('currentDocId'))).toBe('dlegacynum1');
  expect(await page.evaluate(() => (window as any).eval('nodes.map(n => [n.text, !!n.numberedItem, "numbered" in n])'))).toEqual([
    ['One', true, false], ['a', true, false], ['b', true, false], ['Two', true, false], ['c', false, false],
  ]);
  expect(await nums(page)).toEqual(['1.', '1.', '2.', '2.', '']);
  // Saved again, it has no old switches left.
  const saved = await page.evaluate(() => (window as any).eval('saveToStorage(); JSON.parse(localStorage.getItem(docKey(currentDocId)))'));
  expect('topNumbered' in saved).toBe(false);
  expect(saved.nodes.some((n) => 'numbered' in n)).toBe(false);
});

test('the whole-document Outline numbering takes over when on', async ({ page }) => {
  await toggleFromMenu(page, 3);
  await page.evaluate(() => (window as any).eval('setOutlineNumbering(true, false); render();'));
  expect(await nums(page)).toEqual(['', '', '', '', '', '', '']);
  await expect(page.locator('.node-row[data-id="3"] .node-number')).toHaveText('2.1');
});

test('the PDF prints the numbers, counting only rows that print', async ({ page }) => {
  await select(page, [3, 5, 6]);
  await page.keyboard.press(MOD + '+Shift+7');
  // Leave the first step out of the export: the next one becomes 1.
  await page.evaluate(() => (window as any).eval('nodes[2].noExport = true; renderPreviewBody(); el("preview-overlay").style.display = "flex";'));
  const pv = await page.evaluate(() => Array.from(document.querySelectorAll('#preview-doc .pv-bullet')).map((b) => b.textContent));
  expect(pv).toEqual(['1.', '2.']);
  await page.screenshot({ path: test.info().outputPath('numbered-pdf.png') });
});

// Owner 2026-12-17: the PDF draws top-level rows as sections, which showed no number at all.
test('the PDF numbers numbered top-level rows, headings included, and its contents list', async ({ page }) => {
  await page.evaluate(() => (window as any).eval(`nodes[1].styles = { ...nodes[1].styles, heading: 1 }; [0, 1, 6].forEach(i => nodes[i].numberedItem = true); renderPreviewBody(); el("preview-overlay").style.display = "flex";`));
  const nums = await page.evaluate(() => Array.from(document.querySelectorAll('#preview-doc .pv-list-num')).map((b) => b.textContent));
  expect(nums).toEqual(['1.', '2.', '3.']);
  await expect(page.locator('#preview-doc .pv-h-row', { hasText: 'Runtime flow' }).first()).toContainText(/2\.\s*Runtime flow/);
});

test('OPML and Markdown files keep the numbering, both ways', async ({ page }) => {
  await select(page, [3, 5, 6]);
  await page.keyboard.press(MOD + '+Shift+7');
  const r = await page.evaluate(() => (window as any).eval(`(() => {
    const opml = serializeOpml(nodes);
    const fromOpml = parseOpmlToTreeNodes(opml).map(n => !!n.numberedItem);
    const oldOpml = '<?xml version="1.0"?><opml version="2.0"><head><title>T</title></head><body _numbered="true"><outline text="A" _numbered="true"><outline text="a"/></outline><outline text="B"/></body></opml>';
    importOpmlText(oldOpml);
    const fromOld = nodes.map(n => [n.text, !!n.numberedItem]);
    importMarkdownText('## Steps\\n\\n1. One\\n2. Two\\n', 'steps.md');
    const fromMd = nodes.map(n => [n.text, !!n.numberedItem]);
    return { hasAttr: opml.includes('_listNumber="true"'), fromOpml, fromOld, fromMd };
  })()`));
  expect(r.hasAttr).toBe(true);
  expect(r.fromOpml).toEqual([false, false, true, false, true, true, false]);
  expect(r.fromOld).toEqual([['A', true], ['a', true], ['B', true]]);
  expect(r.fromMd).toEqual([['Steps', false], ['One', true], ['Two', true]]);
  expect(await nums(page)).toEqual(['', '1.', '2.']);
});

// Owner 2026-12-17: a numbered list pasted from another app (a chat, Word, a web page) came in with
// dots; its "1." was taken off as a list marker and the numbering lost.
test('a pasted 1. 2. 3. list comes in numbered, as text or as formatted text', async ({ page }) => {
  const r = await page.evaluate(() => (window as any).eval(`(() => {
    const plain = parseTextToTreeNodes('Steps\\n  1. Plan\\n  2. Build\\n     - detail\\n  3. Ship\\n- Note\\n1. Only one');
    const html = structuredPasteRows('<p>Intro</p><ol><li>One</li><li>Two</li></ol>') || [];
    setSingleSelection(7); pasteParsedNodes(plain);
    return {
      plain: plain.map(n => [n.text, !!n.numberedItem]),
      html: html.map(n => [n.text, !!n.numberedItem]),
      pasted: nodes.filter(n => n.numberedItem).map(n => n.text),
    };
  })()`));
  expect(r.plain).toEqual([['Steps', false], ['Plan', true], ['Build', true], ['detail', false], ['Ship', true], ['Note', false], ['Only one', false]]);
  expect(r.html).toEqual([['Intro', false], ['One', true], ['Two', true]]);
  expect(r.pasted).toEqual(['Plan', 'Build', 'Ship']);
  expect(await nums(page)).toContain('3.');
});

// Owner 2026-12-18: as in Google Docs and Word, the first Backspace at the start of a numbered row
// gives it its dot back (as a checkbox row already lost its box); the next one merges as usual.
test('Backspace at the start of a numbered row first gives it its dot back, then merges', async ({ page }) => {
  await select(page, [5]);
  await page.keyboard.press(MOD + '+Shift+7');
  expect((await flags(page))[4]).toBe(true);
  await page.locator('.node-row[data-id="5"] .node-label').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  expect(await page.evaluate(() => (window as any).eval('[nodes.length, nodes[4].text, !!nodes[4].numberedItem, editingId]'))).toEqual([7, 'EWM determines the storage process', false, 5]);
  // Ctrl/Cmd+Z brings the number back
  await page.keyboard.press('Escape');
  await page.keyboard.press(MOD + '+z');
  expect((await flags(page))[4]).toBe(true);
  // A plain row merges with the row above on the first Backspace, as before.
  await page.locator('.node-row[data-id="6"] .node-label').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  expect(await page.evaluate(() => (window as any).eval('nodes.length'))).toBe(6);
});

test('numbered, bulleted and to-do rows start their words at one place, under the depth lines (owner 2026-12-18)', async ({ page }) => {
  await page.evaluate(() => (window as any).eval(`
    const n = (id, depth, text, extra) => normalizeNode(Object.assign({ id, depth, text, parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {} }, extra || {}));
    nodes = [n(1, 0, 'Bulleted parent'), n(2, 1, 'child'), n(3, 0, 'Numbered parent', { numberedItem: true }), n(4, 1, 'child', { numberedItem: true }),
      n(5, 1, 'child'), n(6, 0, 'To-do parent', { isCheckbox: true }), n(7, 1, 'child', { isCheckbox: true }), n(8, 0, 'Numbered to-do', { numberedItem: true, isCheckbox: true })];
    rebuildParentIds(); nextId = 9; collapsedIds = new Set(); selectedId = null; editingId = null; render();`));
  const m = await page.evaluate(() => Array.from(document.querySelectorAll('.node-row')).map((r) => {
    const label = r.querySelector(':scope > .node-label')!.getBoundingClientRect();
    const mark = r.querySelector(':scope > .node-cb, :scope > .node-dot:not(.is-num), :scope > .fold-dot:not(.is-num)');
    const b = mark?.getBoundingClientRect();
    const guide = r.querySelector(':scope > .node-vguide')?.getBoundingClientRect();
    return { id: Number((r as HTMLElement).dataset.id), text: Math.round(label.left), mark: b ? Math.round(b.left + b.width / 2) : null, guide: guide ? Math.round(guide.left) : null };
  }));
  const at = (id: number) => m.find((x) => x.id === id)!;
  for (const id of [3, 6, 8]) expect(at(id).text).toBe(at(1).text);
  for (const id of [4, 5, 7]) expect(at(id).text).toBe(at(2).text);
  // A dot or a box sits on the depth line of its parent's level; every child's line is at the same place.
  expect(at(6).mark).toBe(at(1).mark);
  expect(at(7).mark).toBe(at(2).mark);
  for (const id of [4, 5, 7]) expect(Math.abs(at(id).guide! - at(1).mark!)).toBeLessThanOrEqual(1);
});
