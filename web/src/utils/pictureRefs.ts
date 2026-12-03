/**
 * Pictures stored apart from their document (owner 2026-12-03: "Robustness of the application?").
 *
 * A row's pictures used to live inside the document as data URLs, so they counted against the
 * browser's ~5 MB for every document on the device and against the account's 1 MB per document:
 * a handful of screenshots stopped a document syncing, a few dozen filled the device.
 *
 * Now a big picture is stored once on its own, under a key made from its content (IndexedDB
 * `pic:<key>` on the device, `users/{uid}/pictures/<key>` in the account), and the document keeps a
 * reference in its place. The reference is itself a small, valid picture (a grey "Picture" box)
 * with the key inside it, kept in the same `src` field. That matters: every path that copies a
 * picture (merges, versions, copy and paste, duplicating, an older copy of the app on another
 * device) carries the reference along unchanged, the way it carries a real picture. An older app
 * drops a picture with no `src` and would sync the loss; with this it shows the grey box instead.
 *
 * Wired into index.html via scripts/generate-index-blocks.mjs's `pictureRefs` block.
 */

/** Pictures smaller than this stay inside the document: not worth a store of their own. */
export const PICTURE_REF_MIN_LENGTH = 4096;
/** One account record holds at most 1 MiB; a picture over this stays inside the document. */
export const PICTURE_ACCOUNT_MAX_LENGTH = 1000000;

const REF_HEAD = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" data-sakura-pic="');
const REF_TAIL = encodeURIComponent('" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" rx="8" fill="#ecebe7"/><text x="160" y="95" text-anchor="middle" font-family="sans-serif" font-size="14" fill="#77756f">Picture</text></svg>');
const KEY_RE = /^p[0-9a-f]{16}-[0-9a-z]+$/;

function hash32(s: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x5bd1e995);
    h ^= h >>> 15;
  }
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// A document is saved often and holds the same pictures each time; the key of each is remembered.
const keyCache = new Map<string, string>();

/** The key a picture is stored under: the same picture always gets the same key. */
export function pictureKey(src: string): string {
  const cached = keyCache.get(src);
  if (cached) return cached;
  const hex = (n: number) => n.toString(16).padStart(8, '0');
  const key = 'p' + hex(hash32(src, 0x9747b28c)) + hex(hash32(src, 0x2f6b5e1d)) + '-' + src.length.toString(36);
  if (keyCache.size > 400) keyCache.clear();
  keyCache.set(src, key);
  return key;
}

/** The reference that stands in a document for the picture stored under `key`. */
export function pictureRefSrc(key: string): string {
  return REF_HEAD + key + REF_TAIL;
}

/** The key inside a reference, or null when `src` is a picture itself (or anything else). */
export function pictureRefKey(src: unknown): string | null {
  if (typeof src !== 'string' || !src.startsWith(REF_HEAD)) return null;
  const end = src.indexOf('%22', REF_HEAD.length);
  if (end < 0) return null;
  const key = src.slice(REF_HEAD.length, end);
  return KEY_RE.test(key) ? key : null;
}

/** A picture worth storing on its own: a data URL, not a reference, and not tiny. */
export function isStorablePicture(src: unknown): src is string {
  return typeof src === 'string' && src.length >= PICTURE_REF_MIN_LENGTH && src.startsWith('data:') && pictureRefKey(src) === null;
}

type ImageLike = { src?: unknown } & Record<string, unknown>;
type NodeLike = { images?: unknown } & Record<string, unknown>;

/**
 * The rows with each picture's `src` replaced by `fn(src)`. Rows and pictures that don't change are
 * the same objects; with no change at all, the same array comes back.
 */
export function mapDocPictures<T extends NodeLike>(nodes: T[], fn: (src: string) => string): T[] {
  if (!Array.isArray(nodes)) return nodes;
  let out: T[] | null = null;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const imgs = n && Array.isArray(n.images) ? (n.images as ImageLike[]) : null;
    if (!imgs || !imgs.length) continue;
    let newImgs: ImageLike[] | null = null;
    for (let j = 0; j < imgs.length; j++) {
      const im = imgs[j];
      if (!im || typeof im.src !== 'string') continue;
      const next = fn(im.src);
      if (next === im.src) continue;
      if (!newImgs) newImgs = imgs.slice();
      newImgs[j] = { ...im, src: next };
    }
    if (!newImgs) continue;
    if (!out) out = nodes.slice();
    out[i] = { ...n, images: newImgs };
  }
  return out || nodes;
}

/** Every picture as its reference: two copies that differ only in how a picture is kept compare equal. */
export function canonicalDocPictures<T extends NodeLike>(nodes: T[]): T[] {
  return mapDocPictures(nodes, (src) => (isStorablePicture(src) ? pictureRefSrc(pictureKey(src)) : src));
}

/** The keys of the references in these rows, each once. */
export function pictureRefKeys(nodes: NodeLike[]): string[] {
  const keys = new Set<string>();
  if (!Array.isArray(nodes)) return [];
  for (const n of nodes) {
    const imgs = n && Array.isArray(n.images) ? (n.images as ImageLike[]) : [];
    for (const im of imgs) {
      const k = im ? pictureRefKey(im.src) : null;
      if (k) keys.add(k);
    }
  }
  return [...keys];
}
