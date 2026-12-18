import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// Import from a backup (owner 2026-12-18: "We allow the complete data download from sakura, but no
// import path for it?"): the documents in a Backup / Download all data file come in as new copies in
// an "Imported <date>" folder; nothing already here is replaced, and the file's trash stays out.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); } catch { /* storage unavailable */ } });
  await page.setViewportSize({ width: 1300, height: 800 });
  await page.goto('file://' + indexPath);
  await page.waitForFunction('typeof render === "function"');
});

function backupFile() {
  const doc = (title: string, text: string, extra = {}) => JSON.stringify({ rowFormat: 1, nodes: [{ id: 1, depth: 0, text, parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {} }], nextId: 2, title, ...extra });
  const data: Record<string, string | object> = {
    sakura_docs_index_v1: JSON.stringify([
      { id: 'dA', title: 'Plan', updatedAt: 1 },
      { id: 'dB', title: 'Notes', updatedAt: 2, icon: '📌' },
      { id: 'dT', title: 'Binned', updatedAt: 3, trashedAt: 4 },
    ]),
    sakura_doc_v1_dA: doc('Plan', 'Plan row', { diagrams: [{ id: 'dg1', title: 'Flow', anchorNodeId: 1 }] }),
    sakura_doc_v1_dB: doc('Notes', 'Notes row'),
    sakura_doc_v1_dT: doc('Binned', 'Binned row'),
    'idb::diagblob:dA:dg1': { xml: '<mxfile/>' },
    sakura_v001_prefs: '{"theme":"dark"}',
  };
  return { name: 'sakura-backup-2026-12-18.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ _sakuraExport: true, formatVersion: 1, exportedAt: 1, data })) };
}

test('File Explorer + → Import takes a backup file and adds its documents as copies in a new folder', async ({ page }) => {
  const before = await page.evaluate(() => (window as any).eval('loadDocsIndex().map(d => d.id)'));
  const items = await page.evaluate(() => (window as any).eval('sbNewMenuItems().map(i => i.label)'));
  expect(items).toContain('Import (.md, .opml, backup)…');
  await page.locator('#sakura-opml-file-input').setInputFiles(backupFile());
  await expect.poll(() => page.evaluate(() => (window as any).eval('loadDocsIndex().length'))).toBe(before.length + 2);
  const r = await page.evaluate(async (before) => (window as any).eval(`(async () => {
    const added = loadDocsIndex().filter(d => !${JSON.stringify(before)}.includes(d.id));
    const map = loadDocFolderMap(); const folder = loadFolders().find(f => f.id === map[added[0].id]);
    const docs = added.map(d => JSON.parse(localStorage.getItem(docKey(d.id))));
    const plan = added.find(d => d.title === 'Plan'); const planDoc = JSON.parse(localStorage.getItem(docKey(plan.id)));
    const blob = await idbGet('diagblob:' + plan.id + ':' + planDoc.diagrams[0].id);
    return { titles: added.map(d => d.title).sort(), icon: added.find(d => d.title === 'Notes').icon, folder: folder && folder.name, sameFolder: added.every(d => map[d.id] === folder.id),
      texts: docs.map(d => d.nodes[0].text).sort(), newDiagramId: planDoc.diagrams[0].id !== 'dg1', blob: blob && blob.xml, theme: localStorage.getItem('sakura_v001_prefs') };
  })()`), before);
  expect(r.titles).toEqual(['Notes', 'Plan']);
  expect(r.icon).toBe('📌');
  expect(r.folder).toMatch(/^Imported /);
  expect(r.sameFolder).toBe(true);
  expect(r.texts).toEqual(['Notes row', 'Plan row']);
  expect(r.newDiagramId).toBe(true);
  expect(r.blob).toBe('<mxfile/>');
  expect(r.theme).not.toBe('{"theme":"dark"}'); // settings in the file are not applied
  // Everything that was here is still here.
  const after = await page.evaluate(() => (window as any).eval('loadDocsIndex().map(d => d.id)'));
  for (const id of before) expect(after).toContain(id);
  await expect(page.locator('#toast')).toContainText('Imported 2 documents');
});

test('a file that is not a backup is refused and changes nothing', async ({ page }) => {
  const n = await page.evaluate(() => (window as any).eval('loadDocsIndex().length'));
  await page.locator('#sakura-opml-file-input').setInputFiles({ name: 'other.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await expect(page.locator('#toast')).toContainText('not a Sakura backup');
  expect(await page.evaluate(() => (window as any).eval('loadDocsIndex().length'))).toBe(n);
  expect(await page.evaluate(() => (window as any).eval('loadFolders().length'))).toBe(0);
});

test('Settings › Data offers Import documents from backup, signed in or not', async ({ page }) => {
  await expect(page.locator('#sb-import-docs-row')).toHaveCount(1);
  await expect(page.locator('#sb-import-docs-row')).toContainText('Nothing is replaced');
});
