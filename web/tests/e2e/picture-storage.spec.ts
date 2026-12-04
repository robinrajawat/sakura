import { test, expect, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Owner 2026-12-03 ("Any issues related to data loss? Robustness of the application?"): pictures
// lived inside their document, so a few screenshots stopped it syncing (1 MB per document in the
// account) and a few dozen filled the device (~5 MB for everything). A big picture is now stored
// once on its own (IndexedDB pic:<key>, users/{uid}/pictures/<key>) and the document keeps a
// reference: a small valid picture carrying the key, so nothing that copies `src` can lose it.


test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('sakura_welcome_seen', '1');
    sessionStorage.setItem('sakura_landing_dismissed', 'true');
  });
  await page.goto('file://' + indexPath);
  await page.waitForFunction(() => typeof (window as any).createDoc === 'function');
  // A real picture well over the size that's stored apart: noise doesn't compress.
  await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 120; c.height = 120;
    const g = c.getContext('2d')!; const d = g.createImageData(120, 120);
    let x = 12345; for (let i = 0; i < d.data.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; d.data[i] = i % 4 === 3 ? 255 : x & 255; }
    g.putImageData(d, 0, 0);
    (window as any).__big = c.toDataURL('image/png');
  });
});

const docWithPicture = (page: Page) => page.evaluate(() => {
  const w = window as any;
  w.eval(`createDoc(); nodes=[normalizeNode({id:1,depth:0,text:'Shot',images:[{id:'a',src:window.__big,caption:'Cap'}]})]; nextId=2; dirty=true; saveToStorage(); render();`);
  return w.eval('currentDocId') as string;
});
const stored = (page: Page, id: string) => page.evaluate((id) => localStorage.getItem('sakura_doc_v1_' + id) || '', id);
const keyOfBig = (page: Page) => page.evaluate(() => (window as any).eval(`pictureKey(window.__big)`) as string);

test('a big picture leaves the stored document once it is stored on the device, and comes back after a reload', async ({ page }) => {
  const id = await docWithPicture(page);
  const big = await page.evaluate(() => (window as any).__big as string);
  expect(big.length).toBeGreaterThan(20000);
  await expect.poll(async () => (await stored(page, id)).includes('data-sakura-pic')).toBe(true);
  const rec = await stored(page, id);
  expect(rec.includes(big)).toBe(false);
  expect(rec.length).toBeLessThan(5000);
  expect(rec).toContain('"caption":"Cap"');
  const key = await keyOfBig(page);
  expect(await page.evaluate((k) => (window as any).eval(`idbGet('pic:${k}')`), key)).toBe(big);

  // What a reload leaves: the stored document and the device store, nothing in memory. Simulated in
  // the page, because a real page.reload() of a file:// page loses all of localStorage in this test
  // browser about 1 time in 8 (0 in 30 over an https address, so not something users hit).
  await page.evaluate((id) => (window as any).eval(`_picCache.clear(); _picOnDevice.clear(); nodes=[]; loadDocFromStorage('${id}'); render();`), id);
  await expect(page.locator('#editor-pane')).toContainText('Shot');
  await expect.poll(() => page.locator('.node-image-strip img').first().getAttribute('src')).toBe(big);
  expect(await page.evaluate(() => (window as any).eval('nodes[0].images[0].src'))).toBe(big);
  expect(await page.evaluate(() => (window as any).eval('nodes[0].images[0].caption'))).toBe('Cap');
});

test('re-saving after the picture moved out is not a change: nothing is sent', async ({ page }) => {
  const id = await docWithPicture(page);
  await expect.poll(async () => (await stored(page, id)).includes('data-sakura-pic')).toBe(true);
  const sent = await page.evaluate(() => {
    const w = window as any; let n = 0; const orig = w.queueSync;
    w.queueSync = (...a: unknown[]) => { n++; return orig(...a); };
    w.eval('saveToStorage(); render(); saveToStorage();');
    w.queueSync = orig; return n;
  });
  expect(sent).toBe(0);
});

