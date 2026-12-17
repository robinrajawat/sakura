/**
 * Diagram starters (owner 2026-12-17: "add few possibilities to start with, like C4, UML, Cloud,
 * swimlane", "put them in proper categories"). Right-click a row → Add diagram… offers a blank
 * diagram or one of these: a small finished example to edit, drawn with draw.io's own shape
 * libraries (C4, UML, BPMN-style pools and lanes, ER, AWS, Azure, SAP), so the shapes behave as
 * they do in draw.io (lanes hold their steps, C4 and cloud shapes come from their libraries).
 *
 * Pure: each starter is built here as uncompressed draw.io XML. index.html's
 * openDiagramStartMenu shows the menu and opens the chosen one in the editor. The editor itself
 * opens with the matching shape libraries listed (DIAGRAM_SHAPE_LIBRARIES, draw.io's documented
 * `libs` URL parameter), so the shapes needed to extend a starter are in the left panel.
 *
 * Wired into index.html via scripts/generate-index-blocks.mjs's `diagramStarters` block.
 */

/** draw.io shape libraries the editor lists (its `libs` URL parameter), in this order. */
export const DIAGRAM_SHAPE_LIBRARIES = 'general;basic;arrows2;flowchart;bpmn;uml;er;c4;aws4;azure2;gcp2;sap';

export interface DiagramStarter { key: string; label: string; sub: string; title: string }
export interface DiagramStarterGroup { label: string; items: DiagramStarter[] }

export const DIAGRAM_STARTER_GROUPS: DiagramStarterGroup[] = [
  { label: 'Process', items: [
    { key: 'flowchart', label: 'Flowchart', sub: 'Steps and a decision', title: 'Flowchart' },
    { key: 'swimlane-h', label: 'Swimlane, horizontal', sub: 'Lanes across, one per role', title: 'Swimlane' },
    { key: 'swimlane-v', label: 'Swimlane, vertical', sub: 'Lanes down, one per role', title: 'Swimlane' },
  ] },
  { label: 'Software', items: [
    { key: 'c4-context', label: 'C4 context', sub: 'The system, its users and neighbours', title: 'System context' },
    { key: 'c4-container', label: 'C4 container', sub: 'Apps and data stores inside the system', title: 'Containers' },
    { key: 'uml-sequence', label: 'UML sequence', sub: 'Who calls whom, in order', title: 'Sequence' },
    { key: 'uml-class', label: 'UML class', sub: 'Classes, fields and relations', title: 'Class model' },
    { key: 'erd', label: 'Entity relationship', sub: 'Tables, keys and cardinality', title: 'Data model' },
  ] },
  { label: 'Cloud', items: [
    { key: 'aws', label: 'AWS architecture', sub: 'Region, VPC and services', title: 'AWS architecture' },
    { key: 'azure', label: 'Azure architecture', sub: 'Resource group and services', title: 'Azure architecture' },
  ] },
  { label: 'SAP', items: [
    { key: 'sap-landscape', label: 'System landscape', sub: 'DEV → QAS → PRD and BTP accounts', title: 'SAP system landscape' },
    { key: 'sap-integration', label: 'Integration (BTP)', sub: 'S/4HANA, BTP and other systems', title: 'SAP integration' },
  ] },
  { label: 'Project & delivery', items: [
    { key: 'governance', label: 'Governance', sub: 'Steering, PMO and workstreams', title: 'Project governance' },
    { key: 'cutover', label: 'Cutover plan', sub: 'Go-live steps by team', title: 'Cutover plan' },
  ] },
];

/** Every starter, in menu order. */
export function diagramStarters(): DiagramStarter[] {
  return DIAGRAM_STARTER_GROUPS.flatMap((g) => g.items);
}
export function findDiagramStarter(key: string): DiagramStarter | null {
  return diagramStarters().find((s) => s.key === key) || null;
}

// ---- Building draw.io XML -------------------------------------------------------------------

function attr(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '&#xa;');
}

// One calm look for the plain shapes: a blue step, an amber decision, green start and end.
const FONT = 'fontFamily=Helvetica;fontSize=12;fontColor=#1F2933;';
const STEP = 'rounded=1;whiteSpace=wrap;html=1;arcSize=12;fillColor=#EAF2FB;strokeColor=#4A7BB7;' + FONT;
const DECISION = 'rhombus;whiteSpace=wrap;html=1;fillColor=#FFF4DE;strokeColor=#C99A2E;' + FONT;
const TERMINAL = 'rounded=1;whiteSpace=wrap;html=1;arcSize=50;fillColor=#E6F4EA;strokeColor=#3E8E5A;' + FONT;
const NOTE = 'text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;fontSize=11;fontColor=#5F6B76;fontFamily=Helvetica;';
const EDGE = 'edgeStyle=orthogonalEdgeStyle;rounded=1;orthogonalLoop=1;jettySize=auto;html=1;endArrow=block;endFill=1;strokeColor=#5F6B76;fontSize=11;fontColor=#5F6B76;';
const DASHED_EDGE = EDGE + 'dashed=1;';

