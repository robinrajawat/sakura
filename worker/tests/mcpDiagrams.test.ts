import { describe, it, expect } from 'vitest';
import { toolGetDiagram, toolSuggestDiagramChange, SUGGEST_SCOPE } from '../src/mcpDiagrams';
import { ASSISTANT_NAME } from '../src/mcpSend';
import { diagramXmlSig } from '../../web/src/utils/diagramSig';
import type { FirestoreReader, FirestoreWriter } from '../src/firestoreRest';

const NOW = 1_800_000_000_000;
const OLD = '<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="2" value="Login" vertex="1" parent="1"/></root></mxGraphModel>';
const NEW = OLD.replace('Login', 'Sign in');

function fakes({ drawing = OLD, earlier = [] as string[] } = {}) {
  const data: Record<string, Record<string, unknown> | null> = {
    'users/u1/meta/docsIndex': { value: [{ id: 'd1', title: 'Auth design', updatedAt: 2000 }] },
    'users/u1/meta/folders': { value: [] },
    'users/u1/meta/docFolderMap': { value: {} },
    'users/u1/docs/d1': {
      title: 'Auth design',
      nodes: [{ id: 1, depth: 0, text: 'Flows' }, { id: 2, depth: 1, text: 'Sign-in flow' }],
      diagrams: [{ id: 'g1', title: 'Sequence', anchorNodeId: 2 }, { id: 'g2', title: 'Deploy' }]
    },
    'users/u1/docs/d1/diagrams/g1': drawing ? { xml: drawing } : null
  };
  const created: Array<[string, Record<string, unknown>]> = [];
  const removed: string[] = [];
  const read: FirestoreReader = {
    async get(p) { return data[p] ?? null; },
    async list() { return []; },
    async batchGet() { return []; }
  };
  const write: FirestoreWriter = {
    async create(c, f) { created.push([c, f]); return c.startsWith('suggestions') ? 'sug1' : 'note' + created.length; },
    async remove(p) { removed.push(p); },
    async findIds(c, field, v) {
      if (c === 'suggestions/u1/items' && field === 'diagramId' && v === 'g1') return earlier;
      if (c === 'notifications/u1/items' && field === 'docId' && earlier.includes(String(v))) return ['n-' + v];
      return [];
    }
  };
  return { read, write, created, removed };
}
const args = (over: Record<string, unknown> = {}) => ({ document_id: 'd1', diagram_id: 'g1', xml: NEW, summary: 'Renamed Login to Sign in.', ...over });

describe('reading a diagram', () => {
  it('returns its drawing with the row it sits under, by id or title', async () => {
    const f = fakes();
    const r = await toolGetDiagram(f.read, 'u1', 'd1', 'g1');
    expect(r.isError).toBe(false);
    expect(r.text).toContain('Diagram "Sequence" (id g1) in "Auth design", under the row "Sign-in flow"');
    expect(r.text).toContain(OLD);
    expect((await toolGetDiagram(f.read, 'u1', 'd1', 'sequence')).text).toContain(OLD);
  });
  it('says which diagrams there are when it is not told or the name is wrong', async () => {
    const f = fakes();
    const r = await toolGetDiagram(f.read, 'u1', 'd1', '');
    expect(r.isError).toBe(true);
    expect(r.text).toContain('"Sequence" (id g1), "Deploy" (id g2)');
    expect((await toolGetDiagram(f.read, 'u1', 'd1', 'nope')).text).toMatch(/^No diagram with that id or title/);
  });
  it('a drawing not yet in the account says what to do', async () => {
    const f = fakes({ drawing: '' });
    expect((await toolGetDiagram(f.read, 'u1', 'd1', 'g1')).text).toMatch(/has not reached the account yet/);
  });
  it('an unknown document says so', async () => {
    const f = fakes();
    expect((await toolGetDiagram(f.read, 'u1', 'zz', 'g1')).isError).toBe(true);
  });
});

