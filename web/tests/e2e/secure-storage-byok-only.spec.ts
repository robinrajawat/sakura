import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

// Secure storage encrypts your own (BYOK) AI keys. Sakura Hosted AI never uses them (no fallback
// between the two modes), so the section shows only with Bring your own key and AI switched on,
// even once it's set up.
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

  test('stays hidden on Hosted AI and with AI off even once set up', async ({ page }) => {
    const section = page.locator('#settings-section-ai-secure-storage');
    await page.evaluate(() => {
      localStorage.setItem('sakura_vault_meta_v1', JSON.stringify({ salt: 'x', verifier: 'y' }));
      // @ts-expect-error -- bare global from index.html
      updateVaultStatusUI();
    });
    await expect(section).toBeVisible();
    await expect(page.locator('#vault-unlock-btn')).toBeVisible();

    await page.locator('#ai-mode-hosted-btn').click();
    await expect(section).toBeHidden();
    await page.locator('#ai-mode-byok-btn').click();
    await expect(section).toBeVisible();

    // @ts-expect-error -- bare global from index.html
    await page.evaluate(() => setFeatureEnabled('ai', false));
    await expect(section).toBeHidden();
  });

  test('Hosted AI never falls back to your own keys; BYOK still does', async ({ page }) => {
    const chains = await page.evaluate(() => {
      localStorage.setItem('sakura_ai_prefs_v1', JSON.stringify({ key_gemini: 'g-key', key_groq: 'q-key' }));
      // @ts-expect-error -- bare globals from index.html
      aiFallbackEnabled = true; aiFallbackOrder = [{ id: 'gemini', enabled: true }, { id: 'groq', enabled: true }];
      // @ts-expect-error
      aiProvider = AI_HOSTED_PROVIDER_ID;
      // @ts-expect-error
      const hosted = getEffectiveFallbackChain().length; const helps = vaultUnlockWouldHelp();
      // @ts-expect-error
      aiProvider = 'openai';
      // @ts-expect-error
      const byok = getEffectiveFallbackChain().map((c) => c.provider.id);
      return { hosted, helps, byok };
    });
    expect(chains).toEqual({ hosted: 0, helps: false, byok: ['gemini', 'groq'] });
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
