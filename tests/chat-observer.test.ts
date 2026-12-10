import http from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/build.js';
import chat from '../packages/plugin-chat/src/server.js';
import {
  SDK_VERSION,
  type ChatFinishedEvent,
  type ChatObserver,
  type ChatObserverEvent,
  type ChatRequestEvent,
  type ServerPlugin,
} from '../packages/sdk/src/index.js';

const config = publicConfig({ CSP_DEMO: 'true', CSP_CONTACT_PHONE: '+49000' });
const supportConfig = publicConfig({
  CSP_DEMO: 'true',
  CSP_CONTACT_PHONE: '+49000',
  CSP_TEAMS_DEMO: 'true',
});
const OLLAMA = {
  CSP_CHAT_PROVIDER: 'ollama',
  CSP_CHAT_MODEL: 'local-test',
  CSP_CHAT_OLLAMA_URL: 'http://ollama.example.invalid:11434',
};
const ID = '5b3c1a52-6f0e-4d57-9c1f-0a1b2c3d4e5f';
const line = (content: string) =>
  JSON.stringify({ message: { content }, done: false }) + '\n';

type Mode = 'ok' | 'fail' | 'hang';
/** Scripted Ollama: the mode decides how the next provider call behaves. */
function provider(answer = ['Synthetische ', 'Testantwort.']) {
  const state = { mode: 'ok' as Mode, calls: 0 };
  const fetcher = (async (_url: unknown, init?: RequestInit) => {
    state.calls++;
    if (state.mode === 'fail') throw new Error('provider down');
    const encoder = new TextEncoder();
    if (state.mode === 'hang')
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(line('Anfang')));
            init?.signal?.addEventListener('abort', () =>
              controller.error(new Error('aborted')),
            );
          },
        }),
      );
    return new Response(answer.map(line).join(''));
  }) as typeof fetch;
  return Object.assign(state, { fetcher });
}

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});
const probe = (observer: ChatObserver): ServerPlugin => ({
  id: 'probe',
  sdkVersion: `^${SDK_VERSION}`,
  requires: ['chat'],
  configSchema: { parse: () => {} } as never,
  setup: (ctx) => void ctx.chat!.observe!(observer),
});
async function start(options: {
  env?: Record<string, string>;
  fetch?: typeof fetch;
  observer?: ChatObserver;
  plugins?: ServerPlugin[];
  config?: typeof config;
}) {
  const app = await createServer({
    config: options.config ?? config,
    env: options.env ?? OLLAMA,
    fetch: options.fetch,
    plugins: [
      chat,
      ...(options.observer ? [probe(options.observer)] : []),
      ...(options.plugins ?? []),
    ],
  });
  apps.push(app);
  return app;
}
const body = (extra: Record<string, unknown> = {}, content = 'Hallo Team') => ({
  messages: [{ role: 'user', content }],
  ...extra,
});
const post = (
  app: Awaited<ReturnType<typeof createServer>>,
  payload: unknown = body(),
) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/chat',
    payload: payload as never,
  });
const recorder = () => {
  const events: ChatObserverEvent[] = [];
  return {
    events,
    observer: ((e) => void events.push(e)) as ChatObserver,
    requests: () =>
      events.filter((e): e is ChatRequestEvent => e.type === 'request'),
    finished: () =>
      events.filter((e): e is ChatFinishedEvent => e.type === 'finished'),
  };
};

