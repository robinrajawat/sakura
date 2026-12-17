/**
 * Document suggestions from AI assistants (owner 2026-12-16, docs/document-suggestions-plan.md):
 * an assistant suggests changes to rows of one document -- edit a row's words, note, status or
 * checkbox, add rows, delete rows, move rows, replace a table, add a diagram under a row -- and the
 * person reviews each change and applies the ones they keep. (Owner 2026-12-17: an assistant asked
 * for diagrams in an existing document could only send a whole new draft; "fix it properly".) Shared by the Worker (reading and checking what the assistant
 * sent) and the app (the review list and applying it), so both agree on every rule.
 *
 * An edit is a list of operations on row ids, not a rewritten section: untouched rows keep
 * everything Markdown can't carry (threads, pictures, diagrams, tags, formatting, history), and the
 * list of operations is the list of changes to review. Each operation records a signature of the
 * row it was based on (rowSig), so a row edited since is flagged instead of overwritten.
 *
 * Pure: no DOM, no Firestore. Markdown in the assistant's text, notes and tables is converted with
 * the Markdown import (markdownImport.ts), so it is built from escaped text only.
 */
import { mdParseInline, parseMarkdown, type MdMark } from './markdownImport';
import { typedNumberOf } from './listNumbers';

export type RowStatus = '' | 'confirmed' | 'followup' | 'parked';

/** A row as stored in a document's nodes (only the fields these rules read or write). */
export interface SuggestRow {
  id?: unknown;
  text?: unknown;
  depth?: unknown;
  note?: unknown;
  marker?: unknown;
  isCheckbox?: unknown;
  checked?: unknown;
  tables?: unknown;
  marks?: unknown;
  styles?: unknown;
  numberedItem?: unknown;
}

/** One change, as stored in a suggestion (the Worker's cleaned form of what the assistant sent). */
export interface RowOp {
  op: 'edit' | 'add' | 'delete' | 'move' | 'table' | 'diagram';
  /** The row changed, deleted, moved or holding the table. */
  row?: string;
  /** Where an added or moved row goes: after this row (and its rows), or as the last row under it. */
  after?: string;
  under?: string;
  /** An added row's name, so later changes can put rows after or under it. */
  ref?: string;
  text?: string;
  marks?: MdMark[];
  /** Note HTML, '' to clear it. */
  note?: string;
  status?: RowStatus;
  checkbox?: boolean;
  checked?: boolean;
  /** 0 for a plain row, 1..3 a heading. */
  heading?: number;
  /** A numbered row (true) or a bulleted one (false); listNumbers.ts. */
  numbered?: boolean;
  /** Delete: the rows under it go too. */
  withChildren?: boolean;
  /** Table: which of the row's tables (its count = add a new one). */
  table?: number;
  tableHtml?: string;
  /** Diagram: a new draw.io drawing under `row` (a row id, or new:k for a row this suggestion adds). */
  diagramXml?: string;
  diagramTitle?: string;
  /** rowSig of `row` (edit, delete, move, table) or of the anchor (add) when the assistant read it. */
  base?: string;
}

export const ROW_SUGGEST_MAX_OPS = 200;
const ROW_TEXT_MAX = 2000;
const ROW_NOTE_MAX = 20000;
const ROW_TABLE_MAX = 50000;
/** draw.io XML per diagram, as for a draft (send_document) and a diagram suggestion. */
export const ROW_DIAGRAM_MAX = 200_000;
/** New diagrams per suggestion: each can be large, and the whole suggestion is one record. */
export const ROW_SUGGEST_MAX_DIAGRAMS = 5;
const ROW_DIAGRAM_TITLE_MAX = 120;
/** The checks every drawing gets before it's stored: draw.io XML, no DOCTYPE or entities. */
export function basicDrawioXml(xml: string): string | null {
  const x = String(xml || '').trim();
  if (!x || x.length > ROW_DIAGRAM_MAX) return null;
  if (!/^(<\?xml[^>]*>\s*)?<(mxfile|mxGraphModel)\b/.test(x)) return null;
  if (/<!DOCTYPE|<!ENTITY/i.test(x)) return null;
  return x;
}
const ROW_STATUS_WORDS: Record<string, RowStatus> = {
  agreed: 'confirmed', confirmed: 'confirmed', decided: 'confirmed',
  'follow-up': 'followup', followup: 'followup', 'follow up': 'followup', open: 'followup',
  'out of scope': 'parked', parked: 'parked',
  none: '', '': '', clear: ''
};
export const ROW_STATUS_LABEL: Record<string, string> = { confirmed: 'Agreed', followup: 'Follow-up', parked: 'Out of scope', '': 'No status' };

