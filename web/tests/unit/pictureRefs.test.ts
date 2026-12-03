import { describe, it, expect } from 'vitest';
import {
  pictureKey, pictureRefSrc, pictureRefKey, isStorablePicture, mapDocPictures, canonicalDocPictures, pictureRefKeys,
  PICTURE_REF_MIN_LENGTH
} from '../../src/utils/pictureRefs';
import { normalizeNodeImages } from '../../src/utils/nodeImages';

const big = (c: string) => 'data:image/webp;base64,' + c.repeat(PICTURE_REF_MIN_LENGTH);
const row = (id: number, srcs: string[]) => ({ id, text: 'r' + id, images: srcs.map((src, i) => ({ id: 'i' + id + i, src, caption: 'c' })) });

describe('pictureRefs', () => {
  it('the same picture always gets the same key; different pictures get different keys', () => {
    expect(pictureKey(big('A'))).toBe(pictureKey(big('A')));
    expect(pictureKey(big('A'))).not.toBe(pictureKey(big('B')));
    // Same length, one character apart.
    const a = big('A'), b = a.slice(0, -1) + 'B';
    expect(pictureKey(a)).not.toBe(pictureKey(b));
    expect(pictureKey(a)).toMatch(/^p[0-9a-f]{16}-[0-9a-z]+$/);
  });

  it('a reference carries its key, and is itself a valid picture', () => {
    const k = pictureKey(big('A'));
    const ref = pictureRefSrc(k);
    expect(pictureRefKey(ref)).toBe(k);
    expect(ref.startsWith('data:image/svg+xml')).toBe(true);
    expect(decodeURIComponent(ref.slice(ref.indexOf(',') + 1))).toMatch(/^<svg [^>]*data-sakura-pic="p[0-9a-f]{16}-[0-9a-z]+"[^>]*>.*<\/svg>$/);
  });

  it('only real, big data URLs are stored apart; references, small pictures and links are not', () => {
    expect(isStorablePicture(big('A'))).toBe(true);
    expect(isStorablePicture(pictureRefSrc(pictureKey(big('A'))))).toBe(false);
    expect(isStorablePicture('data:image/png;base64,AAAA')).toBe(false);
    expect(isStorablePicture('https://example.com/' + 'x'.repeat(PICTURE_REF_MIN_LENGTH))).toBe(false);
    expect(pictureRefKey(big('A'))).toBeNull();
    expect(pictureRefKey('data:image/svg+xml;charset=utf-8,<svg/>')).toBeNull();
  });

  it('an older copy of the app keeps a reference: it has a src, so normalizing never drops it', () => {
    const ref = pictureRefSrc(pictureKey(big('A')));
    const out = normalizeNodeImages([{ id: 'x', src: ref, caption: 'Kept' }], 1, () => 'n');
    expect(out).toHaveLength(1);
    expect(out[0].src).toBe(ref);
  });

  it('mapping pictures leaves unchanged rows as the same objects, and returns the same array when nothing changes', () => {
    const nodes: { id: number; text: string; images?: { src: string }[] }[] = [row(1, [big('A')]), { id: 2, text: 'plain' }, row(3, ['data:image/png;base64,AA'])];
    expect(mapDocPictures(nodes, (s) => s)).toBe(nodes);
    const mapped = mapDocPictures(nodes, (s) => (isStorablePicture(s) ? pictureRefSrc(pictureKey(s)) : s));
    expect(mapped).not.toBe(nodes);
    expect(mapped[1]).toBe(nodes[1]);
    expect(mapped[2]).toBe(nodes[2]);
    expect(nodes[0].images![0].src).toBe(big('A')); // the original is untouched
    expect((mapped[0].images as { src: string; caption: string }[])[0]).toEqual({ id: 'i10', src: pictureRefSrc(pictureKey(big('A'))), caption: 'c' });
  });

  it('a copy holding the picture and one holding its reference compare equal once canonical', () => {
    const inline = [row(1, [big('A'), big('B')])];
    const stored = [row(1, [pictureRefSrc(pictureKey(big('A'))), big('B')])];
    expect(JSON.stringify(canonicalDocPictures(inline))).toBe(JSON.stringify(canonicalDocPictures(stored)));
    expect(pictureRefKeys(canonicalDocPictures(inline))).toEqual([pictureKey(big('A')), pictureKey(big('B'))]);
  });

  it('copes with rows that have no pictures or odd entries', () => {
    const odd = [{ id: 1, images: null }, { id: 2, images: [null, { src: 5 }] }] as unknown as { images?: unknown }[];
    expect(mapDocPictures(odd, () => 'x')).toBe(odd);
    expect(pictureRefKeys(odd)).toEqual([]);
  });
});

describe('Version history compares pictures by key', () => {
  it('a row whose picture is kept inside in one copy and referred to in the other reads the same', async () => {
    const { versionRowContentKey } = await import('../../src/utils/versionSummary');
    const a = row(1, [big('A')]);
    const b = row(1, [pictureRefSrc(pictureKey(big('A')))]);
    expect(versionRowContentKey(a)).toBe(versionRowContentKey(b));
    expect(versionRowContentKey(a)).not.toBe(versionRowContentKey(row(1, [big('B')])));
  });
});
