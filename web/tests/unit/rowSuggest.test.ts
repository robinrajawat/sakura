import { describe, it, expect } from 'vitest';
import { parseRowOps, applyRowOps, reviewRowOps, rowSig, cleanRowId, type SuggestRow, type RowOp } from '../../src/utils/rowSuggest';

type Row = SuggestRow & { id: number; text: string; depth: number };
const doc = (): Row[] => [
  { id: 1, text: 'Decisions', depth: 0, styles: { heading: 1 } },
  { id: 2, text: 'Pricing', depth: 1, marker: 'followup' },
  { id: 3, text: 'SSO', depth: 1, marker: 'followup' },
  { id: 4, text: 'Cut-over', depth: 1, marker: 'followup' },
  { id: 5, text: 'Next steps', depth: 0, styles: { heading: 1 } },
  { id: 6, text: 'Old step', depth: 1 },
  { id: 7, text: 'Detail of old step', depth: 2 },
  { id: 8, text: 'Systems', depth: 0, tables: ['<table><tr><th>System</th><th>Owner</th></tr><tr><td>SAP</td><td></td></tr></table>'] }
];
let nextId = 100;
const make = (_op: RowOp, depth: number): Row => ({ id: nextId++, text: '', depth });
const applyAll = (rows: Row[], ops: RowOp[]) => applyRowOps(rows, ops, ops.map(() => true), make);
const outline = (rows: Row[]) => rows.map((r) => '  '.repeat(r.depth) + r.text + (r.marker ? ' [' + r.marker + ']' : '') + (r.isCheckbox ? ' [ ]' : ''));

describe('cleanRowId / rowSig', () => {
  it('reads ids as written in get_document', () => {
    expect(['12', 12, '#12', '{#12}', ' {#12} '].map(cleanRowId)).toEqual(['12', '12', '12', '12', '12']);
  });
  it('changes when the words, note, status or checkbox change', () => {
    const r = { id: 1, text: 'A' };
    expect(rowSig(r)).toBe(rowSig({ ...r }));
    expect(rowSig(r)).not.toBe(rowSig({ ...r, text: 'B' }));
    expect(rowSig(r)).not.toBe(rowSig({ ...r, marker: 'confirmed' }));
    expect(rowSig(r)).not.toBe(rowSig({ ...r, isCheckbox: true }));
  });
});

