import { describe, it, expect } from 'vitest';
import { registerLayout, registerBlank, registerCaps, REGISTER_MAX_TITLE_LENGTH, REGISTER_MAX_META_LENGTH } from '../../src/utils/register';

const REQS = [
  ['#', 'Requirement', 'What it means', 'Notes'],
  ['A', 'GETTING TO THE DELIVERY', '–', '–'],
  ['DN-01', 'Deliveries to receive', 'The customer sees the deliveries waiting.', '–'],
  ['DN-02', 'Open a delivery from the label', 'The QR opens that delivery note.', 'Agreed: web and app.'],
  ['B', 'RECEIVING', '', ''],
  ['DN-04', 'Receive line by line', 'Each line is marked received.', 'Serial numbers?']
];

describe('registerBlank', () => {
  it('counts empty cells and lone dashes as blank', () => {
    for (const v of ['', '  ', '-', '–', '—', null, undefined]) expect(registerBlank(v)).toBe(true);
    for (const v of ['A', '--', '- x', '0']) expect(registerBlank(v)).toBe(false);
  });
});

describe('registerLayout', () => {
  it('reads a requirements table: groups, ID and title, main text, notes', () => {
    const l = registerLayout(REQS);
    expect(l.ok).toBe(true);
    expect(l.rows).toEqual([
      { kind: 'group', row: 1 }, { kind: 'item', row: 2 }, { kind: 'item', row: 3 },
      { kind: 'group', row: 4 }, { kind: 'item', row: 5 }
    ]);
    expect(l.titleCol).toBe(true);
    expect(l.bodyCol).toBe(2);
    expect(l.noteCols).toEqual([3]);
    expect(l.metaCols).toEqual([]);
  });

  it('columns of short values become one line under the title; the first long one is the text', () => {
    const l = registerLayout([
      ['Risk', 'Title', 'Impact', 'Owner', 'Mitigation', 'Notes'],
      ['R-1', 'No app', 'High', 'Jann', 'Web fallback for every QR code we print.', ''],
      ['R-2', 'Serials', 'Medium', '', 'Ask the warehouse.', 'x'.repeat(REGISTER_MAX_META_LENGTH + 1)],
      ['R-3', 'Labels', 'Low', 'Ana Berg', 'Reprint them before go-live.', 'Check with logistics']
    ]);
    expect(l).toMatchObject({ ok: true, titleCol: true, bodyCol: 4, noteCols: [5], metaCols: [2, 3] });
    // Four words is a short note, not a detail.
    expect(registerLayout([['ID', 'T', 'Notes'], ['R1', 'A', 'Agreed: web and app.'], ['R2', 'B', 'Body text here please']]).metaCols).toEqual([]);
  });

  it('an item with only an ID and title stays an item unless it stands out', () => {
    const g = [['#', 'Title', 'Text'], ['DN-05', 'Returns', ''], ['C', 'Returns', '–'], ['D', 'RETURNS', '']];
    expect(registerLayout(g).rows.map((r) => r.kind)).toEqual(['item', 'item', 'group']);
    // Bold, as the app reads it from the cells, makes a heading too.
    expect(registerLayout(g, [false, false, true, false]).rows.map((r) => r.kind)).toEqual(['item', 'group', 'group']);
  });

  it('registerCaps: letters, none lower case', () => {
    expect(registerCaps('RECEIVING')).toBe(true);
    expect(registerCaps('ÆØÅ 2')).toBe(true);
    for (const v of ['Receiving', 'DN-01x', '12', '', '–']) expect(registerCaps(v)).toBe(false);
  });

  it('skips fully empty rows', () => {
    const l = registerLayout([['ID', 'Title', 'Text'], ['', '–', ''], ['R1', 'One', 'x']]);
    expect(l.rows).toEqual([{ kind: 'item', row: 2 }]);
  });

  it('a two-column table has no title or groups: the second column is the text', () => {
    const l = registerLayout([['ID', 'Text'], ['R1', 'Something'], ['R2', '']]);
    expect(l.ok).toBe(true);
    expect(l.titleCol).toBe(false);
    expect(l.bodyCol).toBe(1);
    expect(l.noteCols).toEqual([]);
    expect(l.rows.map((r) => r.kind)).toEqual(['item', 'item']);
  });

  it('a long second column is the main text, not a title', () => {
    const long = 'x'.repeat(REGISTER_MAX_TITLE_LENGTH + 1);
    const l = registerLayout([['ID', 'Description', 'Owner'], ['R1', long, 'Ana'], ['R2', 'Short', 'Raj']]);
    expect(l.titleCol).toBe(false);
    expect(l.bodyCol).toBe(1);
    // Without a title, short columns stay notes: there is no title line to sit under.
    expect(l.noteCols).toEqual([2]);
    expect(l.metaCols).toEqual([]);
  });

  it('when every column is short, the first is still the main text', () => {
    const l = registerLayout([['ID', 'Title', 'Text', 'Owner'], ['R1', 'One', 'Body', 'Ana']]);
    expect(l).toMatchObject({ ok: true, titleCol: true, bodyCol: 2, noteCols: [], metaCols: [3] });
  });

  it('needs two columns and a row with text', () => {
    expect(registerLayout([['Only'], ['x']]).ok).toBe(false);
    expect(registerLayout([['A', 'B', 'C']]).ok).toBe(false);
    // Group headings alone are not a register.
    expect(registerLayout([['A', 'B', 'C'], ['A', 'GROUP', '']]).ok).toBe(false);
  });
});
