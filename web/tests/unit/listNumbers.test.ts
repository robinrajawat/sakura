import { describe, expect, it } from 'vitest';
import {
  computeListLayout, computeListNumbers, migrateLegacyNumbering, repairTypedNumbers, typedNumberOf, typedRowFormat,
  type LegacyNumberedRow, type TypedNumberRow
} from '../../src/utils/listNumbers';

describe('computeListNumbers (per row, owner 2026-12-17)', () => {
  it('counts numbered rows side by side under one parent', () => {
    const list = [
      { depth: 0, numberedItem: true },
      { depth: 0, numberedItem: true },
      { depth: 0, numberedItem: true },
    ];
    expect(computeListNumbers(list)).toEqual([1, 2, 3]);
  });

  it('a row\'s own rows underneath do not break its run', () => {
    const list = [
      { depth: 0, numberedItem: true },
      { depth: 1 },
      { depth: 2, numberedItem: true },
      { depth: 0, numberedItem: true },
    ];
    expect(computeListNumbers(list)).toEqual([1, 0, 1, 2]);
  });

  it('a bulleted row ends the run, and the next numbered row starts again at 1', () => {
    const list = [
      { depth: 0, numberedItem: true },
      { depth: 0, numberedItem: true },
      { depth: 0 },
      { depth: 0, numberedItem: true },
    ];
    expect(computeListNumbers(list)).toEqual([1, 2, 0, 1]);
  });

  it('a new parent starts its numbered rows at 1', () => {
    const list = [
      { depth: 0 },
      { depth: 1, numberedItem: true },
      { depth: 1, numberedItem: true },
      { depth: 0 },
      { depth: 1, numberedItem: true },
    ];
    expect(computeListNumbers(list)).toEqual([0, 1, 2, 0, 1]);
  });

  it('numbers headings like any other row', () => {
    const list = [{ depth: 0, numberedItem: true }, { depth: 1 }, { depth: 0, numberedItem: true }];
    expect(computeListNumbers(list)).toEqual([1, 0, 2]);
  });

  it('gives rows that are not numbered no number', () => {
    expect(computeListNumbers([{ depth: 0 }, { depth: 0 }, { depth: 1 }])).toEqual([0, 0, 0]);
  });

  it('numbers what the list shows when rows are left out', () => {
    // The second row was left out of the export: the third becomes 2.
    expect(computeListNumbers([{ depth: 3, numberedItem: true }, { depth: 3, numberedItem: true }])).toEqual([1, 2]);
  });

  it('tolerates a depth gap', () => {
    expect(computeListNumbers([{ depth: 0 }, { depth: 2, numberedItem: true }, { depth: 1, numberedItem: true }])).toEqual([0, 1, 1]);
  });
});

describe('checkbox rows in a numbered list (owner 2026-12-15)', () => {
  it('show no number and the numbering goes round them: 1, box, 2', () => {
    const list = [
      { depth: 1, numberedItem: true }, { depth: 1, isCheckbox: true }, { depth: 1, numberedItem: true }
    ];
    expect(computeListNumbers(list)).toEqual([1, 0, 2]);
    expect(computeListLayout(list).inRun).toEqual([true, true, true]);
  });

  it('a checkbox row outside a run is not in one', () => {
    const list = [{ depth: 0, isCheckbox: true }, { depth: 0, numberedItem: true }, { depth: 0 }, { depth: 0, isCheckbox: true }];
    expect(computeListLayout(list).inRun).toEqual([false, true, false, false]);
  });

  it('a checkbox row is never numbered, even marked', () => {
    expect(computeListNumbers([{ depth: 0, numberedItem: true, isCheckbox: true }])).toEqual([0]);
  });
});

describe('migrateLegacyNumbering', () => {
  it('turns a parent\'s switch into numbered children, checkbox rows aside', () => {
    const list: LegacyNumberedRow[] = [
      { depth: 0, numbered: true },
      { depth: 1 },
      { depth: 2 },
      { depth: 1, isCheckbox: true },
      { depth: 1 },
      { depth: 0 },
      { depth: 1 },
    ];
    expect(migrateLegacyNumbering(list)).toBeGreaterThan(0);
    expect(list.map((r) => !!r.numberedItem)).toEqual([false, true, false, false, true, false, false]);
    expect(list.some((r) => 'numbered' in r)).toBe(false);
    expect(computeListNumbers(list)).toEqual([0, 1, 0, 0, 2, 0, 0]);
  });

  it('turns the document\'s top-level switch into numbered top-level rows', () => {
    const list: LegacyNumberedRow[] = [{ depth: 0 }, { depth: 1 }, { depth: 0, isCheckbox: true }, { depth: 0 }];
    migrateLegacyNumbering(list, true);
    expect(computeListNumbers(list)).toEqual([1, 0, 0, 2]);
  });

  it('drops a switch that was off, and leaves a document without switches alone', () => {
    const off: LegacyNumberedRow[] = [{ depth: 0, numbered: false }, { depth: 1 }];
    migrateLegacyNumbering(off);
    expect(off).toEqual([{ depth: 0 }, { depth: 1 }]);
    const plain: LegacyNumberedRow[] = [{ depth: 0, numberedItem: true }, { depth: 0 }];
    expect(migrateLegacyNumbering(plain)).toBe(0);
    expect(plain).toEqual([{ depth: 0, numberedItem: true }, { depth: 0 }]);
  });

  it('nested switches number each level', () => {
    const list: LegacyNumberedRow[] = [{ depth: 0, numbered: true }, { depth: 1, numbered: true }, { depth: 2 }, { depth: 2 }, { depth: 1 }];
    migrateLegacyNumbering(list);
    expect(computeListNumbers(list)).toEqual([0, 1, 1, 2, 2]);
  });
});