describe('suggesting a diagram change', () => {
  it('without the permission it says how to grant it, and writes nothing', async () => {
    const f = fakes();
    const r = await toolSuggestDiagramChange(f.read, f.write, 'u1', args(), ['notes:read']);
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/can't suggest changes/);
    expect(f.created).toHaveLength(0);
  });
  it('puts the suggestion and a notice in your own inbox, with the drawing it was made from', async () => {
    const f = fakes();
    const r = await toolSuggestDiagramChange(f.read, f.write, 'u1', args(), [SUGGEST_SCOPE], () => NOW);
    expect(r.isError).toBe(false);
    expect(r.text).toMatch(/waiting in the person's Sakura inbox/);
    expect(f.created.map(([c]) => c)).toEqual(['suggestions/u1/items', 'notifications/u1/items']);
    const s = f.created[0][1];
    expect(s).toMatchObject({ fromUid: 'u1', fromDisplayName: ASSISTANT_NAME, kind: 'diagram', docId: 'd1', docTitle: 'Auth design', diagramId: 'g1', diagramTitle: 'Sequence', xml: NEW, baseSig: diagramXmlSig(OLD), summary: 'Renamed Login to Sign in.', createdAt: NOW });
    // Exactly the keys firestore.rules allows.
    expect(Object.keys(s).sort()).toEqual(['baseSig', 'createdAt', 'diagramId', 'diagramTitle', 'docId', 'docTitle', 'fromDisplayName', 'fromEmail', 'fromUid', 'kind', 'summary', 'xml']);
    expect(f.created[1][1]).toEqual({ type: 'diagram_suggestion', fromUid: 'u1', fromEmail: '', fromDisplayName: ASSISTANT_NAME, docId: 'sug1', docTitle: 'Auth design', createdAt: NOW, read: false });
    expect(f.removed).toEqual([]);
  });
  it('a new suggestion for the same diagram replaces the one still waiting', async () => {
    const f = fakes({ earlier: ['old1'] });
    const r = await toolSuggestDiagramChange(f.read, f.write, 'u1', args(), [SUGGEST_SCOPE], () => NOW);
    expect(r.text).toMatch(/replaces your earlier suggestion/);
    expect(f.removed.sort()).toEqual(['notifications/u1/items/n-old1', 'suggestions/u1/items/old1']);
  });
  it('refuses what is not a draw.io drawing, the same drawing, or an unknown diagram', async () => {
    const f = fakes();
    expect((await toolSuggestDiagramChange(f.read, f.write, 'u1', args({ xml: '<html><script>x</script></html>' }), [SUGGEST_SCOPE])).text).toMatch(/isn't a draw.io drawing/);
    expect((await toolSuggestDiagramChange(f.read, f.write, 'u1', args({ xml: OLD }), [SUGGEST_SCOPE])).text).toMatch(/same drawing/);
    expect((await toolSuggestDiagramChange(f.read, f.write, 'u1', args({ diagram_id: 'zz' }), [SUGGEST_SCOPE])).text).toMatch(/^No diagram with that id/);
    expect(f.created).toHaveLength(0);
  });
  it('cleans the drawing and caps the summary', async () => {
    const f = fakes();
    await toolSuggestDiagramChange(f.read, f.write, 'u1', args({ xml: NEW.replace('vertex="1"', 'vertex="1" onclick="x()"'), summary: 'x'.repeat(5000) }), [SUGGEST_SCOPE], () => NOW);
    expect(String(f.created[0][1].xml)).not.toContain('onclick');
    expect(String(f.created[0][1].summary)).toHaveLength(600);
  });
});

it('a diagram on a row left out of export is not named or read', async () => {
  const f = fakes();
  const hide: FirestoreReader = { ...f.read, async get(p) { const d = await f.read.get(p); return p === 'users/u1/docs/d1' && d ? { ...d, nodes: [{ id: 1, depth: 0, text: 'Flows', noExport: true }, { id: 2, depth: 1, text: 'Sign-in flow' }] } : d; } };
  const r = await toolGetDiagram(hide, 'u1', 'd1', 'g1');
  expect(r.isError).toBe(true);
  expect(r.text).not.toMatch(/Sequence|Sign-in/);
});
