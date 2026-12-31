/**
 * Diagrams for AI assistants (owner 2026-12-15: "one of the most important use cases is refining
 * the diagram"). An assistant reads a diagram's draw.io drawing (get_diagram) and suggests a
 * revised one (suggest_diagram_change). A suggestion never changes the document: it waits in the
 * person's Sakura inbox, where they compare the diagram before and after and Apply or Discard it,
 * the standard review-then-accept model (Google Docs suggestions, Notion AI, code review).
 *
 * Safety:
 * - Suggesting needs its own permission (scope suggest:write), ticked on the consent page.
 * - The drawing is checked and cleaned like a draft's diagrams (cleanDrawioXml in mcpSend.ts).
 * - The suggestion records which drawing it was made from (diagramXmlSig), so the app can warn
 *   when the diagram changed since, before it is applied.
 * - Only one suggestion per diagram waits at a time: a new one replaces the earlier one.
 * - It is written to suggestions/{uid}/items, which firestore.rules lets only the person
 *   themselves create (fromUid = their account), so the app can mark it "From your AI assistant".
 */

import { cleanDrawioXml, ASSISTANT_NAME } from './mcpSend';
import { loadDocument, visibleDoc } from './mcpNotes';
import { diagramXmlSig } from '../../web/src/utils/diagramSig';
import type { FirestoreReader, FirestoreWriter } from './firestoreRest';

export const SUGGEST_SCOPE = 'suggest:write';
const SUMMARY_MAX = 600;

type Rec = Record<string, unknown>;
const arr = (v: unknown): Rec[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Rec[]) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** A diagram of the document by its id, or else by its title (any case). */
function findDiagram(doc: Rec, which: string): Rec | null {
  const list = arr(visibleDoc(doc).diagrams);
  const w = which.trim();
  if (!w) return list.length === 1 ? list[0] : null;
  return list.find((d) => str(d.id) === w) || list.find((d) => str(d.title).trim().toLowerCase() === w.toLowerCase()) || null;
}

function whichDiagramsText(doc: Rec): string {
  const list = arr(visibleDoc(doc).diagrams);
  if (!list.length) return 'This document has no diagrams.';
  return 'Its diagrams: ' + list.map((d) => `"${str(d.title) || 'Untitled'}" (id ${str(d.id)})`).join(', ') + '.';
}

/** The row a diagram sits under, for context. */
function anchorText(doc: Rec, d: Rec): string {
  const n = arr(doc.nodes).find((x) => d.anchorNodeId != null && String(x.id) === String(d.anchorNodeId));
  return n ? str(n.text).trim() : '';
}

/** get_diagram: a diagram's draw.io drawing, to read or to revise. */
export async function toolGetDiagram(db: FirestoreReader, uid: string, docId: string, which: string): Promise<{ text: string; isError: boolean }> {
  const loaded = await loadDocument(db, uid, docId);
  if (typeof loaded === 'string') return { text: loaded, isError: true };
  const d = findDiagram(loaded.doc, which);
  if (!d) return { text: (which.trim() ? 'No diagram with that id or title. ' : 'Say which diagram. ') + whichDiagramsText(loaded.doc), isError: true };
  const rec = await db.get(`users/${uid}/docs/${docId}/diagrams/${str(d.id)}`);
  const xml = str(rec?.xml);
  if (!xml) return { text: 'That diagram\'s drawing has not reached the account yet. Ask the person to open the document in Sakura while signed in, then try again.', isError: true };
  const under = anchorText(loaded.doc, d);
  return {
    isError: false,
    text: [
      `Diagram "${str(d.title) || 'Untitled'}" (id ${str(d.id)}) in "${loaded.entry.title}"${under ? `, under the row "${under}"` : ''}.`,
      'Its draw.io drawing follows. To change it, keep what the person did not ask to change (ids, styles, positions), and send the whole revised drawing with suggest_diagram_change.',
      '',
      '```xml',
      xml,
      '```'
    ].join('\n')
  };
}

/** suggest_diagram_change: a revised drawing, waiting in the person's inbox for them to review. */
export async function toolSuggestDiagramChange(db: FirestoreReader, write: FirestoreWriter, uid: string, args: Rec, scopes: string[], now: () => number = Date.now): Promise<{ text: string; isError: boolean }> {
  if (!scopes.includes(SUGGEST_SCOPE)) {
    return { isError: true, text: 'This connection can\'t suggest changes. To allow it, disconnect it in Sakura (Settings → Account → AI assistants), connect again, and tick "Also let it suggest changes to your documents".' };
  }
  const docId = str(args.document_id).trim();
  const loaded = await loadDocument(db, uid, docId);
  if (typeof loaded === 'string') return { text: loaded, isError: true };
  const d = findDiagram(loaded.doc, str(args.diagram_id));
  if (!d) return { text: 'No diagram with that id. ' + whichDiagramsText(loaded.doc), isError: true };
  const xml = cleanDrawioXml(str(args.xml));
  if (!xml) return { text: 'That isn\'t a draw.io drawing (<mxfile> or <mxGraphModel>), or it is over 200 KB.', isError: true };
  const diagramId = str(d.id);
  const current = await db.get(`users/${uid}/docs/${docId}/diagrams/${diagramId}`);
  const currentXml = str(current?.xml);
  if (currentXml && currentXml === xml) return { text: 'That is the same drawing the diagram already has; nothing to suggest.', isError: true };
  const summary = str(args.summary).trim().slice(0, SUMMARY_MAX);
  const t = now();
  const from = { fromUid: uid, fromEmail: '', fromDisplayName: ASSISTANT_NAME };
  const diagramTitle = (str(d.title) || 'Untitled').slice(0, 200);
  // One waiting suggestion per diagram: the newest replaces the one before.
  const earlier = await write.findIds(`suggestions/${uid}/items`, 'diagramId', diagramId);
  // Exactly the fields firestore.rules allows for a suggestion and its notice.
  const id = await write.create(`suggestions/${uid}/items`, {
    ...from, kind: 'diagram', docId, docTitle: loaded.entry.title, diagramId, diagramTitle,
    xml, baseSig: diagramXmlSig(currentXml), summary, createdAt: t
  });
  await write.create(`notifications/${uid}/items`, { type: 'diagram_suggestion', ...from, docId: id, docTitle: loaded.entry.title, createdAt: t, read: false });
  for (const old of earlier) {
    const notices = await write.findIds(`notifications/${uid}/items`, 'docId', old);
    await Promise.all([write.remove(`suggestions/${uid}/items/${old}`), ...notices.map((n) => write.remove(`notifications/${uid}/items/${n}`))]);
  }
  return {
    isError: false,
    text: `Suggested a change to the diagram "${diagramTitle}" in "${loaded.entry.title}". It is waiting in the person's Sakura inbox: nothing changes until they compare it with the diagram as it is and choose Apply.${earlier.length ? ' It replaces your earlier suggestion for this diagram.' : ''} To revise it before then, call suggest_diagram_change again.`
  };
}
