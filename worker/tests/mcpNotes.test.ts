import { describe, it, expect } from 'vitest';
import { parseHtmlFragment, htmlToText, findFirst } from '../src/htmlTree';
import { decodeFields } from '../src/firestoreRest';
import { buildDocList, documentToMarkdown, searchDocument, folderPath, toolGetDocument, toolSearch, toolListDocuments, visibleDoc, sectionOf } from '../src/mcpNotes';
import type { FirestoreReader } from '../src/firestoreRest';

describe('htmlTree', () => {
  it('reads elements, text, entities and void tags', () => {
    const root = parseHtmlFragment('<p>A &amp; <b>B</b><br>C&nbsp;&#x41;</p><script>x</script>');
    expect(root.childNodes).toHaveLength(1);
    const p = root.childNodes[0];
    expect(p.nodeName).toBe('P');
    expect(p.textContent).toBe('A & BC A');
    expect(p.childNodes.map((c) => c.nodeName)).toEqual(['#text', 'B', 'BR', '#text']);
  });
  it('finds a table and keeps unclosed tags inside their parent', () => {
    const t = findFirst(parseHtmlFragment('<div><table><tr><td>1<td>2</tr></table></div>'), 'TABLE');
    expect(t?.nodeName).toBe('TABLE');
  });
  it('htmlToText keeps lines apart', () => {
    expect(htmlToText('<p>One</p><p>Two <i>three</i></p>')).toBe('One\nTwo three');
  });
});

describe('firestore values', () => {
  it('decodes typed JSON', () => {
    expect(decodeFields({ a: { stringValue: 'x' }, n: { integerValue: '3' }, l: { arrayValue: { values: [{ booleanValue: true }, { mapValue: { fields: { k: { nullValue: null } } } }] } }, e: { arrayValue: {} } }))
      .toEqual({ a: 'x', n: 3, l: [true, { k: null }], e: [] });
  });
});

const folders = [{ id: 'f1', name: 'Work' }, { id: 'f2', name: 'Clients', parentId: 'f1' }];
const index = [
  { id: 'd1', title: 'Auth design', updatedAt: 2000 },
  { id: 'd2', title: 'Old', updatedAt: 3000, trashedAt: 3100 },
  { id: 'd3', title: '', updatedAt: 1000 },
  { id: 'd4', title: 'Gone', updatedAt: 4000 }
];
const doc1 = {
  title: 'Auth design', author: 'Robin', docStatus: 'review', updatedAt: 2000,
  nodes: [
    { id: 1, text: 'Decisions', depth: 0, styles: { heading: 1 } },
    { id: 2, text: 'Use OAuth 2.1 with PKCE', depth: 1, marker: 'confirmed', note: '<p>Because the <b>MCP spec</b> asks for it</p>', tables: ['<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>Keycloak</td></tr></table>'], images: [{ src: 'data:x', caption: 'Flow' }] },
    { id: 3, text: 'Hidden', depth: 1, noExport: true }
  ],
  remarks: [{ id: 'r1', anchorNodeId: 2, person: 'Ana', text: '<p>What about refresh tokens?</p>' }],
  diagrams: [{ id: 'g1', title: 'Sequence', anchorNodeId: 2 }]
};

