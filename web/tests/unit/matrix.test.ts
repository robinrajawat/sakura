import { describe, it, expect } from 'vitest';
import { matrixInfo, matrixCellTone, raciLetters, MATRIX_MAX_VALUES } from '../../src/utils/matrix';

describe('raciLetters', () => {
  it('reads single and combined letters, strongest first', () => {
    expect(raciLetters('R')).toEqual(['R']);
    expect(raciLetters('r/a')).toEqual(['A', 'R']);
    expect(raciLetters('C, I')).toEqual(['C', 'I']);
  });
  it('rejects words', () => {
    expect(raciLetters('Ready')).toBeNull();
    expect(raciLetters('')).toBeNull();
  });
});

describe('matrixInfo', () => {
  it('treats a RACI chart as RACI, with meanings', () => {
    const { info } = matrixInfo([
      ['Task', 'Ana', 'Raj', 'Mo'],
      ['Scope', 'A', 'R', 'C'],
      ['Build', 'I', 'A/R', 'C'],
      ['Launch', 'A', 'R', '']
    ]);
    expect(info!.raci).toBe(true);
    expect(info!.columns).toEqual([1, 2, 3]);
    expect(info!.values).toEqual([
      { value: 'A', tone: 'purple', meaning: 'Accountable' },
      { value: 'R', tone: 'blue', meaning: 'Responsible' },
      { value: 'C', tone: 'orange', meaning: 'Consulted' },
      { value: 'I', tone: 'gray', meaning: 'Informed' },
      { value: 'A/R', tone: 'purple', meaning: 'Accountable and Responsible' }
    ]);
  });
  it('colours levels and yes/no by meaning', () => {
    const { info } = matrixInfo([
      ['Risk', 'Likelihood', 'Impact'],
      ['Outage', 'High', 'Medium'],
      ['Data loss', 'Low', 'High']
    ]);
    expect(info!.values.map((v) => [v.value, v.tone])).toEqual([['High', 'red'], ['Medium', 'orange'], ['Low', 'green']]);
    const yn = matrixInfo([['Feature', 'Free', 'Pro'], ['Export', 'No', 'Yes'], ['Sync', 'Partial', 'Yes']]).info!;
    expect(yn.values.map((v) => [v.value, v.tone])).toEqual([['No', 'red'], ['Yes', 'green'], ['Partial', 'orange']]);
  });
  it('gives other values the colours known words left free, in order', () => {
    const { info } = matrixInfo([['Team', 'Q1', 'Q2'], ['Web', 'Alpha', 'Beta'], ['App', 'Beta', 'Yes']]);
    expect(info!.values.map((v) => [v.value, v.tone])).toEqual([['Alpha', 'blue'], ['Beta', 'purple'], ['Yes', 'green']]);
  });
  it('leaves free-text and number columns plain', () => {
    const { info } = matrixInfo([
      ['Task', 'Owner', 'Notes', 'Hours'],
      ['A', 'Yes', 'A long note that is clearly prose here', '4'],
      ['B', 'No', 'Short', '5'],
      ['C', 'Yes', '', '6']
    ]);
    expect(info!.columns).toEqual([1]);
    expect(matrixCellTone(info!, 'yes')).toBe('green');
    expect(matrixCellTone(info!, '')).toBeNull();
  });
  it('takes a RACI chart even when no letter repeats', () => {
    expect(matrixInfo([['Task', 'Ana', 'Raj'], ['Scope', 'A', 'R'], ['Build', 'C', 'I']]).info!.raci).toBe(true);
  });
  it('explains why a table does not fit', () => {
    expect(matrixInfo([['Only'], ['a'], ['b']]).reason).toMatch(/label column/);
    expect(matrixInfo([['A', 'B'], ['x', 'y']]).reason).toMatch(/two rows/);
    expect(matrixInfo([['A', 'B'], ['x', '1'], ['y', '2']]).reason).toMatch(/short repeated values/);
    expect(matrixInfo([['Code', 'Meaning'], ['P1', 'Critical'], ['P2', 'Normal']]).reason).toMatch(/repeat/);
    const many = [['K', 'V'], ...Array.from({ length: MATRIX_MAX_VALUES + 1 }, (_, i) => ['r' + i, 'v' + i]), ['x', 'v0']];
    expect(matrixInfo(many).reason).toMatch(/up to 8 different values/);
  });
});
