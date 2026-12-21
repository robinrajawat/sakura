#!/usr/bin/env node
/**
 * Phase 2 (docs/architecture-plan.md) codegen: compiles a tested src/state/*.ts (or src/core/,
 * src/utils/) module to plain JS and splices it into a target HTML file (index.html or
 * hub.html — see each block's `targetFile`) between a pair of marker comments, replacing what
 * used to be hand-written code with output mechanically produced from tested source.
 *
 * The target file itself is UNCHANGED as a deployment artifact: still one file, still a classic
 * (non-module) <script>, still served exactly as before. Only how one clearly-marked block
 * within it is produced has changed — from "typed by hand" to "generated from src/, and
 * checked in CI to never silently drift from it again" (see --verify below).
 *
 * How a module reaches the classic script's shared scope: the compiled output keeps its
 * top-level `function`/`let`/`const` declarations exactly as tsc emits them (only the
 * `export ` keyword is stripped) and is spliced in-place, textually, into the SAME <script>
 * tag as the rest of that file — no import/export, no IIFE wrapper, no window.* indirection.
 * Because it's literally sharing the same script-level scope at runtime, it can reference
 * true ambient globals (currentUser, sharedDocMeta, el, loadFirestoreMods, ...) directly, and
 * the rest of the file can keep calling its exported functions (startPresenceTrackingIfShared,
 * stopPresenceTracking, ...) exactly as it always did — this is why every existing external
 * call site needed zero changes.
 *
 * index.html and hub.html are entirely SEPARATE runtime script scopes — a block targeting
 * hub.html can reuse the exact same `sourceFile` as a block targeting index.html (see
 * `hubGenerateId` below reusing generateId.ts) without any collision, since the two compiled
 * copies never coexist in the same <script> tag. Collision-checking is scoped per target file
 * accordingly (see `generate()` below).
 *
 * Usage:
 *   node scripts/generate-index-blocks.mjs           regenerate index.html and hub.html in place
 *   node scripts/generate-index-blocks.mjs --verify   exit 1 if regenerating would change either
 *                                                      file (used by CI)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const indexPath = path.join(repoRoot, 'index.html');
const hubPath = path.join(repoRoot, 'hub.html');
const TARGET_FILE_PATHS = { 'index.html': indexPath, 'hub.html': hubPath };

/**
 * One entry per generated block. Each block owns a contiguous region of index.html between
 * `GENERATED:<name>:START` and `GENERATED:<name>:END` marker comments, compiled from exactly
 * one source module, with a footer that wires the compiled functions up to real ambient
 * globals (see each block's `footer`).
 */
