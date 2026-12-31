// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { InMemoryTransport, createMcpHandler } from '@modelcontextprotocol/server';
import { CanvasFileStore } from './canvasFileStore';
import { buildServer } from './serverFactory';

const golden = JSON.parse(readFileSync(new URL('./__fixtures__/server-v1-golden.json', import.meta.url), 'utf8'));

const canvasTool = JSON.parse(readFileSync(new URL('./__fixtures__/canvas-tool.json', import.meta.url), 'utf8'));
const toolsWithCanvas = [...golden.tools, canvasTool];

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
const norm = (v: unknown) =>
  JSON.parse(
    JSON.stringify(v)
      .replace(UUID, '<uuid>')
      .replace(/(\\*"(?:x|y)\\*": )\d+/g, '$10')
      .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<ts>')
      .replace(/resolve under [^"\\]+/g, 'resolve under <root>'),
  );

type Connected = { client: Client; close: () => Promise<void> };

async function connectLegacy(store: CanvasFileStore): Promise<Connected> {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = buildServer(store);
  await server.connect(serverSide);
  const client = new Client({ name: 'protocol-test', version: '0' });
  await client.connect(clientSide);
  return { client, close: async () => { await client.close(); await server.close(); } };
}

async function connectModern(store: CanvasFileStore): Promise<Connected> {
  const handler = createMcpHandler(() => buildServer(store));
  const transport = new StreamableHTTPClientTransport(new URL('http://test.local/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
  });
  const client = new Client({ name: 'protocol-test', version: '0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(transport);
  return { client, close: async () => { await client.close(); } };
}

const ERAS = [
  { era: '2025 (initialize)', revision: '2025-11-25', serverMeta: false, connect: connectLegacy },
  { era: '2026-07-28 (stateless)', revision: '2026-07-28', serverMeta: true, connect: connectModern },
] as const;

const SERVER_INFO_KEY = 'io.modelcontextprotocol/serverInfo';

describe('sovern-canvas protocol, a 2025 client that asks for 2025-06-18 (what Claude Code sends)', () => {
  it('is answered in 2025-06-18 with the identity and capabilities the v1 server gave', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sovern-protocol-'));
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const server = buildServer(new CanvasFileStore(join(dir, 'board.canvas')));
    try {
      await server.connect(serverSide);
      const reply = new Promise<{ result?: Record<string, unknown> }>((resolve) => {
        clientSide.onmessage = (m) => resolve(m as { result?: Record<string, unknown> });
      });
      await clientSide.start();
      await clientSide.send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code-like', version: '0' } },
      });
      const { result } = await reply;
      expect(result).toEqual(golden.initialize);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('sovern-canvas protocol, 2026-07-28 wire', () => {
  const MODERN_HEADERS = {
    accept: 'application/json, text/event-stream',
    'content-type': 'application/json',
    'mcp-protocol-version': '2026-07-28',
  };
  const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientInfo': { name: 'wire-test', version: '0' }, 'io.modelcontextprotocol/clientCapabilities': {} };
  let dir: string;
  let handler: ReturnType<typeof createMcpHandler>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sovern-protocol-'));
    handler = createMcpHandler(() => buildServer(new CanvasFileStore(join(dir, 'board.canvas'))));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const post = async (method: string, params: Record<string, unknown> = {}) => {
    const res = await handler.fetch(
      new Request('http://test.local/mcp', {
        method: 'POST',
        headers: { ...MODERN_HEADERS, 'mcp-method': method },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { ...params, _meta: meta } }),
      }),
    );
    return { status: res.status, body: await res.json() };
  };

  it('server/discover names the one revision it serves, the tools capability and a conservative cache policy', async () => {
    const { status, body } = await post('server/discover');
    expect(status).toBe(200);
    expect(body.result).toMatchObject({
      supportedVersions: ['2026-07-28'],
      capabilities: golden.initialize.capabilities,
      ttlMs: 0,
      cacheScope: 'private',
    });
    expect(body.result._meta['io.modelcontextprotocol/serverInfo']).toMatchObject(golden.initialize.serverInfo);
  });

  it('tools/list carries the cache fields the revision makes mandatory', async () => {
    const { body } = await post('tools/list');
    expect(body.result).toMatchObject({ ttlMs: 0, cacheScope: 'private' });
    expect(body.result.tools).toEqual(toolsWithCanvas);
  });
});

describe.each(ERAS)('sovern-canvas protocol, era $era', ({ revision, serverMeta, connect }) => {
  let dir: string;
  let conn: Connected;
  const prevDir = process.env.SOVERN_ARTIFACT_DIR;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'sovern-protocol-'));
    process.env.SOVERN_ARTIFACT_DIR = dir;
    conn = await connect(new CanvasFileStore(join(dir, 'board.canvas')));
  });

  afterEach(async () => {
    await conn.close();
    if (prevDir === undefined) delete process.env.SOVERN_ARTIFACT_DIR;
    else process.env.SOVERN_ARTIFACT_DIR = prevDir;
    rmSync(dir, { recursive: true, force: true });
  });

  it(`negotiates the ${revision} revision`, () => {
    expect(conn.client.getNegotiatedProtocolVersion()).toBe(revision);
  });

  it('keeps the server identity and advertises only the tools capability', () => {
    expect(conn.client.getServerVersion()).toMatchObject(golden.initialize.serverInfo);
    expect(conn.client.getServerCapabilities()).toEqual(golden.initialize.capabilities);
  });

  it('preserves the eight v1 tools and appends only the canvas contract', async () => {
    const { tools } = await conn.client.listTools();
    expect(tools.map((t) => t.name)).toEqual(toolsWithCanvas.map((t: { name: string }) => t.name));
    expect(JSON.parse(JSON.stringify(tools))).toEqual(toolsWithCanvas);
  });

  it('exposes the revision-checked canvas contract over the negotiated transport', async () => {
    const call = async (command: string, args: Record<string, unknown> = {}) => {
      const response = await conn.client.callTool({ name: 'canvas', arguments: { command, ...args } });
      expect(response.isError).not.toBe(true);
      return JSON.parse((response.content as { text: string }[])[0].text);
    };
    await conn.client.callTool({ name: 'create_node', arguments: { label: 'Initial', layer: 'projects' } });
    const board = (await call('boards')).boards[0].id;
    const { revision } = await call('read', { board });
    const created = await call('create', { board, revision, id: 'topic', label: 'idea:Example' });
    expect(created.result).toMatchObject({ id: 'topic', text: 'Example', metadata: { 'sovern:metacode': 'idea' } });
    expect(await call('search', { board, query: 'idea:' })).toMatchObject({ result: [{ id: 'topic' }] });
    expect(await conn.client.callTool({ name: 'canvas', arguments: { command: 'update', board,
      id: 'topic', revision, metacode: 'task' } })).toMatchObject({ isError: true });
  });

  it('writes through to the board: create_node and update_node are visible to read_graph and on disk', async () => {
    const textOf = (r: unknown) => (r as { content: { text: string }[] }).content[0].text;
    const created = await conn.client.callTool({ name: 'create_node', arguments: { label: 'Persist', layer: 'human' } });
    const id = /ID: (\S+)/.exec(textOf(created))![1];
    await conn.client.callTool({ name: 'update_node', arguments: { node_id: id, patch: { label: 'Persist 2', status: 'active' } } });

    type Node = { id: string; text: string; metadata: Record<string, string> };
    const viaTool = JSON.parse(textOf(await conn.client.callTool({ name: 'read_graph', arguments: {} }))).nodes as Node[];
    const onDisk = JSON.parse(readFileSync(join(dir, 'board.canvas'), 'utf8')).nodes as Node[];
    for (const nodes of [viaTool, onDisk]) {
      const node = nodes.find((n) => n.id === id);
      expect(node?.text).toBe('Persist 2');
      expect(node?.metadata['sovern:status']).toBe('active');
    }
  });

  it('answers the recorded v1 calls with the same texts, errors included', async () => {
    let nodeId = '';
    for (const call of golden.calls as { name: string; args: Record<string, unknown>; response: unknown }[]) {
      const args = JSON.parse(JSON.stringify(call.args).replace(/<uuid>/g, nodeId));
      const result = await conn.client.callTool({ name: call.name, arguments: args });
      const { _meta, ...rest } = result as { _meta?: Record<string, unknown> } & Record<string, unknown>;
      if (serverMeta) expect(_meta?.[SERVER_INFO_KEY], `${call.name}: serverInfo in _meta`).toMatchObject(golden.initialize.serverInfo);
      else expect(_meta, `${call.name}: no _meta in the 2025 era`).toBeUndefined();
      expect({ call: call.name, response: norm(rest) }, call.name).toEqual({ call: call.name, response: norm(call.response) });
      if (call.name === 'create_node' && !(result as { isError?: boolean }).isError) {
        nodeId = /ID: (\S+)/.exec((result as { content: { text: string }[] }).content[0].text)![1];
      }
    }
  });
});