describe('the five requests', () => {
  it('1. tightens a section: edit words and delete a row with its rows', () => {
    const { ops, errors } = parseRowOps([
      { op: 'edit', row: '{#2}', text: 'Pricing: **flat** fee' },
      { op: 'delete', row: 6, with_children: true }
    ], doc());
    expect(errors).toEqual([]);
    expect(ops[0]).toMatchObject({ op: 'edit', row: '2', text: 'Pricing: flat fee' });
    expect(ops[0].marks?.length).toBe(1);
    const out = applyAll(doc(), ops).rows as Row[];
    expect(out.find((r) => r.id === 2)!.text).toBe('Pricing: flat fee');
    expect(out.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 8]);
  });
  it('2. sets statuses after a meeting', () => {
    const { ops } = parseRowOps([
      { op: 'edit', row: 2, status: 'agreed' },
      { op: 'edit', row: 3, status: 'Agreed' },
      { op: 'edit', row: 4, status: 'follow-up' }
    ], doc());
    const review = reviewRowOps(doc(), ops);
    expect(review.map((r) => [r.statusFrom, r.statusTo])).toEqual([['Follow-up', 'Agreed'], ['Follow-up', 'Agreed'], [undefined, undefined]]);
    expect(outline(applyAll(doc(), ops).rows as Row[]).slice(1, 4)).toEqual(['  Pricing [confirmed]', '  SSO [confirmed]', '  Cut-over [followup]']);
  });
  it('3. adds checkboxes under a heading, in order', () => {
    const { ops } = parseRowOps([
      { op: 'add', under: 5, text: 'Send the contract', checkbox: true },
      { op: 'add', under: 5, text: 'Book the review', checkbox: true }
    ], doc());
    const out = outline(applyAll(doc(), ops).rows as Row[]);
    expect(out.slice(4, 9)).toEqual(['Next steps', '  Old step', '    Detail of old step', '  Send the contract [ ]', '  Book the review [ ]']);
  });
  it('4. updates a table', () => {
    const { ops, errors } = parseRowOps([{ op: 'table', row: 8, markdown: '| System | Owner |\n| --- | --- |\n| SAP | Bo |' }], doc());
    expect(errors).toEqual([]);
    const out = applyAll(doc(), ops).rows as Row[];
    expect(out[7].tables).toHaveLength(1);
    expect(String((out[7].tables as string[])[0])).toContain('<td>Bo</td>');
    expect(reviewRowOps(doc(), ops)[0].details).toEqual(['Table updated']);
  });
  it('5. groups rows under new headings (add with ref, then move under it)', () => {
    const { ops, errors } = parseRowOps([
      { op: 'add', after: 4, text: 'Commercial', ref: 'h1', heading: 2 },
      { op: 'move', row: 2, under: 'h1' },
      { op: 'add', after: 'h1', text: 'Technical', ref: 'h2', heading: 2 },
      { op: 'move', row: 3, under: 'h2' },
      { op: 'move', row: 4, under: 'h2' }
    ], doc());
    expect(errors).toEqual([]);
    const out = outline(applyAll(doc(), ops).rows as Row[]);
    expect(out.slice(0, 6)).toEqual(['Decisions', '  Commercial', '    Pricing [followup]', '  Technical', '    SSO [followup]', '    Cut-over [followup]']);
    const review = reviewRowOps(doc(), ops);
    expect(review[1]).toMatchObject({ kind: 'move', rowText: 'Pricing', where: 'under', newText: 'Commercial', missing: false });
  });
  it('5b. turns rows into a checklist', () => {
    const { ops } = parseRowOps([{ op: 'edit', row: 3, checkbox: true }, { op: 'edit', row: 4, checkbox: true, checked: true }], doc());
    const out = applyAll(doc(), ops).rows as Row[];
    expect(out[2].isCheckbox).toBe(true);
    expect(out[3].checked).toBe(true);
  });
});

describe('parseRowOps rejects what it can\'t apply, with every reason', () => {
  it('lists each problem by change number', () => {
    const { ops, errors } = parseRowOps([
      { op: 'rename', row: 2 },
      { op: 'edit', row: 99, text: 'x' },
      { op: 'delete', row: 6 },
      { op: 'move', row: 6, under: 7 },
      { op: 'add', text: 'nowhere' },
      { op: 'edit', row: 2 },
      { op: 'edit', row: 2, status: 'maybe' }
    ], doc());
    expect(ops).toEqual([]);
    expect(errors).toEqual([
      'Change 1: "op" must be edit, add, delete, move, table or diagram.',
      'Change 2: there is no row 99 (or an earlier change deletes it).',
      'Change 3: row 6 has rows under it; to delete them too, add "with_children": true.',
      'Change 4: a row can\'t be moved after or under itself or a row under it.',
      'Change 5: say where with exactly one of "after" or "under" (a row id, or the ref of a row this suggestion adds).',
      'Change 6: say what to change: text, note, status, checkbox, checked, heading or numbered.',
      'Change 7: "status" must be agreed, follow-up, out of scope or none.'
    ]);
  });
  it('checks later changes against the outline earlier ones leave', () => {
    const { errors } = parseRowOps([{ op: 'delete', row: 3 }, { op: 'edit', row: 3, text: 'x' }], doc());
    expect(errors).toEqual(['Change 2: there is no row 3 (or an earlier change deletes it).']);
    expect(parseRowOps([], doc()).errors[0]).toMatch(/at least one/);
  });
  it('turns a note into note HTML from escaped text', () => {
    const { ops } = parseRowOps([{ op: 'edit', row: 2, note: 'Agreed on **flat** fee.\n\n<script>x</script>' }], doc());
    expect(ops[0].note).toBe('<p>Agreed on flat fee.</p><p>x</p>');
  });
});