test('a reference to a picture that is nowhere says so, and saving keeps the reference and the caption', async ({ page }) => {
  const ref = await page.evaluate(() => (window as any).eval(`pictureRefSrc('p0123456789abcdef-zz')`) as string);
  const id = await page.evaluate((ref) => {
    const w = window as any; w.__ref = ref;
    w.eval(`createDoc(); nodes=[normalizeNode({id:1,depth:0,text:'Lost',images:[{id:'a',src:window.__ref,caption:'Keep me'}]})]; nextId=2; dirty=true; saveToStorage(); render();`);
    return w.eval('currentDocId') as string;
  }, ref);
  const shown = page.locator('.node-image-strip img').first();
  await expect.poll(async () => decodeURIComponent((await shown.getAttribute('src')) || '')).toContain('Not here yet');
  await expect(shown).toHaveAttribute('data-tip', /Sign in to load this picture/);
  await page.evaluate(() => (window as any).eval(`nodes[0].text='Lost, edited'; dirty=true; saveToStorage();`));
  const rec = JSON.parse(await stored(page, id));
  expect(rec.nodes[0].images).toEqual([expect.objectContaining({ src: ref, caption: 'Keep me' })]);
  // Download and Copy say the picture isn't here, rather than handing over the box.
  await page.evaluate(() => (window as any).eval(`downloadNodeImage(1,'a',false)`));
  await expect(page.locator('.toast, #toast, [class*="toast"]').filter({ hasText: 'hasn’t reached this device yet' }).first()).toBeVisible();
});

// The account, with the in-memory Firestore stand-in other sync tests use.
async function fakeAccount(page: Page) {
  await page.evaluate(() => {
    const store: Record<string, Record<string, unknown>> = {};
    (window as any).__cloud = store;
    const ref = (_db: unknown, ...parts: string[]) => ({ path: parts.join('/') });
    const snap = (p: string) => ({ id: p.split('/').pop(), ref: { path: p }, exists: () => p in store, data: () => (p in store ? { ...store[p] } : undefined) });
    const set = (r: { path: string }, d: Record<string, unknown>, o?: { merge?: boolean }) => { store[r.path] = o && o.merge ? { ...(store[r.path] || {}), ...d } : { ...d }; };
    const mod = {
      doc: ref, collection: ref,
      getDoc: async (r: { path: string }) => snap(r.path),
      getDocs: async (r: { path: string }) => { const docs = Object.keys(store).filter((k) => k.startsWith(r.path + '/') && !k.slice(r.path.length + 1).includes('/')).map(snap); return { docs, empty: !docs.length }; },
      setDoc: async (r: { path: string }, d: Record<string, unknown>, o?: { merge?: boolean }) => set(r, d, o),
      deleteDoc: async (r: { path: string }) => { delete store[r.path]; },
      writeBatch: () => { const ops: (() => void)[] = []; return { set: (r: { path: string }, d: Record<string, unknown>, o?: { merge?: boolean }) => { ops.push(() => set(r, d, o)); }, delete: (r: { path: string }) => { ops.push(() => { delete store[r.path]; }); }, commit: async () => { ops.forEach((f) => f()); } }; },
      runTransaction: async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) => fn({ get: async (r: { path: string }) => snap(r.path), set: (r: { path: string }, d: Record<string, unknown>, o?: { merge?: boolean }) => set(r, d, o) }),
    };
    (window as any).__modObj = mod;
    (window as any).eval('firestoreMods={mod:window.__modObj,db:{}}; currentUser={uid:"u1"};');
  });
}
const cloud = (page: Page) => page.evaluate(() => (window as any).__cloud as Record<string, Record<string, unknown>>);

test('the picture goes to the account on its own first; the document there keeps its reference, small', async ({ page }) => {
  await fakeAccount(page);
  const id = await docWithPicture(page);
  const key = await keyOfBig(page);
  const big = await page.evaluate(() => (window as any).__big as string);
  await page.evaluate(async (id) => { await (window as any).eval(`pushDocToCloud(firestoreMods.mod, firestoreMods.db, '${id}')`); }, id);
  const c = await cloud(page);
  expect(c['users/u1/pictures/' + key].src).toBe(big);
  const docRec = c['users/u1/docs/' + id];
  const img = (docRec.nodes as { images: { src: string; caption: string }[] }[])[0].images[0];
  expect(img.src).toBe(await page.evaluate((k) => (window as any).eval(`pictureRefSrc('${k}')`), key));
  expect(img.caption).toBe('Cap');
  expect(JSON.stringify(docRec).length).toBeLessThan(5000);
});

