import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Refining a diagram with your AI assistant (owner 2026-12-15): the assistant suggests a revised
// drawing (MCP suggest_diagram_change → suggestions/{uid}/items + a diagram_suggestion notice). The
// person compares the diagram now and as suggested, then Apply (a version is kept first, Undo offered)
// or Discard. Firestore is an in-memory store keyed by path; draw.io is played by a stub page that
// answers 'load' + 'export' with a picture of whatever it was given.

const OLD = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Old" vertex="1" parent="1"><mxGeometry width="80" height="40" as="geometry"/></mxCell></root></mxGraphModel>';
const NEW = OLD.replace('value="Old"', 'value="New"');
const OLD_PIC = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><text y="20">Old</text></svg>').toString('base64');

const DRAWIO_STUB = `<!doctype html><script>
let xml='';
addEventListener('message',e=>{ const m=JSON.parse(e.data);
  if(m.action==='load')xml=m.xml;
  if(m.action==='export')parent.postMessage(JSON.stringify({event:'export',data:'data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><text y="20">'+(xml.includes('New')?'New':'Old')+'</text></svg>')}),'*');
});
parent.postMessage(JSON.stringify({event:'init'}),'*');
</script>`;

async function setup(page: Page, { drawio = true, baseSig = 'match' }: { drawio?: boolean; baseSig?: 'match' | 'stale' } = {}) {
  if (drawio) await page.route('https://embed.diagrams.net/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: DRAWIO_STUB }));
  else await page.route('https://embed.diagrams.net/**', (r) => r.abort());
  await page.addInitScript(() => {
    try { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); } catch { /* storage unavailable */ }
  });
  await page.goto('file://' + indexPath);
  await expect.poll(() => page.evaluate('typeof render === "function"')).toBe(true);
  return page.evaluate(({ OLD, NEW, OLD_PIC, baseSig }) => {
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
    // Bare globals from index.html, reached through eval so TypeScript leaves them alone.
    const g = (code: string) => (0, eval)(code);
    g('loadFirestoreMods = async () => window.__fsMods');
    w.__fsMods = { mod, db: {} };
    g(`currentUser = { uid: 'me', displayName: 'Me' }; createDoc();
      nodes = [{ id: 1, depth: 0, text: 'Flow', parentId: null, isCheckbox: false, checked: false, note: '', tables: [], images: [], tags: [], styles: {} }];
      rebuildParentIds(); nextId = 2; selectedId = 1;`);
    g('diagrams').splice(0, Infinity, { id: 'g1', title: 'Login flow', xml: OLD, previewSvg: OLD_PIC, pageSvgs: [{ name: '', svg: OLD_PIC }], pageCount: 1, note: '', anchorNodeId: 1, createdAt: 1, modifiedAt: 1, _hydrated: true });
    g('render(); saveToStorage();');
    const docId = g('currentDocId') as string;
    const sig = baseSig === 'match' ? (g('diagramXmlSig') as (x: string) => string)(OLD) : 'stale';
    store['suggestions/me/items/s1'] = { fromUid: 'me', fromEmail: '', fromDisplayName: 'Claude', kind: 'diagram', docId, docTitle: 'Plan', diagramId: 'g1', diagramTitle: 'Login flow', xml: NEW, baseSig: sig, summary: 'Renamed the box to New.', createdAt: Date.now() };
    store['notifications/me/items/n1'] = { type: 'diagram_suggestion', fromUid: 'me', docId: 's1', docTitle: 'Login flow', createdAt: Date.now(), read: false };
    g(`notifItems = [{ id: 'n1', type: 'diagram_suggestion', fromUid: 'me', fromDisplayName: 'Claude', docId: 's1', docTitle: 'Login flow', createdAt: Date.now(), read: false },
                     { id: 'n2', type: 'diagram_suggestion', fromUid: 'someone-else', docId: 'sX', docTitle: 'Sneaky', createdAt: Date.now(), read: false }];
      toggleNotifMenu(true); renderNotifList();`);
    return docId;
  }, { OLD, NEW, OLD_PIC, baseSig });
}
const storeKeys = (page: Page) => page.evaluate(() => Object.keys((window as unknown as { __store: object }).__store).sort());