describe('review and apply against the document as it is now', () => {
  it('marks a row edited since as stale and one deleted since as missing', () => {
    const { ops } = parseRowOps([{ op: 'edit', row: 2, text: 'New' }, { op: 'edit', row: 3, text: 'New SSO' }], doc());
    const now = doc().filter((r) => r.id !== 3).map((r) => (r.id === 2 ? { ...r, text: 'Pricing (edited)' } : r));
    const review = reviewRowOps(now, ops);
    expect(review.map((r) => [r.stale, r.missing])).toEqual([[true, false], [false, true]]);
    const res = applyRowOps(now, ops, [false, true], make);
    expect(res.applied).toBe(0);
    expect(res.skipped).toBe(2);
  });
  it('skips a move into an unticked new heading, and warns before deleting a row with a thread', () => {
    const { ops } = parseRowOps([{ op: 'add', after: 4, text: 'Group', ref: 'g' }, { op: 'move', row: 2, under: 'g' }], doc());
    const res = applyRowOps(doc(), ops, [false, true], make);
    expect(res.applied).toBe(0);
    const del = parseRowOps([{ op: 'delete', row: 6, with_children: true }], doc()).ops;
    const review = reviewRowOps(doc(), del, (ids) => (ids.join(',') === '6,7' ? '1 comment' : ''));
    expect(review[0].childCount).toBe(1);
    expect(review[0].warnings).toEqual(['Also deletes 1 comment']);
  });
  it('warns that formatting goes when the words change', () => {
    const rows = doc().map((r) => (r.id === 2 ? { ...r, marks: [{ s: 0, e: 3, k: 'b' }] } : r));
    const { ops } = parseRowOps([{ op: 'edit', row: 2, text: 'Price' }], rows);
    expect(reviewRowOps(rows, ops)[0].warnings).toEqual(['Its formatting (bold, links…) is replaced by the suggested words']);
  });
  it('never changes the rows it was given', () => {
    const rows = doc();
    const before = JSON.stringify(rows);
    const { ops } = parseRowOps([{ op: 'edit', row: 2, text: 'X', status: 'agreed' }, { op: 'move', row: 8, after: 1 }], rows);
    applyAll(rows, ops);
    expect(JSON.stringify(rows)).toBe(before);
  });
});

