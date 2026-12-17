import { describe, it, expect, beforeAll } from 'vitest';
import { serializeOpmlCore, nodesToOutlineXmlCore, type OpmlNode } from '../../src/utils/serializeOpml';
import { escapeHtml } from '../../src/utils/escapeHtml';
import { getNodePlainText } from '../../src/utils/stripSemanticMarkers';

// serializeOpml.ts references escapeHtml/getNodePlainText as ambient globals (declare function,
// erased at compile time — see the module's own header for why). In the real app those globals
// are provided by their own already-spliced generated blocks sharing the same script scope; in
// this Node test environment there is no such shared scope, so they're wired up explicitly here
// from the real implementations — not mocks, the actual tested code.
beforeAll(() => {
  const g = globalThis as unknown as {
    escapeHtml: typeof escapeHtml;
    getNodePlainText: typeof getNodePlainText;
  };
  g.escapeHtml = escapeHtml;
  g.getNodePlainText = getNodePlainText;
});

// Real notes hold rich HTML; a plain string with no tags round-trips through this unchanged, so
// reusing it for every plain-text-note test case below exercises the real tested code without
// needing a DOM.
const stripHtmlToText = (html: string): string => html.replace(/<[^>]*>/g, '').trim();

function node(depth: number, text: string, extra: Partial<OpmlNode> = {}): OpmlNode {
  return { id: depth * 1000 + text.length, depth, text, ...extra };
}

describe('nodesToOutlineXmlCore', () => {
  it('renders a leaf node as a self-closing <outline>', () => {
    const xml = nodesToOutlineXmlCore([node(0, 'Root')], 0, -1, true, stripHtmlToText);
    expect(xml).toBe('<outline text="Root"/>');
  });

  it('renders a node with children as a wrapping <outline>', () => {
    const tree = [node(0, 'Root'), node(1, 'Child')];
    const xml = nodesToOutlineXmlCore(tree, 0, -1, true, stripHtmlToText);
    expect(xml).toBe('<outline text="Root"><outline text="Child"/></outline>');
  });

  it('escapes HTML-special and quote characters in node text', () => {
    const xml = nodesToOutlineXmlCore([node(0, `<a> & "quote" 'apos'`)], 0, -1, true, stripHtmlToText);
    expect(xml).toBe('<outline text="&lt;a&gt; &amp; &quot;quote&quot; &#39;apos&#39;"/>');
  });

  it('writes the row\'s words via getNodePlainText (typed [ ] and [[ ]] kept)', () => {
    const xml = nodesToOutlineXmlCore([node(0, '[Section] see [[Other]]')], 0, -1, true, stripHtmlToText);
    expect(xml).toBe('<outline text="[Section] see [[Other]]"/>');
  });

  it('prefixes checkbox nodes with [x] or [ ] based on checked state', () => {
    const checked = nodesToOutlineXmlCore([node(0, 'Done', { isCheckbox: true, checked: true })], 0, -1, true, stripHtmlToText);
    const unchecked = nodesToOutlineXmlCore([node(0, 'Todo', { isCheckbox: true, checked: false })], 0, -1, true, stripHtmlToText);
    expect(checked).toBe('<outline text="[x] Done"/>');
    expect(unchecked).toBe('<outline text="[ ] Todo"/>');
  });

  it('includes a _note attribute when includeNotes is true and the note is non-blank', () => {
    const xml = nodesToOutlineXmlCore([node(0, 'Root', { note: 'a note' })], 0, -1, true, stripHtmlToText);
    expect(xml).toBe('<outline text="Root" _note="a note"/>');
  });

  it('omits the _note attribute when includeNotes is false', () => {
    const xml = nodesToOutlineXmlCore([node(0, 'Root', { note: 'a note' })], 0, -1, false, stripHtmlToText);
    expect(xml).toBe('<outline text="Root"/>');
  });

  it('omits the _note attribute for a blank/whitespace-only note', () => {
    const xml = nodesToOutlineXmlCore([node(0, 'Root', { note: '   ' })], 0, -1, true, stripHtmlToText);
    expect(xml).toBe('<outline text="Root"/>');
  });

  it('plain-texts a rich-HTML note before writing it into the _note attribute', () => {
    const xml = nodesToOutlineXmlCore([node(0, 'Root', { note: '<p>Hello <b>world</b></p>' })], 0, -1, true, stripHtmlToText);
    expect(xml).toBe('<outline text="Root" _note="Hello world"/>');
  });

  it('renders siblings at the same depth as separate top-level outlines', () => {
    const tree = [node(0, 'A'), node(0, 'B')];
    const xml = nodesToOutlineXmlCore(tree, 0, -1, true, stripHtmlToText);
    expect(xml).toBe('<outline text="A"/><outline text="B"/>');
  });

  it('renders a deeper multi-level tree with correct nesting', () => {
    const tree = [node(0, 'Root'), node(1, 'Mid'), node(2, 'Leaf'), node(1, 'Sibling')];
    const xml = nodesToOutlineXmlCore(tree, 0, -1, true, stripHtmlToText);
    expect(xml).toBe(
      '<outline text="Root"><outline text="Mid"><outline text="Leaf"/></outline><outline text="Sibling"/></outline>'
    );
  });
});