describe('chat observer events', () => {
  it('emits one request and one finished event per processed request', async () => {
    const rec = recorder();
    const script = provider();
    const app = await start({ observer: rec.observer, fetch: script.fetcher });
    for (let i = 0; i < 3; i++)
      expect((await post(app)).body).toContain('event: done');
    script.mode = 'fail';
    expect((await post(app)).body).toContain('event: error');
    // A client that disconnects mid-stream.
    script.mode = 'hang';
    await app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = app.server.address() as { port: number };
    // node:http with its own agent, not global fetch: on Node 22 an aborted
    // fetch makes undici open a replacement socket that stays idle, and
    // app.close() then waits for it until the server's connection timeouts.
    const client = http.request({
      host: '127.0.0.1',
      port,
      path: '/api/v1/chat',
      method: 'POST',
      agent: false,
      headers: { 'Content-Type': 'application/json' },
    });
    const firstChunk = new Promise<void>((resolve, reject) => {
      client.on('response', (res) => res.once('data', () => resolve()));
      client.on('error', reject);
    });
    client.end(JSON.stringify(body()));
    await firstChunk;
    client.on('error', () => {});
    client.destroy();
    await vi.waitFor(() => expect(rec.finished()).toHaveLength(5));

    expect(rec.requests()).toHaveLength(5);
    expect(rec.finished().map((e) => e.result)).toEqual([
      'ok',
      'ok',
      'ok',
      'error',
      'aborted',
    ]);
    const ids = rec.requests().map((e) => e.requestId);
    expect(new Set(ids).size).toBe(5);
    expect(rec.finished().map((e) => e.requestId)).toEqual(ids);
    // Request before finished, per request.
    for (const id of ids) {
      const types = rec.events.filter((e) => e.requestId === id);
      expect(types.map((e) => e.type)).toEqual(['request', 'finished']);
    }
  });

  it('describes a finished request without identity or network data', async () => {
    const rec = recorder();
    const app = await start({
      observer: rec.observer,
      fetch: provider().fetcher,
    });
    await post(app);
    const [request] = rec.requests();
    const [done] = rec.finished();
    expect(Object.keys(request).sort()).toEqual([
      'at',
      'conversationId',
      'message',
      'requestId',
      'type',
    ]);
    expect(Object.keys(done).sort()).toEqual([
      'answer',
      'at',
      'conversationId',
      'durationMs',
      'message',
      'provider',
      'requestId',
      'responderRole',
      'result',
      'sourceIds',
      'startedAt',
      'type',
    ]);
    expect(request.message).toBe('Hallo Team');
    expect(done).toMatchObject({
      result: 'ok',
      provider: 'ollama',
      answer: 'Synthetische Testantwort.',
      message: 'Hallo Team',
    });
    expect(['on-duty', 'service-team']).toContain(done.responderRole);
    expect(done.startedAt).toBe(request.at);
    expect(done.durationMs).toBe(done.at - done.startedAt);
  });

  it('reports the demo provider and omits the answer after a failure', async () => {
    const demo = recorder();
    const demoApp = await start({
      env: { CSP_DEMO: 'true' },
      observer: demo.observer,
    });
    await post(demoApp);
    expect(demo.finished()[0]).toMatchObject({
      provider: 'demo',
      result: 'ok',
    });
    expect(demo.finished()[0].answer).toContain('Demo');

    const rec = recorder();
    const script = provider();
    script.mode = 'fail';
    const app = await start({ observer: rec.observer, fetch: script.fetcher });
    await post(app);
    expect(rec.finished()[0].result).toBe('error');
    expect('answer' in rec.finished()[0]).toBe(false);
  });

  it('caps the observed answer at 16000 characters', async () => {
    const rec = recorder();
    const app = await start({
      observer: rec.observer,
      fetch: provider(['a'.repeat(10000), 'b'.repeat(10000)]).fetcher,
    });
    await post(app);
    expect(rec.finished()[0].answer).toHaveLength(16000);
  });

  it('counts a timeout before streaming as an error, not as an abort', async () => {
    const rec = recorder();
    const app = await start({
      env: { ...OLLAMA, CSP_CHAT_TIMEOUT_MS: '1000' },
      observer: rec.observer,
      plugins: [
        {
          id: 'slow',
          sdkVersion: `^${SDK_VERSION}`,
          configSchema: { parse: () => {} } as never,
          // Never settles: the timeout ends the request.
          setup: (ctx) =>
            void ctx.knowledge.set('slow', () => new Promise(() => {})),
        },
      ],
    });
    const response = await post(app);
    expect([503, 504]).toContain(response.statusCode);
    expect(rec.requests()).toHaveLength(1);
    expect(rec.finished()).toHaveLength(1);
    expect(rec.finished()[0].result).toBe('error');
    expect(rec.finished()[0].responderRole).toBeNull();
  });

  it('does not count rejected requests (400, 409, 429)', async () => {
    const rec = recorder();
    const app = await start({
      env: { ...OLLAMA, CSP_CHAT_RATE_LIMIT: '1' },
      observer: rec.observer,
      fetch: provider().fetcher,
    });
    expect(
      (await post(app, { messages: [{ role: 'system', content: 'x' }] }))
        .statusCode,
    ).toBe(400);
    expect((await post(app, body({ conversationId: 'nope' }))).statusCode).toBe(
      400,
    );
    expect(rec.events).toHaveLength(0);
    expect((await post(app)).statusCode).toBe(200);
    expect((await post(app)).statusCode).toBe(429);
    expect(rec.requests()).toHaveLength(1);
    expect(rec.finished()).toHaveLength(1);

    const support = recorder();
    const supportApp = await start({
      config: supportConfig,
      env: { ...OLLAMA, CSP_TEAMS_DEMO: 'true' },
      observer: support.observer,
    });
    expect((await post(supportApp)).statusCode).toBe(409);
    expect(support.events).toHaveLength(0);
  });

  it('stops delivering after the unsubscribe function ran', async () => {
    const rec = recorder();
    let unsubscribe = () => {};
    const app = await start({
      plugins: [
        {
          id: 'late',
          sdkVersion: `^${SDK_VERSION}`,
          requires: ['chat'],
          configSchema: { parse: () => {} } as never,
          setup: (ctx) => void (unsubscribe = ctx.chat!.observe!(rec.observer)),
        },
      ],
      fetch: provider().fetcher,
    });
    await post(app);
    expect(rec.events).toHaveLength(2);
    unsubscribe();
    await post(app);
    expect(rec.events).toHaveLength(2);
  });
});

