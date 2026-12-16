import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Document suggestions from your AI assistant (owner 2026-12-16): the assistant suggests changes to
// rows (MCP suggest_document_changes → suggestions/{uid}/items kind 'rows' + a rows_suggestion
// notice). Review lists each change with a tick box; Apply keeps a version, applies the ticked ones
// as one undo step and shows where they landed; Discard offers Undo. Firestore is an in-memory store.

const CHANGES = [
  { op: 'edit', row: 2, status: 'agreed' },
  { op: 'edit', row: 3, text: 'Single sign-on via Entra', status: 'agreed' },
  { op: 'add', under: 5, text: 'Send the contract', checkbox: true },
  { op: 'add', under: 5, text: 'Book the review', checkbox: true },
  { op: 'delete', row: 6 },
  { op: 'table', row: 7, markdown: '| System | Owner |\n| --- | --- |\n| SAP | Bo |' }
];

async function setup(page: Page, { editAfter = false } = {}) {
  await page.addInitScript(() => {
    try { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); } catch { /* storage unavailable */ }
  });
  await page.goto('file://' + indexPath);
  await expect.poll(() => page.evaluate('typeof render === "function"')).toBe(true);
  return page.evaluate(({ CHANGES, editAfter }) => {
    document.getElementById('sakura-landing-overlay')?.style.setProperty('display', 'none');
    document.getElementById('welcome-overlay')?.classList.remove('open');
    const store: Record<string, Record<string, unknown>> = {};
    const mod = {
      collection: (_db: unknown, ...p: string[]) => p.join('/'),
      doc: (_db: unknown, ...p: string[]) => p.join('/'),
      getDoc: async (ref: string) => ({ exists: () => ref in store, data: () => store[ref] }),
      deleteDoc: async (ref: string) => { delete store[ref]; },
      updateDoc: async (ref: string, data: Record<string, unknown>) => { store[ref] = { ...store[ref], ...data }; },
      setDoc: async (ref: string, data: Record<string, unknown>) => { store[ref] = data; }
    };
    const w = window as unknown as Record<string, unknown>;
    w.__store = store;
    const g = (code: string) => (0, eval)(code);
    g('loadFirestoreMods = async () => window.__fsMods');
    w.__fsMods = { mod, db: {} };
    const row = (id: number, depth: number, text: string, extra = {}) => ({ id, depth, text, parentId: null, isCheckbox: false, checked: false, note: '', tables: [], images: [], tags: [], styles: {}, ...extra });
    w.__rows = [
      row(1, 0, 'Decisions', { styles: { heading: 1 } }),
      row(2, 1, 'Pricing', { marker: 'followup', markerAt: 1 }),
      row(3, 1, 'SSO', { marker: 'followup', markerAt: 1 }),
      row(4, 1, 'Cut-over', { marker: 'followup', markerAt: 1 }),
      row(5, 0, 'Next steps', { styles: { heading: 1 } }),
      row(6, 1, 'Old step'),
      row(7, 0, 'Systems', { tables: ['<table><thead><tr><th>System</th><th>Owner</th></tr></thead><tbody><tr><td>SAP</td><td></td></tr></tbody></table>'] })
    ];
    g(`currentUser = { uid: 'me', displayName: 'Me' }; createDoc(); nodes = JSON.parse(JSON.stringify(window.__rows)); rebuildParentIds(); nextId = 8; selectedId = 1; render(); saveToStorage();`);
    const docId = g('currentDocId') as string;
    const { ops, errors } = (g('parseRowOps') as (c: unknown, r: unknown) => { ops: unknown[]; errors: string[] })(CHANGES, w.__rows);
    if (errors.length) throw new Error(errors.join('; '));
    // Edited after the assistant read it: that change is flagged and unticked.
    if (editAfter) g(`nodes.find(n => n.id === 3).text = 'SSO (edited by me)'; render();`);
    store['suggestions/me/items/s1'] = { fromUid: 'me', fromEmail: '', fromDisplayName: 'Your AI assistant', kind: 'rows', docId, rowsDocId: docId, docTitle: 'Launch plan', ops: JSON.stringify(ops), count: ops.length, summary: 'Statuses from the meeting and next steps.', createdAt: Date.now() };
    store['notifications/me/items/n1'] = { type: 'rows_suggestion', fromUid: 'me', docId: 's1', docTitle: 'Launch plan', createdAt: Date.now(), read: false };
    g(`notifItems = [{ id: 'n1', type: 'rows_suggestion', fromUid: 'me', fromDisplayName: 'Your AI assistant', docId: 's1', docTitle: 'Launch plan', createdAt: Date.now(), read: false },
                     { id: 'n2', type: 'rows_suggestion', fromUid: 'someone-else', docId: 'sX', docTitle: 'Sneaky', createdAt: Date.now(), read: false }];
      toggleNotifMenu(true); renderNotifList();`);
    return docId;
  }, { CHANGES, editAfter });
}
const storeKeys = (page: Page) => page.evaluate(() => Object.keys((window as unknown as { __store: object }).__store).sort());
const outline = (page: Page) => page.evaluate(() => ((0, eval)('nodes') as Array<{ depth: number; text: string; marker?: string; isCheckbox?: boolean }>)
  .map((n) => '  '.repeat(n.depth) + n.text + (n.marker ? ' [' + n.marker + ']' : '') + (n.isCheckbox ? ' [ ]' : '')));