test('another device reads the picture from the account and keeps it', async ({ page }) => {
  await fakeAccount(page);
  const key = await keyOfBig(page);
  const big = await page.evaluate(() => (window as any).__big as string);
  // The account has the picture; this device has never seen it.
  await page.evaluate(({ key, big }) => { (window as any).__cloud['users/u1/pictures/' + key] = { src: big }; }, { key, big });
  await page.evaluate((key) => {
    const w = window as any;
    w.eval(`createDoc(); nodes=[normalizeNode({id:1,depth:0,text:'From the phone',images:[{id:'a',src:pictureRefSrc('${key}'),caption:'Cap'}]})]; nextId=2; render();`);
    // Count redraws from here: the picture arriving is put in place without one.
    w.__renders = 0; const orig = w.render; w.render = (...a: unknown[]) => { w.__renders++; return orig(...a); };
  }, key);
  await expect.poll(() => page.locator('.node-image-strip img').first().getAttribute('src')).toBe(big);
  expect(await page.evaluate(() => (window as any).__renders)).toBe(0);
  expect(await page.evaluate(() => (window as any).eval('nodes[0].images[0].src'))).toBe(big);
  await expect.poll(() => page.evaluate((k) => (window as any).eval(`idbGet('pic:${k}')`), key)).toBe(big);
});

test('a picture read from the account that does not match its key is refused', async ({ page }) => {
  await fakeAccount(page);
  const key = await keyOfBig(page);
  await page.evaluate((key) => { (window as any).__cloud['users/u1/pictures/' + key] = { src: 'data:image/png;base64,' + 'Z'.repeat(9000) }; }, key);
  expect(await page.evaluate((k) => (window as any).eval(`readPicture('${k}')`), key)).toBeNull();
});

test('a copy sent to another account carries the picture itself, not the reference', async ({ page }) => {
  const id = await docWithPicture(page);
  await expect.poll(async () => (await stored(page, id)).includes('data-sakura-pic')).toBe(true);
  const big = await page.evaluate(() => (window as any).__big as string);
  const snap = await page.evaluate((id) => (window as any).eval(`docCopySnapshot('${id}')`), id);
  expect(snap.nodes[0].images[0].src).toBe(big);
});

test('a picture kept inside one copy and referred to in the other merges as the same picture', async ({ page }) => {
  const key = await keyOfBig(page);
  const r = await page.evaluate((key) => {
    const w = window as any;
    return w.eval(`(async()=>{
      const row=src=>({id:1,depth:0,text:'Shot',images:[{id:'a',src,caption:'Cap'}]});
      const base={nodes:[row(window.__big)],title:'T',nextId:2};
      const mine={nodes:[row(window.__big)],title:'T',nextId:2};
      const theirs={nodes:[row(pictureRefSrc('${key}'))],title:'T',nextId:2};
      const m=mergeDocs({...base,nodes:await picturesKeptOnDevice(base.nodes)},{...mine,nodes:await picturesKeptOnDevice(mine.nodes)},{...theirs,nodes:await picturesKeptOnDevice(theirs.nodes)});
      return {conflicts:m.conflicts,changed:m.changedFromTheirs,src:m.doc.nodes[0].images[0].src};
    })()`);
  }, key);
  expect(r.conflicts).toBe(0);
  expect(r.changed).toBe(false);
  expect(r.src).toBe(await page.evaluate((k) => (window as any).eval(`pictureRefSrc('${k}')`), key));
});

