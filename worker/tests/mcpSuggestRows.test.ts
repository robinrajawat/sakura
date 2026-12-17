import { describe, it, expect } from 'vitest';
import { toolSuggestDocumentChanges } from '../src/mcpSuggestRows';
import { SUGGEST_SCOPE } from '../src/mcpDiagrams';
import { ASSISTANT_NAME } from '../src/mcpSend';
import { toolGetDocument } from '../src/mcpNotes';
import { rowSig } from '../../web/src/utils/rowSuggest';
import type { FirestoreReader, FirestoreWriter } from '../src/firestoreRest';

const NOW = 1_800_000_000_000;
const NODES = [
  { id: 1, depth: 0, text: 'Decisions', styles: { heading: 1 } },
  { id: 2, depth: 1, text: 'Pricing', marker: 'followup' },
  { id: 3, depth: 1, text: 'SSO' },
  { id: 4, depth: 0, text: 'Next steps' }
];

function fakes({ earlier = [] as string[] } = {}) {
  const data: Record<string, Record<string, unknown> | null> = {
    'users/u1/meta/docsIndex': { value: [{ id: 'd1', title: 'Launch plan', updatedAt: 2000 }] },
    'users/u1/meta/folders': { value: [] },
    'users/u1/meta/docFolderMap': { value: {} },
    'users/u1/docs/d1': { title: 'Launch plan', nodes: NODES }
  };
  const created: Array<[string, Record<string, unknown>]> = [];
  const removed: string[] = [];
  const read: FirestoreReader = { async get(p) { return data[p] ?? null; }, async list() { return []; }, async batchGet() { return []; } };
  const write: FirestoreWriter = {
    async create(c, f) { created.push([c, f]); return c.startsWith('suggestions') ? 'sug1' : 'note' + created.length; },
    async remove(p) { removed.push(p); },
    async findIds(c, field, v) {
      if (c === 'suggestions/u1/items' && field === 'rowsDocId' && v === 'd1') return earlier;
      if (c === 'notifications/u1/items' && field === 'docId' && earlier.includes(String(v))) return ['n-' + v];
      return [];
    }
  };
  return { read, write, created, removed };
}
const args = (changes: unknown[], over: Record<string, unknown> = {}) => ({ document_id: 'd1', changes, summary: 'Statuses from the meeting.', ...over });

describe('get_document with row_ids', () => {
  it('writes each row\'s id after its words', async () => {
    const f = fakes();
    const md = await toolGetDocument(f.read, 'u1', 'd1', '', true);
    expect(md).toContain('## Decisions {#1}');
    expect(md).toContain('- Pricing {#2}');
    expect(md).toContain('- Next steps {#4}');
    expect(await toolGetDocument(f.read, 'u1', 'd1')).not.toContain('{#');
  });
});