describe('serializeOpmlCore', () => {
  const fixedDate = new Date('2026-01-15T12:00:00.000Z');

  it('produces a valid empty OPML document for an empty node list', () => {
    const xml = serializeOpmlCore([], 'My Doc', true, stripHtmlToText, fixedDate);
    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n<head><title>My Doc</title></head>\n<body></body>\n</opml>'
    );
  });

  it('falls back to "Untitled" for a blank title', () => {
    const xml = serializeOpmlCore([], '', true, stripHtmlToText, fixedDate);
    expect(xml).toContain('<title>Untitled</title>');
  });

  it('escapes the title', () => {
    const xml = serializeOpmlCore([], 'A & B', true, stripHtmlToText, fixedDate);
    expect(xml).toContain('<title>A &amp; B</title>');
  });

  it('includes a dateCreated header formatted as a UTC string', () => {
    const xml = serializeOpmlCore([node(0, 'Root')], 'Doc', true, stripHtmlToText, fixedDate);
    expect(xml).toContain(`<dateCreated>${fixedDate.toUTCString()}</dateCreated>`);
  });

  it('does not include dateCreated for an empty document', () => {
    const xml = serializeOpmlCore([], 'Doc', true, stripHtmlToText, fixedDate);
    expect(xml).not.toContain('dateCreated');
  });

  it('rebases depth so the shallowest node sits at the OPML root', () => {
    const subtree = [node(2, 'Parent'), node(3, 'Child')];
    const xml = serializeOpmlCore(subtree, 'Doc', true, stripHtmlToText, fixedDate);
    expect(xml).toContain('<body>\n<outline text="Parent"><outline text="Child"/></outline>\n</body>');
  });

  it('defaults dateCreated to the current time when not provided', () => {
    const before = Date.now();
    const xml = serializeOpmlCore([node(0, 'Root')], 'Doc', true, stripHtmlToText);
    const after = Date.now();
    const match = xml.match(/<dateCreated>(.+)<\/dateCreated>/);
    expect(match).not.toBeNull();
    const parsed = new Date(match![1]).getTime();
    expect(parsed).toBeGreaterThanOrEqual(before - 1000);
    expect(parsed).toBeLessThanOrEqual(after + 1000);
  });

  it('produces a well-formed document with real content end to end', () => {
    const tree = [node(0, '[Section] Todos'), node(1, 'Buy milk', { isCheckbox: true, checked: false, note: 'urgent' })];
    const xml = serializeOpmlCore(tree, 'My List', true, stripHtmlToText, fixedDate);
    expect(xml).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<opml version="2.0">\n<head>\n<title>My List</title>\n<dateCreated>' +
        fixedDate.toUTCString() +
        '</dateCreated>\n</head>\n<body>\n<outline text="[Section] Todos"><outline text="[ ] Buy milk" _note="urgent"/></outline>\n</body>\n</opml>'
    );
  });
});

describe('numbered rows in OPML (per row, owner 2026-12-17)', () => {
  it('marks each numbered row, leaf or not, and never the body', () => {
    const fixedDate = new Date('2026-01-15T12:00:00.000Z');
    const xml = serializeOpmlCore([{ ...node(0, 'One'), numberedItem: true }, node(1, 'Sub'), { ...node(0, 'Two'), numberedItem: true }], 'D', true, stripHtmlToText, fixedDate);
    expect(xml).toContain('<body>');
    expect(xml).toContain('<outline text="One" _listNumber="true"><outline text="Sub"/></outline>');
    expect(xml).toContain('<outline text="Two" _listNumber="true"/>');
  });
});
