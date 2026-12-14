import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// filterSettingsPanel shows every row of the open Settings page whenever Settings opens or changes
// page. Rows that code hides must stay hidden through that (CONDITIONAL_SETTINGS_FIELDS): a verified
// account was asked to "Verify your email" again on opening Account, and a signed-in one was offered
// the whole-workspace Restore from backup (owner 2026-12-14).
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sakura_welcome_seen', '1'));
  await page.goto('file://' + indexPath);
  await page.evaluate(() => {
    const l = document.getElementById('sakura-landing-overlay');
    if (l) l.style.display = 'none';
    document.getElementById('welcome-overlay')?.classList.remove('open');
  });
});

// A signed-in account as updateAccountUI leaves the page, without Firebase.
async function signIn(page: import('@playwright/test').Page, verified: boolean) {
  await page.evaluate(async (v) => {
    const sec = document.getElementById('settings-section-account-danger')!;
    sec.dataset.featureHidden = ''; sec.style.display = '';
    const user = { uid: 'u1', email: 'a@example.com', emailVerified: v, providerData: [{ providerId: 'password' }] };
    // @ts-expect-error -- bare globals from index.html
    currentUser = user; noteEmailVerifiedCheck(user, null); updateVerifyEmailRow(user);
    // @ts-expect-error
    applyDataSettingsForAccount();
    // @ts-expect-error
    await idbSet('preRestoreSnapshot', { payload: {}, savedAt: Date.now(), reason: 'restore from backup file' });
    // @ts-expect-error
    await updatePreRestoreSnapshotStatus();
    if (!document.getElementById('settings-panel')?.classList.contains('open')) document.getElementById('settings-toggle')?.click();
  }, verified);
}

async function openPage(page: import('@playwright/test').Page, cat: string) {
  // @ts-expect-error -- bare global from index.html
  await page.evaluate((c) => applySettingsCategory(c), cat);
}

test('a verified account is not asked to verify on opening Account', async ({ page }) => {
  await signIn(page, true);
  await openPage(page, 'general');
  await openPage(page, 'account');
  await expect(page.locator('#settings-section-account-danger')).toBeVisible();
  await expect(page.locator('#settings-verify-email-row')).toBeHidden();
});

test('an unverified email account still sees Verify your email', async ({ page }) => {
  await signIn(page, false);
  await openPage(page, 'account');
  await expect(page.locator('#settings-verify-email-row')).toBeVisible();
});

test('signed in, Data never offers the whole-workspace Restore or its Undo', async ({ page }) => {
  await signIn(page, true);
  await openPage(page, 'data');
  await expect(page.locator('#sb-export-all-btn')).toBeVisible();
  await expect(page.locator('#sb-restore-row')).toBeHidden();
  await expect(page.locator('#sb-undo-restore-row')).toBeHidden();
  // Nor does a settings search bring them back.
  // @ts-expect-error -- bare global from index.html
  await page.evaluate(() => filterSettingsPanel('restore'));
  await expect(page.locator('#sb-restore-row')).toBeHidden();
  await expect(page.locator('#sb-undo-restore-row')).toBeHidden();
});