class Drawing {
  private cells: string[] = [];
  private n = 0;
  /** A shape; returns its id. x/y are relative to the parent. */
  v(value: string, style: string, x: number, y: number, w: number, h: number, parent = '1'): string {
    const id = 's' + (++this.n);
    this.cells.push(`<mxCell id="${id}" value="${attr(value)}" style="${attr(style)}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`);
    return id;
  }
  /** A connector between two shapes. */
  e(source: string, target: string, value = '', style: string = EDGE, parent = '1'): string {
    const id = 'e' + (++this.n);
    this.cells.push(`<mxCell id="${id}" value="${attr(value)}" style="${attr(style)}" edge="1" parent="${parent}" source="${source}" target="${target}"><mxGeometry relative="1" as="geometry"/></mxCell>`);
    return id;
  }
  /** A free line from point to point (sequence messages). */
  line(x1: number, y1: number, x2: number, y2: number, value: string, style: string): string {
    const id = 'e' + (++this.n);
    this.cells.push(`<mxCell id="${id}" value="${attr(value)}" style="${attr(style)}" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${x1}" y="${y1}" as="sourcePoint"/><mxPoint x="${x2}" y="${y2}" as="targetPoint"/></mxGeometry></mxCell>`);
    return id;
  }
  xml(name: string): string {
    return `<mxfile host="Sakura"><diagram id="page-1" name="${attr(name)}"><mxGraphModel dx="1200" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" pageWidth="1169" pageHeight="827" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${this.cells.join('')}</root></mxGraphModel></diagram></mxfile>`;
  }
}

function flowchart(): string {
  const d = new Drawing();
  const start = d.v('Request received', TERMINAL, 40, 70, 140, 50);
  const check = d.v('Check the request', STEP, 230, 65, 150, 60);
  const ok = d.v('Complete?', DECISION, 430, 55, 120, 80);
  const ask = d.v('Ask for the missing details', STEP, 415, 210, 150, 60);
  const work = d.v('Do the work', STEP, 610, 65, 150, 60);
  const end = d.v('Done', TERMINAL, 810, 70, 120, 50);
  d.e(start, check); d.e(check, ok); d.e(ok, work, 'Yes'); d.e(ok, ask, 'No');
  d.e(ask, check, '', EDGE + 'exitX=0;exitY=0.5;entryX=0.5;entryY=1;');
  d.e(work, end);
  return d.xml('Flowchart');
}

// A pool of lanes. Horizontal: lanes stacked top to bottom, each named on its left (BPMN's own
// layout); vertical: lanes side by side, named at the top. Steps are placed inside their lane.
interface LaneStep { lane: number; at: number; label: string; kind?: 'start' | 'end' | 'decision' }
function swimlanes(title: string, lanes: string[], steps: LaneStep[], links: Array<[number, number, string?, string?]>, vertical: boolean, pageName: string): string {
  const d = new Drawing();
  const laneSize = vertical ? 200 : 120; // a lane's depth across the flow
  const slot = vertical ? 120 : 180; // room per step along the flow
  const slots = Math.max(...steps.map((s) => s.at)) + 1;
  const along = 40 + slots * slot;
  const head = 30;
  const pool = d.v(title, vertical
    ? 'swimlane;html=1;childLayout=stackLayout;resizeParent=1;resizeParentMax=0;startSize=30;horizontalStack=1;fillColor=#F4F6F8;strokeColor=#5F6B76;fontStyle=1;' + FONT
    : 'swimlane;html=1;childLayout=stackLayout;resizeParent=1;resizeParentMax=0;horizontal=0;startSize=30;horizontalStack=0;fillColor=#F4F6F8;strokeColor=#5F6B76;fontStyle=1;' + FONT,
  40, 40, vertical ? lanes.length * laneSize : head + along, vertical ? head + along : lanes.length * laneSize);
  const laneIds = lanes.map((name, i) => d.v(name, vertical
    ? 'swimlane;html=1;startSize=30;fillColor=#FFFFFF;strokeColor=#9AA5B1;swimlaneFillColor=#FFFFFF;' + FONT
    : 'swimlane;html=1;startSize=30;horizontal=0;fillColor=#FFFFFF;strokeColor=#9AA5B1;swimlaneFillColor=#FFFFFF;' + FONT,
  vertical ? i * laneSize : head, vertical ? head : i * laneSize, vertical ? laneSize : along, vertical ? along : laneSize, pool));
  const w = 130, h = 50;
  const ids = steps.map((s) => {
    const style = s.kind === 'decision' ? DECISION : s.kind ? TERMINAL : STEP;
    const sw = s.kind === 'decision' ? 100 : w, sh = s.kind === 'decision' ? 70 : h;
    const x = vertical ? (laneSize - sw) / 2 : head + 20 + s.at * slot + (w - sw) / 2;
    const y = vertical ? head + 20 + s.at * slot + (h - sh) / 2 : (laneSize - sh) / 2;
    return d.v(s.label, style, x, y, sw, sh, laneIds[s.lane]);
  });
  // A link's fourth item is where it leaves its step, so a decision's two branches start apart.
  links.forEach(([a, b, label, exit]) => d.e(ids[a], ids[b], label || '', EDGE + (exit || '')));
  return d.xml(pageName);
}