describe('suggest_document_changes', () => {
  it('without the permission it says how to grant it, and writes nothing', async () => {
    const f = fakes();
    const r = await toolSuggestDocumentChanges(f.read, f.write, 'u1', args([{ op: 'edit', row: 2, status: 'agreed' }]), ['notes:read']);
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/can't suggest changes/);
    expect(f.created).toHaveLength(0);
  });
  it('stores the checked changes and a notice in your own inbox', async () => {
    const f = fakes();
    const r = await toolSuggestDocumentChanges(f.read, f.write, 'u1', args([
      { op: 'edit', row: '{#2}', status: 'agreed' },
      { op: 'add', under: 4, text: 'Send the contract', checkbox: true }
    ]), [SUGGEST_SCOPE], () => NOW);
    expect(r.isError).toBe(false);
    expect(r.text).toMatch(/^Suggested 2 changes to "Launch plan"\. They are waiting in the person's Sakura inbox/);
    const [[col, sug], [ncol, note]] = f.created;
    expect(col).toBe('suggestions/u1/items');
    expect(Object.keys(sug).sort()).toEqual(['count', 'createdAt', 'docId', 'docTitle', 'fromDisplayName', 'fromEmail', 'fromUid', 'kind', 'ops', 'rowsDocId', 'summary']);
    expect(sug).toMatchObject({ kind: 'rows', docId: 'd1', rowsDocId: 'd1', docTitle: 'Launch plan', count: 2, fromUid: 'u1', fromDisplayName: ASSISTANT_NAME, createdAt: NOW });
    const ops = JSON.parse(String(sug.ops));
    expect(ops[0]).toEqual({ op: 'edit', row: '2', status: 'confirmed', base: rowSig(NODES[1]) });
    expect(ops[1]).toMatchObject({ op: 'add', under: '4', text: 'Send the contract', checkbox: true });
    expect(ncol).toBe('notifications/u1/items');
    expect(note).toEqual({ type: 'rows_suggestion', fromUid: 'u1', fromEmail: '', fromDisplayName: ASSISTANT_NAME, docId: 'sug1', docTitle: 'Launch plan', createdAt: NOW, read: false });
  });
  it('returns every problem and stores nothing when a change can\'t be applied', async () => {
    const f = fakes();
    const r = await toolSuggestDocumentChanges(f.read, f.write, 'u1', args([{ op: 'edit', row: 99, text: 'x' }, { op: 'delete', row: 1 }]), [SUGGEST_SCOPE]);
    expect(r.isError).toBe(true);
    expect(r.text).toContain('Change 1: there is no row 99');
    expect(r.text).toContain('Change 2: row 1 has rows under it');
    expect(f.created).toHaveLength(0);
  });
  it('replaces a suggestion still waiting for the same document', async () => {
    const f = fakes({ earlier: ['old1'] });
    const r = await toolSuggestDocumentChanges(f.read, f.write, 'u1', args([{ op: 'edit', row: 3, text: 'Single sign-on' }]), [SUGGEST_SCOPE]);
    expect(r.text).toContain('replaces your earlier suggestion');
    expect(f.removed.sort()).toEqual(['notifications/u1/items/n-old1', 'suggestions/u1/items/old1']);
  });
  it('an unknown document says so', async () => {
    const f = fakes();
    expect((await toolSuggestDocumentChanges(f.read, f.write, 'u1', args([{ op: 'edit', row: 2, text: 'x' }], { document_id: 'zz' }), [SUGGEST_SCOPE])).isError).toBe(true);
  });
});

// Owner 2026-12-17: new diagrams in an existing document, not a whole new draft.
describe('suggest_document_changes with new diagrams', () => {
  const XML = '<mxfile><diagram id="p"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0" value="x" onclick="alert(1)"/></root></mxGraphModel></diagram></mxfile>';
  it('stores a diagram under a row, cleaned like a draft\'s', async () => {
    const f = fakes();
    const r = await toolSuggestDocumentChanges(f.read, f.write, 'u1', args([{ op: 'add', under: 4, text: 'Architecture', ref: 'a' }, { op: 'diagram', row: 'a', title: 'Context', xml: XML }]), [SUGGEST_SCOPE], () => NOW);
    expect(r.isError).toBe(false);
    const ops = JSON.parse(String(f.created[0][1].ops));
    expect(ops[1]).toMatchObject({ op: 'diagram', row: 'new:0', diagramTitle: 'Context' });
    expect(ops[1].diagramXml).not.toContain('onclick');
  });
  it('says to send fewer diagrams when the suggestion is too large', async () => {
    const f = fakes();
    const big = '<mxfile>' + 'x'.repeat(150_000) + '</mxfile>';
    const r = await toolSuggestDocumentChanges(f.read, f.write, 'u1', args([1, 2, 3].map(() => ({ op: 'diagram', row: 4, xml: big }))), [SUGGEST_SCOPE], () => NOW);
    expect(r.isError).toBe(true);
    expect(r.text).toContain('send fewer diagrams');
    expect(f.created).toEqual([]);
  });
});
