import { describe, it, expect } from 'vitest';
import { quadrantInfo } from '../../src/utils/quadrant';

describe('quadrantInfo: lists', () => {
  it('reads a SWOT, with its usual colours', () => {
    const q = quadrantInfo([
      ['Strengths', 'Weaknesses', 'Opportunities', 'Threats'],
      ['Brand', 'Cost', 'EU market', 'New rival'],
      ['Team', '', 'Partners', '–']
    ]);
    expect(q.ok).toBe(true);
    expect(q.mode).toBe('lists');
    expect(q.cells.map((c) => c.title)).toEqual(['Strengths', 'Weaknesses', 'Opportunities', 'Threats']);
    expect(q.cells.map((c) => c.tone)).toEqual(['green', 'orange', 'blue', 'red']);
    expect(q.cells.map((c) => c.items.length)).toEqual([2, 1, 2, 1]);
    expect(q.cells[2].items[1]).toEqual({ row: 2, col: 2 });
  });
  it('any four headers work, in theme colours', () => {
    const q = quadrantInfo([['Keep', 'Stop', 'Start', 'Change'], ['A', 'B', 'C', 'D']]);
    expect(q.ok).toBe(true);
    expect(q.cells.map((c) => c.tone)).toEqual(['blue', 'purple', 'green', 'orange']);
  });
  it('needs an item', () => {
    expect(quadrantInfo([['A', 'B', 'C', 'D'], ['', '', '', '']]).ok).toBe(false);
  });
});

describe('quadrantInfo: placed', () => {
  it('places items by High / Low: higher goes up and right, and names impact/effort quadrants', () => {
    const q = quadrantInfo([
      ['Idea', 'Impact', 'Effort'],
      ['QR to app', 'High', 'Low'],
      ['New ERP', 'High', 'High'],
      ['Logo tweak', 'Low', 'Low'],
      ['Rewrite', 'low', 'high']
    ]);
    expect(q).toMatchObject({ ok: true, mode: 'placed', yLabel: 'Impact', xLabel: 'Effort' });
    expect(q.cells.map((c) => c.title)).toEqual(['Quick wins', 'Big bets', 'Fill-ins', 'Time sinks']);
    expect(q.cells[0].sub).toBe('High impact · low effort');
    expect(q.cells.map((c) => c.items.map((i) => i.row))).toEqual([[1], [2], [3], [4]]);
    expect(q.cells.map((c) => c.tone)).toEqual(['green', 'blue', 'gray', 'red']);
  });
  it('places items by numbers, split halfway; other axes get plain names and extra columns are ignored', () => {
    const q = quadrantInfo([
      ['Risk', 'Likelihood', 'Severity', 'Owner'],
      ['A', '1', '5', 'Ana'], ['B', '5', '1', 'Raj'], ['C', '4', '4', '']
    ]);
    expect(q.mode).toBe('placed');
    expect(q.cells.map((c) => c.title)).toEqual(['High likelihood · low severity', 'High likelihood · high severity', 'Low likelihood · low severity', 'Low likelihood · high severity']);
    expect(q.cells.map((c) => c.items.map((i) => i.row))).toEqual([[2], [3], [], [1]]);
    expect(q.cells.every((c) => c.tone === 'gray')).toBe(true);
  });
  it('a column that cannot place items (Medium, words, all equal) does not fit', () => {
    expect(quadrantInfo([['I', 'Impact', 'Effort'], ['A', 'Medium', 'Low']]).ok).toBe(false);
    expect(quadrantInfo([['I', 'Impact', 'Effort'], ['A', '3', '1'], ['B', '3', '5']]).ok).toBe(false);
  });
  it('a four-column table that places items is placed, not lists', () => {
    expect(quadrantInfo([['Task', 'Importance', 'Urgency', 'Notes'], ['A', 'High', 'High', 'x']]).cells[1].title).toBe('Do first');
  });
  it('needs at least three columns', () => {
    expect(quadrantInfo([['A', 'B'], ['x', 'y']]).ok).toBe(false);
  });
});