const BLOCKS = [
  {
    name: 'notifications',
    sourceFile: 'src/state/notifications.ts',
    testFile: 'tests/unit/notificationsState.test.ts',
    footer: `
// --- production wiring (also generated, not hand-written — see the header above) ---
// renderNotifList itself stays hand-written just below this block (see the file header on
// src/state/notifications.ts for why) — referenced here only as an injected callback.
initNotificationsState({
  getCurrentUser:()=>currentUser,
  loadFirestoreMods:()=>loadFirestoreMods(),
  getLocalStorage:()=>{ try{ return localStorage; }catch(e){ return null; } },
  getBadgeElement:()=>el('notif-badge'),
  getMenuElement:()=>el('notif-menu'),
  getToggleElement:()=>el('notif-toggle'),
  showToast:(msg)=>showToast(msg),
  renderNotifList:()=>renderNotifList(),
  onItemsChanged:()=>refreshSuggestionTargets(),
  now:()=>Date.now(),
  randomId:()=>Math.random().toString(36).slice(2,8)
});
bootLocalNotifications();
el('notif-clear-all-btn')?.addEventListener('click',e=>{ e.stopPropagation(); clearAllNotifications(); });
el('notif-toggle')?.addEventListener('click',e=>{ e.stopPropagation(); el('export-menu')?.classList.remove('open'); el('appbar-more-menu')?.classList.remove('open'); el('account-menu')?.classList.remove('open'); toggleNotifMenu(); });
document.addEventListener('click',e=>{ if(isNotifMenuOpen()&&!e.target.closest('#notif-wrap'))toggleNotifMenu(false); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&isNotifMenuOpen()){ e.preventDefault(); toggleNotifMenu(false); } });
`.trim()
  },
  {
    name: 'admin',
    sourceFile: 'src/state/admin.ts',
    testFile: 'tests/unit/adminState.test.ts',
    footer: `
// --- production wiring (also generated, not hand-written — see the header above) ---
initAdminState({
  loadFirestoreMods:()=>loadFirestoreMods(),
  getAdminSectionElement:()=>el('settings-section-account-admin'),
  getAdminRailButtonElement:()=>el('settings-rail-admin-btn'),
  closeFeedbackInboxModal:()=>closeFeedbackInboxModal()
});
`.trim()
  },
  {
    name: 'vault',
    sourceFile: 'src/state/vault.ts',
    testFile: 'tests/unit/vaultState.test.ts',
    footer: `
// --- production wiring (also generated, not hand-written — see the header above) ---
initVaultState({
  getLocalStorage:()=>{ try{ return localStorage; }catch(e){ return null; } }
});
`.trim()
  },
  {
    name: 'nodeQueries',
    sourceFile: 'src/core/nodeQueries.ts',
    testFile: 'tests/unit/nodeQueries.test.ts',
    // No production wiring needed — these are pure functions (no ambient-global side effects
    // to initialize), unlike the Phase 2 state modules above. Every call site elsewhere in
    // index.html was updated in the same commit that wired this block in, to pass the
    // now-required explicit arguments (nodes, collapsedIds, treeIndentWidth,
    // sectionMarkersDepthZero, selectAllMode, multiSelectedIds, selectedId as applicable per
    // function) instead of relying on this block's functions reading those as ambient globals.
    footer: ''
  },
  {
    name: 'contextMenu',
    sourceFile: 'src/ui/contextMenu.ts',
    testFile: 'tests/unit/contextMenu.test.ts',
    // The app's menu system, moved unchanged. Its state lets and functions share index.html's script
    // scope, so the ~200 existing callers and reads of _sbContextEl keep working.
    footer: ''
  },
  {
    name: 'dialogs',
    sourceFile: 'src/ui/dialogs.ts',
    testFile: 'tests/unit/dialogs.test.ts',
    // The dialog engine (sakuraConfirm/sakuraPrompt and the shared modal box), moved unchanged.
    // Spliced where it used to be: its backdrop listeners run at start-up, after #sakura-modal-overlay exists.
    footer: ''
  },
  {
    name: 'phoneLayout',
    sourceFile: 'src/ui/phoneLayout.ts',
    testFile: 'tests/unit/phoneLayout.test.ts',
    // docs/mobile-plan.md: the one phone/desktop switch. Spliced into the first <head> script, so
    // html.phone is set before the first paint and follows the window when it is resized across 768px.
    footer: "syncPhoneLayoutClass();\ntry { window.matchMedia(PHONE_LAYOUT_QUERY).addEventListener('change', () => syncPhoneLayoutClass()); } catch (e) {}\n"
  },
  {
    name: 'phoneDrawer',
    sourceFile: 'src/ui/phoneDrawer.ts',
    testFile: 'tests/unit/phoneDrawer.test.ts',
    // docs/mobile-plan.md, phase 1: the phone's ☰ drawer. Spliced just before toggleDocumentsPanel,
    // which closes it on a phone instead of changing the desktop's sidebar setting.
    footer: ''
  },
  {
    name: 'pinchZoom',
    sourceFile: 'src/ui/pinchZoom.ts',
    testFile: 'tests/unit/pinchZoom.test.ts',
    // docs/mobile-plan.md, phase 2: two-finger pinch and double-tap in the diagram viewer. Spliced
    // just before _dvEnsure, which wires it.
    footer: ''
  },
  {
    name: 'phoneEditing',
    sourceFile: 'src/ui/phoneEditing.ts',
    testFile: 'tests/unit/phoneEditing.test.ts',
    // docs/mobile-plan.md, phase 3: keyboard inset and long-press for the phone's row toolbar and
    // row menu, wired right after it next to the phone drawer.
    footer: ''
  },
  {
    name: 'svgScheme',
    sourceFile: 'src/utils/svgScheme.ts',
    testFile: 'tests/unit/svgScheme.test.ts',
    // Diagram pictures follow the app's Light/Dark, not the device's. Spliced before openDiagramViewer.
    footer: ''
  },
  {
    name: 'threadDrafts',
    sourceFile: 'src/utils/threadDrafts.ts',
    testFile: 'tests/unit/threadDrafts.test.ts',
    // Unsent thread replies are saved on the device and synced to the account. Spliced just before
    // the thread reply box's state, which keeps its drafts through these helpers.
    footer: ''
  },
  {
    name: 'threadMerge',
    sourceFile: 'src/state/threadMerge.ts',
    testFile: 'tests/unit/threadMerge.test.ts',
    // Two devices' copies collided: thread entries are merged by id into the kept copy, with
    // deletion records. Spliced after threadDrafts; called from resolveDocPushConflict and
    // applyIncomingDocData.
    footer: ''
  },
  {
    name: 'pictureRefs',
    sourceFile: 'src/utils/pictureRefs.ts',
    testFile: 'tests/unit/pictureRefs.test.ts',
    // Big pictures stored apart from their document, with a reference in its place. Spliced just
    // before docSyncSignature; the storing and fetching around it is hand-written next to it.
    footer: ''
  },
  {
    name: 'versionChunks',
    sourceFile: 'src/utils/versionChunks.ts',
    testFile: 'tests/unit/versionChunks.test.ts',
    // How a version is stored in the account, split when it's over one record's size. Spliced just
    // before pushDocVersionsToCloud.
    footer: ''
  },
  {
    name: 'docMerge',
    sourceFile: 'src/state/docMerge.ts',
    testFile: 'tests/unit/docMerge.test.ts',
    // Row-level merge of two devices' copies of a document. Spliced just before resolveDocPushConflict.
    footer: ''
  },
  {
    name: 'versionSummary',
    sourceFile: 'src/utils/versionSummary.ts',
    testFile: 'tests/unit/versionSummary.test.ts',
    // What Version history says about each version (what changed, which device, when). Spliced just
    // before openVersionHistory.
    footer: ''
  },
  {
    name: 'fieldGuard',
    sourceFile: 'src/ui/fieldGuard.ts',
    testFile: 'tests/unit/fieldGuard.test.ts',
    // The title and author only change through the app or the person (iPhone Safari lost a title).
    // Spliced just before saveToStorage, which checks both before every save.
    footer: ''
  },
  {
    name: 'toasts',
    sourceFile: 'src/ui/toasts.ts',
    testFile: 'tests/unit/toasts.test.ts',
    // showToast/showActionToast, moved unchanged. Spliced where they were: the Ctrl/Cmd+Z listener for
    // an Undo toast is registered at start-up in the same order as before.
    footer: ''
  },
  {
    name: 'todoFormat',
    sourceFile: 'src/core/todoFormat.ts',
    testFile: 'tests/unit/todoFormat.test.ts',
    // The To-Dos panel's pure helpers (dates, repeat labels, links, search), moved unchanged out of
    // the panel's closure; spliced just above it.
    footer: ''
  },
  {
    name: 'placePopover',
    sourceFile: 'src/ui/placePopover.ts',
    testFile: 'tests/unit/placePopover.test.ts',
    // Pure function; every popover calls it with its anchor's and its own measured size.
    footer: ''
  },
  {
    name: 'popoverDismiss',
    sourceFile: 'src/ui/popoverDismiss.ts',
    testFile: 'tests/unit/popoverDismiss.test.ts',
    // Each anchored popover calls it once at start-up, then .opened(trigger) when it opens.
    footer: ''
  },
  {
    name: 'escapeHtml',
    sourceFile: 'src/utils/escapeHtml.ts',
    testFile: 'tests/unit/escapeHtml.test.ts',
    // The exported name is `escapeHtml`, but index.html's ~231 real call sites all call the
    // original short name `esc(...)`. Rather than touch every call site for a pure rename,
    // this footer adds a thin wrapper preserving the old name — the same
    // "same-shaped getter when a rename is otherwise wanted" pattern the architecture doc
    // describes for Phase 2 (e.g. isPresenceTrackingDocId()). Zero call sites changed.
    footer: 'function esc(value){return escapeHtml(value);}'
  },
  {
    name: 'generateId',
    sourceFile: 'src/utils/generateId.ts',
    testFile: 'tests/unit/generateId.test.ts',
    // generateId(prefix, randomSuffixLength=5) unifies three near-identical hand-written
    // copies. genDocId's call sites live right where this block splices in, so it gets its
    // wrapper here; genTemplateId and mnUid live elsewhere in index.html and were hand-edited
    // in the same commit to delegate to this generated function too (genTemplateId(){return
    // generateId('t')}, mnUid(){return generateId('mn',6)}) — trivial one-line bodies, not
    // worth their own generated blocks, but no longer duplicating the id-generation logic.
    // Zero call sites of any of the three changed.
    footer: `function genDocId(){return generateId('d');}`
  },
  {
    name: 'formatRelativeTime',
    sourceFile: 'src/utils/formatRelativeTime.ts',
    testFile: 'tests/unit/formatRelativeTime.test.ts',
    // Name and signature both match the original exactly (the added `now` parameter is
    // optional, defaulting to Date.now() — every real call site still passes one argument).
    // Zero call sites changed, no wrapper needed.
    footer: ''
  },
  {
    name: 'stripSemanticMarkers',
    sourceFile: 'src/utils/stripSemanticMarkers.ts',
    testFile: 'tests/unit/stripSemanticMarkers.test.ts',
    // Exports stripSemanticMarkers(text) and getNodePlainText(node) — both names and
    // signatures match the originals exactly. Zero call sites changed, no wrapper needed.
    footer: ''
  },
  {
    name: 'rowMarks',
    sourceFile: 'src/utils/rowMarks.ts',
    testFile: 'tests/unit/rowMarks.test.ts',
    // Formatting on part of a row (node.marks beside the plain node.text). New functions, no
    // originals to match; called from the editor, renderLabel and the PDF row renderer.
    footer: ''
  },
  {
    name: 'listNumbers',
    sourceFile: 'src/utils/listNumbers.ts',
    testFile: 'tests/unit/listNumbers.test.ts',
    // Numbered lists (a row's `numberedItem` makes it a numbered row). New functions, called
    // from the editor render, the PDF, the exports and Markdown import.
    footer: ''
  },
  {
    name: 'pastedColours',
    sourceFile: 'src/utils/pastedColours.ts',
    testFile: 'tests/unit/pastedColours.test.ts',
    // Drops colours pasted rich text brought with it (black text, blue links) so it reads in both
    // themes. New function, called from sakuraSanitizeRichHtml and normalizeNode.
    footer: ''
  },
  {
    name: 'versionHistory',
    sourceFile: 'src/utils/versionHistory.ts',
    testFile: 'tests/unit/versionHistory.test.ts',
    // Which versions to keep (spread over time), merging two devices' To-Dos version lists, and
    // spotting a save that removes a lot at once. New functions, called from the document and
    // To-Dos version history code.
    footer: ''
  },
  {
    name: 'computeOutlineNumbers',
    sourceFile: 'src/utils/computeOutlineNumbers.ts',
    testFile: 'tests/unit/computeOutlineNumbers.test.ts',
    // Exports computeOutlineNumbers(list, outlineNumbering) — gained a required explicit
    // outlineNumbering parameter in place of an implicit global read (no default, same
    // reasoning as nodeQueries.ts's sectionMarkersDepthZero: no universally-correct default
    // for a user preference). This block was originally named serializeMarkdown and also
    // exported serializeMarkdown(); that function was removed once its last caller (To-Dos
    // "Extract action items") went.
    footer: ''
  },
  {
    name: 'aiProviders',
    sourceFile: 'src/state/aiProviders.ts',
    testFile: 'tests/unit/aiProvidersState.test.ts',
    footer: `
// --- production wiring (also generated, not hand-written — see the header above) ---
// Real ambient global, referenced directly since this code shares the classic script's own
// scope at runtime: localStorage.
initAiProvidersState({
  getLocalStorage:()=>{ try{ return localStorage; }catch(e){ return null; } }
});
`.trim()
  },
  {
    name: 'diagramAnchor',
    sourceFile: 'src/state/diagramAnchor.ts',
    testFile: 'tests/unit/diagramAnchor.test.ts',
    // No production wiring needed — pure functions (reorderDiagramsCore mutates the diagrams
    // array passed to it, same convention as nodeMutations.ts's own in-place-
    // mutation pattern; no DOM/undo-stack/render side effects). The four real call sites
    // (diagramAnchorLabel/reorderDiagramRow/diagramIsOrphaned/diagramNeedsAttention wrapper
    // bodies in index.html) were updated in the same commit that wired this block in.
    footer: ''
  },
  {
    name: 'nodeSearch',
    sourceFile: 'src/core/nodeSearch.ts',
    testFile: 'tests/unit/nodeSearch.test.ts',
    // No production wiring needed — pure functions, no DOM/undo-stack/render side effects. The
    // one real call site (computeSearchMatches's own wrapper body in index.html) was updated in
    // the same commit that wired this block in.
    footer: ''
  },
  {
    name: 'nodeSelection',
    sourceFile: 'src/core/nodeSelection.ts',
    testFile: 'tests/unit/nodeSelection.test.ts',
    // No production wiring needed — these are pure functions (rebuildParentIdsCore mutates the
    // `nodes` array passed to it, same as nodeMutations.ts's own convention; no DOM/undo-stack/
    // render side effects). The three real call sites (getSelectedIds/getSelectionRootIndexes/
    // rebuildParentIds wrapper bodies in index.html) were updated in the same commit that wired
    // this block in.
    footer: ''
  },
  {
    name: 'nodeMutations',
    sourceFile: 'src/core/nodeMutations.ts',
    testFile: 'tests/unit/nodeMutations.test.ts',
    // No production wiring needed — these are pure functions (beyond mutating the nodes array
    // itself; no DOM/undo-stack/render side effects), same reasoning as nodeQueries.ts. Both
    // real call sites (indentSelected/outdentSelected's own bodies) were updated in the same
    // commit that wired this block in.
    footer: ''
  },
  {
    // Export domain — first slice. Pure once traced: every function it calls is already a
    // generated ambient global (buildPrefix/hasLaterSiblingAtDepth from nodeQueries.ts,
    // computeOutlineNumbers from computeOutlineNumbers.ts, getNodePlainText from
    // stripSemanticMarkers.ts). treeIndentWidth/hideTreeLines promoted to explicit required
    // params, same reasoning computeOutlineNumbers's own header established for
    // outlineNumbering. serializeTreeTextWithNotes stays hand-written (DOM-dependent via
    // stripHtmlToText) — see this module's own header.
    name: 'serializeTreeText',
    sourceFile: 'src/utils/serializeTreeText.ts',
    testFile: 'tests/unit/serializeTreeText.test.ts',
    // No production wiring needed — pure function, no DOM/side effects. Its real call site
    // (copyNodesToClipboard, the Ctrl/Cmd+C node copy) calls the hand-written serializeTreeText
    // wrapper, which just forwards to serializeTreeTextCore with treeIndentWidth/hideTreeLines
    // passed explicitly.
    footer: ''
  },
  {
    // Export domain — second slice. serializeOpml/nodesToOutlineXml turned out pure once
    // traced: getMeta() (DOM) and new Date() (impure) promoted to explicit params (title,
    // dateCreated — the latter with an injectable-clock default matching
    // formatRelativeTime.ts's established pattern), the include-notes flag promoted the same
    // way treeIndentWidth/hideTreeLines were for serializeTreeText.
    name: 'serializeOpml',
    sourceFile: 'src/utils/serializeOpml.ts',
    testFile: 'tests/unit/serializeOpml.test.ts',
    // No production wiring needed — pure functions, no DOM/side effects. The one real call site
    // (serializeOpml wrapper body, called from exportOpml) was updated in the same commit that
    // wired this block in.
    footer: ''
  },
  {
    // A document arriving in the inbox (Send a copy, an AI assistant's draft): cleaned and repaired
    // before it can become a document; one document id per inbox item (owner 2026-11-25).
    name: 'receivedCopy',
    sourceFile: 'src/utils/receivedCopy.ts',
    testFile: 'tests/unit/receivedCopy.test.ts',
    footer: ''
  },
  {
    // A diagram drawing's fingerprint (owner 2026-12-15): shared with the Worker's diagram suggestions.
    name: 'diagramSig',
    sourceFile: 'src/utils/diagramSig.ts',
    testFile: 'tests/unit/diagramSig.test.ts',
    footer: ''
  },
  {
    // Diagram starters (owner 2026-12-17): Add diagram… offers a blank diagram or a finished
    // example by category (Process, Software, Cloud, SAP, Project & delivery), and the shape
    // libraries the editor lists. index.html's openDiagramStartMenu shows them.
    name: 'diagramStarters',
    sourceFile: 'src/utils/diagramStarters.ts',
    testFile: 'tests/unit/diagramStarters.test.ts',
    footer: ''
  },
  {
    // "Show as" hints in Markdown (owner 2026-12-15): `<!-- show as: Cards -->` above a table.
    // Read by Markdown import (and AI drafts), written by Markdown export.
    name: 'tableDisplayHint',
    sourceFile: 'src/utils/tableDisplayHint.ts',
    testFile: 'tests/unit/tableDisplayHint.test.ts',
    footer: ''
  },
  {
    // Markdown import (owner 2026-11-19, docs/markdown-plan.md): pure parser. importMarkdownText in
    // index.html turns its rows into nodes and sanitizes every note and table, like OPML.
    name: 'markdownImport',
    sourceFile: 'src/utils/markdownImport.ts',
    testFile: 'tests/unit/markdownImport.test.ts',
    footer: ''
  },
  {
    // Markdown export (same spec): exportMarkdown in index.html gathers rows, notes (via
    // DOMParser), tables and mentions, then calls mdSerializeDocument.
    name: 'markdownExport',
    sourceFile: 'src/utils/markdownExport.ts',
    testFile: 'tests/unit/markdownExport.test.ts',
    footer: ''
  },
  {
    // Document suggestions from AI assistants (suggest_document_changes): checking an assistant's
    // row operations, the review list and applying the ticked ones. Shared with the Worker.
    // index.html's openRowsSuggestion / applyRowsSuggestion draw and apply it.
    name: 'rowSuggest',
    sourceFile: 'src/utils/rowSuggest.ts',
    testFile: 'tests/unit/rowSuggest.test.ts',
    footer: ''
  },
  {
    // Pasted formatted text keeps its structure (owner 2026-11-19): structuredPasteRows in
    // index.html parses the clipboard HTML inertly, calls readClipboardStructure, and sanitizes tables.
    name: 'clipboardStructure',
    sourceFile: 'src/utils/clipboardStructure.ts',
    testFile: 'tests/unit/clipboardStructure.test.ts',
    footer: ''
  },
  {
    // Export domain — third slice. serializeClipboardHtml and its color/parsing helpers
    // (getClipboardExportColors, depthTextColor, soften, parseStyledTextForClipboard) turned
    // out to have zero DOM dependency once traced — an earlier status note wrongly lumped this
    // together with serializeTreeTextWithNotes as DOM-dependent. Feeds the text/html half of the
    // Ctrl/Cmd+C node copy (copyNodesToClipboard).
    name: 'serializeClipboardHtml',
    sourceFile: 'src/utils/serializeClipboardHtml.ts',
    testFile: 'tests/unit/serializeClipboardHtml.test.ts',
    // No production wiring needed — pure functions, no DOM/side effects. The hand-written
    // wrappers in index.html (getClipboardExportColors/parseStyledTextForClipboard/
    // serializeClipboardHtml) forward to the Core functions.
    footer: ''
  },
  {
    // Sync subsystem — Phase 4, first slice. The shared "should this incoming cloud update
    // actually be applied" decision predicate, duplicated three times across
    // applyIncomingDocData/applyIncomingTemplateData/applyIncomingMetaData with one real,
    // preserved behavioral difference (whether a missing local record bypasses the staleness
    // check). Everything else in those three functions — storage writes, cross-tab banners,
    // collaborator notifications, IndexedDB-vs-localStorage branching — stays hand-written.
    name: 'syncApply',
    sourceFile: 'src/state/syncApply.ts',
    testFile: 'tests/unit/syncApply.test.ts',
    // No production wiring needed — pure function, no DOM/side effects. All three real call
    // sites (the decision fragment inside applyIncomingDocData/applyIncomingTemplateData/
    // applyIncomingMetaData) were updated in the same commit that wired this block in.
    footer: ''
  },
  {
    // Sync subsystem — Phase 4, second slice. `pullAndMergeFromCloud`'s two near-identical
    // "which local ids does the cloud not have" loops (docs, templates) — real duplication, same
    // shape as syncApply.ts's own rationale. Everything else in both loops (queueSync,
    // pushedUpCount, the docsFetchOk/tplFetchOk/justRestored gating) stays hand-written.
    name: 'syncReconcile',
    sourceFile: 'src/state/syncReconcile.ts',
    testFile: 'tests/unit/syncReconcile.test.ts',
    // No production wiring needed — pure function, no DOM/side effects. Both real call sites
    // (the docs loop and the templates loop inside pullAndMergeFromCloud) were updated in the
    // same commit that wired this block in.
    footer: ''
  },  {
    // Cloud-first Phase 1 (docs/cloud-first-plan.md): may a push replace the cloud copy?
    // Pure; called from pushDocToCloud, applyIncomingDocData and resolveDocPushConflict.
    name: 'docRev',
    sourceFile: 'src/state/docRev.ts',
    testFile: 'tests/unit/docRev.test.ts',
    footer: ''
  },  {
    // Three-way merge of synced lists/settings (folders, document list/order/folders, prefs,
    // To-Dos): both devices' changes are kept. Pure; called from applyIncomingMetaData and
    // pushMetaToCloud.
    name: 'metaMerge',
    sourceFile: 'src/state/metaMerge.ts',
    testFile: 'tests/unit/metaMerge.test.ts',
    footer: ''
  },  {
    // Download PDF: trims the server copy's CSS to the rules the printed page can use, keeping
    // each kept rule's original text. Pure; called from trimPrintCopyCss.
    name: 'cssTrim',
    sourceFile: 'src/utils/cssTrim.ts',
    testFile: 'tests/unit/cssTrim.test.ts',
    footer: ''
  },



  {
    // node.images (screenshots as per-node objects) -- pure decisions only: normalization of the
    // stored array, copy-with-new-ids, downscale sizing, animated-GIF detection, encode choice,
    // data-URL sizing, and the markup editor's annotation model (validation/clamping, moving,
    // arrowhead geometry, SVG markup for the viewer/thumbnail/PDF overlays). Canvas/decoding/DOM migration stay hand-written next to normalizeNode in
    // index.html. No production wiring needed -- pure functions.
    name: 'nodeImages',
    sourceFile: 'src/utils/nodeImages.ts',
    testFile: 'tests/unit/nodeImages.test.ts',
    footer: ''
  },
  {
    // Table editing (node.tables objects) -- pure decisions only: number/date parsing of cell text,
    // the row order "Sort by this column" produces, whether a column is numeric (auto right-align),
    // stored alignment values, and parsing a spreadsheet range (tab-separated) pasted into a table.
    // Moving <tr>/<td> elements and reading pasted HTML tables stay hand-written in index.html next
    // to buildTableEditItems. No production wiring needed -- pure functions.
    name: 'tableData',
    sourceFile: 'src/utils/tableData.ts',
    testFile: 'tests/unit/tableData.test.ts',
    footer: ''
  },
  {
    // Charts and Cards of featured tables -- pure decisions only: round value-axis ticks, axis
    // number formatting (thousands separators, M/B), balanced Cards grid columns, and a Cards
    // "change" cell's direction. The SVG/HTML builders stay hand-written in index.html next to
    // renderTableChartSvg. No production wiring needed -- pure functions.
    name: 'chartFormat',
    sourceFile: 'src/utils/chartFormat.ts',
    testFile: 'tests/unit/chartFormat.test.ts',
    footer: ''
  },
  {
    // Table column types (cell menu -> Column type) -- pure parts only: type names, offered
    // currencies, currency formatting and how a picked date is written. The menu, pickers and
    // render-time effects stay hand-written in index.html next to tableColumnAlign.
    name: 'columnType',
    sourceFile: 'src/utils/columnType.ts',
    testFile: 'tests/unit/columnType.test.ts',
    footer: ''
  },
  {
    // Which displays fit a table (Show as ›) -- pure rules on the table's cell text, so far for
    // Cards: column/row counts, numbers in the value column, a real change column. index.html's
    // tableTextGrid turns a <table> into the grid these take. No production wiring needed.
    name: 'tableDisplay',
    sourceFile: 'src/utils/tableDisplay.ts',
    testFile: 'tests/unit/tableDisplay.test.ts',
    footer: ''
  },
  {
    // Gantt (Show as › Timeline › Gantt): which columns hold task, start, end or duration, each
    // bar's place on the shared time axis, axis ticks and today's place. index.html's
    // renderGanttHtml draws the bars. No production wiring needed -- pure functions.
    name: 'gantt',
    sourceFile: 'src/utils/gantt.ts',
    testFile: 'tests/unit/gantt.test.ts',
    footer: ''
  },
  {
    // Matrix (Show as › Compare & decide › Matrix): which columns hold short repeated values (RACI
    // letters, High/Medium/Low, Yes/No, labels) and the colour and legend meaning of each value.
    // index.html's renderMatrixHtml tints the cells. No production wiring needed -- pure functions.
    name: 'matrix',
    sourceFile: 'src/utils/matrix.ts',
    testFile: 'tests/unit/matrix.test.ts',
    footer: ''
  },
  {
    // Register (Show as › Cards & records › Register): which rows are group headings and which
    // columns are the ID, title, main text and notes. index.html's renderRegisterHtml draws it.
    // No production wiring needed -- pure functions.
    name: 'register',
    sourceFile: 'src/utils/register.ts',
    testFile: 'tests/unit/register.test.ts',
    footer: ''
  },
  {
    // Quadrant (Show as › Compare & decide › Quadrant): a 2×2 from four list columns (a SWOT) or
    // from an item column placed by two High/Low or number columns (impact/effort). index.html's
    // renderQuadrantHtml draws the grid. No production wiring needed -- pure functions.
    name: 'quadrant',
    sourceFile: 'src/utils/quadrant.ts',
    testFile: 'tests/unit/quadrant.test.ts',
    footer: ''
  },
  {
    // API request tables (Field | Value shown as a request card): reading the cells as a request,
    // the full URL, pretty JSON and Copy as cURL. index.html's renderApiRequestHtml draws the card.
    name: 'apiRequest',
    sourceFile: 'src/utils/apiRequest.ts',
    testFile: 'tests/unit/apiRequest.test.ts',
    footer: ''
  },
  {
    // One API request as a Postman v2.1 collection file (the card's Export this request). No
    // collection import or document-wide export (owner). Uses apiRequest's ApiRequest type.
    name: 'postmanCollection',
    sourceFile: 'src/utils/postmanCollection.ts',
    testFile: 'tests/unit/postmanCollection.test.ts',
    footer: ''
  },
  {
    // Remark and Q&A status (open / resolved / answered / won't answer) -- pure parts only: an
    // item's state, the toolbar's open counts, which nodes a status filter shows, and the PDF's
    // "Open items" grouping. Buttons, pills, the filter and the PDF markup stay hand-written in
    // index.html next to the inline remark/Q&A rendering. No production wiring needed.
    name: 'discussionStatus',
    sourceFile: 'src/utils/discussionStatus.ts',
    testFile: 'tests/unit/discussionStatus.test.ts',
    footer: ''
  },
  {
    // The To-Do data model (task fields, migration of older lists, which section a task shows
    // in). Shared with the mobile Hub (hubTodoModel below) so both write the same shape.
    name: 'todoModel',
    sourceFile: 'src/utils/todoModel.ts',
    testFile: 'tests/unit/todoModel.test.ts',
    footer: ''
  },
  {
    // Deleting rows: what goes with them (notes, tables, images, Q&A, remarks, diagrams) and the
    // confirmation wording, split into what Undo restores and what it can't (diagrams). Counting
    // and removing stay hand-written in index.html next to confirmDeleteIfNeeded.
    name: 'deleteImpact',
    sourceFile: 'src/utils/deleteImpact.ts',
    testFile: 'tests/unit/deleteImpact.test.ts',
    footer: ''
  },
  {
    // What a loading screen shows after a given wait (nothing, placeholder shapes, "taking
    // longer", Retry; offline straight away). Spliced just before setDocContentPendingLock, the
    // document placeholder that uses it. No production wiring needed -- pure functions.
    name: 'loadingStage',
    sourceFile: 'src/utils/loadingStage.ts',
    testFile: 'tests/unit/loadingStage.test.ts',
    footer: ''
  }
];

