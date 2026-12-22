/**
 * Matrix (Show as › Compare & decide › Matrix, owner 2026-12-16): a table whose cells hold a few
 * short repeated values -- a RACI chart (R / A / C / I), a risk or priority grid (High / Medium /
 * Low), a feature comparison (Yes / No / Partial, ✓ / ✗) or any small set of labels -- shown with
 * each value coloured by its meaning (no cell fill) and a legend underneath. The first column names the rows; every
 * other column whose cells are all short values is coloured (a free-text column, such as Notes,
 * stays plain). Pure decisions only; index.html's renderMatrixHtml draws the table.
 *
 * Colours are the theme's named colours (blue, purple, green, orange, red, gray), so they follow
 * light and dark mode. Known words keep their meaning (High is red, Low green, Yes green, No red,
 * A purple, R blue …); other values get the categorical colours in order of first appearance.
 */
import { parseCellNumber } from './tableData';

export type MatrixTone = 'blue' | 'purple' | 'green' | 'orange' | 'red' | 'gray';
export interface MatrixValue { value: string; tone: MatrixTone; meaning: string }
export interface MatrixInfo { columns: number[]; values: MatrixValue[]; raci: boolean }

/** At most this many distinct values: more reads as text, not a matrix. */
export const MATRIX_MAX_VALUES = 8;
/** Longest cell text that still counts as a value ("Not supported" fits; a sentence doesn't). */
export const MATRIX_MAX_VALUE_LENGTH = 24;
const MATRIX_MAX_ROWS = 60;

const RACI_MEANING: Record<string, string> = { R: 'Responsible', A: 'Accountable', S: 'Supports', C: 'Consulted', I: 'Informed' };
const RACI_TONE: Record<string, MatrixTone> = { A: 'purple', R: 'blue', S: 'green', C: 'orange', I: 'gray' };
const RACI_RANK = 'ARSCI';
const RACI_RE = /^[RASCI](\s*[/,&+]\s*[RASCI])*$/i;

const MATRIX_WORD_TONES: Array<[RegExp, MatrixTone]> = [
  [/^(critical|very high|severe|high|major|must|must have|p0|p1|red)$/i, 'red'],
  [/^(medium|med|moderate|should|should have|p2|amber|partial|partly|some|limited|planned|maybe|in progress|~)$/i, 'orange'],
  [/^(low|very low|minor|could|could have|p3|green|yes|y|true|done|supported|included|available|✓|✔|✔️|☑|☑️|✅)$/i, 'green'],
  [/^(no|n|false|not supported|not included|unavailable|none|✗|✘|×|❌)$/i, 'red'],
  [/^(n\/a|na|won'?t|won'?t have|tbd|unknown|\?|-|—|–)$/i, 'gray']
];
// Values with no known meaning take hues that don't read as good or bad first; red (bad) last.
const MATRIX_CATEGORICAL: MatrixTone[] = ['blue', 'purple', 'orange', 'green', 'gray', 'red'];

const mxText = (c: unknown) => String(c ?? '').trim();

/** The RACI letters in a cell ("A/R" → ['A','R']), strongest first; null when it isn't RACI. */
export function raciLetters(value: string): string[] | null {
  const v = mxText(value);
  if (!RACI_RE.test(v)) return null;
  const letters = [...new Set(v.toUpperCase().replace(/[^RASCI]/g, '').split(''))];
  return letters.sort((a, b) => RACI_RANK.indexOf(a) - RACI_RANK.indexOf(b));
}

/** Which columns a Matrix colours and how each distinct value looks, or why the table doesn't fit. */
export function matrixInfo(grid: string[][]): { info: MatrixInfo | null; reason: string } {
  const no = (reason: string) => ({ info: null, reason });
  const head = grid[0] || [];
  const body = grid.slice(1).filter((r) => r.some((c) => mxText(c)));
  if (head.length < 2) return no('A matrix needs a label column and at least one column of values.');
  if (body.length < 2) return no('A matrix needs at least two rows.');
  if (body.length > MATRIX_MAX_ROWS) return no(`A matrix fits up to ${MATRIX_MAX_ROWS} rows; this table has ${body.length}.`);
  const columns: number[] = [];
  for (let ci = 1; ci < head.length; ci++) {
    const filled = body.map((r) => mxText(r[ci])).filter(Boolean);
    if (!filled.length) continue;
    if (filled.some((v) => v.length > MATRIX_MAX_VALUE_LENGTH || /\n/.test(v))) continue;
    // Numbers belong to Heat-map (Show as › Table, then Heat-map).
    if (filled.filter((v) => parseCellNumber(v) !== null).length * 2 > filled.length) continue;
    columns.push(ci);
  }
  if (!columns.length) return no('A matrix needs columns of short repeated values (e.g. R / A / C / I, High / Medium / Low, Yes / No).');
  const cells = body.flatMap((r) => columns.map((ci) => mxText(r[ci]))).filter(Boolean);
  const distinct: string[] = [];
  const seen = new Set<string>();
  for (const v of cells) { const k = v.toLowerCase(); if (!seen.has(k)) { seen.add(k); distinct.push(v); } }
  if (distinct.length > MATRIX_MAX_VALUES) return no(`A matrix colours up to ${MATRIX_MAX_VALUES} different values; these columns have ${distinct.length}.`);
  const raci = distinct.every((v) => raciLetters(v) !== null);
  // RACI letters are a matrix even when none repeats (a small chart, one person per role).
  if (!raci && distinct.length === cells.length) return no('A matrix needs values that repeat (e.g. R / A / C / I, High / Medium / Low, Yes / No).');
  const fixed = (v: string): MatrixTone | null => raci ? RACI_TONE[raciLetters(v)![0]] : MATRIX_WORD_TONES.find(([re]) => re.test(v))?.[1] ?? null;
  // Values with no fixed meaning take the categorical colours that known words haven't used.
  const used = new Set(distinct.map(fixed).filter(Boolean));
  const free = MATRIX_CATEGORICAL.filter((t) => !used.has(t));
  const pool = free.length ? free : MATRIX_CATEGORICAL;
  let next = 0;
  const values: MatrixValue[] = distinct.map((value) => ({
    value,
    tone: fixed(value) ?? pool[next++ % pool.length],
    meaning: raci ? raciLetters(value)!.map((l) => RACI_MEANING[l]).join(' and ') : ''
  }));
  return { info: { columns, values, raci }, reason: '' };
}

/** The look for one cell's text, or null for a blank cell or a column the matrix leaves plain. */
export function matrixCellTone(info: MatrixInfo, value: string): MatrixTone | null {
  const k = mxText(value).toLowerCase();
  if (!k) return null;
  return info.values.find((v) => v.value.toLowerCase() === k)?.tone ?? null;
}
