import { afterEach, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import { connect, type Socket } from 'node:net';
import { createProvider } from '../packages/plugin-chat/src/providers.js';
import { createProviderTransport } from '../packages/plugin-chat/src/transport.js';
import { configSchema } from '../packages/plugin-chat/src/server.js';
import { createServer as createPortal } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/config.js';
import chat from '../packages/plugin-chat/src/server.js';

const cleanup: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});
async function listen(server: Server) {
  const sockets = new Set<Socket>();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return (server.address() as { port: number }).port;
}
async function fixture(provider: string, stall = false) {
  const requests: string[] = [];
  const origin = createServer(async (req, res) => {
    for await (const _chunk of req) {
      /* consume provider body */
    }
    if (stall) {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      res.write('{"message":{"content":"start"}}\n');
      return;
    }
    if (provider === 'ollama') {
      res.writeHead(200, { 'content-type': 'application/x-ndjson' });
      res.write('{"message":{"content":"für"}}\n');
      setImmediate(() => res.end('{"done":true}\n'));
    } else {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(
        'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"für"}\n\n',
      );
      setImmediate(() =>
        res.end(
          'event: response.completed\ndata: {"type":"response.completed","response":{"id":"r"}}\n\n',
        ),
      );
    }
  });
  const originPort = await listen(origin);
  let available = true;
  const proxy = createServer();
  proxy.on('connect', (req, socket, head) => {
    requests.push(req.url!);
    if (!available) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      return;
    }
    // Resolve the target in the proxy, not the API process: model.internal
    // deliberately has no local DNS record, like a Tailnet MagicDNS name.
    const upstream = connect(originPort, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    upstream.on('error', () => socket.destroy());
    socket.on('error', () => upstream.destroy());
    socket.on('close', () => upstream.destroy());
  });
  const proxyPort = await listen(proxy);
  const transport = createProviderTransport(`http://127.0.0.1:${proxyPort}`);
  cleanup.push(transport.close);
  const adapter = createProvider(
    {
      CSP_CHAT_PROVIDER: provider,
      CSP_CHAT_MODEL: 'test-model',
      CSP_CHAT_OLLAMA_URL: 'http://model.internal:11434',
      CSP_CHAT_OPENAI_URL: 'http://model.internal:11434/v1',
      CSP_CHAT_OPENAI_API_KEY: 'test-only',
      CSP_CHAT_AZURE_ENDPOINT: 'http://model.internal:11434',
      CSP_CHAT_AZURE_API_KEY: 'test-only',
    },
    transport.fetch,
  );
  const stream = (signal = new AbortController().signal) =>
    adapter.stream({
      messages: [{ role: 'user', content: 'Hallo' }],
      maxTokens: 128,
      signal,
    });
  return {
    requests,
    stream,
    setAvailable: (value: boolean) => {
      available = value;
    },
  };
}
async function collect(stream: AsyncIterable<string>) {
  let output = '';
  for await (const value of stream) output += value;
  return output;
}
for (const provider of ['ollama', 'openai', 'azure']) {
  it(`streams ${provider} through HTTP CONNECT with proxy-side DNS`, async () => {
    const { requests, stream } = await fixture(provider);
    expect(await collect(stream())).toBe('für');
    expect(requests).toEqual(['model.internal:11434']);
  });
}
it('aborts a stalled proxied stream on cancellation and deadline', async () => {
  const { stream } = await fixture('ollama', true);
  const controller = new AbortController();
  const iterator = stream(controller.signal)[Symbol.asyncIterator]();
  expect((await iterator.next()).value).toBe('start');
  const next = iterator.next();
  controller.abort();
  await expect(next).rejects.toThrow();
  await expect(collect(stream(AbortSignal.timeout(50)))).rejects.toThrow();
});
it('fails closed without a proxy and reconnects when it returns', async () => {
  const { stream, requests, setAvailable } = await fixture('ollama');
  setAvailable(false);
  await expect(collect(stream())).rejects.toThrow();
  expect(requests).toHaveLength(1);
  setAvailable(true);
  expect(await collect(stream())).toBe('für');
  expect(requests).toHaveLength(2);
});
it('keeps dispatchers scoped to each customer and preserves the direct fetch without configuration', async () => {
  const fetcher = vi.fn(async () => new Response('ok')) as typeof fetch;
  expect(createProviderTransport(undefined, fetcher).fetch).toBe(fetcher);
  const a = createProviderTransport('http://127.0.0.1:1055', fetcher);
  const b = createProviderTransport('http://127.0.0.1:2055', fetcher);
  cleanup.push(a.close, b.close);
  await a.fetch('http://model.internal');
  await b.fetch('http://model.internal');
  const calls = vi.mocked(fetcher).mock.calls;
  expect(calls[0][1]).toHaveProperty('dispatcher');
  expect(calls[0][1]).not.toEqual(calls[1][1]);
});
it('validates the runtime proxy origin, including in demo mode', () => {
  for (const value of [
    'socks5://proxy:1055',
    'https://proxy:1055',
    'http://u:p@proxy',
    'http://proxy/path',
    'http://proxy?key=secret',
    'http://proxy#x',
    '',
  ]) {
    expect(
      configSchema.safeParse({ CSP_DEMO: 'true', CSP_CHAT_PROXY_URL: value })
        .success,
    ).toBe(false);
  }
  expect(
    configSchema.parse({
      CSP_DEMO: 'true',
      CSP_CHAT_PROXY_URL: 'http://localhost:1055',
    }).CSP_CHAT_PROXY_URL,
  ).toBe('http://localhost:1055');
});
it('uses the same instance proxy for chat transcription without exposing it publicly', async () => {
  const fetcher = vi.fn(
    async () =>
      new Response('{"text":"Hallo"}', {
        headers: { 'content-type': 'application/json' },
      }),
  ) as typeof fetch;
  const app = await createPortal({
    config: publicConfig({}),
    env: {
      CSP_CHAT_PROVIDER: 'openai',
      CSP_CHAT_MODEL: 'test',
      CSP_CHAT_OPENAI_API_KEY: 'test-only',
      CSP_CHAT_PROXY_URL: 'http://localhost:1055',
    },
    fetch: fetcher,
    plugins: [chat],
  });
  cleanup.push(() => app.close());
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/chat/transcriptions',
    headers: { 'content-type': 'audio/webm' },
    payload: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
  });
  expect(response.statusCode).toBe(200);
  expect(vi.mocked(fetcher).mock.calls[0][1]).toHaveProperty('dispatcher');
  expect((await app.inject('/api/v1/chat/capabilities')).body).not.toContain(
    '1055',
  );
});