/**
 * Stylesheets: each <style> block's text lives in src/styles/<page>/*.css and is copied in, in
 * the order listed, between `GENERATED:<name>:START`/`END` comments inside that <style> tag.
 * Plain concatenation, nothing compiled, so the page gets exactly the CSS the files hold. Order
 * matters (later rules win), so a new file goes in the list where its rules belong. Every .css
 * file under src/styles/ must be listed exactly once (checked below), except src/styles/shared/,
 * which holds rules both pages use and is listed once per page.
 */
// Third-party code copied in as-is (the app is one file, so there is no bundler and no CDN script).
// The exact version is pinned in package.json; `generate:verify` fails if the copy in the page
// differs from node_modules, so an upgrade is: bump the version, `npm install`, `npm run generate`.
const VENDOR_BLOCKS = [
  // HTML cleaning for notes, tables and threads (owner, 2026-11-03: replaces the hand-written
  // cleaner's parsing; see sakuraSanitizeRichHtml). License: MPL-2.0 OR Apache-2.0.
  { name: 'dompurify', vendorFile: 'dompurify/dist/purify.min.js' }
];
function readVendorBlock(block) {
  const require = createRequire(import.meta.url);
  const file = require.resolve(block.vendorFile);
  return readFileSync(file, 'utf8').replace(/\n?\/\/# sourceMappingURL=.*\s*$/, '').trimEnd() + '\n';
}

const STYLE_BLOCKS = [
  {
    name: 'css-presetup',
    targetFile: 'index.html',
    styleFiles: ['src/styles/index/presetup.css']
  },
  {
    name: 'css-app',
    targetFile: 'index.html',
    styleFiles: [
      'base', 'feature-activation', 'modal', 'welcome', 'settings-help-layout', 'fold',
      'outline-numbering', 'search-bar', 'action-bar', 'documents-menu', 'drag-drop',
      'context-menu', 'sidebar', '../shared/table-display', 'sidebar-objects', 'tags', 'guided-tour',
      'preview', 'pasted-image', 'settings-help-rail', 'pdf-export-overlay', 'calm-layout'
    ].map((n) => path.posix.normalize(`src/styles/index/${n}.css`))
  },
  {
    name: 'css-todos',
    targetFile: 'index.html',
    styleFiles: ['src/styles/index/todos-panel.css', 'src/styles/index/hub-dock.css']
  },
  {
    // Touch screens at any width (an iPad): no hover, a finger, an on-screen keyboard. Every rule sits
    // in the touch @media query (docs/mobile-plan.md, "Touch and the on-screen keyboard").
    name: 'css-touch',
    targetFile: 'index.html',
    styleFiles: ['src/styles/index/touch.css']
  },
  {
    // Last, so phone rules win ties. Every rule sits in the phone @media query (docs/mobile-plan.md).
    name: 'css-phone',
    targetFile: 'index.html',
    styleFiles: ['src/styles/index/phone.css']
  },
];

function readStyleBlock(block) {
  return block.styleFiles.map((f) => readFileSync(path.join(repoRoot, f), 'utf8')).join('');
}

function checkStyleFilesListed() {
  const listed = STYLE_BLOCKS.flatMap((b) => b.styleFiles);
  const dupes = listed.filter((f, i) => listed.indexOf(f) !== i && !f.startsWith('src/styles/shared/'));
  if (dupes.length) throw new Error(`Stylesheet listed twice in STYLE_BLOCKS: ${dupes.join(', ')}`);
  const onDisk = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir)) {
      const full = path.join(dir, e);
      if (statSync(full).isDirectory()) walk(full);
      else if (e.endsWith('.css')) onDisk.push(path.relative(repoRoot, full).split(path.sep).join('/'));
    }
  };
  walk(path.join(repoRoot, 'src/styles'));
  const missing = onDisk.filter((f) => !listed.includes(f));
  if (missing.length) throw new Error(`Stylesheet not listed in STYLE_BLOCKS (so never reaches the page): ${missing.join(', ')}`);
}

