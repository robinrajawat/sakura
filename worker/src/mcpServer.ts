/**
 * The MCP endpoint (docs/mcp-plan.md): POST /mcp, Streamable HTTP answered with plain JSON (no
 * sessions, no server-sent events: every call stands alone). Reached only with a valid access token;
 * the OAuth library checks it and hands over the connection's props.
 *
 * Read-only: three tools, each reading the person's own account (src/mcpNotes.ts).
 */

import { toolSuggestDocumentChanges } from './mcpSuggestRows';
import { toolListDocuments, toolGetDocument, toolSearch } from './mcpNotes';
import { toolOpenItems, toolCurrentDocument, toolWhatChanged, toolTodos } from './mcpMore';
import type { FirestoreReader, FirestoreWriter } from './firestoreRest';
import { toolSendDocument, INBOX_SCOPE } from './mcpSend';
import { toolGetDiagram, toolSuggestDiagramChange, SUGGEST_SCOPE } from './mcpDiagrams';
import { SignInExpiredError } from './firestoreRest';

export const SUPPORTED_PROTOCOL_VERSIONS = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'];

// draw.io's own shape libraries render in Sakura (owner 2026-12-17: the app's diagram starters use
// them; assistants should too, rather than plain boxes, for these kinds of diagram).
const DRAWIO_SHAPES_HINT = 'Use draw.io\'s own shapes where they fit, as Sakura\'s diagram starters do: swimlanes as a pool of lanes (style swimlane; horizontal=0 for lanes named on the left), C4 (shape=mxgraph.c4.person2 and C4-styled boxes), UML (shape=umlLifeline; classes as swimlane stacks of text rows), ER (edge arrows ERmandOne, ERzeroToMany), AWS (shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.NAME, groups shape=mxgraph.aws4.group), Azure (image=img/lib/azure2/CATEGORY/NAME.svg) and SAP (shape=mxgraph.sap.icon;SAPIcon=NAME).';
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const TOOLS = [
  {
    name: 'list_documents',
    title: 'List documents',
    description: 'Lists the Sakura documents in the signed-in person\'s account: id, title, folder and when each was last changed, newest first. Documents in Trash are left out.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY
  },
  {
    name: 'get_document',
    title: 'Read a document',
    description: 'Returns one Sakura document as Markdown: its outline rows with notes and tables, each row\'s status (Agreed, Follow-up, Out of scope) and its thread entries. Pictures are named, not included; each diagram is named with its id (read its drawing with get_diagram). The person keeps editing in Sakura while you talk: call this again before answering about the document\'s content, rather than relying on an earlier read.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The document id, from list_documents or search.' }, section: { type: 'string', description: 'Optional: words from a row or heading. Returns only that row and the rows under it, for long documents.' }, row_ids: { type: 'boolean', description: 'Optional: write each row\'s id after its words, as {#12}, to suggest changes to rows with suggest_document_changes.' } }, required: ['id'], additionalProperties: false },
    annotations: READ_ONLY
  },
  {
    name: 'search',
    title: 'Search documents',
    description: 'Finds Sakura documents containing all the given words, in titles, rows, notes, thread entries, tables, picture captions or diagram titles. Returns each document\'s id and title with the matching rows (and the rows above them). Use get_document to read one in full.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Words to look for.' } }, required: ['query'], additionalProperties: false },
    annotations: READ_ONLY
  },
  {
    name: 'open_items',
    title: 'What is still open',
    description: 'Lists what is still open: rows marked Follow-up (with how long) and questions in threads without an answer, each with the rows above it. For one document (id) or across all documents (newest first). Good for an agenda or a status check.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Optional: one document\'s id. Leave out to look across all documents.' } }, additionalProperties: false },
    annotations: READ_ONLY
  },
  {
    name: 'current_document',
    title: 'The document being worked on',
    description: 'Returns the document the person changed most recently (the one they are working on), in full as Markdown, with its title and id. Use it when they say "this document" or "what I\'m working on" without naming one.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY
  },
  {
    name: 'what_changed',
    title: 'What changed',
    description: 'What changed in a document since a date (default: the last 7 days), from its Version history: a one-line summary, and the rows added, removed and reworded.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The document id.' }, since: { type: 'string', description: 'Optional: a date like 2026-11-20. Default: 7 days ago.' } }, required: ['id'], additionalProperties: false },
    annotations: READ_ONLY
  },
  {
    name: 'todos',
    title: 'To-Dos',
    description: 'The person\'s Sakura To-Do list in its sections (Pinned, Today, Upcoming, Anytime, Waiting), with due dates, repeats, subtasks and who each task is waiting for. Done tasks only when asked.',
    inputSchema: { type: 'object', properties: { include_done: { type: 'boolean', description: 'Also list done tasks.' } }, additionalProperties: false },
    annotations: READ_ONLY
  },
  {
    name: 'get_diagram',
    title: 'Read a diagram',
    description: 'Returns one diagram of a Sakura document as its draw.io drawing (XML), with the row it sits under. Use it to explain a diagram, or before suggesting a change to it with suggest_diagram_change.',
    inputSchema: { type: 'object', properties: { document_id: { type: 'string', description: 'The document id.' }, diagram: { type: 'string', description: 'The diagram\'s id (get_document lists them) or its title. May be left out when the document has one diagram.' } }, required: ['document_id'], additionalProperties: false },
    annotations: READ_ONLY
  },
  {
    name: 'suggest_diagram_change',
    title: 'Suggest a change to a diagram',
    description: 'Suggests a revised version of one diagram in an existing Sakura document. It changes nothing by itself: the suggestion waits in the person\'s Sakura inbox, where they compare the diagram before and after and choose Apply or Discard. Read the diagram first with get_diagram, change only what the person asked for and keep the rest of the drawing as it was (ids, styles, positions), then send the whole revised draw.io drawing. A new suggestion for the same diagram replaces one still waiting. Needs the person\'s permission to suggest changes (asked when connecting).',
    inputSchema: {
      type: 'object',
      properties: {
        document_id: { type: 'string', description: 'The document id.' },
        diagram_id: { type: 'string', description: 'The diagram\'s id, from get_document or get_diagram.' },
        xml: { type: 'string', description: 'The whole revised draw.io drawing (<mxfile> or <mxGraphModel>), at most 200 KB. ' + DRAWIO_SHAPES_HINT },
        summary: { type: 'string', description: 'One or two sentences on what changed, shown to the person next to the comparison.' }
      },
      required: ['document_id', 'diagram_id', 'xml', 'summary'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  {
    name: 'suggest_document_changes',
    title: 'Suggest changes to a document',
    description: 'Suggests changes to an existing Sakura document: reword rows, set statuses after a meeting, add action items, tick or untick checkboxes, turn rows into a checklist, headings or numbered steps, delete or regroup rows, update a table, add new diagrams under rows. Use this, not send_document, to add to a document the person already has, diagrams included. It changes nothing by itself: the suggestion waits in the person\'s Sakura inbox, where they review each change, untick any they don\'t want and apply the rest. First read the document (or the section) with get_document and row_ids: true; each row ends with its id, like {#12}. Then send a list of changes, applied in order: {"op":"edit","row":"12", and any of "text", "note" (Markdown), "status" (agreed, follow-up, out of scope or none), "checkbox", "checked", "heading" (0 plain, 1 to 3), "numbered" (true for a numbered row, false for a bullet; numbered rows side by side count 1, 2, 3 by themselves, so never type the number into "text"; get_document shows them as 1. items)}; {"op":"add","after":"12" or "under":"12","text":"…", the same optional fields, and "ref":"a1" to name the new row so later changes can use "after":"a1" or "under":"a1"}; {"op":"delete","row":"12"} (add "with_children": true when it has rows under it); {"op":"move","row":"12","after" or "under":"…"} (moves it with its rows; to group rows, add a heading with a ref, then move rows under it); {"op":"table","row":"12","table":0,"markdown":"| A | B |\\n| --- | --- |\\n| … |"} (the row\'s whole revised table; table = its count adds a new one); {"op":"diagram","row":"12" (or the ref of a row this suggestion adds),"title":"…","xml":"<mxfile>…</mxfile>"} (a new draw.io diagram under that row, at most 200 KB and 5 per suggestion; to change a diagram the document already has, use suggest_diagram_change). ' + DRAWIO_SHAPES_HINT + ' Change only what the person asked for; untouched rows keep their threads, pictures, diagrams and formatting. If anything can\'t be applied, nothing is stored and every reason is returned. A new suggestion for the same document replaces one still waiting. Needs the person\'s permission to suggest changes (asked when connecting).',
    inputSchema: {
      type: 'object',
      properties: {
        document_id: { type: 'string', description: 'The document id.' },
        changes: { type: 'array', description: 'The changes, in order (at most 200).', items: { type: 'object' } },
        summary: { type: 'string', description: 'One or two sentences on what the changes do, shown to the person above the list.' }
      },
      required: ['document_id', 'changes', 'summary'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  },
  {
    name: 'send_document',
    title: 'Send a new draft to Sakura',
    description: 'Creates a NEW Sakura document from Markdown and puts it in the person\'s Sakura inbox as a draft. It never changes an existing document (to add rows, tables or diagrams to one, use suggest_document_changes): the person previews it in Sakura and decides to Add or Decline it, and it starts with status Draft. Use # headings and - list items (nesting = outline depth), a paragraph after a blank line, indented under an item, becomes its note, Markdown tables become tables, "- [ ]" a checkbox, "1." items a numbered list (use them for steps in order; Sakura shows the numbers, so do not type them into the words). Put [follow-up], [agreed] or [out of scope] at the end of a list item to set its status. A table shows as a plain table by default, which is usually right; only when a table clearly suits another display, put the line <!-- show as: NAME --> directly above it. NAME and what the table needs: Cards (2 to 12 rows of label | number, e.g. Metric | Value | Change), Progress bars (label | percent done), Status board (a Status column), Timeline or Horizontal timeline (dates in the first column), Gantt (Task | Start | End, or Task | Start | Duration such as 5d or 2 weeks; 2 to 40 rows with full dates), Bar chart or Line chart (labels | one or more number columns), Stacked bar chart (two or more number columns), Pie chart or Doughnut chart (labels | one number column that adds up to a whole), Chips or Inline (two columns: code | meaning), Matrix (a label column, then columns of a few short repeated values: a RACI chart with R / A / C / I, a risk grid with High / Medium / Low, a comparison with Yes / No / Partial), Quadrant (a 2×2: four columns, one per quadrant, such as Strengths | Weaknesses | Opportunities | Threats; or an item column then two High / Low or number columns that place each item, such as Idea | Impact | Effort, which names Quick wins, Big bets, Fill-ins and Time sinks), Pros & cons (two columns headed Pros | Cons), Row cards (wide tables whose rows read as records), Register (numbered items read in order, such as requirements, risks or decisions: ID | Title | Description | further columns as notes or short details; a row with only its ID and a bold or CAPITALS title is a group heading), API request (Field | Value rows: Method, URL, Header, Body, Status, Response). A display that does not fit the table falls back to a plain table, and the person can change it in Sakura. Optional draw.io diagrams (XML) are placed under the row whose words contain "under". To revise a draft still waiting in the inbox, pass its id as "replaces". Needs the person\'s permission to send drafts (asked when connecting).',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'The document\'s title.' },
        markdown: { type: 'string', description: 'The content as Markdown (see the description for how it maps to Sakura).' },
        diagrams: { type: 'array', description: 'Optional draw.io diagrams.', items: { type: 'object', properties: { title: { type: 'string' }, xml: { type: 'string', description: 'draw.io XML (<mxfile> or <mxGraphModel>), at most 200 KB. ' + DRAWIO_SHAPES_HINT }, under: { type: 'string', description: 'Words of the row it belongs under.' } }, required: ['xml'] } },
        replaces: { type: 'string', description: 'Optional: the id of a draft sent before and still waiting in the inbox; this one replaces it.' }
      },
      required: ['title', 'markdown'],
      additionalProperties: false
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }
];

/** The installed app's icon: the flower on a rounded tile with transparent corners. Claude shows an
 * icon's own pixels as they are (a square image shows as a sharp square in its approval dialog), and a
 * bare glyph all but disappears in dark mode, so the tile carries its own rounded shape (owner
 * 2026-11-25: the flat glyph on a white square looked cheap). */
export const SERVER_ICON = 'https://www.sakura-notes.com/icon-512-pwa.png';
const SERVER_INFO = {
  name: 'sakura-notes',
  title: 'Sakura Notes',
  version: '1.0.0',
  websiteUrl: 'https://www.sakura-notes.com',
  icons: [{ src: SERVER_ICON, mimeType: 'image/png', sizes: ['512x512'] }]
};
// What every connection is told; the parts about sending drafts only when it may (scope inbox:write).
const ABOUT = 'Access to one person\'s Sakura Notes: outlines of their own thinking (designs, analyses, decisions). Use search to find where something was worked out, then get_document to read it. Existing documents are never changed directly through this server.';
const ABOUT_SUGGESTING = 'With the person\'s permission, you can suggest changes to their existing documents; they review and apply them in Sakura. When they ask you to change, fix or improve a diagram, read it with get_diagram, change what they asked, and send it with suggest_diagram_change. When they ask you to change rows (reword a section, set statuses, add action items, regroup, update a table), read it with get_document and row_ids: true, and send only the changes they asked for with suggest_document_changes. Tell them it is waiting in their Sakura inbox to review and apply. To refine it, suggest again.';
const ABOUT_SENDING = 'With the person\'s permission, send_document puts a NEW draft in their Sakura inbox for them to review and add. When they give you material (notes, an email, requirements) and want it in Sakura, structure it as an outline and use send_document; tell them it is waiting in their Sakura inbox. To refine it before they add it, send it again with replaces.';
const FRESH = 'The person keeps editing their documents in Sakura while you talk. Before answering about a document\'s content, read it again with get_document; an earlier read may be out of date. When they say "this document" or "what I am working on" without naming one, use current_document. For a long document, read one part with get_document and section.';
const offer = (canSend: boolean, canSuggest: boolean) => {
  const extras = ['search across their notes', canSuggest ? 'suggest changes to one of them or its diagrams (suggest_document_changes, suggest_diagram_change)' : '', canSend ? 'turn something they paste into a new Sakura draft (send_document)' : ''].filter(Boolean);
  const list = extras.length > 1 ? extras.slice(0, -1).join(', ') + ', or ' + extras[extras.length - 1] : 'or ' + extras[0];
  return 'If the person just mentions Sakura or asks what you can do with it, list their five most recently changed documents (list_documents) and offer to: work on one of them with them, summarise it, find what is still open (open_items), say what changed lately (what_changed), go through their To-Dos (todos), ' + list + '. Keep the offer short.';
};
/** What a connection is told, by what it may do. */
export function instructionsFor(scopes: string[]): string {
  const canSend = scopes.includes(INBOX_SCOPE), canSuggest = scopes.includes(SUGGEST_SCOPE);
  return [ABOUT, canSend ? ABOUT_SENDING : '', canSuggest ? ABOUT_SUGGESTING : '', FRESH, offer(canSend, canSuggest)].filter(Boolean).join(' ');
}
/** The tools a connection is offered: send_document and the two suggest_ tools only with their permission (calling one anyway still says how to allow it). */
export function toolsFor(scopes: string[]) {
  return TOOLS.filter((t) => (t.name !== 'send_document' || scopes.includes(INBOX_SCOPE)) && ((t.name !== 'suggest_diagram_change' && t.name !== 'suggest_document_changes') || scopes.includes(SUGGEST_SCOPE)));
}

/** Ready-made starters (MCP prompts): assistants that support them list them under the connector, so
 * nobody has to remember wording (owner 2026-11-25). */
export const PROMPTS = [
  {
    name: 'work_on_document',
    title: 'Work on a document',
    description: 'Be my assistant for one Sakura document, re-reading it as I edit.',
    arguments: [{ name: 'document', description: 'The document\'s title (or part of it)', required: true }]
  },
  {
    name: 'whats_open',
    title: 'What is still open',
    description: 'Find what is still open in a Sakura document: follow-ups and unanswered questions.',
    arguments: [{ name: 'document', description: 'The document\'s title (or part of it)', required: true }]
  },
  {
    name: 'search_notes',
    title: 'Search my notes',
    description: 'Find where something was worked out across my Sakura notes.',
    arguments: [{ name: 'topic', description: 'What to look for', required: true }]
  }
];

export function promptMessage(name: string, args: Record<string, unknown>): string | null {
  const a = (k: string) => String(args[k] ?? '').trim().slice(0, 200);
  if (name === 'work_on_document') return `Be my assistant for my Sakura document "${a('document')}". Find it (search, or list_documents), read it with get_document, and give me a two-line summary and the three things most worth my attention. I'll keep editing it in Sakura while we talk: re-read it with get_document before each answer about its content.`;
  if (name === 'whats_open') return `In my Sakura document "${a('document')}", what is still open? Read it with get_document and list rows marked Follow-up, questions without an answer, and anything else unresolved, each with the row above it for context.`;
  if (name === 'search_notes') return `Search my Sakura notes for "${a('topic')}". Show which documents and rows mention it, then summarise what I worked out there, reading the most relevant document with get_document.`;
  return null;
}

type Json = Record<string, unknown>;
const rpcResult = (id: unknown, result: unknown) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/** Calls per person per minute, in this isolate: a guard against a runaway client, not billing. */
const RATE_PER_MINUTE = 60;
const recentCalls = new Map<string, number[]>();
export function allowCall(uid: string, now = Date.now()): boolean {
  const list = (recentCalls.get(uid) || []).filter((t) => now - t < 60_000);
  if (list.length >= RATE_PER_MINUTE) { recentCalls.set(uid, list); return false; }
  list.push(now);
  recentCalls.set(uid, list);
  return true;
}

interface McpExtras { write?: FirestoreWriter; scopes?: string[] }

async function callTool(name: string, args: Json, uid: string, db: FirestoreReader, extras: McpExtras = {}): Promise<{ text: string; isError: boolean }> {
  try {
    if (!allowCall(uid)) return { text: 'Too many requests; try again in a minute.', isError: true };
    if (name === 'list_documents') return { text: await toolListDocuments(db, uid), isError: false };
    if (name === 'get_document') return { text: await toolGetDocument(db, uid, String(args.id ?? ''), String(args.section ?? ''), args.row_ids === true), isError: false };
    if (name === 'open_items') return { text: await toolOpenItems(db, uid, String(args.id ?? '')), isError: false };
    if (name === 'current_document') return { text: await toolCurrentDocument(db, uid), isError: false };
    if (name === 'what_changed') return { text: await toolWhatChanged(db, uid, String(args.id ?? ''), String(args.since ?? '')), isError: false };
    if (name === 'todos') return { text: await toolTodos(db, uid, args.include_done === true), isError: false };
    if (name === 'send_document') {
      if (!extras.write) return { text: 'Sending drafts isn\'t available here.', isError: true };
      return await toolSendDocument(db, extras.write, uid, args, extras.scopes || []);
    }
    if (name === 'get_diagram') return await toolGetDiagram(db, uid, String(args.document_id ?? ''), String(args.diagram ?? ''));
    if (name === 'suggest_diagram_change') {
      if (!extras.write) return { text: 'Suggesting changes isn\'t available here.', isError: true };
      return await toolSuggestDiagramChange(db, extras.write, uid, args, extras.scopes || []);
    }
    if (name === 'suggest_document_changes') {
      if (!extras.write) return { text: 'Suggesting changes isn\'t available here.', isError: true };
      return await toolSuggestDocumentChanges(db, extras.write, uid, args, extras.scopes || []);
    }
    if (name === 'search') return { text: await toolSearch(db, uid, String(args.query ?? '')), isError: false };
    return { text: 'Unknown tool: ' + name, isError: true };
  } catch (e) {
    // Never the content: only what went wrong.
    if (e instanceof SignInExpiredError) return { text: e.message, isError: true };
    return { text: 'Sakura could not be read just now. Try again shortly.', isError: true };
  }
}

async function handleMessage(msg: unknown, uid: string, db: FirestoreReader, extras: McpExtras = {}): Promise<Json | null> {
  if (!msg || typeof msg !== 'object' || (msg as Json).jsonrpc !== '2.0') return rpcError(null, -32600, 'Invalid request');
  const m = msg as Json;
  const isNotification = !('id' in m);
  const method = String(m.method || '');
  const params = (m.params && typeof m.params === 'object' ? m.params : {}) as Json;
  if (isNotification) return null;
  switch (method) {
    case 'initialize': {
      const asked = String(params.protocolVersion || '');
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(asked) ? asked : SUPPORTED_PROTOCOL_VERSIONS[2];
      return rpcResult(m.id, { protocolVersion, capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } }, serverInfo: SERVER_INFO, instructions: instructionsFor(extras.scopes || []) });
    }
    case 'ping':
      return rpcResult(m.id, {});
    case 'tools/list':
      return rpcResult(m.id, { tools: toolsFor(extras.scopes || []) });
    case 'prompts/list':
      return rpcResult(m.id, { prompts: PROMPTS });
    case 'prompts/get': {
      const name = String(params.name || '');
      const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Json;
      const text = promptMessage(name, args);
      if (text === null) return rpcError(m.id, -32602, 'Unknown prompt: ' + name);
      const p = PROMPTS.find((x) => x.name === name);
      return rpcResult(m.id, { description: p?.description, messages: [{ role: 'user', content: { type: 'text', text } }] });
    }
    case 'tools/call': {
      const name = String(params.name || '');
      if (!TOOLS.some((t) => t.name === name)) return rpcError(m.id, -32602, 'Unknown tool: ' + name);
      const args = (params.arguments && typeof params.arguments === 'object' ? params.arguments : {}) as Json;
      const r = await callTool(name, args, uid, db, extras);
      return rpcResult(m.id, { content: [{ type: 'text', text: r.text }], isError: r.isError });
    }
    default:
      return rpcError(m.id, -32601, 'Method not found: ' + method);
  }
}

/** POST /mcp. `db` reads as the connection's person; `uid` is theirs. */
export async function handleMcpRequest(request: Request, uid: string, db: FirestoreReader, extras: McpExtras = {}): Promise<Response> {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json(rpcError(null, -32700, 'Parse error'), { status: 400 });
  }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((b) => handleMessage(b, uid, db, extras)))).filter(Boolean);
    return out.length ? Response.json(out) : new Response(null, { status: 202 });
  }
  const out = await handleMessage(body, uid, db, extras);
  return out ? Response.json(out) : new Response(null, { status: 202 });
}
