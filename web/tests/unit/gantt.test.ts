import { describe, it, expect } from 'vitest';
import { parseDuration, ganttColumns, ganttTicks, ganttLayout, GANTT_MAX_ROWS } from '../../src/utils/gantt';

const D = (s: string) => Date.parse(s + 'T00:00:00Z');

describe('parseDuration', () => {
  it('reads days, weeks and months', () => {
    expect(parseDuration('5')).toBe(5);
    expect(parseDuration('5d')).toBe(5);
    expect(parseDuration('5 days')).toBe(5);
    expect(parseDuration('2w')).toBe(14);
    expect(parseDuration('2 weeks')).toBe(14);
    expect(parseDuration('1 month')).toBe(30);
  });
  it('rejects text, zero and absurd spans', () => {
    expect(parseDuration('soon')).toBeNull();
    expect(parseDuration('')).toBeNull();
    expect(parseDuration('0d')).toBeNull();
    expect(parseDuration('9999 days')).toBeNull();
  });
});

describe('ganttColumns', () => {
  it('finds task, start, end and detail by header', () => {
    const grid = [
      ['Task', 'Owner', 'Start', 'End'],
      ['Design', 'Ana', '2026-10-01', '2026-10-10'],
      ['Build', 'Bo', '2026-10-08', '2026-10-30']
    ];
    expect(ganttColumns(grid).cols).toEqual({ task: 0, start: 2, end: 3, duration: -1, detail: 1 });
  });
  it('falls back to the first two date columns', () => {
    const grid = [
      ['Phase', 'Kick', 'Wrap'],
      ['A', '2026-10-01', '2026-10-05'],
      ['B', '2026-10-06', '2026-10-09']
    ];
    expect(ganttColumns(grid).cols).toMatchObject({ task: 0, start: 1, end: 2 });
  });
  it('accepts a duration column instead of an end', () => {
    const grid = [
      ['Task', 'Start', 'Duration'],
      ['A', '2026-10-01', '5d'],
      ['B', '2026-10-06', '2 weeks']
    ];
    expect(ganttColumns(grid).cols).toMatchObject({ task: 0, start: 1, end: -1, duration: 2 });
  });
  it('explains why a table does not fit', () => {
    expect(ganttColumns([['Task', 'Start'], ['A', '2026-10-01'], ['B', '2026-10-02']]).reason).toMatch(/end date or a duration/);
    expect(ganttColumns([['Task', 'Note'], ['A', 'x'], ['B', 'y']]).reason).toMatch(/start date/);
    expect(ganttColumns([['Task', 'Start', 'End'], ['A', '2026-10-01', '2026-10-02']]).reason).toMatch(/two rows/);
    const many = [['Task', 'Start', 'End'], ...Array.from({ length: GANTT_MAX_ROWS + 1 }, (_, i) => ['T' + i, '2026-10-01', '2026-10-02'])];
    expect(ganttColumns(many).reason).toMatch(/up to/);
  });
});

describe('ganttLayout', () => {
  const grid = [
    ['Task', 'Start', 'End'],
    ['Design', '2026-10-01', '2026-10-10'],
    ['Build', '2026-10-11', '2026-10-30'],
    ['Launch', '2026-10-31', '2026-10-31']
  ];
  it('places bars along the shared axis', () => {
    const g = ganttLayout(grid, D('2026-10-15'))!;
    expect(g.bars).toHaveLength(3);
    expect(g.bars[0].left).toBe(0);
    expect(g.bars[2].left + g.bars[2].width).toBeCloseTo(1);
    expect(g.bars[1].left).toBeCloseTo(g.bars[0].left + g.bars[0].width);
  });
  it('marks milestones and phases against today', () => {
    const g = ganttLayout(grid, D('2026-10-15'))!;
    expect(g.bars.map((b) => b.milestone)).toEqual([false, false, true]);
    expect(g.bars.map((b) => b.phase)).toEqual(['done', 'active', 'upcoming']);
    expect(g.today).toBeGreaterThan(0);
    expect(g.today).toBeLessThan(1);
  });
  it('hides today outside the range', () => {
    expect(ganttLayout(grid, D('2027-03-01'))!.today).toBeNull();
  });
  it('ends a duration bar on its last day', () => {
    const g = ganttLayout([['Task', 'Start', 'Days'], ['A', '2026-10-01', '5'], ['B', '2026-10-06', '5']], D('2026-01-01'))!;
    expect(g.bars[0].width).toBeCloseTo(0.5);
    expect(g.bars[1].left).toBeCloseTo(0.5);
  });
  it('lists rows it cannot place', () => {
    const g = ganttLayout([...grid, ['Later', 'tbd', '']], D('2026-10-15'))!;
    expect(g.undated).toEqual(['Later']);
    expect(g.bars.map((b) => b.phase)).toEqual(['done', 'active', 'upcoming']);
  });
  it('has no today or phases when dates have no year', () => {
    const g = ganttLayout([['Task', 'Start', 'End'], ['A', 'Oct 1', 'Oct 5'], ['B', 'Oct 6', 'Oct 9']], D('2026-10-03'))!;
    expect(g.today).toBeNull();
    expect(g.bars[0].phase).toBe('');
  });
});

describe('ganttTicks', () => {
  it('uses Mondays for short spans', () => {
    const t = ganttTicks(D('2026-10-01'), D('2026-10-31'), true);
    expect(t[0].label).toBe('Oct 5');
    expect(t.length).toBe(4);
  });
  it('uses months for spans under two years, year on the first and January', () => {
    const t = ganttTicks(D('2026-11-01'), D('2027-03-01'), true);
    expect(t.map((x) => x.label)).toEqual(['Nov 2026', 'Dec', 'Jan 2027', 'Feb', 'Mar']);
  });
  it('uses quarters for long spans', () => {
    const t = ganttTicks(D('2026-01-01'), D('2028-12-31'), true);
    expect(t[0].label).toBe('Q1 2026');
    expect(t.length).toBe(12);
  });
  it('a bare number counts what its heading says: weeks, months, else days', () => {
    const g = (head: string) => ganttLayout([['Task', 'Start', head], ['a', '2026-10-01', '2'], ['b', '2026-10-01', '1']], Date.UTC(2026, 9, 5))!.bars;
    expect(g('Weeks')[1].width).toBeCloseTo(0.5);
    expect(g('Weeks').map((b) => b.endText)).toEqual(['2 weeks', '1 week']);
    expect(g('Duration (weeks)')[0].milestone).toBe(false);
    expect(g('Days')[1].milestone).toBe(true);
    expect(parseDuration('2', 'week')).toBe(14);
    expect(parseDuration('2 days', 'week')).toBe(2);
  });
});
