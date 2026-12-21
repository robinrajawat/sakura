/**
 * Quadrant (Show as › Compare & decide › Quadrant, owner 2026-12-21): a 2×2 grid, the shape
 * consultants and product managers reach for -- a SWOT, an impact/effort grid, a likelihood/impact
 * risk grid. Two table shapes fit:
 *
 * - Lists: exactly four columns, each header a quadrant's name and its cells the items
 *   (Strengths | Weaknesses | Opportunities | Threats). Read left to right, top to bottom.
 * - Placed: an item column, then two columns that place it -- the first up or down, the second left
 *   or right (Item | Impact | Effort). Each holds two levels (High / Low, Yes / No, …) or numbers
 *   (split halfway between the column's lowest and highest). Higher goes up and to the right.
 *   Further columns are ignored.
 *
 * Pure decisions only; index.html's renderQuadrantHtml draws the grid.
 */

export type QuadrantTone = 'green' | 'orange' | 'blue' | 'red' | 'gray' | 'purple';
export interface QuadrantCell { title: string; sub: string; tone: QuadrantTone; items: Array<{ row: number; col: number }> }
export interface QuadrantInfo {
  ok: boolean;
  reason: string;
  mode: 'lists' | 'placed' | '';
  /** Top left, top right, bottom left, bottom right. */
  cells: QuadrantCell[];
  /** Axis names for a placed grid ('' for lists). */
  yLabel: string;
  xLabel: string;
}

import { parseCellNumber } from './tableData';
import { registerBlank } from './register';

const MAX_ITEMS = 120;
const SHAPE_REASON = 'Needs 4 list columns (a SWOT), or an item and two High / Low columns';
const qText = (c: unknown) => String(c ?? '').trim();

const HIGH = /^(high|h|very high|critical|major|large|big|hard|difficult|yes|y|true|strong|important|urgent|likely|very likely|almost certain|severe)$/i;
const LOW = /^(low|l|very low|minor|small|little|easy|simple|no|n|false|weak|unimportant|not urgent|unlikely|rare|very unlikely|negligible)$/i;

/** 1 for a high value, 0 for a low one, or null when the column can't place items. */
function axisLevels(values: string[]): Array<0 | 1> | null {
  if (!values.length) return null;
  const levels = values.map((v) => (HIGH.test(v) ? 1 : LOW.test(v) ? 0 : null));
  if (levels.every((l) => l !== null)) return levels as Array<0 | 1>;
  const nums = values.map(parseCellNumber);
  if (nums.some((n) => n === null)) return null;
  const lo = Math.min(...(nums as number[])), hi = Math.max(...(nums as number[]));
  if (lo === hi) return null;
  const mid = (lo + hi) / 2;
  return nums.map((n) => ((n as number) > mid ? 1 : 0));
}

const SWOT: Array<[RegExp, QuadrantTone]> = [
  [/^strengths?$/i, 'green'], [/^weakness(es)?$/i, 'orange'], [/^opportunit(y|ies)$/i, 'blue'], [/^threats?$/i, 'red']
];
const LIST_TONES: QuadrantTone[] = ['blue', 'purple', 'green', 'orange'];

/** Well-known placed grids name their quadrants: [y word, x word, TL, TR, BL, BR]. */
const NAMED: Array<[RegExp, RegExp, string, string, string, string]> = [
  [/^(impact|value|benefit)$/i, /^(effort|cost|complexity)$/i, 'Quick wins', 'Big bets', 'Fill-ins', 'Time sinks'],
  [/^(importance|important)$/i, /^(urgency|urgent)$/i, 'Schedule', 'Do first', 'Drop', 'Delegate'],
  [/^(power|influence)$/i, /^(interest)$/i, 'Keep satisfied', 'Manage closely', 'Monitor', 'Keep informed']
];

/** How a grid (header row first, as tableTextGrid gives it) shows as a quadrant. */
export function quadrantInfo(grid: unknown[][]): QuadrantInfo {
  const none = (reason: string): QuadrantInfo => ({ ok: false, reason, mode: '', cells: [], yLabel: '', xLabel: '' });
  const head = (grid[0] || []).map(qText);
  const body = grid.slice(1);
  const cols = Math.max(0, ...grid.map((r) => r.length));
  if (cols < 3) return none(SHAPE_REASON);

  // Placed: item | y | x, every filled row placeable.
  const rows = body.map((r, i) => ({ r, row: i + 1 })).filter(({ r }) => !registerBlank(r[0]));
  const y = axisLevels(rows.map(({ r }) => qText(r[1])));
  const x = y && axisLevels(rows.map(({ r }) => qText(r[2])));
  if (rows.length && y && x) {
    if (rows.length > MAX_ITEMS) return none(`Fits up to ${MAX_ITEMS} items; this has ${rows.length}.`);
    const yName = head[1] || 'Y', xName = head[2] || 'X';
    const named = NAMED.find(([ry, rx]) => ry.test(yName) && rx.test(xName));
    const lc = (s: string) => s.toLowerCase();
    const sub = (yHi: boolean, xHi: boolean) => `${yHi ? 'High' : 'Low'} ${lc(yName)} · ${xHi ? 'high' : 'low'} ${lc(xName)}`;
    const cell = (i: number, yHi: boolean, xHi: boolean, tone: QuadrantTone): QuadrantCell => ({
      title: named ? (named[2 + i] as string) : sub(yHi, xHi), sub: named ? sub(yHi, xHi) : '', tone: named ? tone : 'gray', items: []
    });
    const cells = [cell(0, true, false, 'green'), cell(1, true, true, 'blue'), cell(2, false, false, 'gray'), cell(3, false, true, 'red')];
    rows.forEach(({ row }, i) => { cells[(1 - y[i]) * 2 + x[i]].items.push({ row, col: 0 }); });
    return { ok: true, reason: '', mode: 'placed', cells, yLabel: yName, xLabel: xName };
  }

  // Lists: four columns, each a quadrant.
  if (cols === 4) {
    const cells: QuadrantCell[] = Array.from({ length: 4 }, (_, c) => {
      const t = head[c] || '';
      return { title: t, sub: '', tone: SWOT.find(([re]) => re.test(t))?.[1] || LIST_TONES[c], items: [] };
    });
    body.forEach((r, i) => { for (let c = 0; c < 4; c++) if (!registerBlank(r[c])) cells[c].items.push({ row: i + 1, col: c }); });
    const n = cells.reduce((s, c) => s + c.items.length, 0);
    if (!n) return none('Needs at least one item.');
    if (n > MAX_ITEMS) return none(`Fits up to ${MAX_ITEMS} items; this has ${n}.`);
    return { ok: true, reason: '', mode: 'lists', cells, yLabel: '', xLabel: '' };
  }
  return none(SHAPE_REASON);
}
