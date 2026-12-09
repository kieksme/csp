import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createRequire } from 'node:module';

// zod is a dependency of the packages, not of the repo root.
const { z } = createRequire(
  new URL('../../packages/plugin-chat/package.json', import.meta.url),
)('zod') as typeof import('../../packages/plugin-chat/node_modules/zod');

export const FAKE_TOKEN = 'fake-mcp-token';
/** A minimal interactive MCP App: handshake, tool-result rendering, tools/call. */
export const APP_HTML = `<!doctype html><html><body><p id="v">synthetic app</p><button id="b">Aktualisieren</button><script>
let next = 1;
const pending = new Map();
const rpc = (method, params) => new Promise((resolve) => {
  const id = next++;
  pending.set(id, resolve);
  parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*');
});
addEventListener('message', (e) => {
  const m = e.data;
  if (m && m.id !== undefined && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  else if (m && m.method === 'ui/notifications/tool-result')
    document.getElementById('v').textContent = 'Temperatur: ' + m.params.structuredContent.temp;
});
document.getElementById('b').onclick = async () => {
  const r = await rpc('tools/call', { name: 'refresh', arguments: {} });
  document.getElementById('v').textContent = 'Aktualisiert: ' + JSON.parse(r.result.content[0].text).temp;
};
rpc('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'fake', version: '1' }, appCapabilities: {} })
  .then(() => parent.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized', params: {} }, '*'));
</script></body></html>`;

export interface FakeMcp {
  url: string;
  calls: { name: string; args: unknown }[];
  authorizations: (string | undefined)[];
  close(): Promise<void>;
}

/** A synthetic MCP server with MCP Apps metadata. Only used in tests. */
export async function startFakeMcp(): Promise<FakeMcp> {
  const calls: FakeMcp['calls'] = [];
  const authorizations: FakeMcp['authorizations'] = [];
  const html = {
    mimeType: 'text/html;profile=mcp-app',
    text: APP_HTML,
  };
  const build = () => {
    const server = new McpServer({ name: 'fake', version: '1.0.0' });
    const text = (value: unknown) => ({
      content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    });
    server.registerTool(
      'show_weather',
      {
        description: 'Zeigt Beispielwetter (synthetisch).',
        inputSchema: { city: z.string().optional() },
        _meta: { ui: { resourceUri: 'ui://fake/weather.html' } },
      },
      async (args) => {
        calls.push({ name: 'show_weather', args });
        return {
          ...text({ city: args.city ?? 'Musterstadt', temp: 21 }),
          structuredContent: { city: args.city ?? 'Musterstadt', temp: 21 },
        };
      },
    );
    server.registerTool(
      'refresh',
      {
        description: 'Nur für die App.',
        inputSchema: {},
        _meta: { ui: { visibility: ['app'] } },
      },
      async (args) => {
        calls.push({ name: 'refresh', args });
        return text({ temp: 22 });
      },
    );
    server.registerTool(
      'secret',
      { description: 'Nicht freigegeben.', inputSchema: {} },
      async (args) => {
        calls.push({ name: 'secret', args });
        return text('nope');
      },
    );
    server.registerTool(
      'big',
      {
        description: 'Sehr langes Ergebnis.',
        inputSchema: {},
      },
      async () => text('x'.repeat(50_000)),
    );
    server.registerTool(
      'bad_mime',
      {
        description: 'UI mit falschem MIME-Type.',
        inputSchema: {},
        _meta: { ui: { resourceUri: 'ui://fake/bad.html' } },
      },
      async () => text('ok'),
    );
    server.registerResource(
      'weather',
      'ui://fake/weather.html',
      { mimeType: html.mimeType },
      async () => ({ contents: [{ uri: 'ui://fake/weather.html', ...html }] }),
    );
    server.registerResource(
      'bad',
      'ui://fake/bad.html',
      { mimeType: 'text/html' },
      async () => ({
        contents: [
          { uri: 'ui://fake/bad.html', mimeType: 'text/html', text: APP_HTML },
        ],
      }),
    );
    // Exists, but no tool points to it: must never be served.
    server.registerResource(
      'orphan',
      'ui://fake/orphan.html',
      { mimeType: html.mimeType },
      async () => ({ contents: [{ uri: 'ui://fake/orphan.html', ...html }] }),
    );
    return server;
  };
  const http: Server = createServer(async (req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: 'http://127.0.0.1:1/' }).end();
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString();
    authorizations.push(req.headers.authorization);
    if (req.headers.authorization !== `Bearer ${FAKE_TOKEN}`) {
      res.writeHead(401).end();
      return;
    }
    const server = build();
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers))
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const response = await transport.handleRequest(
      new Request('http://localhost/', {
        method: req.method,
        headers,
        body: req.method === 'POST' ? body : undefined,
      }),
      { parsedBody: body ? JSON.parse(body) : undefined },
    );
    res.writeHead(
      response.status,
      Object.fromEntries(response.headers.entries()),
    );
    res.end(await response.text());
    await server.close();
  });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  const { port } = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    calls,
    authorizations,
    close: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections();
        http.close(() => resolve());
      }),
  };
}