// Owner 2026-12-17: an assistant could only add diagrams through a whole new draft.
describe('new diagrams under rows', () => {
  const XML = '<mxfile><diagram id="p"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
  it('goes under a row there now, or one the same suggestion adds', () => {
    const { ops, errors } = parseRowOps([
      { op: 'add', after: 8, text: 'Architecture', ref: 'arch' },
      { op: 'diagram', row: 'arch', title: '  System   context ', xml: XML },
      { op: 'diagram', row: '{#8}', xml: XML }
    ], doc());
    expect(errors).toEqual([]);
    expect(ops[1]).toMatchObject({ op: 'diagram', row: 'new:0', diagramTitle: 'System context', diagramXml: XML });
    expect(ops[2]).toMatchObject({ op: 'diagram', row: '8' });
    expect(ops[2].diagramTitle).toBeUndefined();
    const review = reviewRowOps(doc(), ops);
    expect(review.slice(1).map((r) => [r.kind, r.rowText, r.newText, r.missing])).toEqual([['diagram', 'Architecture', 'System context', false], ['diagram', 'Systems', '', false]]);
    const res = applyAll(doc(), ops);
    expect(res.applied).toBe(3);
    const arch = String(res.rows.find((r) => r.text === 'Architecture')!.id);
    expect(res.diagrams.map((d) => [d.rowId, d.op.diagramTitle])).toEqual([[arch, 'System context'], ['8', undefined]]);
    // Rows are unchanged by a diagram.
    expect(outline(res.rows).slice(-2)).toEqual(['Systems', 'Architecture']);
  });
  it('rejects what isn\'t a usable drawing, a missing row, too many, and uses the given cleaner', () => {
    const bad = parseRowOps([
      { op: 'diagram', row: 99, xml: XML },
      { op: 'diagram', row: 2, xml: '<svg/>' },
      { op: 'diagram', row: 2, xml: '<!DOCTYPE x><mxfile/>' },
      { op: 'diagram', xml: XML },
      { op: 'diagram', row: 2, xml: '<mxfile>' + 'x'.repeat(200_001) + '</mxfile>' }
    ], doc());
    expect(bad.errors).toEqual([
      'Change 1: there is no row 99 to put the diagram under.',
      'Change 2: "xml" must be a whole draw.io drawing (<mxfile> or <mxGraphModel>).',
      'Change 3: "xml" must be a whole draw.io drawing (<mxfile> or <mxGraphModel>).',
      'Change 4: "row" (the row the diagram goes under: a row id, or the ref of a row this suggestion adds) is required.',
      'Change 5: "xml" is over 200 KB.'
    ]);
    const six = parseRowOps(Array.from({ length: 6 }, () => ({ op: 'diagram', row: 2, xml: XML })), doc());
    expect(six.errors).toEqual(['Change 6: at most 5 new diagrams per suggestion; send the rest in another one after this is applied.']);
    const cleaned = parseRowOps([{ op: 'diagram', row: 2, xml: XML }], doc(), (x) => x.replace('mxfile>', 'mxfile >'));
    expect(cleaned.ops[0].diagramXml).toContain('<mxfile >');
    expect(parseRowOps([{ op: 'diagram', row: 2, xml: XML }], doc(), () => null).errors).toHaveLength(1);
  });
  it('is never stale (the row\'s words don\'t matter), and is skipped when its new row is unticked', () => {
    const { ops } = parseRowOps([{ op: 'diagram', row: 2, xml: XML }], doc());
    const edited = doc().map((r) => (r.id === 2 ? { ...r, text: 'Pricing v2' } : r));
    expect(reviewRowOps(edited, ops)[0].stale).toBe(false);
    const viaNew = parseRowOps([{ op: 'add', after: 8, text: 'Arch', ref: 'a' }, { op: 'diagram', row: 'a', xml: XML }], doc()).ops;
    const res = applyRowOps(doc(), viaNew, [false, true], make);
    expect(res.diagrams).toEqual([]);
    expect(res.skipped).toBe(2);
  });
});

describe('numbered rows (owner 2026-12-17)', () => {
  it('adds numbered steps and numbers or un-numbers an existing row, typed numbers taken off', () => {
    const rows = doc().map((r) => (r.id === 3 ? { ...r, numberedItem: true } : r));
    const { ops, errors } = parseRowOps([
      { op: 'add', under: 5, text: '1. **Plan** it', numbered: true },
      { op: 'add', under: 5, text: 'Build', numbered: true },
      { op: 'edit', row: 2, numbered: true },
      { op: 'edit', row: 3, numbered: false }
    ], rows);
    expect(errors).toEqual([]);
    expect(ops[0]).toMatchObject({ text: 'Plan it', numbered: true });
    expect(ops[0].marks).toEqual([{ s: 0, e: 4, k: 'b' }]);
    expect(reviewRowOps(rows, ops).map((r) => r.details)).toEqual([['Numbered'], ['Numbered'], ['Numbered'], ['No longer numbered']]);
    const out = applyAll(rows, ops).rows as Row[];
    expect(out.filter((r) => r.numberedItem).map((r) => r.text)).toEqual(['Pricing', 'Plan it', 'Build']);
  });
  it('an edit that only says numbered is a change; words typed with a number stay as typed without it', () => {
    const { ops, errors } = parseRowOps([{ op: 'edit', row: 6, text: '2. Old step' }], doc());
    expect(errors).toEqual([]);
    expect(ops[0].text).toBe('2. Old step');
  });
});
