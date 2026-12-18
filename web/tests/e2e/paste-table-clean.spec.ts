import { test, expect } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';

// A pasted table comes in as Sakura's own table (owner 2026-12-18: "when i copy paste table from
// word, it kind of carries it's formatting"): Word's, Docs' and web pages' widths, borders, shading,
// fonts and sizes go; words, emphasis, links, merged cells and alignment stay; a bold or shaded first
// row becomes the header row.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const indexPath = path.resolve(__dirname, '../../index.html');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('sakura_welcome_seen', '1'); sessionStorage.setItem('sakura_landing_dismissed', 'true'); } catch { /* storage unavailable */ } });
  await page.goto('file://' + indexPath);
  await page.waitForFunction('typeof render === "function"');
  await page.evaluate(() => (window as any).eval(`nodes=[normalizeNode({id:1,depth:0,text:'',parentId:null,isCheckbox:false,checked:false,note:'',tags:[],styles:{}})]; rebuildParentIds(); nextId=2; render(); beginEditAt(1,0);`));
});

async function pasteHtml(page, html: string, text = 'a\tb') {
  await page.evaluate(([h, t]) => { const dt = new DataTransfer(); dt.setData('text/html', h); dt.setData('text/plain', t); document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, [html, text]);
  await expect.poll(() => page.evaluate(() => (window as any).eval('(nodes[0].tables||[]).length'))).toBe(1);
  return page.evaluate(() => (window as any).eval('nodes[0].tables[0]')) as Promise<string>;
}

test('a Word table loses Word formatting and its bold, shaded first row becomes the header', async ({ page }) => {
  const word = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0}</style></head><body><!--StartFragment--><table class=MsoTableGrid border=1 cellspacing=0 cellpadding=0 width=601 style='width:450.8pt;border-collapse:collapse;border:none'><tr style='mso-yfti-irow:0'><td width=200 valign=top style='width:150pt;border:solid windowtext 1.0pt;background:#4472C4'><p class=MsoNormal><b><span style='color:white;font-family:"Arial"'>Area<o:p></o:p></span></b></p></td><td width=200 style='background:#4472C4'><p class=MsoNormal><b><span style='color:white'>Owner<o:p></o:p></span></b></p></td></tr><tr><td width=200 style='width:150pt;border:solid windowtext 1.0pt'><p class=MsoNormal><span style='font-size:9.0pt;font-family:"Times New Roman"'>Pricing <b>now</b><o:p></o:p></span></p><p class=MsoNormal>second line</p></td><td><p class=MsoNormal align=right style='text-align:right'><span style='font-size:14.0pt'>12<o:p></o:p></span></p><p class=MsoNormal><o:p>&nbsp;</o:p></p></td></tr></table><!--EndFragment--></body></html>`;
  const t = await pasteHtml(page, word);
  expect(t).toBe('<table><thead><tr><th>Area</th><th>Owner</th></tr></thead><tbody><tr><td>Pricing <b>now</b><br>second line</td><td data-align="right">12</td></tr></tbody></table>');
});

test('a Google Docs table keeps bold and links, drops Docs styles; no header is invented for a plain first row', async ({ page }) => {
  const docs = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><div dir="ltr"><table style="border:none;border-collapse:collapse;"><colgroup><col width="200"><col width="200"></colgroup><tbody><tr style="height:0pt"><td style="border-left:solid #000 1pt;padding:5pt;"><p dir="ltr" style="line-height:1.2;margin-top:0pt;"><span style="font-size:11pt;font-family:Arial;font-weight:400;">Plan</span></p></td><td style="padding:5pt;"><p dir="ltr"><span style="font-size:11pt;font-weight:700;">Due</span> <a href="https://example.com/x"><span style="color:#1155cc;text-decoration:underline;">link</span></a></p></td></tr><tr><td colspan="2" style="padding:5pt;"><p><span style="font-style:italic;">Both</span></p></td></tr></tbody></table></div></b>`;
  const t = await pasteHtml(page, docs);
  expect(t).toBe('<table><tbody><tr><td>Plan</td><td><b>Due</b> <a href="https://example.com/x">link</a></td></tr><tr><td colspan="2"><i>Both</i></td></tr></tbody></table>');
});