describe('typedNumberOf', () => {
  it('reads "2. " and "3) " but not a bare number or a decimal', () => {
    expect(typedNumberOf('2. Plan')).toEqual([2, 3]);
    expect(typedNumberOf('3) Plan')).toEqual([3, 3]);
    expect(typedNumberOf('1. ')).toBeNull();
    expect(typedNumberOf('1.5 kg')).toBeNull();
    expect(typedNumberOf('2026 plan')).toBeNull();
  });
});

describe('repairTypedNumbers', () => {
  const rows = (): TypedNumberRow[] => [
    { depth: 0, text: 'Runtime flow' },
    { depth: 1, text: '1. Warehouse document is created', marks: [{ s: 3, e: 12 }] },
    { depth: 2, text: 'detail' },
    { depth: 1, text: '2. EWM determines the process' },
    { depth: 1, text: '3) EWM reads the POSC definition' },
  ];

  it('moves typed numbers off the text and numbers those rows', () => {
    const list = rows();
    expect(repairTypedNumbers(list)).toBe(1);
    expect(list.map((r) => !!r.numberedItem)).toEqual([false, true, false, true, true]);
    expect(list.map((r) => r.text)).toEqual([
      'Runtime flow', 'Warehouse document is created', 'detail', 'EWM determines the process', 'EWM reads the POSC definition',
    ]);
    expect(list[1].marks).toEqual([{ s: 0, e: 9 }]);
    expect(computeListNumbers(list)).toEqual([0, 1, 0, 2, 3]);
  });

  it('repairs the run that is in order and leaves the rest as typed', () => {
    const partial = rows(); partial[4].text = 'no number';
    expect(repairTypedNumbers(partial)).toBe(1);
    expect(partial.map((r) => r.text)).toEqual(['Runtime flow', 'Warehouse document is created', 'detail', 'EWM determines the process', 'no number']);
    expect(partial[4].numberedItem).toBeUndefined();
  });

  it('leaves out-of-order and single numbers alone', () => {
    const outOfOrder = rows(); outOfOrder[3].text = '5. later';
    expect(repairTypedNumbers(outOfOrder)).toBe(0);
    expect(outOfOrder[1].text).toBe('1. Warehouse document is created');

    const single: TypedNumberRow[] = [{ depth: 0, text: 'A' }, { depth: 1, text: '1. only' }];
    expect(repairTypedNumbers(single)).toBe(0);
  });

  it('repairs top-level rows the same way', () => {
    const list: TypedNumberRow[] = [{ depth: 0, text: '1. One' }, { depth: 1, text: 'a' }, { depth: 0, text: '2. Two' }];
    expect(repairTypedNumbers(list)).toBe(1);
    expect(list.map((r) => r.text)).toEqual(['One', 'a', 'Two']);
    expect(computeListNumbers(list)).toEqual([1, 0, 2]);
  });

  it('does not touch years or decimals', () => {
    const list: TypedNumberRow[] = [{ depth: 0, text: 'P' }, { depth: 1, text: '1.5 kg' }, { depth: 1, text: '2026 plan' }];
    expect(repairTypedNumbers(list)).toBe(0);
  });

  it('drops a mark that only covered the number', () => {
    const list: TypedNumberRow[] = [
      { depth: 0, text: 'P' },
      { depth: 1, text: '1. a', marks: [{ s: 0, e: 2 }] },
      { depth: 1, text: '2. b' },
    ];
    repairTypedNumbers(list);
    expect(list[1].marks).toEqual([]);
  });
});

describe('typedRowFormat (format as you type, owner 2026-12-18)', () => {
  it('reads heading, bullet and checkbox markers typed at the start', () => {
    expect(typedRowFormat('# ')).toEqual({ heading: 1 });
    expect(typedRowFormat('## ')).toEqual({ heading: 2 });
    expect(typedRowFormat('###\u00a0')).toEqual({ heading: 3 });
    expect(typedRowFormat('- ')).toEqual({ list: 'bulleted' });
    expect(typedRowFormat('* ')).toEqual({ list: 'bulleted' });
    expect(typedRowFormat('[] ')).toEqual({ list: 'checkbox', checked: false });
    expect(typedRowFormat('[ ] ')).toEqual({ list: 'checkbox', checked: false });
    expect(typedRowFormat('[x] ')).toEqual({ list: 'checkbox', checked: true });
    expect(typedRowFormat('[X] ')).toEqual({ list: 'checkbox', checked: true });
  });
  it('leaves anything else alone', () => {
    for (const t of ['#### ', '#', '# a ', ' - ', 'a - ', '-- ', '[y] ', '[  ] ', '1. ', '', '#\t']) {
      expect(typedRowFormat(t)).toBeNull();
    }
  });
});