function swimlaneHorizontal(): string {
  return swimlanes('Order to cash', ['Customer', 'Sales', 'Finance'], [
    { lane: 0, at: 0, label: 'Place order', kind: 'start' },
    { lane: 1, at: 1, label: 'Check order' },
    { lane: 1, at: 2, label: 'Credit OK?', kind: 'decision' },
    { lane: 2, at: 3, label: 'Send invoice' },
    { lane: 0, at: 4, label: 'Pay invoice' },
    { lane: 2, at: 5, label: 'Payment received', kind: 'end' },
    { lane: 1, at: 3, label: 'Hold the order', kind: 'end' },
  ], [[0, 1], [1, 2], [2, 3, 'Yes', 'exitX=0.5;exitY=1;'], [3, 4], [4, 5], [2, 6, 'No', 'exitX=1;exitY=0.5;']], false, 'Swimlane');
}

function swimlaneVertical(): string {
  return swimlanes('Leave request', ['Employee', 'Manager', 'HR'], [
    { lane: 0, at: 0, label: 'Submit request', kind: 'start' },
    { lane: 1, at: 1, label: 'Approve?', kind: 'decision' },
    { lane: 2, at: 2, label: 'Record leave' },
    { lane: 0, at: 3, label: 'Told it is approved', kind: 'end' },
    { lane: 0, at: 2, label: 'Told it is declined', kind: 'end' },
  ], [[0, 1], [1, 2, 'Yes', 'exitX=1;exitY=0.5;'], [2, 3], [1, 4, 'No', 'exitX=0;exitY=0.5;']], true, 'Swimlane');
}

// C4 (c4model.com), drawn with draw.io's C4 library's own shapes and colours.
const C4_PERSON = 'html=1;fontSize=11;dashed=0;whiteSpace=wrap;fillColor=#083F75;strokeColor=#06315C;fontColor=#ffffff;shape=mxgraph.c4.person2;align=center;metaEdit=1;points=[[0.5,0,0],[1,0.5,0],[1,0.75,0],[0.75,1,0],[0.5,1,0],[0.25,1,0],[0,0.75,0],[0,0.5,0]];resizable=0;';
const C4_SYSTEM = 'rounded=1;whiteSpace=wrap;html=1;labelBackgroundColor=none;fillColor=#1061B0;fontColor=#ffffff;align=center;arcSize=10;strokeColor=#0D5091;metaEdit=1;resizable=0;';
const C4_EXTERNAL = 'rounded=1;whiteSpace=wrap;html=1;labelBackgroundColor=none;fillColor=#8C8496;fontColor=#ffffff;align=center;arcSize=10;strokeColor=#736782;metaEdit=1;resizable=0;';
const C4_CONTAINER = 'rounded=1;whiteSpace=wrap;html=1;fontSize=11;labelBackgroundColor=none;fillColor=#23A2D9;fontColor=#ffffff;align=center;arcSize=10;strokeColor=#0E7DAD;metaEdit=1;resizable=0;';
const C4_DATABASE = 'shape=cylinder3;size=15;whiteSpace=wrap;html=1;boundedLbl=1;rounded=0;labelBackgroundColor=none;fillColor=#23A2D9;fontSize=12;fontColor=#ffffff;align=center;strokeColor=#0E7DAD;metaEdit=1;resizable=0;';
const C4_BOUNDARY = 'rounded=1;fontSize=11;whiteSpace=wrap;html=1;dashed=1;arcSize=20;fillColor=none;strokeColor=#666666;fontColor=#333333;labelBackgroundColor=none;align=left;verticalAlign=bottom;spacing=10;dashPattern=8 4;metaEdit=1;connectable=0;absoluteArcSize=1;';
const C4_REL = 'endArrow=blockThin;html=1;fontSize=10;fontColor=#404040;strokeWidth=1;endFill=1;strokeColor=#828282;elbow=vertical;metaEdit=1;endSize=14;startSize=14;jumpStyle=arc;jumpSize=16;rounded=0;edgeStyle=orthogonalEdgeStyle;';
const c4 = (name: string, type: string, desc: string) =>
  `<font style="font-size: 16px"><b>${name}</b></font><div>[${type}]</div><br><div><font style="font-size: 11px"><font color="#E6E6E6">${desc}</font></font></div>`;
