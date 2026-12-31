// Emulator check for firestore.rules, run in CI (.github/workflows/ci.yml, verify-rules) on every
// PR that changes something outside docs. Locally (needs Java 11+):
//   cd firebase && npm ci && npm test
// It prints "ALL <n>" when every check passed and stops, with a non-zero exit, at the first one
// that didn't. The rules are published by hand (Firebase Console), so this checks the repo's copy.
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, deleteDoc, updateDoc, runTransaction, collection, query, where, getDocs, setLogLevel } from 'firebase/firestore';
import fs from 'fs';
setLogLevel('silent'); // a refused write is the expected result in half the checks
const env = await initializeTestEnvironment({ projectId: 'sakura-rules-test', firestore: { rules: fs.readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8089 } });
const me = env.authenticatedContext('u1').firestore();
const other = env.authenticatedContext('u2', { email: 'B@x.test', email_verified: true }).firestore();
const anon = env.unauthenticatedContext().firestore();
const admin = env.authenticatedContext('adm', { email: 'someone@x.test' }).firestore(); // an admin through /admins, not the built-in email
const verified = env.authenticatedContext('u1', { email: 'A@x.test', email_verified: true }).firestore();
const unverified = env.authenticatedContext('u4', { email: 'd@x.test', email_verified: false }).firestore();
const thief = env.authenticatedContext('u5', { email: 'e@x.test', email_verified: true }).firestore();
import crypto from 'crypto';
const hash = e => crypto.createHash('sha256').update(e.trim().toLowerCase()).digest('hex');
const d = (db, p) => doc(db, p);
let ok = 0; const t = async (name, p) => { await p; ok++; console.log('ok', name); };
// Seed data, written with the rules off (the test library allows this once per run): a legacy doc
// without rev, a private and a public profile, and an admin entry.
await env.withSecurityRulesDisabled(async c => {
  const db = c.firestore();
  await setDoc(doc(db, 'users/u1/docs/old'), { title: 'Old', updatedAt: 1 });
  await setDoc(doc(db, 'profiles/u1'), { email: 'a@x.test', visibility: 'private' });
  await setDoc(doc(db, 'profiles/u3'), { email: 'c@x.test', visibility: 'public' });
  await setDoc(doc(db, 'admins/adm'), {});
});
await t('create new doc (any rev or none)', assertSucceeds(setDoc(d(me, 'users/u1/docs/a'), { title: 'A', rev: 1 })));
await t('owner reads doc', assertSucceeds(getDoc(d(me, 'users/u1/docs/a'))));
await t('update rev+1', assertSucceeds(setDoc(d(me, 'users/u1/docs/a'), { title: 'A2', rev: 2 }, { merge: true })));
await t('update same rev (old client, merge without rev) refused', assertFails(setDoc(d(me, 'users/u1/docs/a'), { title: 'stale' }, { merge: true })));
await t('update skipping a rev refused', assertFails(setDoc(d(me, 'users/u1/docs/a'), { title: 'x', rev: 4 }, { merge: true })));
await t('update going back refused', assertFails(setDoc(d(me, 'users/u1/docs/a'), { title: 'x', rev: 1 }, { merge: true })));
await t('legacy doc: first versioned write rev 1', assertSucceeds(setDoc(d(me, 'users/u1/docs/old'), { title: 'Old2', rev: 1 }, { merge: true })));
await t('transaction as the app does it', assertSucceeds(runTransaction(me, async tx => { const s = await tx.get(d(me, 'users/u1/docs/a')); tx.set(d(me, 'users/u1/docs/a'), { title: 'A3', rev: (s.data().rev || 0) + 1 }, { merge: true }); })));
await t('string rev refused', assertFails(setDoc(d(me, 'users/u1/docs/a'), { rev: '4' }, { merge: true })));
await t('subcollection write (versions)', assertSucceeds(setDoc(d(me, 'users/u1/docs/a/versions/1'), { ts: 1 })));
await t('subcollection write (diagrams)', assertSucceeds(setDoc(d(me, 'users/u1/docs/a/diagrams/g1'), { xml: '' })));
await t('meta write unchanged', assertSucceeds(setDoc(d(me, 'users/u1/meta/prefs'), { value: 1, updatedAt: 1 })));
await t('templates write unchanged', assertSucceeds(setDoc(d(me, 'users/u1/templates/t1'), { x: 1 })));
await t('root user doc owner', assertSucceeds(setDoc(d(me, 'users/u1'), { x: 1 })));
await t('delete doc', assertSucceeds(deleteDoc(d(me, 'users/u1/docs/old'))));
await t('other user cannot read doc', assertFails(getDoc(d(other, 'users/u1/docs/a'))));
await t('other user cannot write subcollection', assertFails(setDoc(d(other, 'users/u1/docs/a/versions/2'), { ts: 2 })));
await t('other user cannot write meta', assertFails(setDoc(d(other, 'users/u1/meta/prefs'), { value: 2 })));
await t('anon cannot read', assertFails(getDoc(d(anon, 'users/u1/meta/prefs'))));
await t('other user cannot create a doc under u1', assertFails(setDoc(d(other, 'users/u1/docs/z'), { rev: 1 })));

