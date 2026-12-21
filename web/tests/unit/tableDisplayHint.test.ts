import { describe, it, expect } from 'vitest';
import { parseTableDisplayHint, tableDisplayHintAttrs, tableDisplayHintLine, TABLE_DISPLAY_HINT_NAMES } from '../../src/utils/tableDisplayHint';
import { parseMarkdown } from '../../src/utils/markdownImport';
import { mdSerializeDocument } from '../../src/utils/markdownExport';

// "Show as" hints (owner 2026-12-15): `<!-- show as: Cards -->` above a Markdown table.

describe('parseTableDisplayHint', () => {
  it('reads every listed display name, in any case', () => {
    for (const name of TABLE_DISPLAY_HINT_NAMES) {
      expect(parseTableDisplayHint(`<!-- show as: ${name} -->`)).not.toBeNull();
      expect(parseTableDisplayHint(`<!-- SHOW AS: ${name.toUpperCase()} -->`)).not.toBeNull();
    }
  });
  it('maps names and common spellings to keys', () => {
    expect(parseTableDisplayHint('<!-- show as: Cards -->')).toBe('cards');
    expect(parseTableDisplayHint('<!--show as:bar chart-->')).toBe('chart:bar');
    expect(parseTableDisplayHint('<!-- show as: Pros and cons -->')).toBe('proscons');
    expect(parseTableDisplayHint('<!-- show as: Horizontal timeline -->')).toBe('timeline:horizontal');
    expect(parseTableDisplayHint('<!-- show as: Gantt chart -->')).toBe('gantt');
    expect(parseTableDisplayHint('<!-- show as: RACI -->')).toBe('matrix');
    expect(parseTableDisplayHint('<!-- show as: kanban -->')).toBe('board');
    expect(parseTableDisplayHint('<!-- show as: table -->')).toBe('table');
    expect(parseTableDisplayHint('<!-- show as: Register -->')).toBe('register');
    expect(parseTableDisplayHint('<!-- show as: Requirements -->')).toBe('register');
    expect(parseTableDisplayHint('<!-- show as: Quadrant -->')).toBe('quadrant');
    expect(parseTableDisplayHint('<!-- show as: SWOT -->')).toBe('quadrant');
    expect(parseTableDisplayHint('<!-- show as: 2x2 -->')).toBe('quadrant');
    expect(parseTableDisplayHint('<!-- show as: 2 by 2 -->')).toBe('quadrant');
    expect(parseTableDisplayHint('<!-- show as: 3x3 -->')).toBeNull();
  });
  it('ignores other comments and unknown names', () => {
    expect(parseTableDisplayHint('<!-- a note -->')).toBeNull();
    expect(parseTableDisplayHint('<!-- show as: hologram -->')).toBeNull();
    expect(parseTableDisplayHint('show as: Cards')).toBeNull();
    expect(parseTableDisplayHint('text <!-- show as: Cards -->')).toBeNull();
  });
});

describe('attributes', () => {
  it('writes the same attributes the app stores', () => {
    expect(tableDisplayHintAttrs('cards')).toBe(' data-feature-chart="1" data-chart-type="cards"');
    expect(tableDisplayHintAttrs('timeline:horizontal')).toBe(' data-table-display="timeline" data-timeline-layout="horizontal"');
    expect(tableDisplayHintAttrs('table')).toBe('');
    expect(tableDisplayHintAttrs(null)).toBe('');
  });
  it('reads a stored display back as the hint line', () => {
    const attrs = (o: Record<string, string>) => (n: string) => o[n] ?? null;
    expect(tableDisplayHintLine(attrs({ 'data-table-display': 'board' }))).toBe('<!-- show as: Status board -->');
    expect(tableDisplayHintLine(attrs({ 'data-feature-chart': '1', 'data-chart-type': 'pie' }))).toBe('<!-- show as: Pie chart -->');
    expect(tableDisplayHintLine(attrs({ 'data-feature-chart': '1' }))).toBe('<!-- show as: Bar chart -->');
    expect(tableDisplayHintLine(attrs({ 'data-table-display': 'timeline', 'data-timeline-layout': 'horizontal' }))).toBe('<!-- show as: Horizontal timeline -->');
    expect(tableDisplayHintLine(attrs({ 'data-table-display': 'gantt' }))).toBe('<!-- show as: Gantt -->');
    expect(tableDisplayHintLine(attrs({}))).toBe('');
    expect(tableDisplayHintLine(attrs({ 'data-table-display': 'nonsense' }))).toBe('');
  });
});

describe('Markdown import and export', () => {
  const md = ['# Plan', '', '- Results', '  <!-- show as: Cards -->', '  | Metric | Value |', '  | --- | --- |', '  | Orders | 1,240 |', ''].join('\n');

  it('a hint right above a table sets its display', () => {
    const r = parseMarkdown(md);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].tables[0]).toMatch(/^<table data-feature-chart="1" data-chart-type="cards"><thead>/);
    expect(r.rows[0].text).toBe('Results');
    expect(r.rows[0].note).toBe('');
  });
  it('a table without a hint stays plain, and a hint not above a table is just a comment', () => {
    const r = parseMarkdown(['- A', '  | x | y |', '  | - | - |', '  | 1 | 2 |', '- B', '<!-- show as: Cards -->', '', '| x | y |', '| - | - |', '| 1 | 2 |'].join('\n'));
    expect(r.rows[0].tables[0]).toMatch(/^<table><thead>/);
    expect(r.rows.flatMap((x) => x.tables).every((t) => t.startsWith('<table><thead>'))).toBe(true);
    expect(r.rows.map((x) => x.text).join(' ')).not.toContain('show as');
  });
  it('a hint applies to one table only', () => {
    const r = parseMarkdown(['- A', '  <!-- show as: Pie chart -->', '  | x | y |', '  | - | - |', '  | a | 2 |', '', '  | x | y |', '  | - | - |', '  | b | 3 |'].join('\n'));
    expect(r.rows[0].tables[0]).toContain('data-chart-type="pie"');
    expect(r.rows[0].tables[1]).toMatch(/^<table><thead>/);
  });
  it('export writes the hint and import reads it back', () => {
    const out = mdSerializeDocument('Plan', [{ text: 'Results', depth: 0, tables: [[['Metric', 'Value'], ['Orders', '1,240']]], tableHints: ['<!-- show as: Cards -->'] }]);
    expect(out).toContain('<!-- show as: Cards -->\n');
    const back = parseMarkdown(out);
    expect(back.rows[0].tables[0]).toContain('data-chart-type="cards"');
  });
});