const rel = (what: string, tech?: string) =>
  `<div style="text-align: center"><b>${what}</b></div>${tech ? `<div style="text-align: center">[${tech}]</div>` : ''}`;

function c4Context(): string {
  const d = new Drawing();
  const user = d.v(c4('Customer', 'Person', 'Buys products online.'), C4_PERSON, 310, 20, 200, 180);
  const shop = d.v(c4('Online shop', 'Software System', 'Lets customers browse, order and pay.'), C4_SYSTEM, 290, 290, 240, 120);
  const pay = d.v(c4('Payment provider', 'External System', 'Takes card payments.'), C4_EXTERNAL, 20, 500, 240, 120);
  const erp = d.v(c4('ERP', 'External System', 'Stock, orders and invoices.'), C4_EXTERNAL, 560, 500, 240, 120);
  d.e(user, shop, rel('Browses and orders', 'HTTPS'), C4_REL);
  d.e(shop, pay, rel('Takes payment', 'REST'), C4_REL);
  d.e(shop, erp, rel('Sends orders', 'OData'), C4_REL);
  return d.xml('System context');
}

function c4Container(): string {
  const d = new Drawing();
  const user = d.v(c4('Customer', 'Person', 'Buys products online.'), C4_PERSON, 330, 0, 200, 180);
  d.v('<b>Online shop</b><div>[Software System]</div>', C4_BOUNDARY, 20, 230, 820, 330);
  const web = d.v(c4('Web app', 'Container: React', 'The shop in the browser.'), C4_CONTAINER, 60, 260, 240, 120);
  const api = d.v(c4('API', 'Container: Node.js', 'Orders, carts and accounts.'), C4_CONTAINER, 560, 260, 240, 120);
  const db = d.v(c4('Database', 'Container: PostgreSQL', 'Products, orders, customers.'), C4_DATABASE, 560, 420, 240, 110);
  const pay = d.v(c4('Payment provider', 'External System', 'Takes card payments.'), C4_EXTERNAL, 60, 620, 240, 120);
  d.e(user, web, rel('Uses', 'HTTPS'), C4_REL);
  d.e(web, api, rel('Calls', 'JSON/HTTPS'), C4_REL);
  d.e(api, db, rel('Reads and writes', 'SQL'), C4_REL);
  d.e(api, pay, rel('Takes payment', 'REST'), C4_REL + 'exitX=0;exitY=0.75;entryX=1;entryY=0.5;');
  return d.xml('Containers');
}

function umlSequence(): string {
  const d = new Drawing();
  const life = 'shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;dropTarget=0;collapsible=0;recursiveResize=0;outlineConnect=0;portConstraint=eastwest;newEdgeStyle={"curved":0,"rounded":0};fillColor=#EAF2FB;strokeColor=#4A7BB7;' + FONT;
  const actor = 'shape=umlLifeline;participant=umlActor;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;dropTarget=0;collapsible=0;recursiveResize=0;verticalAlign=top;spacingTop=36;outlineConnect=0;portConstraint=eastwest;newEdgeStyle={"curved":0,"rounded":0};fillColor=#EAF2FB;strokeColor=#4A7BB7;' + FONT;
  const call = 'html=1;verticalAlign=bottom;endArrow=block;curved=0;rounded=0;strokeColor=#1F2933;fontSize=11;';
  const reply = 'html=1;verticalAlign=bottom;endArrow=open;dashed=1;endSize=8;curved=0;rounded=0;strokeColor=#5F6B76;fontSize=11;';
  const bar = 'html=1;points=[];perimeter=orthogonalPerimeter;outlineConnect=0;targetShapes=umlLifeline;portConstraint=eastwest;newEdgeStyle={"curved":0,"rounded":0};fillColor=#FFFFFF;strokeColor=#4A7BB7;';
  const xs = [40, 220, 400, 580];
  d.v('Customer', actor, xs[0], 40, 30, 380);
  d.v('Web app', life, xs[1] - 45, 40, 120, 380);
  d.v('API', life, xs[2] - 45, 40, 120, 380);
  d.v('Payment provider', life, xs[3] - 45, 40, 120, 380);
  const mid = (i: number) => (i === 0 ? xs[0] + 15 : xs[i] + 15);
  d.v('', bar, mid(1) - 5, 140, 10, 200);
  d.v('', bar, mid(2) - 5, 170, 10, 140);
  d.v('', bar, mid(3) - 5, 200, 10, 50);
  d.line(mid(0), 140, mid(1) - 5, 140, 'Place order', call);
  d.line(mid(1) + 5, 170, mid(2) - 5, 170, 'POST /orders', call);
  d.line(mid(2) + 5, 200, mid(3) - 5, 200, 'Charge card', call);
  d.line(mid(3) - 5, 250, mid(2) + 5, 250, 'Paid', reply);
  d.line(mid(2) - 5, 310, mid(1) + 5, 310, '201 Created', reply);
  d.line(mid(1) - 5, 340, mid(0), 340, 'Order confirmed', reply);
  return d.xml('Sequence');
}

