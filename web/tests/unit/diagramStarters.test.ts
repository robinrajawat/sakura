// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import {
  DIAGRAM_STARTER_GROUPS, DIAGRAM_SHAPE_LIBRARIES, diagramStarters, findDiagramStarter, diagramStarterXml,
} from '../../src/utils/diagramStarters';

// Diagram starters (owner 2026-12-17): Add diagram… offers finished examples by category. Each must
// be a drawing draw.io can open: well-formed XML, unique ids, every parent and connector end real.

function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  return doc;
}

describe('diagram starters', () => {
  it('are grouped in the agreed categories, each with at least one starter', () => {
    expect(DIAGRAM_STARTER_GROUPS.map((g) => g.label)).toEqual(['Process', 'Software', 'Cloud', 'SAP', 'Project & delivery']);
    DIAGRAM_STARTER_GROUPS.forEach((g) => expect(g.items.length).toBeGreaterThan(0));
    const keys = diagramStarters().map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(expect.arrayContaining(['swimlane-h', 'swimlane-v', 'c4-context', 'c4-container', 'uml-sequence', 'uml-class', 'aws', 'azure', 'sap-landscape', 'sap-integration']));
  });

  it.each(diagramStarters().map((s) => [s.key]))('%s is a drawing draw.io can open', (key) => {
    const xml = diagramStarterXml(key);
    expect(xml.startsWith('<mxfile')).toBe(true);
    const doc = parse(xml);
    expect(doc.querySelectorAll('diagram')).toHaveLength(1);
    const cells = [...doc.querySelectorAll('mxCell')];
    const ids = cells.map((c) => c.getAttribute('id'));
    expect(new Set(ids).size).toBe(ids.length);
    const known = new Set(ids);
    cells.forEach((c) => {
      const parent = c.getAttribute('parent');
      if (c.getAttribute('id') !== '0') expect(known.has(parent)).toBe(true);
      ['source', 'target'].forEach((end) => { const v = c.getAttribute(end); if (v) expect(known.has(v)).toBe(true); });
    });
    // Something to see: shapes, and every connector's style written out.
    expect(cells.filter((c) => c.getAttribute('vertex') === '1').length).toBeGreaterThan(3);
    cells.filter((c) => c.getAttribute('edge') === '1').forEach((c) => expect(c.getAttribute('style')).toBeTruthy());
    // Within what the Worker and the app accept for a diagram (200 KB).
    expect(xml.length).toBeLessThan(200_000);
  });

  it('use the shapes of their libraries', () => {
    expect(diagramStarterXml('swimlane-h')).toContain('swimlane;');
    expect(diagramStarterXml('swimlane-h')).toContain('horizontal=0');
    expect(diagramStarterXml('c4-context')).toContain('mxgraph.c4.person2');
    expect(diagramStarterXml('uml-sequence')).toContain('shape=umlLifeline');
    expect(diagramStarterXml('erd')).toContain('ERmandOne');
    expect(diagramStarterXml('aws')).toContain('mxgraph.aws4.group_vpc2');
    expect(diagramStarterXml('azure')).toContain('img/lib/azure2/');
    expect(diagramStarterXml('sap-integration')).toContain('SAPIcon=SAP_Integration_Suite');
  });

  it('labels are escaped for XML', () => {
    // HTML labels (C4) and "&" in a name survive as attribute text, not as markup.
    const doc = parse(diagramStarterXml('governance'));
    const labels = [...doc.querySelectorAll('mxCell')].map((c) => c.getAttribute('value') || '');
    expect(labels.some((v) => v.includes('Data & integration'))).toBe(true);
    const c4 = parse(diagramStarterXml('c4-context'));
    expect([...c4.querySelectorAll('mxCell')].some((c) => (c.getAttribute('value') || '').includes('<b>Online shop</b>'))).toBe(true);
  });

  it('an unknown starter gives nothing; each starter can be found by key', () => {
    expect(diagramStarterXml('nope')).toBe('');
    expect(findDiagramStarter('nope')).toBeNull();
    expect(findDiagramStarter('aws')?.title).toBe('AWS architecture');
  });

  it('the editor lists the libraries the starters use', () => {
    const libs = DIAGRAM_SHAPE_LIBRARIES.split(';');
    ['general', 'flowchart', 'bpmn', 'uml', 'er', 'c4', 'aws4', 'azure2', 'sap'].forEach((l) => expect(libs).toContain(l));
  });
});