test('review lists each change; Apply keeps a version, applies them as one step, and Undo takes it back', async ({ page }) => {
  const docId = await setup(page);
  const item = page.locator('#notif-list .notif-item');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('Your AI assistant suggested changes to Launch plan');
  await item.getByRole('button', { name: 'Review' }).click();

  const overlay = page.locator('#rows-suggestion-overlay');
  await expect(overlay).toHaveClass(/open/);
  await expect(page.locator('#rows-suggestion-title')).toHaveText('Suggested changes to Launch plan');
  await expect(page.locator('#rows-suggestion-summary')).toHaveText('Statuses from the meeting and next steps.');
  await expect(page.locator('#rows-suggestion-warning')).toBeHidden();
  const lines = await page.locator('.rows-suggestion-item').evaluateAll((els) => els.map((e) => [...e.querySelectorAll('.rows-suggestion-line > *, .rows-suggestion-details, .rows-suggestion-flag, th, td')].map((x) => x.textContent).join(' ')));
  expect(lines).toEqual([
    'Edit Pricing Follow-up → Agreed',
    'Edit SSO → Single sign-on via Entra Follow-up → Agreed',
    'Add Send the contract under “Next steps” Becomes a checkbox',
    'Add Book the review under “Next steps” Becomes a checkbox',
    'Delete Old step',
    'Table Systems Table updated System Owner SAP Bo'
  ]);
  await expect(page.locator('#rows-suggestion-apply')).toHaveText('Apply 6 changes');
  // Untick one: it is left out.
  await page.locator('.rows-suggestion-item').nth(4).locator('input').uncheck();
  await expect(page.locator('#rows-suggestion-apply')).toHaveText('Apply 5 changes');
  await page.locator('#rows-suggestion-apply').click();
  await expect(overlay).not.toHaveClass(/open/);

  await expect.poll(() => outline(page)).toEqual([
    'Decisions', '  Pricing [confirmed]', '  Single sign-on via Entra [confirmed]', '  Cut-over [followup]',
    'Next steps', '  Old step', '  Send the contract [ ]', '  Book the review [ ]', 'Systems'
  ]);
  expect(await page.evaluate('nodes.find(n => n.id === 2).markerAt > 1')).toBe(true);
  expect(await page.evaluate('nodes[8].tables[0]')).toContain('<td>Bo</td>');
  // Shown where they landed: the first changed row is selected.
  expect(await page.evaluate('selectedId')).toBe(2);
  await expect.poll(() => storeKeys(page)).not.toContain('suggestions/me/items/s1');
  expect(await storeKeys(page)).not.toContain('notifications/me/items/n1');
  const versions = await page.evaluate(async (id) => (0, eval)('loadDocRevisions')(id), docId) as Array<{ reason: string }>;
  expect(versions.some((v) => v.reason === 'Before your AI assistant’s changes')).toBe(true);
  // One step: Undo puts every row back.
  await expect(page.locator('#toast')).toContainText('Applied 5 changes to “Launch plan”');
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => outline(page)).toEqual([
    'Decisions', '  Pricing [followup]', '  SSO [followup]', '  Cut-over [followup]', 'Next steps', '  Old step', 'Systems'
  ]);
});