// Profiles: own always; others only when public, also through the share dialog's email query.
// Retired public profiles (2026-11-19): leftovers only, owner read and delete.
await t('owner reads own leftover profile', assertSucceeds(getDoc(d(me, 'profiles/u1'))));
await t('other cannot read a profile, even a once-public one', assertFails(getDoc(d(other, 'profiles/u3'))));
await t('listing public profiles refused', assertFails(getDocs(query(collection(other, 'profiles'), where('visibility', '==', 'public')))));
await t('email query on profiles refused', assertFails(getDocs(query(collection(other, 'profiles'), where('email', '==', 'c@x.test'), where('visibility', '==', 'public')))));
await t('owner cannot write a profile any more', assertFails(setDoc(d(me, 'profiles/u1'), { visibility: 'public' }, { merge: true })));
await t('anon cannot read a profile', assertFails(getDoc(d(anon, 'profiles/u3'))));
await t('owner deletes their leftover profile', assertSucceeds(deleteDoc(d(me, 'profiles/u1'))));

// emailIndex: exact-email lookup for Send a copy.
await t('verified account writes its own entry (address lowercased)', assertSucceeds(setDoc(d(verified, 'emailIndex/' + hash('a@x.test')), { uid: 'u1' })));
await t('signed-in user gets an entry by exact id', assertSucceeds(getDoc(d(other, 'emailIndex/' + hash('a@x.test')))));
await t('nobody can list the index', assertFails(getDocs(collection(other, 'emailIndex'))));
await t('anon cannot get an entry', assertFails(getDoc(d(anon, 'emailIndex/' + hash('a@x.test')))));
await t('unverified email cannot claim an entry', assertFails(setDoc(d(unverified, 'emailIndex/' + hash('d@x.test')), { uid: 'u4' })));
await t('cannot claim someone else\'s email', assertFails(setDoc(d(thief, 'emailIndex/' + hash('a@x.test')), { uid: 'u5' })));
await t('cannot point own entry at another account', assertFails(setDoc(d(thief, 'emailIndex/' + hash('e@x.test')), { uid: 'u1' })));
await t('entry holds only the uid', assertFails(setDoc(d(thief, 'emailIndex/' + hash('e@x.test')), { uid: 'u5', name: 'E' })));
await t('other cannot delete my entry', assertFails(deleteDoc(d(thief, 'emailIndex/' + hash('a@x.test')))));
await t('owner deletes own entry', assertSucceeds(deleteDoc(d(verified, 'emailIndex/' + hash('a@x.test')))));

// Notifications: a sender may create one known shape in someone's inbox; only the owner reads it.
const note = { type: 'doc_copy', fromUid: 'u2', fromEmail: 'b@x.test', fromDisplayName: 'Bo', docId: 'c1', docTitle: 'A', createdAt: 1, read: false };
await t('sender creates a notice in the recipient inbox', assertSucceeds(setDoc(d(other, 'notifications/u1/items/n1'), note)));
await t('notice claiming another sender refused', assertFails(setDoc(d(other, 'notifications/u1/items/n2'), { ...note, fromUid: 'u3' })));
await t('notice with an extra field refused', assertFails(setDoc(d(other, 'notifications/u1/items/n3'), { ...note, payload: 'x' })));
await t('notice created as already read refused', assertFails(setDoc(d(other, 'notifications/u1/items/n4'), { ...note, read: true })));
await t('anon cannot create a notice', assertFails(setDoc(d(anon, 'notifications/u1/items/n5'), { ...note, fromUid: null })));
await t('notice with another email refused', assertFails(setDoc(d(other, 'notifications/u1/items/n6'), { ...note, fromEmail: 'boss@x.test' })));
await t('notice without an email refused', assertFails(setDoc(d(other, 'notifications/u1/items/n7'), { ...note, fromEmail: '' })));
await t('notice from an unverified email refused', assertFails(setDoc(d(unverified, 'notifications/u1/items/n8'), { ...note, fromUid: 'u4', fromEmail: 'd@x.test' })));
await t('assistant kinds refused in someone else\'s inbox', assertFails(setDoc(d(other, 'notifications/u1/items/n9'), { ...note, type: 'rows_suggestion' })));
await t('notice with an oversized title refused', assertFails(setDoc(d(other, 'notifications/u1/items/n10'), { ...note, docTitle: 'x'.repeat(1001) })));
await t('my assistant leaves a notice in my own inbox', assertSucceeds(setDoc(d(me, 'notifications/u1/items/n11'), { ...note, type: 'rows_suggestion', fromUid: 'u1', fromEmail: '', fromDisplayName: 'Your AI assistant' })));
await t('sender cannot read the recipient inbox', assertFails(getDoc(d(other, 'notifications/u1/items/n1'))));
await t('sender cannot change a sent notice', assertFails(updateDoc(d(other, 'notifications/u1/items/n1'), { read: true })));
await t('recipient marks it read', assertSucceeds(updateDoc(d(me, 'notifications/u1/items/n1'), { read: true })));
await t('recipient deletes it', assertSucceeds(deleteDoc(d(me, 'notifications/u1/items/n1'))));

