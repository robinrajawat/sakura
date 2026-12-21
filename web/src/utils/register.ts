/**
 * Register (Show as › Cards & records › Register, owner 2026-12-21): a table of requirements,
 * risks, decisions or any numbered items, read top to bottom as a document rather than across
 * squeezed columns. The first column is the item's ID (DN-01), a short second column its title, the
 * next column its main text, and any later columns labelled notes under it. A row whose cells after
 * the first two are all empty and that stands out -- bold, or its title in capitals
 * ("A | GETTING TO THE DELIVERY | – | –") -- is a group heading; an unfinished item with only an ID
 * and title ("DN-05 | Returns") stays an item.
 * Pure decisions only; index.html's renderRegisterHtml draws it.
 */

export interface RegisterRow { kind: 'group' | 'item'; row: number }
export interface RegisterLayout {
  ok: boolean;
  reason: string;
  /** Body rows in order (row = index into the grid, the header being row 0). */
  rows: RegisterRow[];
  /** Column 1 is the title shown beside the ID (false: it is the main text instead). */
  titleCol: boolean;
  /** The main text's column, or -1 when there is none. */
  bodyCol: number;
  /** Later columns, shown as labelled notes. */
  noteCols: number[];
}

/** A title longer than this reads as text, so column 1 becomes the main text instead. */
export const REGISTER_MAX_TITLE_LENGTH = 100;
const REGISTER_MAX_ROWS = 300;

const regText = (c: unknown) => String(c ?? '').trim();
/** Empty, or a dash standing for empty. */
export function registerBlank(c: unknown): boolean {
  return /^[-–—]?$/.test(regText(c));
}

/** A title written in capitals ("RECEIVING"): has letters, none of them lower case. */
export function registerCaps(c: unknown): boolean {
  const t = regText(c);
  return /\p{L}/u.test(t) && t === t.toUpperCase() && t !== t.toLowerCase();
}

/**
 * How a grid (header row first, as tableTextGrid gives it) shows as a register. `bold[i]` says
 * whether grid row i's first two cells are bold (the app reads it from the cells' formatting).
 */
export function registerLayout(grid: unknown[][], bold: boolean[] = []): RegisterLayout {
  const none = (reason: string): RegisterLayout => ({ ok: false, reason, rows: [], titleCol: false, bodyCol: -1, noteCols: [] });
  const cols = Math.max(0, ...grid.map((r) => r.length));
  if (cols < 2) return none('Needs at least two columns: an ID and its text.');
  const body = grid.slice(1);
  if (body.length > REGISTER_MAX_ROWS) return none(`Fits up to ${REGISTER_MAX_ROWS} rows; this has ${body.length}.`);
  // A group heading needs columns past the title to be empty, so only tables of 3+ columns have them.
  const isGroup = (r: unknown[], i: number) => cols >= 3 && !registerBlank(r[0]) && r.slice(2).every(registerBlank)
    && (!!bold[i] || registerCaps(r[1]));
  const rows: RegisterRow[] = [];
  body.forEach((r, i) => {
    if (r.every(registerBlank)) return;
    rows.push({ kind: isGroup(r, i + 1) ? 'group' : 'item', row: i + 1 });
  });
  const items = rows.filter((r) => r.kind === 'item').map((r) => grid[r.row]);
  if (!items.length) return none('Needs at least one row with text.');
  const titleCol = cols >= 3 && items.every((r) => regText(r[1]).length <= REGISTER_MAX_TITLE_LENGTH);
  const first = titleCol ? 2 : 1;
  const noteCols: number[] = [];
  for (let c = first + 1; c < cols; c++) noteCols.push(c);
  return { ok: true, reason: '', rows, titleCol, bodyCol: first < cols ? first : -1, noteCols };
}