describe('mcpNotes', () => {
  it('folder paths and the document list leave out Trash and deleted documents', () => {
    expect(folderPath('f2', folders)).toBe('Work › Clients');
    const list = buildDocList(index, folders, { d1: 'f2' }, new Set(['d4']));
    expect(list.map((d) => d.id)).toEqual(['d1', 'd3']);
    expect(list[0]).toEqual({ id: 'd1', title: 'Auth design', folder: 'Work › Clients', updated: new Date(2000).toISOString() });
    expect(list[1].title).toBe('Untitled');
  });

  it('a document reads as Markdown with notes, tables, status, threads and named pictures', () => {
    const md = documentToMarkdown(doc1);
    expect(md).toContain('# Auth design');
    expect(md).toContain('Author: Robin · Status: Review');
    expect(md).toContain('## Decisions');
    expect(md).toContain('- Use OAuth 2.1 with PKCE');
    expect(md).toContain('Because the **MCP** **spec** asks for it');
    expect(md).toContain('| A | B |');
    expect(md).toContain('Status: Agreed');
    expect(md).toContain('Picture: Flow');
    expect(md).toContain('Diagram: Sequence');
    expect(md).toContain('Thread (Ana): What about refresh tokens?');
    expect(md).not.toContain('Hidden');
  });

  it('search finds words across rows, notes and threads, with the rows above', () => {
    const entry = { id: 'd1', title: 'Auth design', folder: '', updated: '' };
    expect(searchDocument(entry, doc1, 'pkce oauth')?.matches).toEqual(['Decisions › Use OAuth 2.1 with PKCE']);
    expect(searchDocument(entry, doc1, 'refresh tokens')?.matches[0]).toMatch(/^Decisions › Use OAuth 2.1 with PKCE — .*refresh tokens/);
    expect(searchDocument(entry, doc1, 'design')?.matches).toEqual([]);
    expect(searchDocument(entry, doc1, 'nowhere')).toBeNull();
  });

  it('search also reads tables, picture captions and diagram titles', () => {
    const entry = { id: 'd1', title: 'Auth design', folder: '', updated: '' };
    expect(searchDocument(entry, doc1, 'keycloak')?.matches[0]).toMatch(/PKCE — .*1 · Keycloak/);
    expect(searchDocument(entry, doc1, 'flow')?.matches[0]).toMatch(/PKCE — .*Picture: Flow/);
    expect(searchDocument(entry, doc1, 'sequence')?.matches[0]).toMatch(/PKCE — .*Diagram: Sequence/);
  });

  const fakeDb: FirestoreReader = {
    async get(path) {
      if (path === 'users/u1/meta/docsIndex') return { value: index };
      if (path === 'users/u1/meta/folders') return { value: folders };
      if (path === 'users/u1/meta/docFolderMap') return { value: {} };
      if (path === 'users/u1/docs/d1') return doc1;
      if (path === 'users/u1/docs/d2') return { title: 'Old', nodes: [{ id: 1, text: 'OAuth in trash', depth: 0 }] };
      // d4 is still listed here (another device's list not caught up) but deleted forever.
      if (path === 'users/u1/deletedDocs/d4') return { deletedAt: 1 };
      if (path === 'users/u1/docs/d4') return { title: 'Gone', nodes: [] };
      return null;
    },
    async list() {
      throw new Error('no collection listing: it costs a read per record');
    },
    async batchGet(paths) {
      // Only documents the list names are asked for (never d2 in Trash).
      expect(paths.every((p) => ['users/u1/docs/d1', 'users/u1/docs/d3', 'users/u1/docs/d4'].includes(p))).toBe(true);
      return paths.filter((p) => p.endsWith('/d1')).map(() => ['d1', doc1] as [string, Record<string, unknown>]);
    }
  };

  it('tools read only listed documents', async () => {
    expect(JSON.parse(await toolListDocuments(fakeDb, 'u1')).map((d: { id: string }) => d.id)).toEqual(['d4', 'd1', 'd3']);
    expect(await toolGetDocument(fakeDb, 'u1', 'd4')).toMatch(/it was deleted/);
    expect(await toolGetDocument(fakeDb, 'u1', 'd1')).toContain('# Auth design');
    expect(await toolGetDocument(fakeDb, 'u1', 'd2')).toMatch(/No document/);
    expect(await toolGetDocument(fakeDb, 'u1', '../x')).toMatch(/Give the id/);
    const hits = JSON.parse(await toolSearch(fakeDb, 'u1', 'oauth'));
    expect(hits.map((h: { id: string }) => h.id)).toEqual(['d1']);
  });

  it('search reads newest first in batches and says when it stopped early', async () => {
    const many = Array.from({ length: 120 }, (_, i) => ({ id: 'n' + i, title: 'Doc ' + i, updatedAt: 10_000 - i }));
    const asked: string[][] = [];
    const db: FirestoreReader = {
      async get(path) { return path.endsWith('/docsIndex') ? { value: many } : null; },
      async list() { return []; },
      async batchGet(paths, fields) {
        expect(fields).toEqual(['title', 'nodes', 'remarks', 'diagrams']);
        asked.push(paths);
        return paths.map((p) => { const id = p.split('/').pop() as string; return [id, { title: 'Doc', nodes: [{ id: 1, text: 'budget ' + id, depth: 0 }] }] as [string, Record<string, unknown>]; });
      }
    };
    const out = await toolSearch(db, 'u1', 'budget');
    // 40 matches is enough: of the six batches of 20, only those already started (three at a time)
    // and one taken before the others reported back are read.
    expect(asked.length).toBeLessThanOrEqual(4);
    expect(asked[0][0]).toBe('users/u1/docs/n0');
    expect(asked[0]).toHaveLength(20);
    expect(out).toMatch(/^Searched the \d+ most recently changed of 120 documents \(enough matches found\)/);
    expect(JSON.parse(out.slice(out.indexOf('\n') + 1))).toHaveLength(20);
    // A time limit stops it too.
    let t = 0;
    const slow = await toolSearch({ ...db, async batchGet(paths, f) { t += 25_000; return db.batchGet(paths, f); } }, 'u1', 'nothing-matches', () => t);
    expect(slow).toMatch(/Nothing found for "nothing-matches"\. Searched the \d+ most recently changed of 120 documents \(time limit\)/);
  });
});

