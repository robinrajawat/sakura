import { describe, it, expect } from 'vitest';
import { handleMcpRequest, allowCall, PROMPTS } from '../src/mcpServer';
import { SignInExpiredError, type FirestoreReader } from '../src/firestoreRest';

const db: FirestoreReader = { async get() { return null; }, async list() { return []; }, async batchGet() { return []; } };
const post = (body: unknown, raw = false) => new Request('https://x/mcp', { method: 'POST', body: raw ? String(body) : JSON.stringify(body) });

describe('mcpServer', () => {
  it('answers only POST', async () => {
    const res = await handleMcpRequest(new Request('https://x/mcp'), 'u', db);
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('POST');
  });
  it('bad JSON, unknown methods and unknown tools are JSON-RPC errors', async () => {
    expect(((await (await handleMcpRequest(post('{', true), 'u', db)).json()) as { error: { code: number } }).error.code).toBe(-32700);
    expect(((await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 1, method: 'resources/list' }), 'u', db)).json()) as { error: { code: number } }).error.code).toBe(-32601);
    expect(((await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'write_doc' } }), 'u', db)).json()) as { error: { code: number } }).error.code).toBe(-32602);
  });
  it('an unknown protocol version gets one the server speaks', async () => {
    const r = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }), 'u', db)).json()) as { result: { protocolVersion: string } };
    expect(r.result.protocolVersion).toBe('2025-06-18');
  });
  it('batches answer each request and skip notifications', async () => {
    const r = (await (await handleMcpRequest(post([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }]), 'u', db)).json()) as unknown[];
    expect(r).toHaveLength(1);
  });
  it('an ended sign-in says how to reconnect; other failures never echo content', async () => {
    const expired: FirestoreReader = { async get() { throw new SignInExpiredError(); }, async list() { throw new SignInExpiredError(); }, async batchGet() { throw new SignInExpiredError(); } };
    const r = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_documents', arguments: {} } }), 'u2', expired)).json()) as { result: { isError: boolean; content: Array<{ text: string }> } };
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].text).toMatch(/connect again/);
    const broken: FirestoreReader = { async get() { throw new Error('secret row text'); }, async list() { return []; }, async batchGet() { return []; } };
    const b = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_documents', arguments: {} } }), 'u3', broken)).json()) as { result: { content: Array<{ text: string }> } };
    expect(b.result.content[0].text).not.toContain('secret');
  });
  it('limits calls per person per minute', () => {
    for (let i = 0; i < 60; i++) expect(allowCall('rate', 1000)).toBe(true);
    expect(allowCall('rate', 1000)).toBe(false);
    expect(allowCall('rate', 62_000)).toBe(true);
  });
});

describe('server icon', () => {
  it('initialize names the app-icon tile', async () => {
    const r = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } }), 'u', db)).json()) as { result: { serverInfo: { icons: Array<{ src: string }> } } };
    expect(r.result.serverInfo.icons[0].src).toBe('https://www.sakura-notes.com/icon-512-pwa.png');
  });
});

describe('prompts and guidance', () => {
  it('lists ready-made starters and fills them in', async () => {
    const init = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }), 'u', db)).json()) as { result: { capabilities: { prompts?: unknown }; instructions: string } };
    expect(init.result.capabilities.prompts).toBeTruthy();
    expect(init.result.instructions).toMatch(/read it again with get_document/);
    expect(init.result.instructions).not.toMatch(/send_document/); // read-only by default
    const sending = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 5, method: 'initialize', params: { protocolVersion: '2025-06-18' } }), 'u', db, { scopes: ['notes:read', 'inbox:write'] })).json()) as { result: { instructions: string } };
    expect(sending.result.instructions).toMatch(/send_document puts a NEW draft/);
    const tools = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 6, method: 'tools/list' }), 'u', db, { scopes: ['notes:read', 'inbox:write'] })).json()) as { result: { tools: Array<{ name: string }> } };
    expect(tools.result.tools.map((t) => t.name)).toContain('send_document');
    const list = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 2, method: 'prompts/list' }), 'u', db)).json()) as { result: { prompts: Array<{ name: string }> } };
    expect(list.result.prompts.map((p) => p.name)).toEqual(PROMPTS.map((p) => p.name));
    const got = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 3, method: 'prompts/get', params: { name: 'work_on_document', arguments: { document: 'System landscape' } } }), 'u', db)).json()) as { result: { messages: Array<{ role: string; content: { text: string } }> } };
    expect(got.result.messages[0].role).toBe('user');
    expect(got.result.messages[0].content.text).toContain('"System landscape"');
    expect(got.result.messages[0].content.text).toMatch(/re-read it with get_document before each answer/);
    const bad = (await (await handleMcpRequest(post({ jsonrpc: '2.0', id: 4, method: 'prompts/get', params: { name: 'nope' } }), 'u', db)).json()) as { error: { code: number } };
    expect(bad.error.code).toBe(-32602);
  });
});

describe('what a connection is offered, by its permissions', () => {
  it('send_document and suggest_diagram_change only with their own permission; get_diagram always', async () => {
    const { toolsFor, instructionsFor } = await import('../src/mcpServer');
    const names = (s: string[]) => toolsFor(s).map((t) => t.name);
    expect(names(['notes:read'])).toContain('get_diagram');
    expect(names(['notes:read'])).not.toContain('send_document');
    expect(names(['notes:read'])).not.toContain('suggest_diagram_change');
    expect(names(['notes:read', 'suggest:write'])).toContain('suggest_diagram_change');
    expect(names(['notes:read', 'suggest:write'])).toContain('suggest_document_changes');
    expect(names(['notes:read'])).not.toContain('suggest_document_changes');
    expect(names(['notes:read', 'suggest:write'])).not.toContain('send_document');
    expect(names(['notes:read', 'inbox:write'])).toContain('send_document');
    expect(instructionsFor(['notes:read', 'suggest:write'])).toContain('suggest_diagram_change');
    expect(instructionsFor(['notes:read'])).not.toContain('suggest_diagram_change');
    // The "what can you do" offer names what this connection may do.
    expect(instructionsFor(['notes:read'])).toContain('go through their To-Dos (todos), or search across their notes. Keep');
    expect(instructionsFor(['notes:read', 'suggest:write', 'inbox:write'])).toContain('search across their notes, suggest changes to one of them or its diagrams (suggest_document_changes, suggest_diagram_change), or turn something they paste into a new Sakura draft (send_document). Keep');
  });
});
