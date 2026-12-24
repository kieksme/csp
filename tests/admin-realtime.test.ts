import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import WebSocket, { type ClientOptions } from 'ws';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/build.js';
import {
  SDK_VERSION,
  isAdminTopic,
  type AdminContext,
  type ServerPlugin,
} from '../packages/sdk/src/index.js';
import admin, {
  ADMIN_DEMO_TOKEN,
} from '../packages/plugin-admin/src/server.js';
import realtime, {
  createAdminRealtimePlugin,
} from '../packages/plugin-admin-realtime/src/server.js';
import browserRealtime from '../packages/plugin-admin-realtime/src/browser.js';

const config = publicConfig({ CSP_DEMO: 'true', CSP_CONTACT_PHONE: '+49000' });
const DEMO = { CSP_DEMO: 'true' };

// Synthetic IdP: the host is .invalid and the key is generated here.
const ISSUER = 'https://sso.example.invalid/realms/test';
const CLIENT = 'test-client';
const OIDC = {
  CSP_ADMIN_OIDC_PRESET: 'keycloak',
  CSP_ADMIN_OIDC_ISSUER: ISSUER,
  CSP_ADMIN_OIDC_CLIENT_ID: CLIENT,
  CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
};
const { privateKey, publicKey } = await generateKeyPair('RS256', {
  extractable: true,
});
const jwk: JWK = {
  ...(await exportJWK(publicKey)),
  kid: 'k1',
  alg: 'RS256',
  use: 'sig',
};
const idp = (down = false) =>
  (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    if (down) throw new Error('network down');
    if (url === ISSUER + '/.well-known/openid-configuration')
      return Response.json({ issuer: ISSUER, jwks_uri: ISSUER + '/keys' });
    if (url === ISSUER + '/keys') return Response.json({ keys: [jwk] });
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
function sign(
  o: { sub?: string; roles?: string[]; exp?: number | string } = {},
) {
  return new SignJWT({ realm_access: { roles: o.roles ?? ['portal-admin'] } })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(ISSUER)
    .setAudience(CLIENT)
    .setSubject(o.sub ?? 'user-1')
    .setIssuedAt()
    .setExpirationTime(o.exp ?? '5m')
    .sign(privateKey);
}

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
const sockets: WebSocket[] = [];
afterEach(async () => {
  for (const s of sockets.splice(0)) s.terminate();
  await Promise.all(apps.splice(0).map((a) => a.close()));
  vi.restoreAllMocks();
});

/** Test module: registers topics and exposes the admin context after setup. */
function testModule(register?: (admin: AdminContext) => void) {
  const handle: { admin?: AdminContext } = {};
  const plugin: ServerPlugin = {
    id: 'rt-test',
    sdkVersion: `^${SDK_VERSION}`,
    optionalRequires: ['admin', 'admin-realtime'],
    configSchema: { parse: () => {} } as never,
    setup(ctx) {
      handle.admin = ctx.admin;
      if (ctx.admin) register?.(ctx.admin);
    },
  };
  return { handle, plugin };
}

async function start(
  env: Record<string, string> = DEMO,
  register?: (admin: AdminContext) => void,
  options: { fetch?: typeof fetch; plugins?: ServerPlugin[] } = {},
) {
  const mod = testModule(register);
  const app = await createServer({
    config,
    env,
    fetch: options.fetch,
    plugins: options.plugins ?? [
      admin,
      createAdminRealtimePlugin(),
      mod.plugin,
    ],
  });
  apps.push(app);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const port = (app.server.address() as { port: number }).port;
  return { app, port, admin: mod.handle.admin! };
}

type Message = Record<string, unknown>;
class Client {
  messages: Message[] = [];
  closed: Promise<{ code: number; reason: string; at: number }>;
  constructor(readonly ws: WebSocket) {
    sockets.push(ws);
    ws.on('message', (data) => this.messages.push(JSON.parse(String(data))));
    ws.on('error', () => {});
    this.closed = new Promise((resolve) =>
      ws.on('close', (code, reason) =>
        resolve({ code, reason: reason.toString(), at: Date.now() }),
      ),
    );
  }
  send(message: unknown) {
    this.ws.send(
      typeof message === 'string' ? message : JSON.stringify(message),
    );
  }
  async waitFor(match: (m: Message) => boolean, ms = 2000) {
    await vi.waitFor(() => expect(this.messages.some(match)).toBe(true), {
      timeout: ms,
      interval: 10,
    });
    return this.messages.find(match)!;
  }
  ofType = (type: string) => this.messages.filter((m) => m.type === type);
}

function open(
  port: number,
  options: Omit<ClientOptions, 'origin'> & {
    from?: string | null;
    path?: string;
  } = {},
) {
  const { from, path = '/admin/ws', ...rest } = options;
  const headers: Record<string, string> = { ...rest.headers };
  if (from !== null) headers.Origin = from ?? `http://127.0.0.1:${port}`;
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, {
    ...rest,
    headers,
  });
  return new Client(ws);
}
/** Connects and authenticates; resolves after `ready`. */
async function connect(
  port: number,
  token = ADMIN_DEMO_TOKEN,
  options: Parameters<typeof open>[1] = {},
) {
  const client = open(port, options);
  await new Promise<void>((resolve, reject) => {
    client.ws.once('open', () => resolve());
    client.ws.once('error', reject);
  });
  client.send({ type: 'auth', token });
  await client.waitFor((m) => m.type === 'ready');
  return client;
}
/** Connects, authenticates and returns the close of the socket. */
async function rejected(
  port: number,
  auth: unknown,
  options: Parameters<typeof open>[1] = {},
) {
  const client = open(port, options);
  await new Promise<void>((resolve) => client.ws.once('open', () => resolve()));
  if (auth !== undefined) client.send(auth);
  return client.closed;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const subscribe = (client: Client, topic: string) =>
  client.send({ type: 'subscribe', topic });

describe('package metadata', () => {
  it('exports a browser plugin without UI and a server plugin', () => {
    expect(browserRealtime).toMatchObject({
      id: 'admin-realtime',
      optionalRequires: ['admin'],
      sections: [],
    });
    expect(realtime.id).toBe('admin-realtime');
    expect(realtime.optionalRequires).toEqual(['admin']);
  });
  it('validates the topic format', () => {
    for (const ok of ['a', 'chat.items', 'a-b.c1.d.e', 'x'.repeat(64)])
      expect(isAdminTopic(ok)).toBe(true);
    for (const bad of [
      '',
      'A',
      '1a',
      'a.',
      'a..b',
      'a.-b',
      'a.b.c.d.e',
      'a b',
      'a\n',
      'x'.repeat(65),
      42,
    ])
      expect(isAdminTopic(bad)).toBe(false);
  });
});

describe('handshake', () => {
  it('answers ready for an allowed origin and the token as first message', async () => {
    const { port } = await start();
    const client = await connect(port);
    expect(client.ofType('ready')).toEqual([{ type: 'ready' }]);
  });

  it('does nothing without the admin plugin', async () => {
    const { app, port } = await start(DEMO, undefined, {
      plugins: [createAdminRealtimePlugin()],
    });
    const log = vi.spyOn(app.log, 'warn');
    expect((await app.inject('/admin/ws')).statusCode).toBe(404);
    const client = open(port);
    const status = await new Promise((resolve) =>
      client.ws.once('unexpected-response', (_req, res) =>
        resolve(res.statusCode),
      ),
    );
    expect(status).toBe(404);
    expect(log).not.toHaveBeenCalled();
  });

  it('keeps publish a no-op without the realtime plugin', async () => {
    const mod = testModule();
    await start(DEMO, undefined, { plugins: [admin, mod.plugin] });
    expect(mod.handle.admin!.publish('x.y', 1)).toBeUndefined();
  });

  it('refuses a missing or foreign origin before the upgrade', async () => {
    const { port } = await start();
    for (const origin of [null, 'https://evil.example', 'null', '']) {
      const client = open(port, { from: origin });
      const response = await new Promise<{ status?: number; body: string }>(
        (resolve) => {
          client.ws.once('unexpected-response', (_req, res) => {
            let body = '';
            res.on('data', (c) => (body += c));
            res.on('end', () => resolve({ status: res.statusCode, body }));
          });
          client.ws.once('open', () => resolve({ body: 'opened' }));
        },
      );
      expect(response).toEqual({ status: 403, body: '' });
    }
  });

  it('compares the origin case-insensitively and exactly', async () => {
    const { port } = await start();
    const upper = `HTTP://127.0.0.1:${port}`;
    await connect(port, ADMIN_DEMO_TOKEN, { from: upper });
    const wrong = open(port, { from: `http://127.0.0.1:${port + 1}` });
    const status = await new Promise((resolve) =>
      wrong.ws.once('unexpected-response', (_req, res) =>
        resolve(res.statusCode),
      ),
    );
    expect(status).toBe(403);
  });

  it('answers a plain GET with 4xx, not the SPA', async () => {
    const { port } = await start();
    const withOrigin = await fetch(`http://127.0.0.1:${port}/admin/ws`, {
      headers: { Origin: `http://127.0.0.1:${port}` },
    });
    expect(withOrigin.status).toBe(404);
    expect(await withOrigin.text()).not.toContain('<html');
    const bare = await fetch(`http://127.0.0.1:${port}/admin/ws`);
    expect(bare.status).toBeGreaterThanOrEqual(400);
    expect(bare.status).toBeLessThan(500);
  });

  it('admits a listed foreign origin only', async () => {
    const { port } = await start({
      ...DEMO,
      CSP_ADMIN_WS_ALLOWED_ORIGINS:
        'https://portal.example, http://other.example:8080',
    });
    await connect(port, ADMIN_DEMO_TOKEN, { from: 'https://portal.example' });
    await connect(port, ADMIN_DEMO_TOKEN, {
      from: 'http://OTHER.example:8080',
    });
    const evil = open(port, { from: 'https://evil.example' });
    const status = await new Promise((resolve) =>
      evil.ws.once('unexpected-response', (_req, res) =>
        resolve(res.statusCode),
      ),
    );
    expect(status).toBe(403);
  });

  it('honours CSP_TRUST_PROXY for the own origin', async () => {
    const { port } = await start({ ...DEMO, CSP_TRUST_PROXY: 'true' });
    await connect(port, ADMIN_DEMO_TOKEN, {
      from: 'https://admin.example',
      headers: {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'admin.example',
      },
    });
  });
});

describe('authentication', () => {
  it('ignores a token in the URL and closes 4401 after the auth timeout', async () => {
    const { port } = await start({
      ...DEMO,
      CSP_ADMIN_WS_AUTH_TIMEOUT_SECONDS: '1',
    });
    const started = Date.now();
    const client = open(port, { path: `/admin/ws?token=${ADMIN_DEMO_TOKEN}` });
    const closed = await client.closed;
    expect(closed).toMatchObject({ code: 4401, reason: '' });
    expect(closed.at - started).toBeGreaterThanOrEqual(900);
    expect(client.messages).toEqual([]);
  });

  it('closes 4401 for anything but a valid auth message first', async () => {
    const { port } = await start();
    for (const first of [
      { type: 'subscribe', topic: 'test.items' },
      { type: 'auth' },
      { type: 'auth', token: ADMIN_DEMO_TOKEN, extra: 1 },
      { type: 'auth', token: 'garbage' },
      '{nope',
    ])
      expect(await rejected(port, first)).toMatchObject({
        code: 4401,
        reason: '',
      });
    const binary = open(port);
    await new Promise((r) => binary.ws.once('open', r));
    binary.ws.send(Buffer.from('x'));
    expect(await binary.closed).toMatchObject({ code: 4401, reason: '' });
  });

  it('maps token problems to close codes with an empty reason', async () => {
    const { port, app } = await start(
      { ...DEMO, ...OIDC, CSP_DEMO: 'false' },
      undefined,
      { fetch: idp() },
    );
    const auth = async (token: string) =>
      rejected(port, { type: 'auth', token });
    expect(await auth('garbage')).toMatchObject({ code: 4401, reason: '' });
    expect(await auth(ADMIN_DEMO_TOKEN)).toMatchObject({ code: 4401 });
    // Expired within the verifier's clock tolerance, but past for the server.
    const expired = await sign({ exp: Math.floor(Date.now() / 1000) - 10 });
    expect(await auth(expired)).toMatchObject({ code: 4401, reason: '' });
    const other = await sign({ roles: ['other'] });
    expect(await auth(other)).toMatchObject({ code: 4403, reason: '' });
    const good = await connect(port, await sign());
    expect(good.ofType('ready')).toHaveLength(1);
    await app.close();
  });

  it('answers 4503 when the identity provider is unreachable', async () => {
    const { port } = await start({ ...OIDC, CSP_DEMO: 'false' }, undefined, {
      fetch: idp(true),
    });
    expect(
      await rejected(port, { type: 'auth', token: await sign() }),
    ).toMatchObject({ code: 4503, reason: '' });
  });

  it('answers 4429 when the per-IP rate limit is exceeded', async () => {
    const { port } = await start({
      ...DEMO,
      CSP_ADMIN_RATE_LIMIT_PER_MINUTE: '1',
    });
    await connect(port);
    expect(
      await rejected(port, { type: 'auth', token: ADMIN_DEMO_TOKEN }),
    ).toMatchObject({ code: 4429, reason: '' });
  });
});

describe('admin context extension', () => {
  it('authenticates like the REST guard and reports the expiry', async () => {
    const { admin: ctx } = await start(
      { ...OIDC, CSP_DEMO: 'false' },
      undefined,
      { fetch: idp() },
    );
    const exp = Math.floor(Date.now() / 1000) + 600;
    const ok = await ctx.authenticate(await sign({ exp }), { ip: '10.0.0.1' });
    expect(ok).toMatchObject({
      ok: true,
      identity: { id: 'user-1', provider: 'keycloak' },
      expiresAt: exp * 1000,
    });
    expect(await ctx.authenticate('garbage')).toEqual({
      ok: false,
      reason: 'unauthorized',
    });
    expect(await ctx.authenticate(await sign({ roles: [] }))).toEqual({
      ok: false,
      reason: 'forbidden',
    });
  });

  it('has no expiry for the demo token and rejects other tokens', async () => {
    const { admin: ctx } = await start();
    const result = await ctx.authenticate(ADMIN_DEMO_TOKEN);
    expect(result).toMatchObject({
      ok: true,
      identity: { provider: 'demo', demo: true },
    });
    expect(result).not.toHaveProperty('expiresAt');
    expect(await ctx.authenticate('nope')).toEqual({
      ok: false,
      reason: 'unauthorized',
    });
  });

  it('validates topics, rejects duplicates and a second transport', async () => {
    const { admin: ctx } = await start();
    ctx.registerTopic('mod.a');
    expect(() => ctx.registerTopic('mod.a')).toThrow();
    expect(() => ctx.registerTopic('Bad Topic')).toThrow();
    expect(ctx.topic('mod.a')).toEqual({});
    expect(ctx.topic('mod.b')).toBeUndefined();
    expect(() => ctx.attachTransport({ publish() {} })).toThrow();
  });

  it('never lets a transport error reach the publisher', async () => {
    const mod = testModule();
    await start(DEMO, undefined, { plugins: [admin, mod.plugin] });
    const ctx = mod.handle.admin!;
    ctx.attachTransport({
      publish() {
        throw new Error('boom');
      },
    });
    expect(() => ctx.publish('mod.a', 1)).not.toThrow();
  });
});

describe('subscriptions and events', () => {
  const topics = (ctx: AdminContext) => {
    ctx.registerTopic('test.items');
    ctx.registerTopic('test.other');
    ctx.registerTopic('test.secret', { authorize: () => false });
    ctx.registerTopic('test.broken', {
      authorize: () => {
        throw new Error('boom');
      },
    });
  };

  it('delivers events to subscribers only, within a second', async () => {
    const { port, admin: ctx } = await start(DEMO, topics);
    const subscriber = await connect(port);
    const bystander = await connect(port);
    subscribe(subscriber, 'test.items');
    const confirmed = await subscriber.waitFor((m) => m.type === 'subscribed');
    expect(confirmed).toMatchObject({ topic: 'test.items', seq: 0 });
    expect(confirmed).not.toHaveProperty('snapshot');
    expect(Date.parse(confirmed.ts as string)).not.toBeNaN();
    const started = Date.now();
    ctx.publish('test.items', { id: 1 });
    const event = await subscriber.waitFor((m) => m.type === 'event', 1000);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(event).toMatchObject({
      type: 'event',
      topic: 'test.items',
      seq: 1,
      payload: { id: 1 },
    });
    expect(Date.parse(event.ts as string)).not.toBeNaN();
    await sleep(150);
    expect(bystander.messages).toEqual([{ type: 'ready' }]);
  });

  it('answers forbidden for denied, throwing and unknown topics', async () => {
    const { port, admin: ctx } = await start(DEMO, topics);
    const client = await connect(port);
    for (const topic of ['test.secret', 'test.broken', 'test.unknown'])
      subscribe(client, topic);
    await vi.waitFor(() => expect(client.ofType('rejected')).toHaveLength(3));
    expect(client.ofType('rejected')).toEqual(
      ['test.secret', 'test.broken', 'test.unknown'].map((topic) => ({
        type: 'rejected',
        topic,
        reason: 'forbidden',
      })),
    );
    ctx.publish('test.secret', 1);
    await sleep(100);
    expect(client.ofType('event')).toEqual([]);
  });

  it('counts seq by one per publish and per topic', async () => {
    const { port, admin: ctx } = await start(DEMO, topics);
    const client = await connect(port);
    subscribe(client, 'test.items');
    subscribe(client, 'test.other');
    await vi.waitFor(() => expect(client.ofType('subscribed')).toHaveLength(2));
    for (const [topic, value] of [
      ['test.items', 'a'],
      ['test.items', 'b'],
      ['test.other', 'c'],
      ['test.items', 'd'],
    ])
      ctx.publish(topic, value);
    await vi.waitFor(() => expect(client.ofType('event')).toHaveLength(4));
    const seqs = (topic: string) =>
      client
        .ofType('event')
        .filter((m) => m.topic === topic)
        .map((m) => m.seq);
    expect(seqs('test.items')).toEqual([1, 2, 3]);
    expect(seqs('test.other')).toEqual([1]);
    // The counter is process-wide: a later subscriber sees the current value.
    const late = await connect(port);
    subscribe(late, 'test.items');
    expect(await late.waitFor((m) => m.type === 'subscribed')).toMatchObject({
      seq: 3,
    });
  });

  it('sends a snapshot and orders events published while it is prepared', async () => {
    let release!: (value: unknown) => void;
    const { port, admin: ctx } = await start(DEMO, (a) =>
      a.registerTopic('test.snap', {
        snapshot: () => new Promise((resolve) => (release = resolve)),
      }),
    );
    const client = await connect(port);
    ctx.publish('test.snap', 'before');
    subscribe(client, 'test.snap');
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    ctx.publish('test.snap', 'during');
    release({ items: [1] });
    await client.waitFor((m) => m.type === 'event');
    expect(client.messages.slice(1)).toMatchObject([
      { type: 'subscribed', seq: 1, snapshot: { items: [1] } },
      { type: 'event', seq: 2, payload: 'during' },
    ]);
  });

  it('rejects as unavailable when the provider throws, without subscribing', async () => {
    const { port, admin: ctx } = await start(DEMO, (a) => {
      a.registerTopic('test.fail', {
        snapshot: () => {
          throw new Error('boom');
        },
      });
      a.registerTopic('test.ok');
    });
    const failing = await connect(port);
    const healthy = await connect(port);
    subscribe(failing, 'test.fail');
    subscribe(healthy, 'test.ok');
    expect(await failing.waitFor((m) => m.type === 'rejected')).toEqual({
      type: 'rejected',
      topic: 'test.fail',
      reason: 'unavailable',
    });
    await healthy.waitFor((m) => m.type === 'subscribed');
    ctx.publish('test.fail', 1);
    ctx.publish('test.ok', 2);
    await healthy.waitFor((m) => m.type === 'event');
    expect(failing.ofType('event')).toEqual([]);
  });

  it('rejects as unavailable when the provider exceeds 5 seconds', async () => {
    const { port, admin: ctx } = await start(DEMO, (a) => {
      a.registerTopic('test.slow', { snapshot: () => new Promise(() => {}) });
      a.registerTopic('test.ok');
    });
    const slow = await connect(port);
    const other = await connect(port);
    subscribe(slow, 'test.slow');
    subscribe(other, 'test.ok');
    await other.waitFor((m) => m.type === 'subscribed');
    expect(
      await slow.waitFor((m) => m.type === 'rejected', 6500),
    ).toMatchObject({ reason: 'unavailable' });
    ctx.publish('test.slow', 1);
    await sleep(100);
    expect(slow.ofType('event')).toEqual([]);
    expect(slow.ws.readyState).toBe(WebSocket.OPEN);
  }, 10000);

  it('resubscribes with a fresh snapshot and stops after unsubscribe', async () => {
    let calls = 0;
    const { port, admin: ctx } = await start(DEMO, (a) =>
      a.registerTopic('test.snap', { snapshot: () => ++calls }),
    );
    const client = await connect(port);
    subscribe(client, 'test.snap');
    subscribe(client, 'test.snap');
    await vi.waitFor(() => expect(client.ofType('subscribed')).toHaveLength(2));
    expect(client.ofType('subscribed').map((m) => m.snapshot)).toEqual([1, 2]);
    ctx.publish('test.snap', 'once');
    await vi.waitFor(() => expect(client.ofType('event')).toHaveLength(1));
    client.send({ type: 'unsubscribe', topic: 'test.snap' });
    await sleep(100);
    ctx.publish('test.snap', 'twice');
    await sleep(150);
    expect(client.ofType('event')).toHaveLength(1);
  });

  it('limits subscriptions per connection', async () => {
    const { port } = await start(
      { ...DEMO, CSP_ADMIN_WS_MAX_SUBSCRIPTIONS: '2' },
      (a) => ['a', 'b', 'c'].forEach((n) => a.registerTopic(`test.${n}`)),
    );
    const client = await connect(port);
    for (const n of ['a', 'b', 'c']) subscribe(client, `test.${n}`);
    await vi.waitFor(() => expect(client.messages).toHaveLength(4));
    expect(client.messages[3]).toEqual({
      type: 'rejected',
      topic: 'test.c',
      reason: 'limit',
    });
    // Resubscribing an existing topic is not a new subscription.
    subscribe(client, 'test.a');
    await vi.waitFor(() => expect(client.ofType('subscribed')).toHaveLength(3));
  });

  it('ignores invalid input and closes 1009 above the size limit', async () => {
    const { port } = await start(
      { ...DEMO, CSP_ADMIN_WS_MAX_MESSAGE_BYTES: '1024' },
      topics,
    );
    const client = await connect(port);
    for (const bad of [
      '{nope',
      '[]',
      '"x"',
      { type: 'nope' },
      { type: 'subscribe' },
      { type: 'subscribe', topic: 'Bad Topic' },
      { type: 'subscribe', topic: 'test.items', extra: true },
      { type: 'subscribe', topic: 7 },
      { type: 'auth', token: ADMIN_DEMO_TOKEN },
    ])
      client.send(bad);
    client.ws.send(Buffer.from('binary'));
    subscribe(client, 'test.items');
    await client.waitFor((m) => m.type === 'subscribed');
    expect(client.messages).toHaveLength(2);
    client.send('x'.repeat(2000));
    expect(await client.closed).toMatchObject({ code: 1009, reason: '' });
  });

  it('drops invalid, unregistered, unserializable and oversized events with a warning', async () => {
    const { app, port, admin: ctx } = await start(DEMO, topics);
    const warn = vi.spyOn(app.log, 'warn');
    const client = await connect(port);
    subscribe(client, 'test.items');
    await client.waitFor((m) => m.type === 'subscribed');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    ctx.publish('Bad Topic', 1);
    ctx.publish('test.unregistered', 1);
    ctx.publish('test.items', circular);
    ctx.publish('test.items', 10n);
    ctx.publish('test.items', 'x'.repeat(256 * 1024 + 1));
    expect(warn).toHaveBeenCalledTimes(5);
    ctx.publish('test.items', 'fine');
    await client.waitFor((m) => m.type === 'event');
    // Dropped events do not consume sequence numbers.
    expect(client.ofType('event')).toMatchObject([{ seq: 1, payload: 'fine' }]);
  });

  it('keeps serving other subscribers when one send fails', async () => {
    const { port, admin: ctx } = await start(DEMO, topics);
    const a = await connect(port);
    const b = await connect(port);
    subscribe(a, 'test.items');
    subscribe(b, 'test.items');
    await a.waitFor((m) => m.type === 'subscribed');
    await b.waitFor((m) => m.type === 'subscribed');
    a.ws.terminate();
    ctx.publish('test.items', 1);
    await b.waitFor((m) => m.type === 'event');
  });
});

describe('expiry', () => {
  it('closes 4001 at the token expiry', async () => {
    const { port } = await start({ ...OIDC, CSP_DEMO: 'false' }, undefined, {
      fetch: idp(),
    });
    const exp = Math.floor(Date.now() / 1000) + 2;
    const client = await connect(port, await sign({ exp }));
    const closed = await client.closed;
    expect(closed).toMatchObject({ code: 4001, reason: '' });
    expect(Math.abs(closed.at - exp * 1000)).toBeLessThan(1000);
  });
});

describe('heartbeat, idle and auth timeouts', () => {
  it('terminates a client that does not answer pings, keeps a normal one', async () => {
    const { port } = await start({
      ...DEMO,
      CSP_ADMIN_WS_HEARTBEAT_INTERVAL_SECONDS: '1',
    });
    const dead = await connect(port, ADMIN_DEMO_TOKEN, { autoPong: false });
    const alive = await connect(port);
    const started = Date.now();
    const closed = await dead.closed;
    expect(closed.code).toBe(1006);
    expect(closed.at - started).toBeLessThan(3500);
    expect(alive.ws.readyState).toBe(WebSocket.OPEN);
    await sleep(1200);
    expect(alive.ws.readyState).toBe(WebSocket.OPEN);
  }, 10000);

  it('closes 4408 without subscription, keeps a subscribed connection', async () => {
    const { port } = await start(
      { ...DEMO, CSP_ADMIN_WS_IDLE_TIMEOUT_SECONDS: '1' },
      (a) => a.registerTopic('test.items'),
    );
    const idle = await connect(port);
    const subscribed = await connect(port);
    subscribe(subscribed, 'test.items');
    await subscribed.waitFor((m) => m.type === 'subscribed');
    expect(await idle.closed).toMatchObject({ code: 4408, reason: '' });
    await sleep(500);
    expect(subscribed.ws.readyState).toBe(WebSocket.OPEN);
    // Unsubscribing makes it idle again.
    subscribed.send({ type: 'unsubscribe', topic: 'test.items' });
    expect(await subscribed.closed).toMatchObject({ code: 4408 });
  }, 10000);
});

describe('backpressure', () => {
  it('closes a slow consumer with 1013 and keeps serving the others', async () => {
    const { port, admin: ctx } = await start(
      { ...DEMO, CSP_ADMIN_WS_MAX_BUFFERED_BYTES: '16384' },
      (a) => a.registerTopic('test.big'),
    );
    const slow = await connect(port);
    const fast = await connect(port);
    subscribe(slow, 'test.big');
    subscribe(fast, 'test.big');
    await slow.waitFor((m) => m.type === 'subscribed');
    await fast.waitFor((m) => m.type === 'subscribed');
    // A paused socket stops reading; the data piles up in the server's buffers.
    (slow.ws as unknown as { _socket: { pause(): void } })._socket.pause();
    const payload = 'x'.repeat(200 * 1024);
    // One event at a time, so the fast client drains before the next one.
    for (let i = 1; i <= 100; i++) {
      ctx.publish('test.big', payload);
      await vi.waitFor(() => expect(fast.ofType('event')).toHaveLength(i), {
        timeout: 5000,
        interval: 5,
      });
    }
    (slow.ws as unknown as { _socket: { resume(): void } })._socket.resume();
    expect(await slow.closed).toMatchObject({ code: 1013, reason: '' });
    expect(slow.ofType('event').length).toBeLessThan(100);
    expect(fast.ws.readyState).toBe(WebSocket.OPEN);
  }, 15000);
});

describe('connection limits', () => {
  it('limits the total and frees the slot of a closed connection', async () => {
    const { port } = await start({
      ...DEMO,
      CSP_ADMIN_WS_MAX_CONNECTIONS: '2',
      CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY: '2',
    });
    const first = await connect(port);
    const second = await connect(port);
    const third = open(port);
    expect(await third.closed).toMatchObject({ code: 4429, reason: '' });
    expect(first.ws.readyState).toBe(WebSocket.OPEN);
    expect(second.ws.readyState).toBe(WebSocket.OPEN);
    first.ws.close();
    await first.closed;
    await vi.waitFor(async () => {
      const again = await connect(port);
      expect(again.ws.readyState).toBe(WebSocket.OPEN);
    });
  });

  it('counts unauthenticated sockets against the total', async () => {
    const { port } = await start({
      ...DEMO,
      CSP_ADMIN_WS_MAX_CONNECTIONS: '1',
      CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY: '1',
    });
    const pending = open(port);
    await new Promise((r) => pending.ws.once('open', r));
    expect(await open(port).closed).toMatchObject({ code: 4429 });
    expect(pending.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('limits connections per identity, not for others', async () => {
    const { port } = await start(
      {
        ...OIDC,
        CSP_DEMO: 'false',
        CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY: '1',
      },
      undefined,
      { fetch: idp() },
    );
    const first = await connect(port, await sign({ sub: 'user-1' }));
    expect(
      await rejected(port, {
        type: 'auth',
        token: await sign({ sub: 'user-1' }),
      }),
    ).toMatchObject({ code: 4429, reason: '' });
    expect(first.ws.readyState).toBe(WebSocket.OPEN);
    const other = await connect(port, await sign({ sub: 'user-2' }));
    expect(other.ws.readyState).toBe(WebSocket.OPEN);
  });
});

describe('configuration', () => {
  it('fails startup naming variable and rule, never the value', async () => {
    const cases: [Record<string, string>, string][] = [
      [{ CSP_ADMIN_WS_MAX_CONNECTIONS: '0' }, 'CSP_ADMIN_WS_MAX_CONNECTIONS'],
      [
        { CSP_ADMIN_WS_MAX_MESSAGE_BYTES: '987654321' },
        'CSP_ADMIN_WS_MAX_MESSAGE_BYTES',
      ],
      [
        { CSP_ADMIN_WS_IDLE_TIMEOUT_SECONDS: 'sekrit-value' },
        'CSP_ADMIN_WS_IDLE_TIMEOUT_SECONDS',
      ],
      [
        {
          CSP_ADMIN_WS_MAX_CONNECTIONS: '2',
          CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY: '3',
        },
        'CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY',
      ],
      [
        { CSP_ADMIN_WS_ALLOWED_ORIGINS: 'https://ok.example/sekrit-path' },
        'CSP_ADMIN_WS_ALLOWED_ORIGINS',
      ],
      [
        { CSP_ADMIN_WS_ALLOWED_ORIGINS: 'https://user:sekrit@ok.example' },
        'CSP_ADMIN_WS_ALLOWED_ORIGINS',
      ],
      [
        { CSP_ADMIN_WS_ALLOWED_ORIGINS: 'ftp://sekrit.example' },
        'CSP_ADMIN_WS_ALLOWED_ORIGINS',
      ],
    ];
    for (const [extra, variable] of cases) {
      const error = await createServer({
        config,
        env: { ...DEMO, ...extra },
        plugins: [admin, createAdminRealtimePlugin()],
      }).then(
        () => undefined,
        (e: Error) => e,
      );
      expect(error?.message).toContain(variable);
      for (const value of Object.values(extra))
        if (value.length > 3) expect(error?.message).not.toContain(value);
      expect(error?.message).not.toContain('sekrit');
    }
  });

  it('treats empty values as unset and lowers the default per-identity limit', async () => {
    const { port } = await start({
      ...DEMO,
      CSP_ADMIN_WS_ALLOWED_ORIGINS: '',
      CSP_ADMIN_WS_MAX_CONNECTIONS: '2',
      CSP_ADMIN_WS_IDLE_TIMEOUT_SECONDS: '',
    });
    await connect(port);
    await connect(port);
  });
});

describe('shutdown', () => {
  it('closes open connections with 1001 promptly', async () => {
    const { app, port } = await start(DEMO, (a) => a.registerTopic('test.a'));
    const clients = [await connect(port), await connect(port)];
    const pending = open(port);
    await new Promise((r) => pending.ws.once('open', r));
    subscribe(clients[0], 'test.a');
    await clients[0].waitFor((m) => m.type === 'subscribed');
    const started = Date.now();
    await app.close();
    expect(Date.now() - started).toBeLessThan(2000);
    for (const client of [...clients, pending])
      expect(await client.closed).toMatchObject({ code: 1001, reason: '' });
  });

  it('cuts a peer that ignores the close handshake', async () => {
    const { app, port } = await start(DEMO);
    const client = await connect(port);
    (client.ws as unknown as { _socket: { pause(): void } })._socket.pause();
    const started = Date.now();
    await app.close();
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('logs', () => {
  it('never contain tokens or event payloads', async () => {
    const SECRET_TOKEN = 'secret-token-0123456789';
    const SECRET_PAYLOAD = 'secret-payload-0123456789';
    const down = await start({ ...OIDC, CSP_DEMO: 'false' }, undefined, {
      fetch: idp(true),
    });
    const calls: string[] = [];
    const capture = (log: typeof down.app.log) => {
      // Capture Pino's serialized output, including its request/error serializers.
      // Raw logger arguments may contain circular HTTP request/socket objects.
      log.level = 'trace';
      const streamSymbol = Object.getOwnPropertySymbols(log).find(
        (symbol) => symbol.description === 'pino.stream',
      );
      expect(streamSymbol).toBeDefined();
      const stream = (
        log as unknown as Record<symbol, { write: (line: string) => boolean }>
      )[streamSymbol!];
      vi.spyOn(stream, 'write').mockImplementation((line) => {
        calls.push(line);
        return true;
      });
    };
    capture(down.app.log);
    const signed = await sign();
    await rejected(down.port, { type: 'auth', token: signed });
    await rejected(down.port, { type: 'auth', token: SECRET_TOKEN });

    const demo = await start(DEMO, (a) => {
      a.registerTopic('test.items');
      a.registerTopic('test.fail', {
        snapshot: () => {
          throw new Error(SECRET_PAYLOAD);
        },
      });
    });
    capture(demo.app.log);
    await rejected(demo.port, { type: 'auth', token: SECRET_TOKEN });
    const client = await connect(demo.port);
    subscribe(client, 'test.fail');
    await client.waitFor((m) => m.type === 'rejected');
    const circular: Record<string, unknown> = { secret: SECRET_PAYLOAD };
    circular.self = circular;
    demo.admin.publish('test.items', circular);
    demo.admin.publish('Bad Topic', SECRET_PAYLOAD);
    demo.admin.publish('test.items', SECRET_PAYLOAD.repeat(20000));
    client.send({ type: 'subscribe', topic: SECRET_PAYLOAD });

    const output = calls.join('');
    expect(output).toContain('Admin realtime event dropped');
    expect(output).toContain('Admin IdP unavailable');
    for (const secret of [SECRET_TOKEN, SECRET_PAYLOAD, signed])
      expect(output).not.toContain(secret);
  });
});
