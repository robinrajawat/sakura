/**
 * A short fingerprint of a diagram's drawing (its draw.io XML): length plus a djb2 hash. Says
 * whether two drawings are the same one without comparing up to 700k characters. Used by the app
 * (pictures synced with the drawing they were made from) and by the Worker (an AI assistant's
 * diagram suggestion records which drawing it was made from, so the app can say when the diagram
 * changed since; owner 2026-12-15).
 *
 * Wired into index.html via scripts/generate-index-blocks.mjs's `diagramSig` block.
 */
export function diagramXmlSig(xml: string | null | undefined): string {
  const t = String(xml || '');
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = (Math.imul(h, 33) ^ t.charCodeAt(i)) >>> 0;
  return t.length + ':' + h.toString(36);
}
