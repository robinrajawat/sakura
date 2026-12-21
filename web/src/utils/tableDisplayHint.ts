/**
 * "Show as" hints in Markdown (owner 2026-12-15). A line `<!-- show as: Cards -->` directly above
 * a Markdown table says how Sakura should display it: Markdown import (and so drafts an AI
 * assistant sends) sets the table's display from it, and Markdown export writes it for every table
 * not shown as a plain table, so a document round-trips. An HTML comment because other Markdown
 * apps hide it.
 *
 * Only the display is set here, never checked: a display that doesn't fit the table's content
 * shows as a plain table (the app's own fit rules, at render), so a wrong hint is harmless.
 *
 * Wired into index.html via scripts/generate-index-blocks.mjs's `tableDisplayHint` block.
 */

/** Each display: its name as written in the hint, and the table attributes that store it. */
const TABLE_DISPLAY_HINTS: Record<string, { label: string; attrs: Record<string, string> }> = {
  chips: { label: 'Chips', attrs: { 'data-table-display': 'chips' } },
  inline: { label: 'Inline', attrs: { 'data-table-display': 'inline' } },
  cards: { label: 'Cards', attrs: { 'data-feature-chart': '1', 'data-chart-type': 'cards' } },
  rowcards: { label: 'Row cards', attrs: { 'data-table-display': 'rowcards' } },
  register: { label: 'Register', attrs: { 'data-table-display': 'register' } },
  progress: { label: 'Progress bars', attrs: { 'data-table-display': 'progress' } },
  board: { label: 'Status board', attrs: { 'data-table-display': 'board' } },
  proscons: { label: 'Pros & cons', attrs: { 'data-table-display': 'proscons' } },
  api: { label: 'API request', attrs: { 'data-table-display': 'api' } },
  timeline: { label: 'Timeline', attrs: { 'data-table-display': 'timeline' } },
  'timeline:horizontal': { label: 'Horizontal timeline', attrs: { 'data-table-display': 'timeline', 'data-timeline-layout': 'horizontal' } },
  gantt: { label: 'Gantt', attrs: { 'data-table-display': 'gantt' } },
  matrix: { label: 'Matrix', attrs: { 'data-table-display': 'matrix' } },
  quadrant: { label: 'Quadrant', attrs: { 'data-table-display': 'quadrant' } },
  'chart:bar': { label: 'Bar chart', attrs: { 'data-feature-chart': '1', 'data-chart-type': 'bar' } },
  'chart:stackedBar': { label: 'Stacked bar chart', attrs: { 'data-feature-chart': '1', 'data-chart-type': 'stackedBar' } },
  'chart:line': { label: 'Line chart', attrs: { 'data-feature-chart': '1', 'data-chart-type': 'line' } },
  'chart:pie': { label: 'Pie chart', attrs: { 'data-feature-chart': '1', 'data-chart-type': 'pie' } },
  'chart:doughnut': { label: 'Doughnut chart', attrs: { 'data-feature-chart': '1', 'data-chart-type': 'doughnut' } }
};

/** The display names a hint accepts, as the tool description lists them. */
export const TABLE_DISPLAY_HINT_NAMES: string[] = Object.values(TABLE_DISPLAY_HINTS).map((d) => d.label);

function tdhSquash(s: string): string {
  return s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
}

/** Other spellings people (and assistants) write. */
const TABLE_DISPLAY_ALIASES: Record<string, string> = {
  table: 'table', plaintable: 'table', card: 'cards', kpicards: 'cards', rowcard: 'rowcards', requirements: 'register', requirementslist: 'register', registerlist: 'register',
  progress: 'progress', progressbar: 'progress', board: 'board', statusboard: 'board', kanban: 'board',
  prosandcons: 'proscons', proscons: 'proscons', api: 'api', apirequest: 'api', verticaltimeline: 'timeline',
  ganttchart: 'gantt', roadmap: 'gantt', raci: 'matrix', racimatrix: 'matrix', racichart: 'matrix', riskmatrix: 'matrix', comparison: 'matrix', comparisonmatrix: 'matrix', swot: 'quadrant', twobytwo: 'quadrant', quadrants: 'quadrant', impacteffort: 'quadrant', eisenhower: 'quadrant',
  bar: 'chart:bar', barchart: 'chart:bar', stackedbar: 'chart:stackedBar', line: 'chart:line', linechart: 'chart:line',
  pie: 'chart:pie', doughnut: 'chart:doughnut', donut: 'chart:doughnut', donutchart: 'chart:doughnut', codes: 'chips'
};

const TABLE_DISPLAY_HINT_RE = /^[ \t]*<!--[ \t]*show[ \t]+as[ \t]*:?[ \t]*([^<>]{1,40}?)[ \t]*-->[ \t]*$/i;

/**
 * The display a `<!-- show as: … -->` line names: a key ('cards', 'chart:bar', …), 'table' for a
 * plain table, or null when the line isn't a hint or names no display Sakura has.
 */
export function parseTableDisplayHint(line: string): string | null {
  const m = TABLE_DISPLAY_HINT_RE.exec(String(line ?? ''));
  if (!m) return null;
  // "2x2" / "2 × 2" / "2 by 2": squashing drops the digits, so name the shape first.
  const name = tdhSquash(m[1].replace(/\b2\s*(?:x|×|by)\s*2\b/gi, 'twobytwo'));
  if (TABLE_DISPLAY_ALIASES[name]) return TABLE_DISPLAY_ALIASES[name];
  for (const [key, d] of Object.entries(TABLE_DISPLAY_HINTS)) if (tdhSquash(d.label) === name) return key;
  return null;
}

/** The attributes (` data-…="…"`) a `<table` tag gets for a display key; '' for a plain table. */
export function tableDisplayHintAttrs(key: string | null | undefined): string {
  const d = key ? TABLE_DISPLAY_HINTS[key] : undefined;
  if (!d) return '';
  return Object.entries(d.attrs).map(([k, v]) => ' ' + k + '="' + v + '"').join('');
}

/**
 * The hint line for a table element, from the attributes that store its display; '' for a plain
 * table. Reads attributes only, so it works on a DOM table or the Worker's minimal HTML tree.
 */
export function tableDisplayHintLine(getAttr: (name: string) => string | null | undefined): string {
  const display = getAttr('data-table-display') || '';
  let key = '';
  if (display === 'timeline') key = getAttr('data-timeline-layout') === 'horizontal' ? 'timeline:horizontal' : 'timeline';
  else if (display) key = display;
  else if (getAttr('data-feature-chart') === '1') {
    const t = getAttr('data-chart-type') || 'bar';
    key = t === 'cards' ? 'cards' : 'chart:' + t;
  }
  const d = TABLE_DISPLAY_HINTS[key];
  return d ? '<!-- show as: ' + d.label + ' -->' : '';
}