test('a row edited since is unticked and says so; Discard removes the suggestion with Undo', async ({ page }) => {
  await setup(page, { editAfter: true });
  await page.locator('#notif-list .notif-item').getByRole('button', { name: 'Review' }).click();
  await expect(page.locator('#rows-suggestion-warning')).toContainText('1 of these rows changed after your AI assistant read them');
  const sso = page.locator('.rows-suggestion-item').nth(1);
  await expect(sso).toContainText('Changed since your assistant read it');
  await expect(sso.locator('input')).not.toBeChecked();
  await expect(page.locator('#rows-suggestion-apply')).toHaveText('Apply 5 changes');
  await page.locator('#rows-suggestion-toggle-all').click();
  await expect(page.locator('#rows-suggestion-apply')).toHaveText('Apply 6 changes');
  await page.locator('#rows-suggestion-discard').click();
  await expect(page.locator('#rows-suggestion-overlay')).not.toHaveClass(/open/);
  await expect(page.locator('#toast')).toContainText('Discarded the suggested changes to “Launch plan”');
  expect(await outline(page)).toContain('  SSO (edited by me) [followup]');
});

test('the document shows its waiting suggestions in a bar, a diagram change too, gone once discarded', async ({ page }) => {
  const docId = await setup(page);
  await page.evaluate((docId) => {
    const w = window as unknown as { __store: Record<string, unknown> };
    w.__store['suggestions/me/items/s2'] = { fromUid: 'me', kind: 'diagram', docId, diagramId: 'd1', diagramTitle: 'Login flow', xml: '<mxfile/>', createdAt: Date.now() + 1 };
    (0, eval)(`toggleNotifMenu(false); notifItems.push({ id: 'n3', type: 'diagram_suggestion', fromUid: 'me', docId: 's2', docTitle: 'Launch plan', createdAt: Date.now() + 1, read: false }); renderNotifBell();`);
  }, docId);
  const bar = page.locator('#suggestion-banner');
  await expect(bar.locator('.suggestion-banner-line')).toHaveCount(2);
  await expect(bar.locator('.suggestion-banner-text')).toHaveText([
    'Your AI assistant suggested 6 changes to this document',
    'Your AI assistant suggested a change to the diagram Login flow'
  ]);
  // Another document: no bar. Back: the bar again.
  await page.evaluate(() => (0, eval)('createDoc(); render();'));
  await expect(bar).toBeHidden();
  await page.evaluate((id) => (0, eval)(`switchDoc(${JSON.stringify(id)}); render();`), docId);
  await expect(bar.locator('.suggestion-banner-line')).toHaveCount(2);
  // Review opens the same window as the inbox.
  await bar.locator('.suggestion-banner-line').first().getByRole('button', { name: 'Review' }).click();
  await expect(page.locator('#rows-suggestion-overlay')).toHaveClass(/open/);
  await page.locator('#rows-suggestion-close-x').click();
  // Discard: gone from the bar at once (Undo is offered in the toast).
  await bar.locator('.suggestion-banner-line').first().getByRole('button', { name: 'Discard' }).click();
  await expect(bar.locator('.suggestion-banner-line')).toHaveCount(1);
  await expect(page.locator('#toast')).toContainText('Discarded the suggested changes to “Launch plan”');
});
