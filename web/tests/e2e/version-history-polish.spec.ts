// @ts-nocheck -- the page's own globals (let bindings, not window properties) are used bare.
import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

async function open(page) {
  await page.addInitScript(() => { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); });
  await page.goto('file://' + indexPath);
  await page.waitForFunction(() => window.__sakuraMainDone === true);
}

// Owner 2026-12-16: a row's own history marks what restoring it would change, like the version preview.
test("a row's history marks the words restoring would bring back and take away", async ({ page }) => {
  await open(page);
  await page.evaluate(async () => {
    createDoc(); setDocTitleField('Plan');
    const n = (t) => normalizeNode({ id: 1, depth: 0, text: t, parentId: null });
    await saveDocRevisions(currentDocId, [{ ts: Date.now() - 6e5, reason: 'Auto', device: 'Chrome on Mac', nodes: [n('Ship to 50 customers')], title: 'Plan', diagrams: [], qa: [], remarks: [] }]);
    nodes = [n('Ship to 200 customers')]; rebuildParentIds(); render();
    openNodeVersionHistory(1);
  });
  const entry = page.locator('#history-modal-body .history-row:not(.history-row-now)');
  await expect(entry).toHaveCount(1);
  await expect(entry.locator('.history-row-diff ins')).toHaveText('50');
  await expect(entry.locator('.history-row-diff del')).toHaveText('200');
  await entry.locator('.history-row-restore').click();
  await expect.poll(() => page.evaluate(() => nodes[0].text)).toBe('Ship to 50 customers');
});

// A version far from the document now lists the first 300 changes and counts the rest.
test('a very different version lists the first 300 changes and counts the rest', async ({ page }) => {
  await open(page);
  await page.evaluate(async () => {
    createDoc(); setDocTitleField('Plan');
    const rows = Array.from({ length: 320 }, (_, i) => normalizeNode({ id: i + 1, depth: 0, text: 'Row ' + (i + 1), parentId: null }));
    await saveDocRevisions(currentDocId, [{ ts: Date.now() - 6e5, reason: 'Auto', device: '', nodes: rows, title: 'Plan', diagrams: [], qa: [], remarks: [] }]);
    nodes = [normalizeNode({ id: 999, depth: 0, text: '', parentId: null })]; rebuildParentIds(); render();
    openVersionHistory(currentDocId);
  });
  await page.locator('#history-modal-body .history-row-open').first().click();
  await expect(page.locator('.history-preview-tabs [aria-selected=true]')).toHaveText('Changes (321)');
  await expect(page.locator('.history-change')).toHaveCount(300);
  await expect(page.locator('.history-change-more')).toHaveText('…and 21 more row changes. Whole document shows them all.');
  await page.getByRole('tab', { name: 'Whole document' }).click();
  await expect(page.locator('.history-preview-row.is-added')).toHaveCount(320);
});