function findFileRecursive(dir, targetName) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      const found = findFileRecursive(full, targetName);
      if (found) return found;
    } else if (entry === targetName) {
      return full;
    }
  }
  return null;
}

function compileToPlainJs(sourceFile) {
  const tmpDir = mkdtempSync(path.join(tmpdir(), 'sakura-codegen-'));
  try {
    execFileSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      [
        'tsc',
        path.join(repoRoot, sourceFile),
        '--outDir', tmpDir,
        '--target', 'ES2020',
        '--module', 'ESNext',
        '--moduleResolution', 'Bundler',
        '--lib', 'ES2020,DOM',
        '--skipLibCheck',
        '--strict', 'true'
      ],
      { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] }
    );
    // tsc places the output flat in tmpDir only when the source file has no imports at all
    // (true for every Phase 2 state module). nodeQueries.ts has a `import type` reference to
    // computeOutlineNumbers.ts — fully erased from the emitted JS (verified: no import statement
    // in output), but its presence makes tsc infer a shared rootDir across both files, so the
    // output lands at <tmpDir>/core/nodeQueries.js, mirroring the source's path under src/,
    // rather than flat. Search for it instead of assuming the flat path.
    const targetName = path.basename(sourceFile).replace(/\.ts$/, '.js');
    const outFile = findFileRecursive(tmpDir, targetName);
    if (!outFile) {
      throw new Error(`Could not find compiled output "${targetName}" anywhere under ${tmpDir}`);
    }
    const compiled = readFileSync(outFile, 'utf8');
    // Two post-processing steps, both safe specifically because every generated block shares
    // ONE script scope with every other block and the rest of index.html at runtime (see the
    // file header) — there is no real module graph here, so anything a real ES module system
    // would need an import for is already available as a bare global once the block that
    // declares it is spliced in, regardless of which physical block appears first (function
    // declarations hoist within the shared script anyway).
    //   1. Strip the `export ` keyword from top-level declarations.
    //   2. Strip any surviving `import ... from '...';` lines. TS erases `import type` entirely
    //      (verified for nodeQueries.ts's reference to computeOutlineNumbers.ts's types), but a
    //      genuine VALUE import — like the former serializeMarkdown.ts's `import { getNodePlainText } from
    //      './stripSemanticMarkers'` — survives compilation as a literal top-level `import`
    //      statement. Spliced into the classic (non-module) script, that's a syntax error that
    //      silently kills the ENTIRE script block (not just this one function) — the actual
    //      cause of a real regression caught during this cutover (esc/genDocId/every other
    //      generated function all went undefined at once, because the whole script never ran).
    //      Stripping the import line is correct: getNodePlainText is already declared as a
    //      bare top-level function by the time this code runs, exactly the "no imports, no
    //      re-exports" constraint the Phase 2 module header comments describe — this file just
    //      wasn't fully consistent with its own stated constraint. TS already fully erases
    //      `interface`/`type` declarations from JS output, so there's nothing to do about those.
    return compiled
      .replace(/^export (?=(?:async function|function|const)\b)/gm, '')
      .replace(/^import\s.*$\n?/gm, '');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