const rsStr = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const rsDepth = (r: SuggestRow) => Math.max(0, Math.floor(Number(r.depth) || 0));
const rsHeading = (r: SuggestRow) => Number((r.styles as { heading?: unknown } | undefined)?.heading) || 0;

/** A short, stable signature of what a row says (words, note, status, checkbox, tables). */
export function rowSig(r: SuggestRow): string {
  const tables = Array.isArray(r.tables) ? r.tables.map(rsStr).join('\u0002') : '';
  const s = [rsStr(r.text), rsStr(r.note), rsStr(r.marker), r.isCheckbox ? '1' : '0', r.checked ? '1' : '0', tables].join('\u0001');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + '.' + s.length.toString(36);
}

/** "12", 12, "#12" or "{#12}" → "12". */
export function cleanRowId(v: unknown): string {
  return rsStr(v).trim().replace(/^\{?#?/, '').replace(/\}$/, '').trim();
}

/** Index just past a row's last descendant. */
function subtreeEnd(rows: SuggestRow[], i: number): number {
  const d = rsDepth(rows[i]);
  let j = i + 1;
  while (j < rows.length && rsDepth(rows[j]) > d) j++;
  return j;
}

function noteHtmlFromMarkdown(md: string): string {
  const body = md.replace(/\r\n?/g, '\n').split('\n').map((l) => (l ? '  ' + l : '')).join('\n');
  return parseMarkdown('- x\n\n' + body + '\n').rows[0]?.note || '';
}
function tableHtmlFromMarkdown(md: string): string {
  const body = md.replace(/\r\n?/g, '\n').trim().split('\n').map((l) => '  ' + l).join('\n');
  return parseMarkdown('- x\n\n' + body + '\n').rows[0]?.tables?.[0] || '';
}

/**
 * The assistant's operations checked against the document's rows and cleaned into RowOps. Any
 * problem makes the whole suggestion fail with every reason listed, so the assistant can fix and
 * send again; nothing partial is stored. `cleanXml` cleans a new diagram's draw.io XML (the Worker
 * passes its own cleaner), null when it isn't usable.
 */
export function parseRowOps(input: unknown, rows: SuggestRow[], cleanXml: (xml: string) => string | null = basicDrawioXml): { ops: RowOp[]; errors: string[] } {
  const errors: string[] = [];
  const list = Array.isArray(input) ? input : [];
  if (!list.length) return { ops: [], errors: ['Send at least one change in "changes".'] };
  if (list.length > ROW_SUGGEST_MAX_OPS) return { ops: [], errors: [`At most ${ROW_SUGGEST_MAX_OPS} changes per suggestion; this has ${list.length}.`] };
  // A working copy of the outline, so each change is checked against the rows as earlier changes left them.
  let work: SuggestRow[] = rows.slice();
  const byId = (id: string) => work.findIndex((r) => rsStr(r.id) === id);
  const refs = new Map<string, number>();
  let fresh = 0;
  let diagramCount = 0;
  const ops: RowOp[] = [];
  list.forEach((raw, k) => {
    const n = k + 1;
    const err = (m: string) => errors.push(`Change ${n}: ${m}`);
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const kind = rsStr(o.op).trim().toLowerCase();
    if (!['edit', 'add', 'delete', 'move', 'table', 'diagram'].includes(kind)) return err('"op" must be edit, add, delete, move, table or diagram.');
    const resolve = (v: unknown): string | null => {
      const id = cleanRowId(v);
      if (!id) return null;
      if (refs.has(id)) return 'new:' + refs.get(id);
      return byId(id) >= 0 ? id : null;
    };
    const target = (): { id: string; i: number } | null => {
      const id = cleanRowId(o.row);
      if (!id) { err('"row" (a row id from get_document with row_ids) is required.'); return null; }
      const i = byId(id);
      if (i < 0) { err(`there is no row ${id}${refs.has(id) ? ' you can change (it is a row this suggestion adds: put its words in the add)' : ' (or an earlier change deletes it)'}.`); return null; }
      return { id, i };
    };
    const op: RowOp = { op: kind as RowOp['op'] };
    // Words, note, status, checkbox, heading and numbering, for edit and add.
    let bad = false;
    const fields = (): boolean => {
      let any = false;
      const n0 = errors.length;
      if (o.text !== undefined) {
        const t = rsStr(o.text).replace(/\s*\n\s*/g, ' ').trim();
        if (t.length > ROW_TEXT_MAX) { err(`"text" is over ${ROW_TEXT_MAX} characters.`); bad = true; return false; }
        const inl = mdParseInline(t);
        op.text = inl.text; if (inl.marks.length) op.marks = inl.marks as MdMark[];
        any = true;
      }
      if (o.note !== undefined) {
        const md = rsStr(o.note);
        if (md.length > ROW_NOTE_MAX) { err(`"note" is over ${ROW_NOTE_MAX} characters.`); bad = true; return false; }
        op.note = md.trim() ? noteHtmlFromMarkdown(md) : '';
        any = true;
      }
      if (o.status !== undefined) {
        const w = rsStr(o.status).trim().toLowerCase();
        if (!(w in ROW_STATUS_WORDS)) { err('"status" must be agreed, follow-up, out of scope or none.'); bad = true; return false; }
        op.status = ROW_STATUS_WORDS[w]; any = true;
      }
      if (o.checkbox !== undefined) { op.checkbox = !!o.checkbox; any = true; }
      if (o.checked !== undefined) { op.checked = !!o.checked; any = true; }
      if (o.heading !== undefined) {
        const h = Number(o.heading);
        if (!(h >= 0 && h <= 3 && Number.isInteger(h))) { err('"heading" must be 0 (plain row) to 3.'); bad = true; return false; }
        op.heading = h; any = true;
      }
      if (o.numbered !== undefined) { op.numbered = !!o.numbered; any = true; }
      // A numbered row shows its number itself: one typed into its words ("2. Plan") comes off.
      if (op.numbered && op.text !== undefined) {
        const t = typedNumberOf(op.text);
        if (t) {
          const cut = t[1];
          op.text = op.text.slice(cut);
          if (op.marks) op.marks = op.marks.map((m) => ({ ...m, s: Math.max(0, m.s - cut), e: m.e - cut })).filter((m) => m.e > m.s);
        }
      }
      bad = errors.length > n0;
      return any;
    };
    const place = (forMove: { from: number; to: number } | null): boolean => {
      const a = o.after !== undefined ? 'after' : o.under !== undefined ? 'under' : '';
      if (!a || (o.after !== undefined && o.under !== undefined)) { err('say where with exactly one of "after" or "under" (a row id, or the ref of a row this suggestion adds).'); return false; }
      const at = resolve(o[a]);
      if (!at) { err(`there is no row ${cleanRowId(o[a]) || '(empty)'} to put it ${a}.`); return false; }
      if (forMove) {
        const ai = byId(at);
        if (ai >= forMove.from && ai < forMove.to) { err('a row can\'t be moved after or under itself or a row under it.'); return false; }
      }
      if (a === 'after') op.after = at; else op.under = at;
      const ai = byId(at);
      if (ai >= 0) op.base = rowSig(work[ai]);
      return true;
    };
    if (kind === 'edit') {
      const t = target(); if (!t) return;
      op.row = t.id; op.base = rowSig(work[t.i]);
      if (!fields()) return bad ? undefined : err('say what to change: text, note, status, checkbox, checked, heading or numbered.');
    } else if (kind === 'add') {
      if (rsStr(o.text).trim() === '') return err('an added row needs "text".');
      if (!place(null)) return;
      if (!fields()) return;
      const ref = cleanRowId(o.ref);
      if (ref) {
        if (refs.has(ref) || byId(ref) >= 0) return err(`"ref" ${ref} is already used; pick another name.`);
        op.ref = ref;
      }
      // Into the working copy, so later changes can find it.
      const id = 'new:' + fresh;
      if (ref) refs.set(ref, fresh);
      fresh++;
      const ai = byId(op.after || op.under || '');
      const depth = op.under ? rsDepth(work[ai]) + 1 : rsDepth(work[ai]);
      const at = subtreeEnd(work, ai);
      work = [...work.slice(0, at), { id, text: op.text, depth }, ...work.slice(at)];
    } else if (kind === 'delete') {
      const t = target(); if (!t) return;
      const end = subtreeEnd(work, t.i);
      if (end > t.i + 1 && o.with_children !== true) return err(`row ${t.id} has rows under it; to delete them too, add "with_children": true.`);
      op.row = t.id; op.base = rowSig(work[t.i]); if (end > t.i + 1) op.withChildren = true;
      work = [...work.slice(0, t.i), ...work.slice(end)];
    } else if (kind === 'move') {
      const t = target(); if (!t) return;
      const end = subtreeEnd(work, t.i);
      op.row = t.id;
      if (!place({ from: t.i, to: end })) return;
      op.base = rowSig(work[t.i]);
      work = moveBlock(work, t.i, end, op.after, op.under);
    } else if (kind === 'diagram') {
      // A new diagram under a row: one there now, or one this suggestion adds (its ref).
      const at = resolve(o.row);
      if (!at) return err(cleanRowId(o.row) ? `there is no row ${cleanRowId(o.row)} to put the diagram under.` : '"row" (the row the diagram goes under: a row id, or the ref of a row this suggestion adds) is required.');
      if (++diagramCount > ROW_SUGGEST_MAX_DIAGRAMS) return err(`at most ${ROW_SUGGEST_MAX_DIAGRAMS} new diagrams per suggestion; send the rest in another one after this is applied.`);
      const raw = rsStr(o.xml);
      if (raw.trim().length > ROW_DIAGRAM_MAX) return err(`"xml" is over ${ROW_DIAGRAM_MAX / 1000} KB.`);
      const xml = basicDrawioXml(raw) ? cleanXml(raw) : null;
      if (!xml) return err('"xml" must be a whole draw.io drawing (<mxfile> or <mxGraphModel>).');
      op.row = at; op.diagramXml = xml;
      const title = rsStr(o.title).replace(/\s+/g, ' ').trim().slice(0, ROW_DIAGRAM_TITLE_MAX);
      if (title) op.diagramTitle = title;
      const ai = byId(at);
      if (ai >= 0) op.base = rowSig(work[ai]);
    } else {
      const t = target(); if (!t) return;
      const md = rsStr(o.markdown);
      if (md.length > ROW_TABLE_MAX) return err(`"markdown" is over ${ROW_TABLE_MAX} characters.`);
      const html = tableHtmlFromMarkdown(md);
      if (!html) return err('"markdown" must be a Markdown table (a header row, a | --- | line, then rows).');
      const count = Array.isArray(work[t.i].tables) ? (work[t.i].tables as unknown[]).length : 0;
      const idx = o.table === undefined ? 0 : Number(o.table);
      if (!(Number.isInteger(idx) && idx >= 0 && idx <= count)) return err(`row ${t.id} has ${count} table${count === 1 ? '' : 's'}; "table" is 0${count ? ' to ' + count : ''} (${count} adds one).`);
      op.row = t.id; op.table = idx; op.tableHtml = html; op.base = rowSig(work[t.i]);
    }
    ops.push(op);
  });
  return errors.length ? { ops: [], errors } : { ops, errors };
}

/** The block rows[from..to) moved after `after` (past its rows) or to the end of `under`'s rows. */
function moveBlock<R extends SuggestRow>(rows: R[], from: number, to: number, after?: string, under?: string): R[] {
  const block = rows.slice(from, to);
  const rest = [...rows.slice(0, from), ...rows.slice(to)];
  const anchor = rest.findIndex((r) => rsStr(r.id) === (after || under));
  if (anchor < 0) return rows;
  const at = subtreeEnd(rest, anchor);
  const depth = under ? rsDepth(rest[anchor]) + 1 : rsDepth(rest[anchor]);
  const delta = depth - rsDepth(block[0]);
  const moved = block.map((r) => ({ ...r, depth: rsDepth(r) + delta }));
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}

/** What one change looks like in the review list. */
export interface RowOpReview {
  kind: RowOp['op'];
  /** The row's words now (edit, delete, move, table), or the anchor's (add). */
  rowText: string;
  /** Edit: the words after, when they change. Add: the new row's words. */
  newText?: string;
  statusFrom?: string;
  statusTo?: string;
  /** Short notes on other parts that change: "Note changed", "Becomes a checkbox", "Heading". */
  details: string[];
  /** Add / move: "after" or "under". */
  where?: 'after' | 'under';
  /** Delete: how many rows under it go too. */
  childCount?: number;
  /** The row changed since the assistant read it: shown, unticked. */
  stale: boolean;
  /** The row (or anchor) is gone: can't be applied. */
  missing: boolean;
  /** What applying would lose: "Its formatting … is replaced", "Also deletes a diagram". */
  warnings: string[];
}

/**
 * The review list for a suggestion against the document as it is now. `extras(ids)` names what
 * deleting those rows takes with them ("a diagram, 2 comments"), '' when nothing.
 */
export function reviewRowOps(rows: SuggestRow[], ops: RowOp[], extras: (ids: string[]) => string = () => ''): RowOpReview[] {
  const find = (id?: string) => (id && !id.startsWith('new:') ? rows.findIndex((r) => rsStr(r.id) === id) : -1);
  // Added rows are new:0, new:1 … in order (what parseRowOps puts in after / under for a ref).
  const addedText = new Map<string, string>();
  let addIdx = 0;
  return ops.map((op) => {
    const target = op.op === 'add' ? (op.after || op.under) : op.row;
    const isNew = !!target && target.startsWith('new:');
    const i = find(target);
    const r = i >= 0 ? rows[i] : null;
    const missing = !r && !isNew;
    const stale = !!r && !!op.base && rowSig(r) !== op.base;
    const out: RowOpReview = { kind: op.op, rowText: r ? rsStr(r.text) : isNew ? (addedText.get(target!) || 'a new row') : '', details: [], stale, missing, warnings: [] };
    if (op.op === 'add') {
      out.newText = op.text || '';
      out.where = op.after ? 'after' : 'under';
      addedText.set('new:' + addIdx++, op.text || '');
    }
    if (op.op === 'edit' || op.op === 'add') {
      if (op.op === 'edit' && op.text !== undefined && op.text !== (r ? rsStr(r.text) : '')) {
        out.newText = op.text;
        if (r && Array.isArray(r.marks) && r.marks.length) out.warnings.push('Its formatting (bold, links…) is replaced by the suggested words');
      }
      if (op.status !== undefined) {
        const from = r && op.op === 'edit' ? rsStr(r.marker) : '';
        if (op.op === 'add' ? op.status !== '' : op.status !== from) { out.statusFrom = ROW_STATUS_LABEL[from] || ''; out.statusTo = ROW_STATUS_LABEL[op.status]; }
      }
      if (op.note !== undefined && (op.op === 'add' || op.note !== rsStr(r?.note))) out.details.push(op.note ? (op.op === 'add' || !rsStr(r?.note) ? 'Adds a note' : 'Note changed') : 'Note removed');
      if (op.checkbox !== undefined && (op.op === 'add' ? op.checkbox : op.checkbox !== !!r?.isCheckbox)) out.details.push(op.checkbox ? 'Becomes a checkbox' : 'No longer a checkbox');
      if (op.checked !== undefined && (op.op === 'add' ? op.checked : op.checked !== !!r?.checked)) out.details.push(op.checked ? 'Ticked' : 'Unticked');
      if (op.heading !== undefined && (op.op === 'add' ? op.heading > 0 : op.heading !== (r ? rsHeading(r) : 0))) out.details.push(op.heading ? 'Heading' : 'No longer a heading');
      if (op.numbered !== undefined && (op.op === 'add' ? op.numbered : op.numbered !== !!r?.numberedItem)) out.details.push(op.numbered ? 'Numbered' : 'No longer numbered');
    }
    if (op.op === 'delete' && r) {
      out.childCount = subtreeEnd(rows, i) - i - 1;
      const ids = rows.slice(i, subtreeEnd(rows, i)).map((x) => rsStr(x.id));
      const lost = extras(ids);
      if (lost) out.warnings.push('Also deletes ' + lost);
    }
    if (op.op === 'move') {
      out.where = op.after ? 'after' : 'under';
      const a = find(op.after || op.under);
      const anchor = a >= 0 ? rsStr(rows[a].text) : (op.after || op.under || '').startsWith('new:') ? (addedText.get((op.after || op.under)!) || 'a new row') : '';
      if (!anchor) out.missing = true;
      out.newText = anchor;
    }
    if (op.op === 'diagram') {
      out.newText = op.diagramTitle || '';
      // A diagram doesn't change its row: a row edited since is still the right place for it.
      out.stale = false;
    }
    if (op.op === 'table') out.details.push((r && Array.isArray(r.tables) && (op.table ?? 0) < r.tables.length) ? 'Table updated' : 'Adds a table');
    return out;
  });
}

/**
 * The rows after applying the ticked changes, in order. `make` builds a new row (with a fresh id)
 * from an add. Rows that are edited are copied, never changed in place. A change whose row is gone,
 * or that depends on an unticked add, is skipped.
 */
export function applyRowOps<R extends SuggestRow>(rows: R[], ops: RowOp[], ticked: boolean[], make: (op: RowOp, depth: number) => R): { rows: R[]; applied: number; skipped: number; touched: string[]; diagrams: Array<{ op: RowOp; rowId: string }> } {
  let work = rows.slice();
  const newIds = new Map<string, string>(); // 'new:k' → the made row's id
  let addIndex = 0;
  let applied = 0, skipped = 0;
  const touched: string[] = [];
  // New diagrams aren't rows: they're returned with the id of the row they go under, for the caller to make.
  const diagrams: Array<{ op: RowOp; rowId: string }> = [];
  const idOf = (ref?: string) => (ref && ref.startsWith('new:') ? newIds.get(ref) : ref);
  const at = (ref?: string) => { const id = idOf(ref); return id == null ? -1 : work.findIndex((r) => rsStr(r.id) === id); };
  const setFields = (r: R, op: RowOp): R => {
    const c: R = { ...r };
    const rec = c as unknown as Record<string, unknown>;
    if (op.text !== undefined) { rec.text = op.text; rec.marks = op.marks ? op.marks.slice() : []; }
    if (op.note !== undefined) rec.note = op.note;
    if (op.status !== undefined) rec.marker = op.status;
    if (op.checkbox !== undefined) { rec.isCheckbox = op.checkbox; if (!op.checkbox) rec.checked = false; }
    if (op.checked !== undefined) rec.checked = op.checked && !!rec.isCheckbox;
    if (op.heading !== undefined) rec.styles = { ...((rec.styles as object) || {}), heading: op.heading };
    if (op.numbered === true) rec.numberedItem = true;
    else if (op.numbered === false) delete rec.numberedItem;
    return c;
  };
  ops.forEach((op, k) => {
    const myNew = op.op === 'add' ? 'new:' + addIndex++ : '';
    if (!ticked[k]) { skipped++; return; }
    if (op.op === 'add') {
      const ai = at(op.after || op.under);
      if (ai < 0) { skipped++; return; }
      const depth = op.under ? rsDepth(work[ai]) + 1 : rsDepth(work[ai]);
      const made = setFields(make(op, depth), op);
      newIds.set(myNew, rsStr(made.id));
      const pos = subtreeEnd(work, ai);
      work = [...work.slice(0, pos), made, ...work.slice(pos)];
      touched.push(rsStr(made.id)); applied++;
      return;
    }
    const i = at(op.row);
    if (i < 0) { skipped++; return; }
    if (op.op === 'diagram') {
      const rowId = rsStr(work[i].id);
      diagrams.push({ op, rowId }); touched.push(rowId); applied++;
      return;
    }
    if (op.op === 'edit') {
      work[i] = setFields(work[i], op);
    } else if (op.op === 'delete') {
      const end = op.withChildren ? subtreeEnd(work, i) : i + 1;
      // A row that gained rows under it since: they move up a level rather than vanish.
      const kids = work.slice(end, subtreeEnd(work, i)).map((r) => ({ ...r, depth: Math.max(0, rsDepth(r) - 1) }));
      work = [...work.slice(0, i), ...kids, ...work.slice(subtreeEnd(work, i))];
    } else if (op.op === 'move') {
      const anchor = at(op.after || op.under);
      if (anchor < 0) { skipped++; return; }
      const end = subtreeEnd(work, i);
      if (anchor >= i && anchor < end) { skipped++; return; }
      work = moveBlock(work, i, end, op.after ? idOf(op.after) : undefined, op.under ? idOf(op.under) : undefined);
    } else {
      const c = { ...work[i] } as unknown as Record<string, unknown>;
      const tables = Array.isArray(c.tables) ? (c.tables as string[]).slice() : [];
      tables[Math.min(op.table ?? 0, tables.length)] = op.tableHtml || '';
      c.tables = tables;
      work[i] = c as unknown as R;
    }
    if (op.op !== 'delete') touched.push(rsStr(op.row));
    applied++;
  });
  return { rows: work, applied, skipped, touched, diagrams };
}

/** How an outline row reads with its id, for get_document's row_ids: "Pricing {#12}". */
export function rowIdTag(id: unknown): string {
  return '{#' + rsStr(id) + '}';
}
