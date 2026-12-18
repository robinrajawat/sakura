/**
 * Numbered lists, one row at a time (owner 2026-12-17: "convert to the per-row model, do it
 * properly"; as in Google Docs, Word and Notion). A row with `numberedItem: true` is a numbered
 * item: it shows a number where its dot was. Consecutive numbered rows under the same parent
 * count 1, 2, 3; any other row there (a bulleted one, a heading that isn't numbered) ends the run,
 * and the next numbered row starts again at 1. A row's own rows underneath don't break its run,
 * and a checkbox row neither takes a number nor breaks the run (1, ☐, 2; owner 2026-12-15).
 * Digits at every depth. Nothing is written into the rows' text, so moving a row renumbers it.
 *
 * Before this (2026-11-26 to 2026-12-17) the switch sat on the parent (`numbered: true` numbered a
 * row's children) and on the document for its top level (`topNumbered`). migrateLegacyNumbering
 * turns that into the per-row form; every place a document is read calls it.
 *
 * Shared by the editor, the PDF, Markdown export (the app's and the AI connector's), Markdown
 * import, OPML and copy as text; spliced into index.html by scripts/generate-index-blocks.mjs.
 */

export interface NumberableRow {
  depth: number;
  numberedItem?: boolean;
  isCheckbox?: boolean;
}

/**
 * Each row's number, or 0 for a row that isn't numbered (a checkbox row is never numbered). Parents
 * are found from depth in list order, so a list that leaves rows out (rows left out of an export,
 * a zoomed-in branch, a copied part) numbers what it actually shows.
 */
export function computeListNumbers(list: NumberableRow[]): number[] {
  return computeListLayout(list).numbers;
}

/**
 * The numbers, and for each checkbox row whether it sits inside a run of numbered rows (the editor
 * then gives its box the number's wider slot, so the words line up).
 */
export function computeListLayout(list: NumberableRow[]): { numbers: number[]; inRun: boolean[] } {
  const runs: number[] = []; // per depth: the count so far in the current run of siblings
  const numbers: number[] = [];
  const inRun: boolean[] = [];
  list.forEach((row) => {
    const depth = Math.max(0, Math.floor(row.depth || 0));
    // A shallower row closes the deeper levels: the next row there has a new parent.
    runs.length = Math.min(runs.length, depth + 1);
    const count = runs[depth] || 0;
    if (row.isCheckbox) {
      numbers.push(0);
      inRun.push(count > 0);
      runs[depth] = count;
    } else if (row.numberedItem) {
      runs[depth] = count + 1;
      numbers.push(count + 1);
      inRun.push(true);
    } else {
      runs[depth] = 0;
      numbers.push(0);
      inRun.push(false);
    }
  });
  return { numbers, inRun };
}

export interface LegacyNumberedRow extends NumberableRow {
  /** Before 2026-12-17: this row's children were numbered. */
  numbered?: boolean;
}

/**
 * Turns the earlier switches into numbered rows, in place: a row's `numbered` (its children were
 * numbered) marks each of its direct children (checkbox rows aside) and goes; `topNumbered` (the
 * document numbered its top-level rows) marks each top-level row. Returns how many rows changed;
 * a document without the old switches is left exactly as it is.
 */
export function migrateLegacyNumbering(list: LegacyNumberedRow[], topNumbered = false): number {
  let changed = 0;
  const mark = (r: LegacyNumberedRow) => { if (!r.isCheckbox && !r.numberedItem) { r.numberedItem = true; changed++; } };
  if (topNumbered) list.forEach((r) => { if (Math.floor(r.depth || 0) <= 0) mark(r); });
  list.forEach((r, p) => {
    if (r.numbered === undefined) return;
    const on = r.numbered === true;
    delete r.numbered;
    changed++;
    if (!on) return;
    const depth = Math.max(0, Math.floor(r.depth || 0));
    for (let i = p + 1; i < list.length; i++) {
      const d = Math.max(0, Math.floor(list[i].depth || 0));
      if (d <= depth) break;
      if (d === depth + 1) mark(list[i]);
    }
  });
  return changed;
}

export interface TypedNumberRow extends NumberableRow {
  text: string;
  marks?: { s: number; e: number }[];
}

const TYPED_NUMBER_RE = /^(\d{1,3})[.)][ \t]+/;