// A class or a table: a header with one row per line, the rows resizing with it (draw.io's own
// class shape: a stack of text rows, a divider between fields and operations).
function stackBox(d: Drawing, name: string, rows: string[], x: number, y: number, w: number, header: string, divideAt = -1): string {
  const rowH = 24;
  const box = d.v(name, `swimlane;fontStyle=1;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=28;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=1;marginBottom=0;html=1;fillColor=${header};strokeColor=#4A7BB7;swimlaneFillColor=#FFFFFF;` + FONT,
    x, y, w, 28 + rows.length * rowH + (divideAt >= 0 ? 8 : 0));
  let top = 28;
  rows.forEach((r, i) => {
    if (i === divideAt) { d.v('', 'line;strokeWidth=1;fillColor=none;align=left;verticalAlign=middle;spacingTop=-1;spacingLeft=3;spacingRight=3;rotatable=0;labelPosition=right;points=[];portConstraint=eastwest;strokeColor=#9AA5B1;', 0, top, w, 8, box); top += 8; }
    d.v(r, 'text;strokeColor=none;fillColor=none;align=left;verticalAlign=top;spacingLeft=6;spacingRight=4;overflow=hidden;rotatable=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;html=1;' + FONT, 0, top, w, rowH, box);
    top += rowH;
  });
  return box;
}

function umlClass(): string {
  const d = new Drawing();
  const customer = stackBox(d, 'Customer', ['- id: UUID', '- name: String', '- email: String', '+ placeOrder(): Order'], 40, 40, 190, '#EAF2FB', 3);
  const order = stackBox(d, 'Order', ['- id: UUID', '- placedAt: DateTime', '- status: OrderStatus', '+ total(): Money', '+ cancel(): void'], 330, 40, 200, '#EAF2FB', 3);
  const line = stackBox(d, 'OrderLine', ['- quantity: Integer', '- price: Money'], 330, 260, 200, '#EAF2FB');
  const product = stackBox(d, 'Product', ['- sku: String', '- name: String', '- price: Money'], 630, 260, 190, '#EAF2FB');
  const status = stackBox(d, '«enumeration»<br>OrderStatus', ['Open', 'Paid', 'Shipped', 'Cancelled'], 630, 40, 190, '#F4F6F8');
  const assoc = 'endArrow=open;endFill=0;html=1;rounded=0;strokeColor=#5F6B76;fontSize=11;edgeStyle=orthogonalEdgeStyle;';
  d.e(customer, order, '1 … places … 0..*', assoc);
  d.e(order, line, '1 … 1..*', 'endArrow=none;startArrow=diamondThin;startFill=1;startSize=14;html=1;rounded=0;strokeColor=#5F6B76;fontSize=11;edgeStyle=orthogonalEdgeStyle;');
  d.e(line, product, '0..* … 1', assoc);
  d.e(order, status, '', 'endArrow=open;endFill=0;dashed=1;html=1;rounded=0;strokeColor=#5F6B76;edgeStyle=orthogonalEdgeStyle;');
  return d.xml('Class model');
}

function erd(): string {
  const d = new Drawing();
  const customer = stackBox(d, 'customer', ['🔑 id', 'name', 'email', 'country'], 40, 60, 170, '#E6F4EA');
  const order = stackBox(d, 'sales_order', ['🔑 id', '→ customer_id', 'placed_at', 'status'], 300, 60, 170, '#E6F4EA');
  const line = stackBox(d, 'order_line', ['🔑 id', '→ order_id', '→ product_id', 'quantity', 'price'], 560, 60, 170, '#E6F4EA');
  const product = stackBox(d, 'product', ['🔑 id', 'sku', 'name', 'price'], 560, 290, 170, '#E6F4EA');
  const er = (s: string) => 'edgeStyle=entityRelationEdgeStyle;fontSize=12;html=1;endFill=0;startFill=0;strokeColor=#5F6B76;endSize=10;startSize=10;' + s;
  d.e(customer, order, '', er('startArrow=ERmandOne;endArrow=ERzeroToMany;'));
  d.e(order, line, '', er('startArrow=ERmandOne;endArrow=ERoneToMany;'));
  d.e(product, line, '', er('startArrow=ERmandOne;endArrow=ERzeroToMany;'));
  d.v('🔑 primary key · → foreign key', NOTE, 40, 300, 260, 30);
  return d.xml('Data model');
}

