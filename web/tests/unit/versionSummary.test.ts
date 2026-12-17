import { describe, it, expect } from 'vitest';
import { restorePlan, summarizeVersionChange, formatVersionSummary, describeDevice, formatVersionTime, diffWords, versionRowExtras } from '../../src/utils/versionSummary';

const row = (id: number, text: string, extra: object = {}) => ({ id, text, depth: 0, note: '', tables: [], images: [], ...extra });

describe('summarizeVersionChange', () => {
  it('counts rows added, removed, edited and moved by id', () => {
    const older = { nodes: [row(1, 'a'), row(2, 'b'), row(3, 'c'), row(4, 'd')] };
    const newer = { nodes: [row(1, 'a'), row(2, 'B'), row(3, 'c', { depth: 1 }), row(5, 'e'), row(6, 'f')] };
    const c = summarizeVersionChange(older, newer);
    expect([c.rowsAdded, c.rowsRemoved, c.rowsEdited, c.rowsMoved]).toEqual([2, 1, 1, 1]);
    expect(formatVersionSummary(c)).toBe('2 rows added · 1 row removed · 1 row edited · 1 row moved');
  });

  it('a note, table or tick is an edit too', () => {
    const c = summarizeVersionChange({ nodes: [row(1, 'a'), row(2, 'b'), row(3, 'c')] },
      { nodes: [row(1, 'a', { note: 'x' }), row(2, 'b', { tables: [{}] }), row(3, 'c', { checked: true })] });
    expect(c.rowsEdited).toBe(3);
  });

  it('thread entries, title and status', () => {
    const c = summarizeVersionChange({ title: 'A', docStatus: '', remarks: [{ id: 'x' }, { id: 'y' }] }, { title: 'B', docStatus: 'approved', remarks: [{ id: 'y' }, { id: 'z' }, { id: 'w' }] });
    expect(formatVersionSummary(c)).toBe('2 thread entries added · 1 thread entry removed · title changed · status changed');
  });

  it('nothing changed, and missing lists', () => {
    expect(formatVersionSummary(summarizeVersionChange({ nodes: [row(1, 'a')] }, { nodes: [row(1, 'a')] }))).toBe('No changes to the content');
    expect(formatVersionSummary(summarizeVersionChange(null, { nodes: [row(1, 'a')] }))).toBe('1 row added');
  });
});

describe('describeDevice', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  const chromeWin = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
  const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  it('names the device', () => {
    expect(describeDevice(iphone, true)).toBe('iPhone app');
    expect(describeDevice(iphone, false)).toBe('Safari on iPhone');
    expect(describeDevice(mac, false)).toBe('Safari on Mac');
    expect(describeDevice(chromeWin, false)).toBe('Chrome on Windows');
    expect(describeDevice(ipad, false)).toBe('Safari on iPad');
    expect(describeDevice('', false)).toBe('Browser');
  });
});

describe('formatVersionTime', () => {
  const now = new Date(2026, 10, 21, 13, 0).getTime();
  it('today, yesterday, this year, other years', () => {
    expect(formatVersionTime(new Date(2026, 10, 21, 12, 47).getTime(), now, 'en-GB')).toBe('Today, 12:47');
    expect(formatVersionTime(new Date(2026, 10, 20, 16, 55).getTime(), now, 'en-GB')).toBe('Yesterday, 16:55');
    expect(formatVersionTime(new Date(2026, 10, 16, 18, 11).getTime(), now, 'en-GB')).toBe('16 Nov, 18:11');
    expect(formatVersionTime(new Date(2025, 0, 2, 9, 5).getTime(), now, 'en-GB')).toBe('2 Jan 2025, 9:05');
  });
});

describe('diffWords', () => {
  it('marks the words added and removed', () => {
    expect(diffWords('Reduce broken pallets', 'Reduce broken pallets by 30%')).toEqual([
      { t: 'same', s: 'Reduce broken pallets ' }, { t: 'add', s: 'by 30%' }
    ]);
    const d = diffWords('Analysis draft one', 'Analysis draft two');
    expect(d.filter((p) => p.t === 'del').map((p) => p.s.trim())).toEqual(['one']);
    expect(d.filter((p) => p.t === 'add').map((p) => p.s.trim())).toEqual(['two']);
    expect(d.map((p) => p.s).filter((_, i) => d[i].t !== 'del').join('')).toBe('Analysis draft two');
  });
  it('same text is one part; very long texts fall back to replace', () => {
    expect(diffWords('a b', 'a b')).toEqual([{ t: 'same', s: 'a b' }]);
    const long = Array.from({ length: 500 }, (_, i) => 'w' + i).join(' ');
    expect(diffWords(long, long + ' x').map((p) => p.t)).toEqual(['del', 'add']);
  });
});

