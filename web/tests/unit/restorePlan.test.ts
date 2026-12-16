import { describe, it, expect } from 'vitest';
import { restorePlan } from '../../src/utils/versionSummary';

const r = (id: number, text: string, extra: Record<string, unknown> = {}) => ({ id, depth: 0, text, note: '', tables: [], images: [], tags: [], styles: {}, isCheckbox: false, checked: false, ...extra });
const plain = (x: { text?: unknown }) => String(x.text ?? '');

describe('restorePlan: what restoring a version would do', () => {
  it('lists rows that come back, go, read differently and move, in reading order', () => {
    const now = { nodes: [r(1, 'Goal'), r(2, 'Scope'), r(4, 'Budget'), r(5, 'Later'), r(6, 'Early')] };
    const ver = { nodes: [r(1, 'Goal'), r(6, 'Early'), r(2, 'Scope, revised'), r(3, 'Risks'), r(5, 'Later')] };
    const p = restorePlan(now, ver, plain);
    expect(p.rows.map((c) => [c.kind, c.id])).toEqual([['move', '6'], ['edit', '2'], ['goes', '4'], ['back', '3']]);
    expect(p.rows[1].textChanged).toBe(true);
  });

  it('names status, checkbox, heading, note, table and formatting differences', () => {
    const now = { nodes: [r(1, 'Pricing', { marker: 'followup' }), r(2, 'Send', { isCheckbox: true }), r(3, 'Title', { styles: { heading: 1 } }), r(4, 'Notes', { note: '<p>old</p>' }), r(5, 'Sys', { tables: ['<table><tr><td>a</td></tr></table>'] }), r(6, 'Bold')] };
    const ver = { nodes: [r(1, 'Pricing', { marker: 'confirmed' }), r(2, 'Send', { isCheckbox: true, checked: true }), r(3, 'Title'), r(4, 'Notes', { note: '' }), r(5, 'Sys', { tables: ['<table><tr><td>b</td></tr></table>'] }), r(6, 'Bold', { styles: { bold: true } })] };
    const p = restorePlan(now, ver, plain);
    expect(p.rows.map((c) => c.details)).toEqual([['Follow-up → Agreed'], ['Ticked'], ['No longer a heading'], ['Note goes'], [], ['Formatting changes']]);
    expect(p.rows[4].tablesChanged).toBe(true);
    expect(p.rows.every((c) => c.kind === 'edit' && !c.textChanged)).toBe(true);
  });

  it('lists diagrams and the title, status and link', () => {
    const now = { nodes: [], title: 'Plan', docStatus: 'draft', diagrams: [{ id: 'a', title: 'Flow', xml: '<x/>' }, { id: 'b', title: 'Gone', xml: '<y/>' }] };
    const ver = { nodes: [], title: 'Plan v1', docStatus: 'draft', diagrams: [{ id: 'a', title: 'Flow', xml: '<x2/>' }, { id: 'c', title: 'Back', xml: '<z/>' }] };
    const p = restorePlan(now, ver, plain);
    expect(p.diagrams.map((d) => [d.kind, d.title])).toEqual([['edit', 'Flow'], ['back', 'Back'], ['goes', 'Gone']]);
    expect(p.doc).toEqual([{ what: 'title', now: 'Plan', ver: 'Plan v1' }]);
  });

  it('is empty for the same content', () => {
    const doc = { nodes: [r(1, 'A'), r(2, 'B')], title: 'T' };
    expect(restorePlan(doc, JSON.parse(JSON.stringify(doc)), plain)).toEqual({ rows: [], diagrams: [], doc: [] });
  });
});
