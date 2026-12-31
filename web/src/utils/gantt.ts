/**
 * Gantt (Show as › Timeline › Gantt, owner 2026-12-16): a table's rows as bars along a shared time
 * axis, so durations and overlaps show, which the Timeline (one date per row) can't. Pure decisions
 * only: which columns hold the task, start, end or duration; each bar's place on the axis; the axis
 * ticks; today's place. index.html's renderGanttHtml draws the result.
 *
 * A table fits when it has a task column, a start date, and either an end date or a duration
 * ("5 days", "2w", "3 weeks", "10d"), for at least two rows. Columns are found by their header
 * (Start / Begin / From; End / Finish / Until / Due; Duration / Days / Length), else the first two
 * date columns are start and end. A row whose end equals its start is a milestone.
 */
import { parseCellDate } from './tableData';

export interface GanttColumns { task: number; start: number; end: number; duration: number; detail: number }
export interface GanttBar {
  /** The row's index in the grid's body (header excluded). */
  row: number;
  task: string;
  detail: string;
  startText: string;
  endText: string;
  /** Left edge and width as fractions of the axis (0–1). */
  left: number;
  width: number;
  milestone: boolean;
  phase: 'done' | 'active' | 'upcoming' | '';
}
export interface GanttTick { at: number; label: string }
export interface GanttLayout { bars: GanttBar[]; ticks: GanttTick[]; today: number | null; undated: string[] }

const GANTT_DAY = 86_400_000;
const GANTT_MIN_ROWS = 2;
/** More rows than this read worse as bars than as the table. */
export const GANTT_MAX_ROWS = 40;
const GANTT_START_RE = /^(start|start date|begin|begins|from|kick-?off)$/i;
const GANTT_END_RE = /^(end|end date|finish|finishes|until|to|due|due date|deadline|go-?live)$/i;
const GANTT_DURATION_RE = /^((duration|length|effort)(\s*\(?(days|weeks|months)\)?)?|days|weeks|months)$/i;
/** What a bare number in a duration column counts: the heading says so ("Weeks", "Duration (weeks)"), else days. */
const ganttUnit = (head: string): 'day' | 'week' | 'month' => (/weeks/i.test(head) ? 'week' : /months/i.test(head) ? 'month' : 'day');

/** "5 days", "5d", "2 weeks", "2w", "1 month", or a bare number (days); null when it isn't one. */
export function parseDuration(raw: string, bare: 'day' | 'week' | 'month' = 'day'): number | null {
  const s = String(raw ?? '').trim().toLowerCase();
  const m = /^(\d+(?:\.\d+)?)\s*(d|day|days|w|wk|wks|week|weeks|m|mo|month|months)?$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] || bare;
  const days = unit.startsWith('w') ? n * 7 : unit.startsWith('m') ? n * 30 : n;
  return days > 0 && days <= 3650 ? days : null;
}

const ganttCleanHead = (h: string) => String(h ?? '').trim().replace(/[:*]+$/, '');
const ganttDated = (col: string[]) => col.filter((c) => parseCellDate(c) !== null).length;

/** Which columns a Gantt reads, or null when the table doesn't fit (with the reason). */
export function ganttColumns(grid: string[][]): { cols: GanttColumns | null; reason: string } {
  const head = (grid[0] || []).map(ganttCleanHead);
  const body = grid.slice(1).filter((r) => r.some((c) => String(c ?? '').trim()));
  const no = (reason: string) => ({ cols: null, reason });
  if (head.length < 2) return no('A Gantt needs a task column and dates.');
  if (body.length < GANTT_MIN_ROWS) return no('A Gantt needs at least two rows.');
  if (body.length > GANTT_MAX_ROWS) return no(`A Gantt fits up to ${GANTT_MAX_ROWS} rows; this table has ${body.length}.`);
  const col = (ci: number) => body.map((r) => String(r[ci] ?? '').trim());
  const half = Math.ceil(body.length / 2);
  const isDate = (ci: number) => ganttDated(col(ci)) >= half;
  const isDuration = (ci: number) => col(ci).filter((c) => parseDuration(c, ganttUnit(head[ci])) !== null).length >= half;
  const find = (re: RegExp, ok: (ci: number) => boolean) => head.findIndex((h, ci) => re.test(h) && ok(ci));
  let start = find(GANTT_START_RE, isDate);
  let end = find(GANTT_END_RE, isDate);
  const duration = end < 0 ? find(GANTT_DURATION_RE, isDuration) : -1;
  const dateCols = head.map((_, ci) => ci).filter(isDate);
  if (start < 0) start = dateCols.find((ci) => ci !== end) ?? -1;
  if (end < 0 && duration < 0) end = dateCols.find((ci) => ci !== start && ci > start) ?? -1;
  if (start < 0) return no('A Gantt needs a start date column (e.g. Start: 2026-10-14).');
  if (end < 0 && duration < 0) return no('A Gantt needs an end date or a duration column (e.g. End, or Duration: 5 days).');
  const used = new Set([start, end, duration]);
  const task = head.findIndex((_, ci) => !used.has(ci) && !isDate(ci));
  if (task < 0) return no('A Gantt needs a column naming each task.');
  const detail = head.findIndex((_, ci) => !used.has(ci) && ci !== task && !isDate(ci));
  return { cols: { task, start, end, duration, detail }, reason: '' };
}