// AWS, with the aws4 library's own groups and service icons (colours by service category).
const awsIcon = (icon: string, fill: string) => `sketch=0;outlineConnect=0;fontColor=#232F3E;fillColor=${fill};strokeColor=#ffffff;dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=12;fontStyle=0;aspect=fixed;shape=mxgraph.aws4.resourceIcon;resIcon=mxgraph.aws4.${icon};`;
const awsGroup = (icon: string, stroke: string, font: string, dashed: number) => `points=[[0,0],[0.25,0],[0.5,0],[0.75,0],[1,0],[1,0.25],[1,0.5],[1,0.75],[1,1],[0.75,1],[0.5,1],[0.25,1],[0,1],[0,0.75],[0,0.5],[0,0.25]];outlineConnect=0;gradientColor=none;html=1;whiteSpace=wrap;fontSize=12;fontStyle=0;container=1;pointerEvents=0;collapsible=0;recursiveResize=0;shape=mxgraph.aws4.group;grIcon=mxgraph.aws4.${icon};strokeColor=${stroke};fillColor=none;verticalAlign=top;align=left;spacingLeft=30;fontColor=${font};dashed=${dashed};`;

function aws(): string {
  const d = new Drawing();
  const users = d.v('Users', 'sketch=0;outlineConnect=0;fontColor=#232F3E;gradientColor=none;fillColor=#232F3D;strokeColor=none;dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=12;fontStyle=0;aspect=fixed;pointerEvents=1;shape=mxgraph.aws4.users;', 20, 190, 60, 60);
  const cloud = d.v('AWS Cloud', awsGroup('group_aws_cloud_alt', '#232F3E', '#232F3E', 0), 130, 20, 780, 420);
  const cdn = d.v('CloudFront', awsIcon('cloudfront', '#8C4FFF'), 40, 170, 60, 60, cloud);
  const s3 = d.v('S3 (static files)', awsIcon('s3', '#7AA116'), 40, 310, 60, 60, cloud);
  const region = d.v('Region eu-central-1', awsGroup('group_region', '#00A4A6', '#147EBA', 1), 160, 40, 600, 360, cloud);
  const vpc = d.v('VPC', awsGroup('group_vpc2', '#8C4FFF', '#AAB7B8', 0), 20, 40, 560, 300, region);
  const alb = d.v('Application Load Balancer', 'sketch=0;outlineConnect=0;fontColor=#232F3E;gradientColor=none;fillColor=#8C4FFF;strokeColor=none;dashed=0;verticalLabelPosition=bottom;verticalAlign=top;align=center;html=1;fontSize=12;fontStyle=0;aspect=fixed;pointerEvents=1;shape=mxgraph.aws4.application_load_balancer;', 30, 110, 60, 60, vpc);
  const ecs = d.v('ECS service', awsIcon('ecs', '#ED7100'), 240, 110, 60, 60, vpc);
  const rds = d.v('RDS (PostgreSQL)', awsIcon('rds', '#C925D1'), 450, 110, 60, 60, vpc);
  d.e(users, cdn); d.e(cdn, alb); d.e(cdn, s3); d.e(alb, ecs); d.e(ecs, rds);
  return d.xml('AWS architecture');
}

// Azure, with the azure2 library's own icons (draw.io serves them with the editor).
const azureIcon = (path: string) => `image;aspect=fixed;html=1;points=[];align=center;fontSize=12;image=img/lib/azure2/${path};`;

function azure(): string {
  const d = new Drawing();
  const users = d.v('Users', azureIcon('identity/Users.svg'), 20, 150, 64, 64);
  const sub = d.v('Subscription · Resource group rg-shop-prod', 'rounded=1;arcSize=4;whiteSpace=wrap;html=1;fillColor=#F2F7FD;strokeColor=#0078D4;dashed=1;verticalAlign=top;align=left;spacingLeft=10;spacingTop=6;container=1;collapsible=0;' + FONT, 130, 20, 680, 340);
  const fd = d.v('Front Door', azureIcon('networking/Front_Doors.svg'), 40, 125, 64, 64, sub);
  const app = d.v('App Service', azureIcon('app_services/App_Services.svg'), 230, 125, 64, 64, sub);
  const sql = d.v('SQL Database', azureIcon('databases/SQL_Database.svg'), 420, 60, 48, 64, sub);
  const st = d.v('Storage account', azureIcon('storage/Storage_Accounts.svg'), 420, 210, 64, 52, sub);
  const kv = d.v('Key Vault', azureIcon('security/Key_Vaults.svg'), 590, 125, 64, 64, sub);
  const entra = d.v('Microsoft Entra ID', azureIcon('identity/Azure_Active_Directory.svg'), 860, 140, 70, 64);
  d.e(users, fd); d.e(fd, app); d.e(app, sql); d.e(app, st); d.e(app, kv);
  d.e(app, entra, 'Sign-in', DASHED_EDGE + 'exitX=0.5;exitY=0;entryX=0.5;entryY=0;');
  return d.xml('Azure architecture');
}