function buildGeneratedBlock(block, compiled) {
  if (block.vendorFile) {
    const start = `/* GENERATED:${block.name}:START — DO NOT EDIT BY HAND. Copied from node_modules/${block.vendorFile} (version pinned in package.json) by scripts/generate-index-blocks.mjs; CI fails if it drifts. */`;
    return `${start}\n${compiled}/* GENERATED:${block.name}:END */`;
  }
  if (block.styleFiles) {
    // The CSS files end with their own newline, so the end marker starts a line.
    const start = `/* GENERATED:${block.name}:START — DO NOT EDIT BY HAND. Source of truth: ${block.styleFiles.join(', ')}. Regenerate with \`npm run generate\` after changing them; CI fails if this block drifts (see scripts/generate-index-blocks.mjs). */`;
    return `${start}\n${compiled}/* GENERATED:${block.name}:END */`;
  }
  const startMarker = `/* GENERATED:${block.name}:START — DO NOT EDIT BY HAND. Source of truth: ${block.sourceFile} (tests: ${block.testFile}). Regenerate with \`npm run generate\` after changing the source; CI fails if this block drifts from what the generator produces (see .github/workflows/ci.yml and scripts/generate-index-blocks.mjs). */`;
  const endMarker = `/* GENERATED:${block.name}:END */`;
  const footerPart = block.footer ? `\n${block.footer}` : '';
  return `${startMarker}\n${compiled}${footerPart}\n${endMarker}`;
}