test('review compares the diagram before and after; Apply keeps a version, replaces the drawing, and can be undone', async ({ page }) => {
  const docId = await setup(page);
  // Only the assistant's own suggestion is in the inbox; one written by anyone else is not shown.
  const item = page.locator('#notif-list .notif-item');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('Your AI assistant suggested a change to Login flow');
  await item.getByRole('button', { name: 'Review' }).click();

  const overlay = page.locator('#diagram-suggestion-overlay');
  await expect(overlay).toHaveClass(/open/);
  await expect(page.locator('#diagram-suggestion-title')).toHaveText('Suggested change: Login flow');
  await expect(page.locator('#diagram-suggestion-summary')).toHaveText('Renamed the box to New.');
  await expect(page.locator('#diagram-suggestion-warning')).toBeHidden();
  await expect(page.locator('#diagram-suggestion-now img')).toHaveAttribute('src', /^data:image\/svg\+xml/);
  await expect(page.locator('#diagram-suggestion-new img')).toHaveAttribute('src', /^data:image\/svg\+xml/);
  const newPic = await page.locator('#diagram-suggestion-new img').getAttribute('src');
  expect(Buffer.from(newPic!.split(',')[1], 'base64').toString()).toContain('New');
  // Zoom: actual size lets each picture scroll; click again to fit.
  await page.locator('#diagram-suggestion-zoom').click();
  await expect(overlay).toHaveClass(/actual-size/);
  await page.locator('#diagram-suggestion-zoom').click();
  await expect(overlay).not.toHaveClass(/actual-size/);

  await page.locator('#diagram-suggestion-apply').click();
  await expect(overlay).not.toHaveClass(/open/);
  await expect.poll(() => page.evaluate('diagrams[0].xml')).toContain('value="New"');
  expect(await page.evaluate('diagrams[0].previewSvg')).toBe(newPic);
  // The result is shown: the diagram opens under its row.
  expect(await page.evaluate('inlineExpandDiagramNodeIds.has(1)')).toBe(true);
  // The suggestion and its notice are gone; a version of the document as it was is kept.
  await expect.poll(() => storeKeys(page)).not.toContain('suggestions/me/items/s1');
  expect(await storeKeys(page)).not.toContain('notifications/me/items/n1');
  const versions = await page.evaluate(async (id) => (0, eval)('loadDocRevisions')(id), docId) as Array<{ reason: string; diagrams: Array<{ xml: string }> }>;
  const before = versions.find((v) => v.reason.startsWith('Before your AI assistant'));
  expect(before).toBeTruthy();
  expect(JSON.stringify(before!.diagrams)).toContain('value=\\"Old\\"');
  // Undo puts the old drawing and picture back.
  await expect(page.locator('#toast')).toContainText('Applied the suggested change to “Login flow”');
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => page.evaluate('diagrams[0].xml')).toContain('value="Old"');
  expect(await page.evaluate('diagrams[0].previewSvg')).toContain('data:image/svg+xml;base64,');
});

test('a diagram changed after the assistant read it is flagged before applying', async ({ page }) => {
  await setup(page, { baseSig: 'stale' });
  await page.locator('#notif-list .notif-item').getByRole('button', { name: 'Review' }).click();
  await expect(page.locator('#diagram-suggestion-warning')).toBeVisible();
  await expect(page.locator('#diagram-suggestion-warning')).toContainText('changed after your AI assistant read it');
});

test('without draw.io the comparison says so, and Discard removes the suggestion after its Undo window', async ({ page }) => {
  await setup(page, { drawio: false });
  await page.evaluate('DECLINE_UNDO_MS = 300');
  await page.locator('#notif-list .notif-item').getByRole('button', { name: 'Review' }).click();
  await expect(page.locator('#diagram-suggestion-new')).toContainText('can’t be reached', { timeout: 20000 });
  await page.locator('#diagram-suggestion-discard').click();
  await expect(page.locator('#diagram-suggestion-overlay')).not.toHaveClass(/open/);
  await expect.poll(() => storeKeys(page)).not.toContain('suggestions/me/items/s1');
  expect(await storeKeys(page)).not.toContain('notifications/me/items/n1');
  // Nothing changed in the diagram.
  expect(await page.evaluate('diagrams[0].xml')).toContain('value="Old"');
});