// SAP, in the look of SAP's BTP solution diagrams (blue areas, grey systems), with SAP icons
// from draw.io's SAP library.
const SAP_AREA = 'rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor=#EBF8FF;strokeColor=#0070F2;verticalAlign=top;align=left;spacingLeft=12;spacingTop=8;fontStyle=1;container=1;collapsible=0;' + FONT;
const SAP_GREY_AREA = 'rounded=1;arcSize=6;whiteSpace=wrap;html=1;fillColor=#F5F6F7;strokeColor=#475E75;verticalAlign=top;align=left;spacingLeft=12;spacingTop=8;fontStyle=1;container=1;collapsible=0;' + FONT;
const SAP_BOX = 'rounded=1;arcSize=10;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#0070F2;' + FONT;
const SAP_GREY_BOX = 'rounded=1;arcSize=10;whiteSpace=wrap;html=1;fillColor=#FFFFFF;strokeColor=#475E75;' + FONT;
const sapIcon = (name: string) => `shape=mxgraph.sap.icon;labelPosition=center;verticalLabelPosition=bottom;align=center;verticalAlign=top;strokeWidth=1;strokeColor=#D5DADD;fillColor=#EDEFF0;gradientColor=#FCFCFC;gradientDirection=west;aspect=fixed;perimeter=ellipsePerimeter;SAPIcon=${name};fontSize=11;`;
const SAP_EDGE = 'edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=blockThin;endFill=1;strokeColor=#0070F2;strokeWidth=1.5;fontSize=11;fontColor=#1D2D3E;';

function sapLandscape(): string {
  const d = new Drawing();
  const onprem = d.v('S/4HANA (on-premise or private cloud)', SAP_GREY_AREA, 20, 20, 760, 170);
  const tiers = [['DEV', 'Development', 'Client 100 · customizing<br>Client 110 · unit test'], ['QAS', 'Quality', 'Client 200 · integration<br>and user acceptance test'], ['PRD', 'Production', 'Client 300 · live']];
  const ids = tiers.map(([sid, name, clients], i) => d.v(`<b>${sid}</b> · ${name}<br><font style="font-size: 11px" color="#5B738B">${clients}</font>`, SAP_GREY_BOX, 30 + i * 250, 60, 200, 90, onprem));
  d.e(ids[0], ids[1], 'Transport', SAP_EDGE); d.e(ids[1], ids[2], 'Transport', SAP_EDGE);
  const btp = d.v('SAP BTP global account', SAP_AREA, 20, 250, 760, 210);
  const subs = ['Subaccount DEV', 'Subaccount TEST', 'Subaccount PROD'].map((name, i) => d.v(`<b>${name}</b><br><font style="font-size: 11px" color="#5B738B">Cloud Foundry · Integration Suite</font>`, SAP_BOX, 30 + i * 250, 60, 200, 70, btp));
  d.e(subs[0], subs[1], 'Cloud Transport Mgmt', SAP_EDGE); d.e(subs[1], subs[2], 'Cloud Transport Mgmt', SAP_EDGE);
  d.v('', sapIcon('SAP_BTP,_Cloud_Foundry_runtime'), 690, 150, 40, 40, btp);
  ids.forEach((id, i) => d.e(id, subs[i], '', DASHED_EDGE + 'strokeColor=#475E75;endArrow=none;'));
  d.v('Transports via TMS / gCTS; sandbox and training systems as needed.', NOTE, 20, 470, 760, 24);
  return d.xml('SAP system landscape');
}

