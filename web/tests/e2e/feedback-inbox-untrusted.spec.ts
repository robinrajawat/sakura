import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Anyone, signed in or not, can file feedback, so a report's fields are drawn as text only.
test('a feedback report cannot run code in the inbox', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); });
  await page.goto('file://' + indexPath);
  const got = await page.evaluate(async () => {
    const w = window as unknown as { __ran?: number };
    const bad = '"><img src=x onerror="window.__ran=1">';
    const fields = { kind: bad, message: bad, email: bad, url: bad, userAgent: bad, status: bad, priority: bad, resolutionNote: bad, createdAt: bad };
    const mod = { query: () => ({}), collection: () => ({}), orderBy: () => ({}), limit: () => ({}), getDocs: async () => ({ docs: [{ id: 'x" autofocus onfocus="window.__ran=1', data: () => fields }] }) };
    // @ts-expect-error -- bare globals from index.html
    firestoreMods = { mod, db: {} };
    // @ts-expect-error -- bare globals from index.html
    const loaded = await loadFeedbackInboxItems();
    const draw = async (items: { id: string }[]) => {
      // @ts-expect-error -- bare globals from index.html
      feedbackInboxItems = items; feedbackInboxStatusFilter = 'all'; feedbackInboxKindFilter = 'all'; feedbackInboxExpandedId = items[0].id; renderFeedbackInboxList();
      await new Promise((r) => setTimeout(r, 200));
      return document.querySelectorAll('#feedback-inbox-list img').length;
    };
    return { item: loaded[0], loadedImgs: await draw(loaded), rawImgs: await draw([{ ...fields, id: 'raw' }]), ran: w.__ran ?? 0, text: document.getElementById('feedback-inbox-list')!.textContent };
  });
  expect(got.item).toMatchObject({ kind: 'feedback', status: 'open', priority: 'medium', createdAt: 0 });
  expect([got.loadedImgs, got.rawImgs, got.ran]).toEqual([0, 0, 0]);
  expect(got.text).toContain('onerror'); // still readable, as text
});