// Send a copy: the sender creates, stamped with their own uid; only the recipient reads and deletes.
const copy = { fromUid: 'u2', fromEmail: 'b@x.test', title: 'A', doc: '{}', createdAt: 1 };
await t('sender sends a copy', assertSucceeds(setDoc(d(other, 'copies/u1/items/c1'), copy)));
await t('copy claiming another sender refused', assertFails(setDoc(d(other, 'copies/u1/items/c2'), { ...copy, fromUid: 'u1' })));
await t('copy with a non-string doc refused', assertFails(setDoc(d(other, 'copies/u1/items/c3'), { ...copy, doc: { nodes: [] } })));
await t('copy with an extra field refused', assertFails(setDoc(d(other, 'copies/u1/items/c4'), { ...copy, extra: 1 })));
await t('copy with another email refused', assertFails(setDoc(d(other, 'copies/u1/items/c5'), { ...copy, fromEmail: 'boss@x.test' })));
await t('copy from an unverified email refused', assertFails(setDoc(d(unverified, 'copies/u1/items/c6'), { ...copy, fromUid: 'u4', fromEmail: 'd@x.test' })));
await t('my assistant leaves a draft in my own inbox', assertSucceeds(setDoc(d(me, 'copies/u1/items/c7'), { ...copy, fromUid: 'u1', fromEmail: '', fromDisplayName: 'Your AI assistant' })));
await t('sender cannot read the copy back', assertFails(getDoc(d(other, 'copies/u1/items/c1'))));
await t('nobody can change a sent copy', assertFails(setDoc(d(other, 'copies/u1/items/c1'), { ...copy, title: 'B' })));
await t('recipient cannot change it either', assertFails(updateDoc(d(me, 'copies/u1/items/c1'), { title: 'B' })));
await t('recipient reads it', assertSucceeds(getDoc(d(me, 'copies/u1/items/c1'))));
await t('recipient deletes it', assertSucceeds(deleteDoc(d(me, 'copies/u1/items/c1'))));