const GANTT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Axis ticks for a span: weeks under ~10 weeks, months under ~2 years, else quarters. */
export function ganttTicks(from: number, to: number, withYear: boolean): GanttTick[] {
  const span = Math.max(to - from, GANTT_DAY);
  const at = (t: number) => (t - from) / span;
  const ticks: GanttTick[] = [];
  const d0 = new Date(from);
  if (span <= 70 * GANTT_DAY) {
    // Mondays.
    let t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate());
    while (new Date(t).getUTCDay() !== 1) t += GANTT_DAY;
    for (; t <= to; t += 7 * GANTT_DAY) { const d = new Date(t); ticks.push({ at: at(t), label: GANTT_MONTHS[d.getUTCMonth()] + ' ' + d.getUTCDate() }); }
    return ticks;
  }
  const quarters = span > 730 * GANTT_DAY;
  const step = quarters ? 3 : 1;
  let y = d0.getUTCFullYear(), m = d0.getUTCMonth();
  if (quarters) m = m - (m % 3);
  for (let t = Date.UTC(y, m, 1); t <= to; ) {
    if (t >= from) {
      const d = new Date(t);
      const first = !ticks.length;
      const label = quarters
        ? 'Q' + (Math.floor(d.getUTCMonth() / 3) + 1) + (withYear ? ' ' + d.getUTCFullYear() : '')
        : GANTT_MONTHS[d.getUTCMonth()] + (withYear && (first || d.getUTCMonth() === 0) ? ' ' + d.getUTCFullYear() : '');
      ticks.push({ at: at(t), label });
    }
    m += step; if (m > 11) { m -= 12; y++; }
    t = Date.UTC(y, m, 1);
  }
  return ticks;
}

/** The bars, ticks and today's place for a table that fits (ganttColumns), or null. */
export function ganttLayout(grid: string[][], now: number = Date.now()): GanttLayout | null {
  const { cols } = ganttColumns(grid);
  if (!cols) return null;
  const body = grid.slice(1).filter((r) => r.some((c) => String(c ?? '').trim()));
  const txt = (r: string[], ci: number) => (ci >= 0 ? String(r[ci] ?? '').trim() : '');
  // Today and phases only when every placed start date names its year ("Oct 14" could be any year).
  const withYear = body.every((r) => { const s = txt(r, cols.start); return parseCellDate(s) === null || /\b\d{4}\b/.test(s); });
  const items: Array<{ row: number; task: string; detail: string; startText: string; endText: string; s: number; e: number }> = [];
  const undated: string[] = [];
  body.forEach((r, i) => {
    const s = parseCellDate(txt(r, cols.start));
    let e: number | null = null;
    let endText = txt(r, cols.end);
    if (cols.end >= 0) e = parseCellDate(endText);
    else {
      const unit = ganttUnit(ganttCleanHead(grid[0][cols.duration]));
      const d = parseDuration(txt(r, cols.duration), unit);
      endText = txt(r, cols.duration);
      // "3" under Weeks reads "3 weeks" next to the bar.
      if (unit !== 'day' && /^[\d.]+$/.test(endText)) endText += ' ' + unit + (endText === '1' ? '' : 's');
      if (s !== null && d !== null) e = s + (d - 1) * GANTT_DAY; }
    if (s === null || e === null || e < s) { undated.push(txt(r, cols.task) || '(untitled)'); return; }
    items.push({ row: i, task: txt(r, cols.task), detail: txt(r, cols.detail), startText: txt(r, cols.start), endText, s, e: e + GANTT_DAY });
  });
  if (items.length < GANTT_MIN_ROWS) return null;
  const from = Math.min(...items.map((b) => b.s));
  const to = Math.max(...items.map((b) => b.e));
  const span = Math.max(to - from, GANTT_DAY);
  const today = withYear ? Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate()) : null;
  const bars: GanttBar[] = items.map((b) => {
    const milestone = b.e - b.s <= GANTT_DAY;
    const phase: GanttBar['phase'] = today === null ? '' : b.e <= today ? 'done' : b.s <= today ? 'active' : 'upcoming';
    return { row: b.row, task: b.task, detail: b.detail, startText: b.startText, endText: b.endText, left: (b.s - from) / span, width: (b.e - b.s) / span, milestone, phase };
  });
  return {
    bars,
    ticks: ganttTicks(from, to, withYear),
    today: today !== null && today >= from && today <= to ? (today - from) / span : null,
    undated
  };
}