function spliceBlock(html, block, compiled) {
  const startTag = `GENERATED:${block.name}:START`;
  const endTag = `GENERATED:${block.name}:END`;
  const startIdx = html.indexOf(startTag);
  const endIdx = html.indexOf(endTag);
  if (startIdx === -1 || endIdx === -1) {
    throw new Error(
      `Marker comments for block "${block.name}" not found in ${block.targetFile || 'index.html'} (looked for ${startTag} / ${endTag}). ` +
        `These must exist already — this script replaces content BETWEEN existing markers, it doesn't create them.`
    );
  }
  // Find the actual start/end of the marker COMMENTS themselves (the /* ... */ they're inside),
  // not just the tag text, so the whole old comment+code+comment gets replaced cleanly.
  const commentStart = html.lastIndexOf('/*', startIdx);
  const commentEnd = html.indexOf('*/', endIdx) + 2;
  const generated = buildGeneratedBlock(block, compiled);
  return html.slice(0, commentStart) + generated + html.slice(commentEnd);
}

function extractTopLevelIdentifiers(compiledJs) {
  // Matches this project's actual compiled shape (tsc target ES2020, no minification): each
  // top-level declaration starts at column 0. Covers what these modules use: `function name`,
  // `async function name`, `let name`, `const name`, and comma-joined `let a = 1, b = 2;`.
  const names = new Set();
  const declRe = /^(?:async function|function)\s+([A-Za-z_$][\w$]*)/gm;
  let m;
  while ((m = declRe.exec(compiledJs))) names.add(m[1]);
  const varRe = /^(?:let|const)\s+(.+);$/gm;
  while ((m = varRe.exec(compiledJs))) {
    for (const part of m[1].split(',')) {
      const nameMatch = part.trim().match(/^([A-Za-z_$][\w$]*)/);
      if (nameMatch) names.add(nameMatch[1]);
    }
  }
  return names;
}