function sapIntegration(): string {
  const d = new Drawing();
  const onprem = d.v('On-premise', SAP_GREY_AREA, 20, 60, 220, 300);
  const s4 = d.v('<b>SAP S/4HANA</b><br><font style="font-size: 11px" color="#5B738B">Finance, logistics</font>', SAP_GREY_BOX, 20, 60, 180, 70, onprem);
  const cc = d.v('Cloud Connector', sapIcon('Cloud_Connector2'), 80, 190, 50, 50, onprem);
  const btp = d.v('SAP BTP', SAP_AREA, 300, 20, 360, 380);
  const cpi = d.v('Integration Suite', sapIcon('SAP_Integration_Suite'), 60, 70, 60, 60, btp);
  const ids = d.v('Cloud Identity Services', sapIcon('SAP_Cloud_Identity_Service'), 240, 70, 60, 60, btp);
  const app = d.v('<b>Extension app</b><br><font style="font-size: 11px" color="#5B738B">CAP on Cloud Foundry</font>', SAP_BOX, 40, 220, 280, 70, btp);
  const other = d.v('Other systems', SAP_GREY_AREA, 720, 60, 220, 300);
  const saas = d.v('<b>Non-SAP cloud app</b><br><font style="font-size: 11px" color="#5B738B">e.g. CRM</font>', SAP_GREY_BOX, 20, 60, 180, 70, other);
  const edi = d.v('<b>Partners</b><br><font style="font-size: 11px" color="#5B738B">EDI · B2B</font>', SAP_GREY_BOX, 20, 180, 180, 70, other);
  d.e(s4, cc, 'RFC / OData', SAP_EDGE + 'endArrow=none;');
  d.e(cc, cpi, 'Secure tunnel', SAP_EDGE);
  d.e(cpi, saas, 'REST / SOAP', SAP_EDGE);
  d.e(cpi, edi, 'AS2 / SFTP', SAP_EDGE);
  d.e(app, cpi, 'APIs', SAP_EDGE);
  d.e(ids, app, 'Sign-in', DASHED_EDGE + 'strokeColor=#0070F2;');
  return d.xml('SAP integration');
}

function governance(): string {
  const d = new Drawing();
  const box = (fill: string, stroke: string) => `rounded=1;arcSize=10;whiteSpace=wrap;html=1;fillColor=${fill};strokeColor=${stroke};` + FONT;
  const tree = 'edgeStyle=orthogonalEdgeStyle;rounded=0;html=1;endArrow=none;strokeColor=#5F6B76;';
  const sponsor = d.v('<b>Sponsor</b><br><font style="font-size: 11px">Owns the business case</font>', box('#E6F4EA', '#3E8E5A'), 340, 20, 200, 60);
  const steer = d.v('<b>Steering committee</b><br><font style="font-size: 11px">Monthly: scope, budget, risks</font>', box('#E6F4EA', '#3E8E5A'), 340, 120, 200, 60);
  const pmo = d.v('<b>Programme lead / PMO</b><br><font style="font-size: 11px">Weekly: plan, RAID, reporting</font>', box('#EAF2FB', '#4A7BB7'), 340, 230, 200, 60);
  const da = d.v('<b>Design authority</b><br><font style="font-size: 11px">Architecture and design decisions</font>', box('#FFF4DE', '#C99A2E'), 640, 230, 200, 60);
  d.e(sponsor, steer, '', tree); d.e(steer, pmo, '', tree);
  d.e(pmo, da, 'Escalates', DASHED_EDGE + 'endArrow=none;');
  ['Finance', 'Supply chain', 'Data & integration', 'Change & training'].forEach((name, i) => {
    const ws = d.v(`<b>${name}</b><br><font style="font-size: 11px">Workstream lead</font>`, box('#FFFFFF', '#4A7BB7'), 40 + i * 205, 350, 180, 56);
    d.e(pmo, ws, '', tree + 'exitX=0.5;exitY=1;entryX=0.5;entryY=0;');
  });
  return d.xml('Project governance');
}

function cutover(): string {
  return swimlanes('Cutover weekend', ['Business', 'IT / Basis', 'Data migration'], [
    { lane: 0, at: 0, label: 'Business freeze', kind: 'start' },
    { lane: 1, at: 1, label: 'Back up and lock old system' },
    { lane: 2, at: 2, label: 'Load and reconcile data' },
    { lane: 0, at: 3, label: 'Validate key data' },
    { lane: 0, at: 4, label: 'Go / no-go', kind: 'decision' },
    { lane: 1, at: 5, label: 'Open for users', kind: 'end' },
    { lane: 1, at: 4, label: 'Roll back', kind: 'end' },
  ], [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5, 'Go', 'exitX=1;exitY=0.5;'], [4, 6, 'No-go', 'exitX=0.5;exitY=1;']], false, 'Cutover plan');
}

const BUILDERS: Record<string, () => string> = {
  'flowchart': flowchart, 'swimlane-h': swimlaneHorizontal, 'swimlane-v': swimlaneVertical,
  'c4-context': c4Context, 'c4-container': c4Container, 'uml-sequence': umlSequence, 'uml-class': umlClass, 'erd': erd,
  'aws': aws, 'azure': azure, 'sap-landscape': sapLandscape, 'sap-integration': sapIntegration,
  'governance': governance, 'cutover': cutover,
};

/** The starter's drawing as draw.io XML, or '' for an unknown key. */
export function diagramStarterXml(key: string): string {
  const build = BUILDERS[key];
  return build ? build() : '';
}
