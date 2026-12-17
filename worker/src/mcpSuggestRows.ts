/**
 * Document suggestions (owner 2026-12-16, docs/document-suggestions-plan.md): an assistant suggests
 * changes to rows of an existing document -- words, notes, statuses, checkboxes, headings, added,
 * deleted or moved rows, tables, new diagrams under rows (owner 2026-12-17) -- as a list of operations on row ids (get_document with
 * row_ids). Like a diagram suggestion it changes nothing by itself: it waits in the person's Sakura
 * inbox, where they review each change, untick any they don't want and apply the rest.
 *
 * The operations are checked against the document as stored now (web/src/utils/rowSuggest.ts,
 * shared with the app), and every problem is returned at once so the assistant can fix and resend;
 * nothing partial is stored. Each operation keeps a signature of its row, so the app flags rows
 * edited since. One suggestion waits per document: a new one replaces it. Same permission (scope
 * suggest:write) and the same rules-guarded collection as diagram suggestions.
 */
import { ASSISTANT_NAME, cleanDrawioXml } from './mcpSend';
import { loadDocument, arr, str, type Rec } from './mcpNotes';
import { SUGGEST_SCOPE } from './mcpDiagrams';
import { parseRowOps, type SuggestRow } from '../../web/src/utils/rowSuggest';
import type { FirestoreReader, FirestoreWriter } from './firestoreRest';

const SUMMARY_MAX = 600;
/** Under Firestore's 1 MiB per record, with room for the rest; firestore.rules checks the same. */
export const ROWS_OPS_MAX_CHARS = 400_000;

export async function toolSuggestDocumentChanges(db: FirestoreReader, write: FirestoreWriter, uid: string, args: Rec, scopes: string[], now: () => number = Date.now): Promise<{ text: string; isError: boolean }> {
  if (!scopes.includes(SUGGEST_SCOPE)) {
    return { isError: true, text: 'This connection can\'t suggest changes. To allow it, disconnect it in Sakura (Settings → Account → AI assistants), connect again, and tick "Also let it suggest changes to your documents".' };
  }
  const docId = str(args.document_id).trim();
  const loaded = await loadDocument(db, uid, docId);
  if (typeof loaded === 'string') return { text: loaded, isError: true };
  const { ops, errors } = parseRowOps(args.changes, arr(loaded.doc.nodes) as SuggestRow[], cleanDrawioXml);
  if (errors.length) {
    return { isError: true, text: 'Nothing was suggested; fix these and send the whole list again (row ids come from get_document with row_ids: true, read just before):\n- ' + errors.join('\n- ') };
  }
  const opsJson = JSON.stringify(ops);
  if (opsJson.length > ROWS_OPS_MAX_CHARS) return { isError: true, text: ops.some((o) => o.op === 'diagram') ? 'That suggestion is too large; send fewer diagrams in it (one large diagram per suggestion), and the rest once it is applied.' : 'That suggestion is too large; split it into smaller ones (for example one section at a time).' };
  const summary = str(args.summary).trim().slice(0, SUMMARY_MAX);
  const t = now();
  const from = { fromUid: uid, fromEmail: '', fromDisplayName: ASSISTANT_NAME };
  const docTitle = loaded.entry.title.slice(0, 300);
  // One waiting suggestion per document: the newest replaces the one before.
  const earlier = await write.findIds(`suggestions/${uid}/items`, 'rowsDocId', docId);
  // Exactly the fields firestore.rules allows for a rows suggestion and its notice.
  const id = await write.create(`suggestions/${uid}/items`, {
    ...from, kind: 'rows', docId, rowsDocId: docId, docTitle, ops: opsJson, count: ops.length, summary, createdAt: t
  });
  await write.create(`notifications/${uid}/items`, { type: 'rows_suggestion', ...from, docId: id, docTitle, createdAt: t, read: false });
  for (const old of earlier) {
    const notices = await write.findIds(`notifications/${uid}/items`, 'docId', old);
    await Promise.all([write.remove(`suggestions/${uid}/items/${old}`), ...notices.map((n) => write.remove(`notifications/${uid}/items/${n}`))]);
  }
  const n = ops.length;
  return {
    isError: false,
    text: `Suggested ${n} change${n === 1 ? '' : 's'} to "${docTitle}". They are waiting in the person's Sakura inbox: nothing changes until they review each change and apply the ones they keep.${earlier.length ? ' This replaces your earlier suggestion for this document.' : ''} To revise it before then, call suggest_document_changes again with the whole list.`
  };
}