/**
 * All generated blocks share ONE script scope at runtime (see the file header) — a top-level
 * `let`/`const`/`function` name reused across two blocks is a duplicate declaration, which is a
 * hard SyntaxError for `let`/`const` (and silent, order-dependent shadowing for `function`,
 * which is barely better). This caught a real instance of exactly that bug during development
 * (both presence.ts and notifications.ts independently declared `deps`/`requireDeps`) — that
 * was found by manually grepping the generated output; this check makes it impossible to miss
 * again, for this block or any future one.
 */
function checkForCrossBlockNameCollisions(compiledByBlock) {
  const ownerOf = new Map(); // name -> block name that declared it first
  const collisions = [];
  for (const { name: blockName, compiled } of compiledByBlock) {
    for (const identifier of extractTopLevelIdentifiers(compiled)) {
      const existingOwner = ownerOf.get(identifier);
      if (existingOwner && existingOwner !== blockName) {
        collisions.push(`"${identifier}" declared by both "${existingOwner}" and "${blockName}"`);
      } else {
        ownerOf.set(identifier, blockName);
      }
    }
  }
  if (collisions.length) {
    throw new Error(
      'Top-level identifier collision(s) between generated blocks — these share one script ' +
        'scope at runtime, so this would be a duplicate declaration (SyntaxError for let/const):\n' +
        collisions.map((c) => '  - ' + c).join('\n') +
        '\nRename the colliding identifier(s) in the source module(s) (e.g. prefix module-' +
        'private internals with the domain name, as notifications.ts does with notifDeps/' +
        'requireNotifDeps) and regenerate.'
    );
  }
}

