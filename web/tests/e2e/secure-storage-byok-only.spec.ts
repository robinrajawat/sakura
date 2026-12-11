import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Secure storage encrypts your own (BYOK) AI keys, so on Sakura Hosted AI it's hidden — unless
// it's already set up, since saved BYOK keys can still serve as fallbacks there and Lock now /
// Turn off must stay reachable.
test.describe('Secure storage shows only for Bring your own key', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('sakura_welcome_seen', '1'));
    await page.goto('file://' + indexPath);
    await page.evaluate(() => {
      const landing = document.getElementById('sakura-landing-overlay');
      if (landing) landing.style.display = 'none';
      document.getElementById('welcome-overlay')?.classList.remove('open');
    });
    await page.evaluate(() => {
      if (!document.getElementById('settings-panel')?.classList.contains('open')) document.getElementById('settings-toggle')?.click();
      // @ts-expect-error -- bare global from index.html
      applySettingsCategory('ai');
    });
    await expect(page.locator('#settings-panel')).toHaveClass(/open/);
  });

  test('hidden on Hosted AI, back on Bring your own key', async ({ page }) => {
    const section = page.locator('#settings-section-ai-secure-storage');
    await expect(section).toBeVisible();

    await page.locator('#ai-mode-hosted-btn').click();
    await expect(section).toBeHidden();

    // A settings search doesn't bring it back on Hosted.
    // @ts-expect-error -- bare global from index.html
    await page.evaluate(() => filterSettingsPanel('encrypt'));
    await expect(section).toBeHidden();
    // @ts-expect-error -- bare global from index.html
    await page.evaluate(() => filterSettingsPanel(''));

    await page.locator('#ai-mode-byok-btn').click();
    await expect(section).toBeVisible();
  });

  test('stays on Hosted AI while it is set up', async ({ page }) => {
    const section = page.locator('#settings-section-ai-secure-storage');
    await page.locator('#ai-mode-hosted-btn').click();
    await expect(section).toBeHidden();

    await page.evaluate(() => {
      localStorage.setItem('sakura_vault_meta_v1', JSON.stringify({ salt: 'x', verifier: 'y' }));
      // @ts-expect-error -- bare global from index.html
      updateVaultStatusUI();
    });
    await expect(section).toBeVisible();
    await expect(page.locator('#vault-unlock-btn')).toBeVisible();
  });

  test('hidden while AI is switched off, back when it is on', async ({ page }) => {
    const section = page.locator('#settings-section-ai-secure-storage');
    await expect(section).toBeVisible();
    // @ts-expect-error -- bare global from index.html
    await page.evaluate(() => setFeatureEnabled('ai', false));
    await expect(section).toBeHidden();
    // @ts-expect-error -- bare global from index.html
    await page.evaluate(() => setFeatureEnabled('ai', true));
    await expect(section).toBeVisible();
  });
});