describe('numbered lists', () => {
  it('numbered rows read as 1. 2.', () => {
    const md = documentToMarkdown({ title: 'D', nodes: [
      { id: 1, text: 'Runtime flow', depth: 0 },
      { id: 2, text: 'Create', depth: 1, numberedItem: true },
      { id: 3, text: 'Detail', depth: 2 },
      { id: 4, text: 'Confirm', depth: 1, numberedItem: true },
    ] });
    expect(md).toContain('- Runtime flow\n  1. Create\n     - Detail\n  2. Confirm');
  });
  it('a document numbered before 2026-12-17 (parent and top-level switches) reads the same', () => {
    const md = documentToMarkdown({ title: 'D', topNumbered: true, nodes: [
      { id: 1, text: 'Runtime flow', depth: 0, numbered: true },
      { id: 2, text: 'Create', depth: 1 },
      { id: 3, text: 'Detail', depth: 2 },
      { id: 4, text: 'Confirm', depth: 1 },
    ] });
    expect(md).toContain('1. Runtime flow\n   1. Create\n      - Detail\n   2. Confirm');
  });
});


// Owner 2026-12-15: a document read by the assistant says how each table is shown.
describe('table display hints when reading', () => {
  it('writes a show-as line above a table shown as something other than a table', () => {
    const md = documentToMarkdown({ title: 'Plan', nodes: [
      { id: 1, depth: 0, text: 'Results', tables: ['<table data-table-display="board"><thead><tr><th>Item</th><th>Status</th></tr></thead><tbody><tr><td>A</td><td>Open</td></tr></tbody></table>', '<table><tbody><tr><td>x</td><td>y</td></tr></tbody></table>'] }
    ] });
    expect(md).toContain('<!-- show as: Status board -->\n  | Item | Status |');
    expect(md.match(/show as/g)).toHaveLength(1);
  });
});

describe('rows left out of export stay out of everything an assistant reads', () => {
  const hiddenDoc = {
    title: 'Plan', updatedAt: 1,
    nodes: [
      { id: 1, text: 'Public', depth: 0 },
      { id: 2, text: 'Internal', depth: 0, noExport: true },
      { id: 3, text: 'Margin zebra', depth: 1, marker: 'followup' },
      { id: 4, text: 'Deeper zebra', depth: 2 },
      { id: 5, text: 'After', depth: 0 }
    ],
    remarks: [{ id: 'q', anchorNodeId: 3, type: 'question', text: '<p>Lower zebra?</p>' }, { id: 'k', anchorNodeId: 1, text: '<p>Kept</p>' }],
    diagrams: [{ id: 'g', title: 'Zebra costs', anchorNodeId: 4 }, { id: 'h', title: 'Loose' }]
  };
  it('the row and everything under it, with their threads and diagrams', () => {
    const seen = visibleDoc(hiddenDoc);
    expect((seen.nodes as { id: number }[]).map((n) => n.id)).toEqual([1, 5]);
    expect((seen.remarks as { id: string }[]).map((r) => r.id)).toEqual(['k']);
    expect((seen.diagrams as { id: string }[]).map((r) => r.id)).toEqual(['h']);
    const md = documentToMarkdown(hiddenDoc);
    expect(md).not.toMatch(/zebra|Internal/i);
    expect(md).toContain('After');
  });
  it('search and sections do not find them', () => {
    const entry = { id: 'd', title: 'Plan', folder: '', updated: '' };
    expect(searchDocument(entry, hiddenDoc, 'zebra')).toBeNull();
    expect(searchDocument(entry, hiddenDoc, 'after')?.matches).toEqual(['After']);
    expect(sectionOf(hiddenDoc, 'zebra')).toBeNull();
  });
});