test('a web table with a <thead> keeps it as the header, bulleted lists in a cell become lines', async ({ page }) => {
  const web = `<table class="wikitable" style="font-size:90%"><thead><tr><th style="background:#eee">Name</th><th>Notes</th></tr></thead><tbody><tr><td><span class="x">Ann</span></td><td><ul><li>one</li><li>two</li></ul></td></tr></tbody></table>`;
  const t = await pasteHtml(page, web);
  expect(t).toBe('<table><thead><tr><th>Name</th><th>Notes</th></tr></thead><tbody><tr><td>Ann</td><td>• one<br>• two</td></tr></tbody></table>');
});

test('a Word table pasted with the text around it is cleaned the same way', async ({ page }) => {
  const word = `<body><p class=MsoNormal><b>Impacted areas</b></p><table class=MsoTableGrid border=1 style='width:450pt'><tr><td style='background:#4472C4'><p class=MsoNormal><b><span style='color:white'>Area</span></b></p></td><td style='background:#4472C4'><p class=MsoNormal><b>Owner</b></p></td></tr><tr><td><p class=MsoNormal><span style='font-size:9pt'>Pricing</span></p></td><td><p class=MsoNormal>Ajay</p></td></tr></table><p class=MsoNormal>After the table</p></body>`;
  await page.evaluate((h) => { const dt = new DataTransfer(); dt.setData('text/html', h); dt.setData('text/plain', 'Impacted areas\nArea\tOwner\nPricing\tAjay\nAfter the table'); document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, word);
  await expect.poll(() => page.evaluate(() => (window as any).eval('nodes.flatMap(n => n.tables || []).length'))).toBe(1);
  const t = await page.evaluate(() => (window as any).eval('nodes.flatMap(n => n.tables || [])[0]'));
  expect(t).toBe('<table><thead><tr><th>Area</th><th>Owner</th></tr></thead><tbody><tr><td>Pricing</td><td>Ajay</td></tr></tbody></table>');
});

test('a Word table pasted into a note is cleaned the same way', async ({ page }) => {
  await page.evaluate(() => (window as any).eval(`nodes=[normalizeNode({id:1,depth:0,text:'Row',parentId:null,isCheckbox:false,checked:false,note:'Intro',tags:[],styles:{}}), normalizeNode({id:2,depth:0,text:'Next',parentId:null,isCheckbox:false,checked:false,note:'',tags:[],styles:{}})]; rebuildParentIds(); nextId=3; editingId=null; inlineExpandNoteNodeIds.add(1); render();`));
  const note = page.locator('#note-line-1');
  await note.click({ position: { x: 5, y: 5 } });
  const word = `<table class=MsoTableGrid border=1 style='width:450pt;border-collapse:collapse'><tr><td style='background:#4472C4'><p class=MsoNormal><b><span style='color:white'>Area</span></b></p></td><td style='background:#4472C4'><p class=MsoNormal><b>Owner</b></p></td></tr><tr><td style='border:solid windowtext 1pt'><p class=MsoNormal><span style='font-size:9pt'>Pricing</span></p></td><td><p class=MsoNormal>Ajay</p></td></tr></table>`;
  // The browser's own paste puts the table in as it is; the note's handler tidies it right after.
  await page.evaluate((h) => {
    const dt = new DataTransfer(); dt.setData('text/html', h); dt.setData('text/plain', 'Area\tOwner\nPricing\tAjay');
    const n = document.getElementById('note-line-1')!;
    n.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    n.insertAdjacentHTML('beforeend', h);
  }, word);
  await page.waitForTimeout(100);
  await page.locator('.node-row[data-id="2"] .node-label').click();
  // Wherever it is kept (the note, or the row's tables once the document is next read).
  const all = () => page.evaluate(() => (window as any).eval("nodes[0].note + (nodes[0].tables || []).join('')")) as Promise<string>;
  await expect.poll(all).toContain('<th>Area</th>');
  const n = await all();
  expect(n).toContain('<table><thead><tr><th>Area</th><th>Owner</th></tr></thead><tbody><tr><td>Pricing</td><td>Ajay</td></tr></tbody></table>');
  expect(n).not.toMatch(/Mso|background|450pt/);
});