describe('version changes beyond words (owner 2026-11-25)', () => {
  const row = (id: number, extra: object = {}) => ({ id, text: 'Row ' + id, depth: 0, ...extra });
  it('formatting, headings, tags and statuses count as edits', () => {
    const a = { nodes: [row(1), row(2), row(3), row(4)] };
    const b = { nodes: [row(1, { marks: [{ s: 0, e: 3, k: 'b' }] }), row(2, { styles: { heading: 2, bold: false } }), row(3, { tags: ['risk'] }), row(4, { marker: 'confirmed' })] };
    expect(summarizeVersionChange(a, b).rowsEdited).toBe(4);
    // Unset styles listed or not are the same.
    expect(summarizeVersionChange({ nodes: [row(1, { styles: {} })] }, { nodes: [row(1, { styles: { bold: false, heading: 0 } })] }).rowsEdited).toBe(0);
  });
  it('a row dragged to another place counts as one moved row', () => {
    const a = { nodes: [row(1), row(2), row(3), row(4), row(5)] };
    const b = { nodes: [row(1), row(3), row(4), row(5), row(2)] };
    expect(summarizeVersionChange(a, b).rowsMoved).toBe(1);
    expect(formatVersionSummary(summarizeVersionChange(a, b))).toBe('1 row moved');
  });
  it('diagrams and the link count', () => {
    const a = { nodes: [], diagrams: [{ id: 'd1', xml: '<a/>' }, { id: 'd2', xml: '<b/>' }], docLinkedUrl: '' };
    const b = { nodes: [], diagrams: [{ id: 'd1', xml: '<a2/>' }, { id: 'd3', xml: '<c/>' }], docLinkedUrl: 'https://x' };
    const c = summarizeVersionChange(a, b);
    expect([c.diagramsAdded, c.diagramsRemoved, c.diagramsEdited, c.linkChanged]).toEqual([1, 1, 1, true]);
    expect(formatVersionSummary(c)).toBe('1 diagram added · 1 diagram removed · 1 diagram changed · link changed');
  });
  it('names what a row holds besides its words', () => {
    expect(versionRowExtras({ id: 1, note: '<p>x</p>', tables: ['a', 'b'], images: [{}] }, [{ id: 'd', anchorNodeId: 1 }])).toBe('note · 2 tables · picture · diagram');
    expect(versionRowExtras({ id: 1, note: '<p>&nbsp;</p>' })).toBe('');
  });
});

describe('numbered rows in versions (per row, owner 2026-12-17)', () => {
  it('a row numbered or bulleted counts as an edit, and restore names it', () => {
    const c = summarizeVersionChange({ nodes: [{ id: 1, text: 'a', depth: 0 }] }, { nodes: [{ id: 1, text: 'a', depth: 0, numberedItem: true }] });
    expect(c.rowsEdited).toBe(1);
    const plan = restorePlan({ nodes: [{ id: 1, text: 'a', depth: 0, numberedItem: true }] }, { nodes: [{ id: 1, text: 'a', depth: 0 }] }, (r) => String(r.text ?? ''));
    expect(plan.rows[0].details).toContain('No longer numbered');
  });

  it('an older version numbered the old way reads as the same numbered rows', () => {
    const old = { nodes: [{ id: 1, text: 'P', depth: 0, numbered: true }, { id: 2, text: 'a', depth: 1 }, { id: 3, text: 'b', depth: 0 }], topNumbered: true };
    const now = { nodes: [{ id: 1, text: 'P', depth: 0, numberedItem: true }, { id: 2, text: 'a', depth: 1, numberedItem: true }, { id: 3, text: 'b', depth: 0, numberedItem: true }] };
    expect(formatVersionSummary(summarizeVersionChange(old, now))).toBe('No changes to the content');
    expect(restorePlan(now, old, (r) => String(r.text ?? ''))).toEqual({ rows: [], diagrams: [], doc: [] });
    expect(old.nodes[0].numbered).toBe(true); // the copy itself is left as it is
  });
});
