# Document suggestions from AI assistants — scope

**Status (2026-12-16): built** (owner: "Go ahead"). Beyond this scope: a `move` operation, and a `ref` on added rows so later operations can place rows under a heading added in the same list ("group under two new headings"); and (2026-12-17, owner: "fix it properly") a `diagram` operation, a new draw.io diagram under a row, so an assistant no longer sends a whole new draft to add diagrams. Later the same day `edit` and `add` took `numbered` (true/false) for numbered rows. Logic in `web/src/utils/rowSuggest.ts`, tool `suggest_document_changes` in `worker/src/mcpSuggestRows.ts`. Originally: scoped, not built. Owner asked to extend MCP assistance beyond diagrams
("I feel the document assistance using MCP can be extended beyond diagrams") and agreed to scope it
around real requests first. Builds on diagram suggestions (#996, `worker/src/mcpDiagrams.ts`), the
same permission and inbox.

## The requests it must serve (owner to confirm or replace)

1. **Tighten a section**: "make the Decisions section shorter and clearer."
2. **After a meeting, set statuses**: "mark pricing and SSO as Agreed, cut-over stays Follow-up."
3. **Add action items under a heading** from pasted notes: "add these as checkboxes under Next steps."
4. **Update a table**: "add Bo as owner for SAP in the Systems table."
5. **Restructure notes**: "turn these rows into a checklist" or "group these under two headings."

If the owner's real requests differ, the scope changes before anything is built.

## Design (standard practice: suggest, review each change, apply)

**How the assistant expresses an edit: row operations, not a rewritten section.** The assistant
reads the section with row ids (new `get_document` option `row_ids: true`, each row marked
`{#r12}` in the Markdown) and sends a list of operations on those rows:

| op | fields | covers |
| --- | --- | --- |
| `edit` | `row`, any of `text`, `note`, `status`, `checked` | 1, 2, 4 (note), 5 |
| `add` | `after` or `under` a row, `text`, optional `note`, `status`, `checkbox` | 3, 5 |
| `delete` | `row` (a row with rows under it only with `with_children: true`) | 1, 5 |
| `table` | `row`, table index, the whole revised table as Markdown | 4 |

Why operations and not "send the revised section as Markdown" (as diagrams send the whole drawing):
a Markdown round-trip loses what Markdown can't carry: row ids, and with them the row's threads,
pictures, diagrams, tags, formatting, To-Do links and history. Operations keep every untouched row
exactly as it is, the diff *is* the list, and they make the standard per-change accept/reject almost
free. This is how editing APIs work (Google Docs `batchUpdate`, Notion blocks).

**Review (the app).** The bell shows "Your AI assistant suggested N changes in *Document*", with
Review and Discard. Review opens the document and a review panel listing the section as it would
become: added rows in green, deleted rows struck through, edited text shown old → new, status and
checkbox changes as chips. Each change has its own checkbox (on by default). **Apply selected**
keeps a version first, applies the chosen changes in one step that Ctrl/Cmd+Z undoes (rows are in
the undo history, unlike diagrams), and removes the suggestion. Discard offers Undo, as today.

**Edits made in the meantime.** Each operation carries a signature of the row it was based on. A
change whose row was edited since, or deleted, is marked "changed since your assistant read it" and
unticked; an `add` whose anchor row is gone is unticked. Everything else still applies.

**What is kept safe.**
- Editing a row's text drops its inline formatting (bold, links); the review says so on that row.
- Deleting a row that has a thread, picture, diagram or To-Do link says so on that row, and the
  diagram or picture is kept (unanchored), never silently lost.
- Caps: one document per suggestion, at most 200 operations, text and notes cleaned like drafts
  (no HTML), tables through the existing Markdown table import.

## Pieces

- **Worker**: `get_document` gains `row_ids`; new tool `suggest_document_changes(document_id, ops, summary)`
  behind the existing scope `suggest:write`; validation of ops against the current document; one
  waiting suggestion per document (a new one replaces it). Tests.
- **Rules**: `suggestions/{uid}/items` accepts `kind: 'rows'` with `ops` (a JSON string, capped)
  besides `kind: 'diagram'`. Rules tests. **Owner republishes the rules.**
- **App**: inbox item, review panel with per-change ticks, apply as one undo step with a version
  first, the edited-since check. E2E tests.
- **Wording**: the consent checkbox becomes "Also let it suggest changes to your documents
  (diagrams, rows, statuses, tables)". Existing connections keep working: same scope.
  Help, privacy.html, feature-reference.

## Not in the first version

Moving or reordering rows, pictures, thread replies, tags, inline formatting, more than one document
per suggestion. Each can follow the same pattern if real use asks for it.

## Effort and risk

About 2–3 times the diagram work: the review panel is the bulk. Main risk: assistants pointing
operations at the wrong row. Mitigated by row ids in what they read, the per-row signature check,
and the per-change review.