function generate() {
  // Blocks are grouped by targetFile since each HTML file has its own independent classic
  // <script> scope — a name collision only matters between blocks sharing the SAME file, not
  // across files (hub.html's block reusing generateId.ts's `generateId` identifier is not a
  // collision with index.html's own `generateId` block, since they're never in the same
  // runtime scope together).
  const byFile = new Map(); // targetFile -> block[]
  checkStyleFilesListed();
  for (const block of [...VENDOR_BLOCKS, ...BLOCKS, ...STYLE_BLOCKS]) {
    const targetFile = block.targetFile || 'index.html';
    if (!byFile.has(targetFile)) byFile.set(targetFile, []);
    byFile.get(targetFile).push(block);
  }

  const htmlByFile = new Map();
  for (const [targetFile, blocks] of byFile) {
    const filePath = TARGET_FILE_PATHS[targetFile];
    if (!filePath) {
      throw new Error(`Unknown targetFile "${targetFile}" — add it to TARGET_FILE_PATHS at the top of this script.`);
    }
    let html = readFileSync(filePath, 'utf8');
    const compiledByBlock = blocks.map((block) => ({
      name: block.name,
      compiled: block.vendorFile ? readVendorBlock(block) : block.styleFiles ? readStyleBlock(block) : compileToPlainJs(block.sourceFile)
    }));
    checkForCrossBlockNameCollisions(compiledByBlock.filter((_, i) => !blocks[i].styleFiles && !blocks[i].vendorFile));
    for (let i = 0; i < blocks.length; i++) {
      html = spliceBlock(html, blocks[i], compiledByBlock[i].compiled);
    }
    htmlByFile.set(targetFile, html);
  }
  return htmlByFile;
}

const verifyMode = process.argv.includes('--verify');
const newHtmlByFile = generate();

if (verifyMode) {
  let anyDrift = false;
  for (const [targetFile, newHtml] of newHtmlByFile) {
    const filePath = TARGET_FILE_PATHS[targetFile];
    const currentHtml = readFileSync(filePath, 'utf8');
    if (currentHtml !== newHtml) {
      console.error(
        `✖ ${targetFile} has drifted from what scripts/generate-index-blocks.mjs would produce ` +
          `from the tested source. Run \`npm run generate\` and commit the result.`
      );
      anyDrift = true;
    }
  }
  if (anyDrift) process.exit(1);
  console.log('✓ index.html and hub.html both match the generated output — no drift.');
} else {
  for (const [targetFile, newHtml] of newHtmlByFile) {
    writeFileSync(TARGET_FILE_PATHS[targetFile], newHtml, 'utf8');
  }
  console.log('✓ Regenerated index.html and hub.html from src/.');
}
