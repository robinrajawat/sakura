import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('sakura_welcome_seen', '1'));
  await page.goto('file://' + indexPath);
  await page.evaluate(() => {
    const l = document.getElementById('sakura-landing-overlay');
    if (l) l.style.display = 'none';
    document.getElementById('welcome-overlay')?.classList.remove('open');
  });
});

test('Rewrite with no AI key says what to set up and opens AI settings', async ({ page }) => {
  await page.click('#es-first-row-btn');
  await page.keyboard.type('fix teh data', { delay: 20 });
  await page.keyboard.press('Escape');
  await page.locator('.node-row').first().click({ button: 'right' });
  await page.locator('#context-quickbar [data-action="ai-rewrite"]').click();
  await expect(page.locator('#sakura-modal-title')).toHaveText('Set up AI');
  await expect(page.locator('#sakura-modal-body')).toContainText('Settings › AI, or switch');
  await expect(page.locator('#sakura-modal-actions button')).toHaveText(['Not now', 'Open settings']);
  await page.locator('#sakura-modal-actions button', { hasText: 'Open settings' }).click();
  await expect(page.locator('#sakura-modal-overlay')).not.toHaveClass(/open/);
  await expect(page.locator('#settings-panel')).toHaveClass(/open/);
});

test('a real provider failure keeps its message, titled with the provider name', async ({ page }) => {
  await page.evaluate(() => {
    // @ts-expect-error — global from index.html
    showAiErrorModal('gemini', new Error('Quota exceeded'));
  });
  await expect(page.locator('#sakura-modal-title')).toHaveText('Gemini error');
  await expect(page.locator('#sakura-modal-body')).toHaveText('Quota exceeded');
  await expect(page.locator('#sakura-modal-actions button')).toHaveText(['Copy', 'Dismiss']);
});

test('Hosted AI out of allowance says when it resets and offers your own key', async ({ page }) => {
  await page.evaluate(() => {
    // @ts-expect-error — global from index.html
    showAiErrorModal('Sakura Hosted AI', new Error('Daily AI quota exceeded'));
  });
  await expect(page.locator('#sakura-modal-title')).toHaveText('Today’s AI allowance is used up');
  await expect(page.locator('#sakura-modal-body')).toContainText('It resets tomorrow');
  await expect(page.locator('#sakura-modal-actions button')).toHaveText(['Not now', 'Open settings']);
});

// The "Auto-rewrite paused" chip: on Hosted AI, unlocking Secure Storage can't help (Hosted never
// uses your keys), so it opens AI settings instead of asking for the passphrase; on BYOK it unlocks.
for (const hosted of [true, false]) {
  test(`paused auto-rewrite chip on ${hosted ? 'Hosted AI opens settings' : 'BYOK asks to unlock'} while Secure Storage is locked`, async ({ page }) => {
    await page.evaluate((h) => {
      localStorage.setItem('sakura_vault_meta_v1', JSON.stringify({ salt: 'x', verifier: 'y' }));
      // @ts-expect-error — globals from index.html
      vaultCryptoKey = null; aiProvider = h ? AI_HOSTED_PROVIDER_ID : 'gemini';
      // @ts-expect-error
      autoRewriteEnabled = true; autoRewriteQueue = new Set([1]); _autoRewritePausedNoKey = true;
      document.getElementById('sb-auto-rewrite-chip')?.click();
    }, hosted);
    if (hosted) {
      await expect(page.locator('#settings-panel')).toHaveClass(/open/);
      await expect(page.locator('#sakura-modal-overlay')).not.toHaveClass(/open/);
    } else {
      await expect(page.locator('#sakura-modal-title')).toHaveText('Unlock Secure Storage');
    }
  });
}