// Diagram suggestions from your own AI assistant (suggest_diagram_change): only you write and read them.
const sug = { fromUid: 'u1', fromEmail: '', fromDisplayName: 'Claude', kind: 'diagram', docId: 'd1', docTitle: 'Plan', diagramId: 'g1', diagramTitle: 'Flow', xml: '<mxGraphModel/>', baseSig: '1:a', summary: 'Renamed a box.', createdAt: 1 };
await t('your assistant suggests a change', assertSucceeds(setDoc(d(me, 'suggestions/u1/items/s1'), sug)));
await t('someone else cannot suggest into your inbox', assertFails(setDoc(d(other, 'suggestions/u1/items/s2'), { ...sug, fromUid: 'u2' })));
await t('suggestion claiming another sender refused', assertFails(setDoc(d(me, 'suggestions/u1/items/s3'), { ...sug, fromUid: 'u2' })));
await t('suggestion with an extra field refused', assertFails(setDoc(d(me, 'suggestions/u1/items/s4'), { ...sug, extra: 1 })));
await t('suggestion of another kind refused', assertFails(setDoc(d(me, 'suggestions/u1/items/s5'), { ...sug, kind: 'doc' })));
await t('suggestion over 300k refused', assertFails(setDoc(d(me, 'suggestions/u1/items/s6'), { ...sug, xml: 'x'.repeat(300001) })));
await t('suggestion summary over 2000 refused', assertFails(setDoc(d(me, 'suggestions/u1/items/s7'), { ...sug, summary: 'x'.repeat(2001) })));
await t('a suggestion cannot be changed', assertFails(updateDoc(d(me, 'suggestions/u1/items/s1'), { xml: '<mxfile/>' })));
await t('someone else cannot read your suggestion', assertFails(getDoc(d(other, 'suggestions/u1/items/s1'))));
await t('you find your suggestions for a diagram', assertSucceeds(getDocs(query(collection(me, 'suggestions/u1/items'), where('diagramId', '==', 'g1')))));
await t('you read it', assertSucceeds(getDoc(d(me, 'suggestions/u1/items/s1'))));
await t('you delete it', assertSucceeds(deleteDoc(d(me, 'suggestions/u1/items/s1'))));
// Row suggestions (suggest_document_changes).
const rows = { fromUid: 'u1', fromEmail: '', fromDisplayName: 'Your AI assistant', kind: 'rows', docId: 'd1', rowsDocId: 'd1', docTitle: 'Plan', ops: '[{"op":"edit","row":"2","status":"confirmed"}]', count: 1, summary: 'Statuses', createdAt: 1 };
await t('your assistant suggests row changes', assertSucceeds(setDoc(d(me, 'suggestions/u1/items/r1'), rows)));
await t('someone else cannot suggest row changes into your inbox', assertFails(setDoc(d(other, 'suggestions/u1/items/r2'), { ...rows, fromUid: 'u2' })));
await t('row suggestion with an extra field refused', assertFails(setDoc(d(me, 'suggestions/u1/items/r3'), { ...rows, xml: '<mxfile/>' })));
await t('row suggestion over 400k refused', assertFails(setDoc(d(me, 'suggestions/u1/items/r4'), { ...rows, ops: 'x'.repeat(400001) })));
await t('row suggestion for another document id refused', assertFails(setDoc(d(me, 'suggestions/u1/items/r5'), { ...rows, rowsDocId: 'd2' })));
await t('diagram fields under kind rows refused', assertFails(setDoc(d(me, 'suggestions/u1/items/r6'), { ...rows, kind: 'diagram' })));
await t('you find your row suggestions for a document', assertSucceeds(getDocs(query(collection(me, 'suggestions/u1/items'), where('rowsDocId', '==', 'd1')))));
await t('you delete a row suggestion', assertSucceeds(deleteDoc(d(me, 'suggestions/u1/items/r1'))));

// Feedback: anyone files one (signed out too); only admins read, triage and delete.
await t('signed out files feedback', assertSucceeds(setDoc(d(anon, 'feedback/f1'), { kind: 'error', message: 'boom' })));
await t('empty message refused', assertFails(setDoc(d(anon, 'feedback/f2'), { kind: 'feedback', message: '' })));
await t('unknown kind refused', assertFails(setDoc(d(anon, 'feedback/f3'), { kind: 'spam', message: 'x' })));
await t('message of 6000 characters refused', assertFails(setDoc(d(anon, 'feedback/f4'), { kind: 'feedback', message: 'x'.repeat(6000) })));
await t('feedback as the app sends it', assertSucceeds(setDoc(d(anon, 'feedback/f5'), { kind: 'feedback', message: 'hi', email: null, uid: null, userAgent: 'UA', url: 'https://www.sakura-notes.com/', createdAt: 1 })));
await t('feedback cannot set status or priority', assertFails(setDoc(d(anon, 'feedback/f6'), { kind: 'feedback', message: 'hi', priority: '"><img src=x>' })));
await t('feedback cannot carry other fields', assertFails(setDoc(d(anon, 'feedback/f7'), { kind: 'feedback', message: 'hi', junk: 'x' })));
await t('feedback with an oversized address refused', assertFails(setDoc(d(anon, 'feedback/f8'), { kind: 'feedback', message: 'hi', url: 'x'.repeat(10001) })));
await t('a user cannot read feedback', assertFails(getDoc(d(me, 'feedback/f1'))));
await t('admin reads feedback', assertSucceeds(getDoc(d(admin, 'feedback/f1'))));
await t('admin triages status', assertSucceeds(updateDoc(d(admin, 'feedback/f1'), { status: 'done' })));
await t('admin cannot rewrite the message', assertFails(updateDoc(d(admin, 'feedback/f1'), { message: 'edited' })));
await t('a user cannot delete feedback', assertFails(deleteDoc(d(me, 'feedback/f1'))));
await t('admin deletes feedback', assertSucceeds(deleteDoc(d(admin, 'feedback/f1'))));

// Admins: existence check on your own entry only; no listing, no client writes.
await t('admin reads own admin entry', assertSucceeds(getDoc(d(admin, 'admins/adm'))));
await t('a user cannot read someone else\'s admin entry', assertFails(getDoc(d(me, 'admins/adm'))));
await t('nobody lists admins', assertFails(getDocs(collection(admin, 'admins'))));
await t('a user cannot make themselves admin', assertFails(setDoc(d(me, 'admins/u1'), {})));

console.log('ALL', ok);
await env.cleanup();