// Documents saved before pictures were stored apart keep them inside until their next save; a while
// after start-up their pictures move out too, without touching anything else.
const storedInlineDoc = (page: Page, id: string) => page.evaluate((id) => {
  const w = window as any;
  const doc = { nodes: [{ id: 1, depth: 0, text: 'Old', images: [{ id: 'a', src: w.__big, caption: 'Kept' }] }], nextId: 2, title: 'Old doc' };
  localStorage.setItem('sakura_doc_v1_' + id, JSON.stringify(doc));
  const idx = JSON.parse(localStorage.getItem('sakura_docs_index_v1') || '[]'); idx.push({ id, title: 'Old doc', updatedAt: 1 });
  localStorage.setItem('sakura_docs_index_v1', JSON.stringify(idx));
}, id);

test('an older document not open here has its pictures moved out, its content unchanged', async ({ page }) => {
  await storedInlineDoc(page, 'old1');
  const before = await stored(page, 'old1');
  const moved = await page.evaluate(() => (window as any).eval(`movePicturesOutOfStoredDocs(id=>id===currentDocId)`));
  expect(moved).toBe(1);
  const after = await stored(page, 'old1');
  expect(after.length).toBeLessThan(before.length / 5);
  expect(after).toContain('data-sakura-pic');
  expect(after).toContain('"caption":"Kept"');
  const same = await page.evaluate(({ a, b }) => (window as any).eval(`docSyncSignature(JSON.parse(${JSON.stringify(a)}))===docSyncSignature(JSON.parse(${JSON.stringify(b)}))`), { a: before, b: after });
  expect(same).toBe(true);
});

test('a document written while its pictures were being stored is left as it was written', async ({ page }) => {
  await storedInlineDoc(page, 'old2');
  const newer = await page.evaluate(() => {
    const w = window as any;
    const p = w.eval(`movePicturesOutOfStoredDocs(id=>id===currentDocId)`);
    // Another tab or a sync writes the document while the move waits on IndexedDB.
    const doc = { nodes: [{ id: 1, depth: 0, text: 'Edited elsewhere', images: [{ id: 'a', src: w.__big, caption: 'Kept' }] }], nextId: 2, title: 'Old doc' };
    const raw = JSON.stringify(doc); localStorage.setItem('sakura_doc_v1_old2', raw);
    return p.then(() => raw);
  });
  expect(await stored(page, 'old2')).toBe(newer);
});

test('another tab rewriting the open document with the same content raises no warning; a real change still does', async ({ page }) => {
  const id = await docWithPicture(page);
  await expect.poll(async () => (await stored(page, id)).includes('data-sakura-pic')).toBe(true);
  const fire = (newText: string) => page.evaluate(({ id, newText }) => {
    const key = 'sakura_doc_v1_' + id; const oldValue = localStorage.getItem(key)!;
    const d = JSON.parse(oldValue); d.selectedId = 1; d.nodes[0].text = newText;
    // Same content, kept the other way: the picture inside instead of its reference.
    d.nodes[0].images[0].src = (window as any).__big;
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: JSON.stringify(d) }));
  }, { id, newText });
  await fire('Shot');
  await page.waitForTimeout(200);
  await expect(page.locator('#cross-tab-banner-text')).not.toBeVisible();
  expect(await page.evaluate(() => (window as any).eval('_foreignDocVersionPending'))).toBeNull();
  await fire('Shot, edited in the other tab');
  await expect(page.locator('#cross-tab-banner-text')).toBeVisible();
});

test('a nearly full device store warns once, offering a backup when the documents are only here', async ({ page }) => {
  await page.evaluate(() => (window as any).eval(`localStorageChars=()=>4500000; movePicturesOutOfStoredDocs=async()=>0;`));
  await page.evaluate(() => (window as any).eval(`checkDeviceStorageRoom(true)`));
  const toast = page.locator('#toast');
  await expect(toast).toContainText('almost out of room');
  await expect(toast).toContainText('Back up');
  // Not again the same day.
  await page.evaluate(() => { document.getElementById('toast')!.textContent = ''; return (window as any).eval(`checkDeviceStorageRoom(true)`); });
  await page.waitForTimeout(300);
  await expect(toast).not.toContainText('almost out of room');
});