/** The typed number at the start of a row's words and its length ("2. " → [2, 3]), or null. */
export function typedNumberOf(text: string): [number, number] | null {
  const m = TYPED_NUMBER_RE.exec(text || '');
  return m && m[0].length < text.length ? [Number(m[1]), m[0].length] : null;
}

function cutTypedNumber(row: TypedNumberRow, cut: number): void {
  row.text = row.text.slice(cut);
  if (Array.isArray(row.marks)) {
    row.marks = row.marks
      .map((m) => ({ ...m, s: Math.max(0, m.s - cut), e: m.e - cut }))
      .filter((m) => m.e > m.s);
  }
}

/**
 * Marks runs of numbered rows from the numbers they came with: `typed[i]` is the number row i
 * had (its "2." in a pasted list or Markdown, 0 for none). Two or more rows side by side under the
 * same parent, numbered 1, 2, 3… in order, become numbered rows; anything less regular is left as
 * it is. Checkbox rows can't sit in a run. Calls `onRun` with each run's row indexes; returns how
 * many runs it found. Changes `list` in place.
 */
export function markNumberedRuns(list: NumberableRow[], typed: number[], onRun?: (rows: number[]) => void): number {
  // Each parent's children, in order (-1: the top level).
  const kids = new Map<number, number[]>();
  const open: number[] = [];
  list.forEach((r, i) => {
    const d = Math.max(0, Math.floor(r.depth || 0));
    open.length = Math.min(open.length, d);
    const parent = d > 0 ? open[d - 1] ?? -1 : -1;
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent)!.push(i);
    open[d] = i;
  });
  let runs = 0;
  kids.forEach((rows) => {
    let k = 0;
    while (k < rows.length) {
      if (typed[rows[k]] !== 1 || list[rows[k]].isCheckbox) { k++; continue; }
      const run = [rows[k]];
      let j = k + 1;
      while (j < rows.length && typed[rows[j]] === run.length + 1 && !list[rows[j]].isCheckbox) run.push(rows[j++]);
      if (run.length >= 2) {
        run.forEach((i) => { list[i].numberedItem = true; });
        if (onRun) onRun(run);
        runs++;
      }
      k = j;
    }
  });
  return runs;
}

/**
 * Repairs numbers typed into the words ("1. Warehouse document is created", "2. …"), as an AI
 * draft or a pasted list often has them: a run of two or more rows side by side under the same
 * parent, typed 1., 2., 3.… in order, loses the typed numbers (formatting marks shift with the
 * words) and becomes numbered rows. Anything less regular is left exactly as typed. Changes `list`
 * in place; returns how many runs it repaired.
 */
export function repairTypedNumbers(list: TypedNumberRow[]): number {
  const found = list.map((r) => typedNumberOf(r.text));
  return markNumberedRuns(list, found.map((t) => (t ? t[0] : 0)), (run) => {
    run.forEach((i) => cutTypedNumber(list[i], found[i]![1]));
  });
}

/** What a Markdown-style marker typed at the start of a row turns the row into. */
export type TypedRowFormat =
  | { heading: 1 | 2 | 3 }
  | { list: 'bulleted' }
  | { list: 'checkbox'; checked: boolean };

/**
 * Formatting as you type (owner 2026-12-18: "basic editing has to follow standard practices", as
 * in Google Docs and Notion). `before` is the row's text up to the caret, just after a typed
 * space: `# `, `## `, `### ` make a heading; `- ` or `* ` a bulleted row; `[] `, `[ ] ` or `[x] `
 * a checkbox (ticked for x). Only the marker itself, at the very start, counts, so "a - b" or a
 * pasted "- item" never changes a row. `1. ` is handled by the editor (listFromTypedNumber),
 * since a number only counts in an empty row.
 */
export function typedRowFormat(before: string): TypedRowFormat | null {
  const t = String(before || '').replace(/\u00a0/g, ' ');
  const h = /^(#{1,3}) $/.exec(t);
  if (h) return { heading: h[1].length as 1 | 2 | 3 };
  if (/^[-*] $/.test(t)) return { list: 'bulleted' };
  const c = /^\[([ xX]?)\] $/.exec(t);
  if (c) return { list: 'checkbox', checked: c[1] === 'x' || c[1] === 'X' };
  return null;
}