describe('conversationId', () => {
  it('accepts a UUID, groups by it and generates one per request otherwise', async () => {
    const rec = recorder();
    const app = await start({
      observer: rec.observer,
      fetch: provider().fetcher,
    });
    expect((await post(app, body({ conversationId: ID }))).body).toContain(
      'event: done',
    );
    await post(app, body({ conversationId: ID }, 'Noch eine Frage'));
    await post(app);
    await post(app);
    const ids = rec.requests().map((e) => e.conversationId);
    expect(ids.slice(0, 2)).toEqual([ID, ID]);
    expect(new Set(ids).size).toBe(3);
    for (const id of ids.slice(2))
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/);
    expect(rec.requests()[1].message).toBe('Noch eine Frage');
  });

  it('rejects a malformed id and unknown fields', async () => {
    const app = await start({ fetch: provider().fetcher });
    for (const extra of [
      { conversationId: 'not-a-uuid' },
      { conversationId: 5 },
      { conversationId: ID, other: true },
    ])
      expect((await post(app, body(extra))).statusCode).toBe(400);
    expect((await post(app, body({ conversationId: ID }))).statusCode).toBe(
      200,
    );
  });
});

describe('byte compatibility', () => {
  const observers: [string, ChatObserver | undefined][] = [
    ['no observer', undefined],
    ['a recording observer', recorder().observer],
    [
      'a throwing observer',
      () => {
        throw new Error('sync failure');
      },
    ],
    ['a rejecting observer', async () => Promise.reject(new Error('async'))],
  ];
  for (const [label, env, fetcher] of [
    ['demo', { CSP_DEMO: 'true' }, undefined],
    ['a scripted provider', OLLAMA, provider().fetcher],
    ['a failing provider', OLLAMA, provider().fetcher],
  ] as const)
    it(`streams identical bytes with every observer (${label})`, async () => {
      const results = [];
      for (const [, observer] of observers) {
        const script = provider();
        if (label === 'a failing provider') script.mode = 'fail';
        const app = await start({
          env,
          observer,
          fetch: fetcher && script.fetcher,
        });
        const response = await post(app, body({ conversationId: ID }));
        results.push({
          status: response.statusCode,
          type: response.headers['content-type'],
          body: response.body,
        });
      }
      expect(results[0].body).toContain('event:');
      for (const result of results.slice(1)) expect(result).toEqual(results[0]);
    });
});
