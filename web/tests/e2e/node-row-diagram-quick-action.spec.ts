import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

async function dismissOverlays(page: import('@playwright/test').Page) {
  const landing = page.locator('#sakura-landing-overlay');
  if (await landing.isVisible().catch(() => false)) {
    await page.evaluate(() => { const el = document.getElementById('sakura-landing-overlay'); if (el) el.style.display='none'; });
  }
  const welcome = page.locator('#welcome-overlay');
  if (await welcome.isVisible().catch(() => false)) {
    await page.evaluate(() => document.getElementById('welcome-overlay')?.classList.remove('open'));
  }
}

async function seedOneNode(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    // @ts-expect-error -- bare globals from index.html
    nodes = [{ id: 1, depth: 0, text: 'Parent', parentId: null, isCheckbox: false, checked: false, note: '', tags: [], styles: {} }];
    // @ts-expect-error
    collapsedIds = new Set();
    // @ts-expect-error
    selectedId = null; multiSelectedIds = []; selectAllMode = false; focusedId = null; undoStack = []; editingId = null;
    // @ts-expect-error
    nextId = 2;
    // @ts-expect-error
    diagrams = [];
    // @ts-expect-error
    render();
  });
}

// "Add diagram..." reuses the same CTX_ACTION_META/CTX_ACTION_ORDER machinery notes/remarks/Q&A
// already use for the right-click menu's quick row and its "More" panel -- it was simply missing
// from that list. These tests cover both surfaces.
test.describe('Right-click "Add diagram..." quick action', () => {
  test('is offered in the quick row by default and creates a diagram anchored to the node', async ({ page }) => {
    await page.goto('file://' + indexPath);
    await dismissOverlays(page);
    await seedOneNode(page);

    const row = page.locator('.node-row[data-id="1"]');
    await row.click({ button: 'right' });

    const diagramBtn = page.locator('#context-quickbar .pv-qm-btn[data-action="diagram"]');
    await expect(diagramBtn).toBeVisible();

    await diagramBtn.click();
    // It opens the Add diagram menu (owner 2026-12-17): Blank diagram, then starters by category.
    await page.locator('.sb-context-item', { hasText: 'Blank diagram' }).click();

    await expect(page.locator('#diagram-editor-overlay')).toHaveClass(/open/);
    // @ts-expect-error
    const anchor = await page.evaluate(() => diagrams[0]?.anchorNodeId);
    expect(anchor).toBe(1);
    // @ts-expect-error
    expect(await page.evaluate(() => diagrams[0]?.xml)).toBe('');
  });

  test('offers starters by category; one opens in the editor with its drawing and title', async ({ page }) => {
    await page.goto('file://' + indexPath);
    await dismissOverlays(page);
    await seedOneNode(page);

    await page.locator('.node-row[data-id="1"]').click({ button: 'right' });
    await page.locator('#context-quickbar .pv-qm-btn[data-action="diagram"]').click();

    // The categories, in order, after Blank diagram.
    const groups = page.locator('.sb-context-item[data-diagram-group]');
    await expect(groups).toHaveText(['Process', 'Software', 'Cloud', 'SAP', 'Project & delivery']);
    await groups.filter({ hasText: 'Software' }).hover();
    const c4 = page.locator('.sb-context-item[data-diagram-starter="c4-context"]');
    await expect(c4).toBeVisible();
    await expect(c4).toContainText('The system, its users and neighbours');
    await c4.click();

    await expect(page.locator('#diagram-editor-overlay')).toHaveClass(/open/);
    await expect(page.locator('#diagram-editor-title-input')).toHaveValue('System context');
    // @ts-expect-error
    const d = await page.evaluate(() => ({ anchor: diagrams[0]?.anchorNodeId, xml: diagrams[0]?.xml, title: diagrams[0]?.title }));
    expect(d.anchor).toBe(1);
    expect(d.title).toBe('System context');
    expect(d.xml).toContain('mxgraph.c4.person2');
    // The editor lists the shape libraries the starters use (draw.io's libs URL parameter).
    const src = await page.locator('#diagram-editor-iframe-wrap iframe').getAttribute('src');
    expect(decodeURIComponent(new URL(src!).searchParams.get('libs') || '')).toContain('c4;aws4;azure2;gcp2;sap');
  });
});
