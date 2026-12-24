import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/build.js';
import {
  SDK_VERSION,
  type AdminChatsReaderV1,
  type AdminContext,
  type AdminDatabase,
  type ChatFinishedEvent,
  type ServerPlugin,
} from '../packages/sdk/src/index.js';
import admin, {
  ADMIN_DEMO_TOKEN,
} from '../packages/plugin-admin/src/server.js';
import { openAdminDatabase } from '../packages/plugin-admin/src/db.js';
import chat from '../packages/plugin-chat/src/server.js';
import adminChats, {
  createAdminChatsPlugin,
} from '../packages/plugin-admin-chats/src/server.js';
import browserAdminChats from '../packages/plugin-admin-chats/src/browser.js';
import {
  chatsSettings,
  configSchema,
} from '../packages/plugin-admin-chats/src/config.js';
import { adminChatsMessages } from '../packages/plugin-admin-chats/src/messages.js';
import { chatRoutes } from '../packages/plugin-admin-chats/src/routes.js';
import {
  MAX_CONVERSATIONS,
  MAX_MESSAGES,
  createMemoryStore,
} from '../packages/plugin-admin-chats/src/memory.js';
import {
  createPgStore,
  escapeLike,
  migrations,
} from '../packages/plugin-admin-chats/src/pg.js';
import type { ChatStore } from '../packages/plugin-admin-chats/src/store.js';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-06-15T12:30:00.000Z');
const config = publicConfig({ CSP_DEMO: 'true', CSP_CONTACT_PHONE: '+49000' });
const bearer = { authorization: `Bearer ${ADMIN_DEMO_TOKEN}` };
const base = {
  sdkVersion: `^${SDK_VERSION}`,
  configSchema: { parse: () => {} } as never,
};
const ID = '5b3c1a52-6f0e-4d57-9c1f-0a1b2c3d4e5f';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Synthetic IdP: the host is .invalid and the key is generated here.
const KEYCLOAK = 'https://sso.example.invalid/realms/test';
const OIDC = {
  CSP_ADMIN_OIDC_PRESET: 'keycloak',
  CSP_ADMIN_OIDC_ISSUER: KEYCLOAK,
  CSP_ADMIN_OIDC_CLIENT_ID: 'test-client',
  CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
};
const idpKey = await generateKeyPair('RS256', { extractable: true });
const jwk = {
  ...(await exportJWK(idpKey.publicKey)),
  kid: 'k1',
  alg: 'RS256',
  use: 'sig',
};
const idp = (async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === KEYCLOAK + '/.well-known/openid-configuration')
    return Response.json({ issuer: KEYCLOAK, jwks_uri: KEYCLOAK + '/keys' });
  if (url === KEYCLOAK + '/keys') return Response.json({ keys: [jwk] });
  throw new Error('no network in tests');
}) as typeof fetch;
const token = (roles: string[]) =>
  new SignJWT({ realm_access: { roles }, name: 'Ada' })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(KEYCLOAK)
    .setAudience('test-client')
    .setIssuedAt()
    .setExpirationTime('5m')
    .setSubject('user-1')
    .sign(idpKey.privateKey);

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
const cleanups: (() => Promise<void>)[] = [];
async function start(
  env: Record<string, string>,
  plugins: ServerPlugin[],
  options: { locale?: string; fetch?: typeof fetch } = {},
) {
  const app = await createServer({
    config: publicConfig({
      CSP_DEMO: 'true',
      CSP_CONTACT_PHONE: '+49000',
      CSP_LOCALE: options.locale ?? 'de-Sie',
    }),
    env,
    fetch: options.fetch ?? idp,
    plugins,
  });
  apps.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
  for (const cleanup of cleanups.splice(0)) await cleanup();
  vi.restoreAllMocks();
});
const get = (
  app: Awaited<ReturnType<typeof start>>,
  url: string,
  headers: Record<string, string> = bearer,
) => app.inject({ url: `/admin/api/v1/chats${url}`, headers });
const ask = (
  app: Awaited<ReturnType<typeof start>>,
  payload: Record<string, unknown> = {},
  content = 'Hallo Team',
) =>
  app.inject({
    method: 'POST',
    url: '/api/v1/chat',
    payload: { messages: [{ role: 'user', content }], ...payload },
  });

let counter = 0;
/** A finished request; `at` defaults to a moment before `NOW`. */
const event = (o: Partial<ChatFinishedEvent> = {}): ChatFinishedEvent => {
  const at = o.at ?? NOW - 1000;
  counter++;
  return {
    type: 'finished',
    requestId: randomUUID(),
    conversationId: randomUUID(),
    startedAt: at - 500,
    at,
    durationMs: 500,
    result: 'ok',
    provider: 'ollama',
    responderRole: 'on-duty',
    sourceIds: ['schedule', 'status'],
    message: `Synthetische Frage ${counter}`,
    ...(o.result && o.result !== 'ok'
      ? {}
      : { answer: `Synthetische Antwort ${counter}` }),
    ...o,
  };
};

describe('configuration', () => {
  it('defaults to 30 days with content, treats empty values as unset', () => {
    expect(chatsSettings({})).toEqual({
      retentionDays: 30,
      storeContent: true,
      pollSeconds: 15,
    });
    expect(
      chatsSettings({
        CSP_ADMIN_CHATS_RETENTION_DAYS: '',
        CSP_ADMIN_CHATS_STORE_CONTENT: '',
        CSP_ADMIN_CHATS_POLL_SECONDS: '',
      }),
    ).toEqual({ retentionDays: 30, storeContent: true, pollSeconds: 15 });
    expect(
      chatsSettings({
        CSP_ADMIN_CHATS_RETENTION_DAYS: '365',
        CSP_ADMIN_CHATS_STORE_CONTENT: 'false',
      }),
    ).toEqual({ retentionDays: 365, storeContent: false, pollSeconds: 15 });
    for (const [value, seconds] of [
      ['5', 5],
      ['60', 60],
      ['300', 300],
    ] as const)
      expect(
        chatsSettings({ CSP_ADMIN_CHATS_POLL_SECONDS: value }),
      ).toMatchObject({ pollSeconds: seconds });
    expect(
      chatsSettings({ CSP_ADMIN_CHATS_RETENTION_DAYS: '1' }),
    ).toMatchObject({ retentionDays: 1 });
  });
  for (const [name, value] of [
    ['CSP_ADMIN_CHATS_RETENTION_DAYS', '0'],
    ['CSP_ADMIN_CHATS_RETENTION_DAYS', '366'],
    ['CSP_ADMIN_CHATS_RETENTION_DAYS', 'abc'],
    ['CSP_ADMIN_CHATS_RETENTION_DAYS', '1.5'],
    ['CSP_ADMIN_CHATS_RETENTION_DAYS', '-1'],
    ['CSP_ADMIN_CHATS_STORE_CONTENT', 'maybe'],
    ['CSP_ADMIN_CHATS_POLL_SECONDS', '4'],
    ['CSP_ADMIN_CHATS_POLL_SECONDS', '301'],
    ['CSP_ADMIN_CHATS_POLL_SECONDS', '0'],
    ['CSP_ADMIN_CHATS_POLL_SECONDS', '-5'],
    ['CSP_ADMIN_CHATS_POLL_SECONDS', '7.5'],
    ['CSP_ADMIN_CHATS_POLL_SECONDS', 'abc'],
  ])
    it(`fails the start for ${name}=${value}`, async () => {
      expect(() => configSchema.parse({ [name]: value })).toThrow(name);
      const error = await start({ CSP_DEMO: 'true', [name]: value }, [
        admin,
        chat,
        adminChats,
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(Error);
      expect(String(error.message)).toContain(name);
    });
  it('has a chats admin module and a manifest that matches the server export', async () => {
    const manifest = (
      await import('../packages/plugin-admin-chats/package.json')
    ).default;
    expect(browserAdminChats.module).toBe('chats');
    expect(browserAdminChats.sections[0]).toMatchObject({
      id: 'chats',
      label: 'admin-chats.heading',
    });
    expect(browserAdminChats.id).toBe('admin-chats');
    expect(adminChats).toMatchObject({
      id: 'admin-chats',
      requires: manifest.cspPlugin.requires,
      optionalRequires: manifest.cspPlugin.optionalRequires,
    });
    expect(manifest.cspPlugin.requires).toEqual(['chat']);
    expect(Object.keys(manifest.dependencies).sort()).toEqual([
      '@kieksme/csp-sdk',
      'zod',
    ]);
  });
});

describe('activation', () => {
  it('stays inactive without the admin plugin, the chat keeps working', async () => {
    const out = vi.spyOn(process.stdout, 'write');
    const app = await start({ CSP_DEMO: 'true' }, [chat, adminChats]);
    expect((await ask(app)).body).toContain('event: done');
    expect(
      (await app.inject({ url: '/admin/api/v1/chats', headers: bearer }))
        .statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ url: '/admin/client-config.json' })).statusCode,
    ).toBe(404);
    expect(out.mock.calls.join('')).toContain('admin-chats is inactive');
  });

  it('stays inactive when the chat engine cannot be observed', async () => {
    const out = vi.spyOn(process.stdout, 'write');
    const plainChat: ServerPlugin = {
      ...base,
      id: 'chat',
      setup(ctx) {
        ctx.chat = { stream: async function* () {} };
      },
    };
    const app = await start({ CSP_DEMO: 'true' }, [
      admin,
      plainChat,
      adminChats,
    ]);
    expect((await get(app, '')).statusCode).toBe(404);
    expect(out.mock.calls.join('')).toContain('cannot be observed');
  });

  it('requires the chat plugin', async () => {
    const error = await start({ CSP_DEMO: 'true' }, [admin, adminChats]).catch(
      (e) => e,
    );
    expect(String(error.message)).toContain('requires chat');
  });

  it('serves the polling interval of the view: default, configured, auth required, no database needed', async () => {
    const plugins = [admin, chat, adminChats];
    const env = { CSP_DEMO: 'true', CSP_CHAT_RATE_LIMIT: '1000' };
    const app = await start(env, plugins);
    const res = await get(app, '/settings');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ pollIntervalSeconds: 15 });
    expect((await get(app, '/settings', {})).statusCode).toBe(401);
    // Like every chats route, unknown parameters are invalid.
    expect((await get(app, '/settings?x=1')).statusCode).toBe(400);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/admin/api/v1/chats/settings',
          headers: bearer,
        })
      ).statusCode,
    ).toBe(404);
    const configured = await start(
      { ...env, CSP_ADMIN_CHATS_POLL_SECONDS: '45' },
      plugins,
    );
    expect((await get(configured, '/settings')).json()).toEqual({
      pollIntervalSeconds: 45,
    });
    // Without a store the list answers 503, the settings still answer.
    const noStore = await start(
      { ...OIDC, CSP_CHAT_DEMO: 'true', CSP_ADMIN_CHATS_POLL_SECONDS: '5' },
      plugins,
    );
    const headers = {
      authorization: `Bearer ${await token(['portal-admin'])}`,
    };
    expect((await get(noStore, '', headers)).statusCode).toBe(503);
    expect((await get(noStore, '/settings', headers)).json()).toEqual({
      pollIntervalSeconds: 5,
    });
  });

  for (const [locale, text] of [
    ['de-Sie', 'Speicher nicht konfiguriert'],
    ['en', 'Storage not configured'],
  ])
    it(`answers 503 without a database and keeps the chat working (${locale})`, async () => {
      const app = await start(
        { ...OIDC, CSP_CHAT_DEMO: 'true', CSP_CHAT_RATE_LIMIT: '100' },
        [admin, chat, adminChats],
        { locale },
      );
      const headers = {
        authorization: `Bearer ${await token(['portal-admin'])}`,
      };
      for (const url of ['', '/stats', `/${randomUUID()}`]) {
        const res = await get(app, url, headers);
        expect(res.statusCode).toBe(503);
        expect(res.json().error).toContain(text);
      }
      // 503 wins over validation errors.
      expect((await get(app, '?limit=0', headers)).statusCode).toBe(503);
      expect((await ask(app)).body).toContain('event: done');
    });

  it('guards every route: 401 without or with a bad token, 403 without the role, no writes', async () => {
    const app = await start({ ...OIDC, CSP_CHAT_DEMO: 'true' }, [
      admin,
      chat,
      adminChats,
    ]);
    const forbidden = {
      authorization: `Bearer ${await token(['other'])}`,
    };
    const allowed = {
      authorization: `Bearer ${await token(['portal-admin'])}`,
    };
    const id = randomUUID();
    for (const url of ['', '/stats', `/${id}`]) {
      expect((await get(app, url, {})).statusCode).toBe(401);
      expect(
        (await get(app, url, { authorization: 'Bearer not-a-jwt' })).statusCode,
      ).toBe(401);
      expect((await get(app, url, bearer)).statusCode).toBe(401);
      expect((await get(app, url, forbidden)).statusCode).toBe(403);
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
        expect(
          (
            await app.inject({
              method,
              url: `/admin/api/v1/chats${url}`,
              headers: allowed,
            })
          ).statusCode,
        ).toBe(404);
        expect(
          (
            await app.inject({
              method,
              url: `/admin/api/v1/chats${url}`,
              headers: {},
            })
          ).statusCode,
        ).toBe(401);
      }
    }
  });
});

describe('chats service for classification plugins', () => {
  const reader = async (
    env: Record<string, string>,
    plugins: ServerPlugin[],
  ) => {
    let service: AdminChatsReaderV1 | undefined;
    const app = await start(env, [
      ...plugins,
      {
        ...base,
        id: 'probe',
        setup: (ctx) =>
          void (service = ctx.admin?.service<AdminChatsReaderV1>('chats')),
      },
    ]);
    return { app, service };
  };
  it('offers a reader without stored text in the demo', async () => {
    const { service } = await reader({ CSP_DEMO: 'true' }, [
      admin,
      chat,
      adminChats,
    ]);
    expect(service).toMatchObject({
      version: 1,
      contentStored: false,
      retentionDays: 30,
    });
    expect(
      await service!.listForClassification({
        lastActivityFrom: 0,
        lastActivityTo: NOW + DAY * 3650,
        limit: 10,
      }),
    ).toEqual({ items: [], next: null });
  });
  it('offers none without a store', async () => {
    const { service } = await reader(
      { ...OIDC, CSP_DEMO: 'false', CSP_CHAT_DEMO: 'true' },
      [admin, chat, adminChats],
    );
    expect(service).toBeUndefined();
  });
});

describe('demo mode', () => {
  const demo = (options?: Parameters<typeof createAdminChatsPlugin>[0]) => [
    admin,
    chat,
    createAdminChatsPlugin(options),
  ];

  it('shows synthetic seed data', async () => {
    const app = await start({ CSP_DEMO: 'true' }, demo());
    const list = (await get(app, '?limit=100')).json();
    expect(list.items.length).toBeGreaterThanOrEqual(8);
    expect(list.items.length).toBeLessThanOrEqual(12);
    expect(list.nextCursor).toBeNull();
    for (const item of list.items) {
      expect(item.preview).toMatch(/^Beispielanfrage /);
      expect(new Set(['ok', 'error', 'aborted'])).toContain(item.status);
    }
    expect(
      new Set(list.items.map((i: { status: string }) => i.status)),
    ).toEqual(new Set(['ok', 'error', 'aborted']));
    const detail = (await get(app, `/${list.items[0].id}`)).json();
    expect(detail.contentStored).toBe(true);
    expect(detail.messages.length).toBeGreaterThan(0);
    expect(JSON.stringify(detail)).toMatch(/Beispiel/);
    const stats = (await get(app, '/stats')).json();
    expect(stats.requests).toBeGreaterThan(0);
    // Hourly activity inside the last 24 hours.
    expect(
      stats.series.filter((h: { requests: number }) => h.requests > 0).length,
    ).toBeGreaterThanOrEqual(5);
    expect(Object.keys(stats).sort()).toEqual([
      'aborted',
      'conversations',
      'errorRate',
      'errors',
      'from',
      'requests',
      'series',
      'to',
      'window',
    ]);
  });

  it('counts a live request but never stores what the visitor typed', async () => {
    const app = await start({ CSP_DEMO: 'true' }, demo());
    const before = (await get(app, '/stats')).json();
    const secret = 'Geheimer Demo-Besuchertext';
    await ask(app, {}, secret);
    await vi.waitFor(async () =>
      expect((await get(app, '/stats')).json().requests).toBe(
        before.requests + 1,
      ),
    );
    const list = (await get(app, '?limit=100')).json();
    const live = list.items.find(
      (i: { id: string }) => !i.id.startsWith('00000000-0000-4000-8000'),
    );
    expect(live).toMatchObject({ requestCount: 1, preview: null });
    const detail = (await get(app, `/${live.id}`)).json();
    expect(detail.contentStored).toBe(false);
    expect(detail.messages).toEqual([]);
    expect(detail.events).toHaveLength(1);
    expect(detail.events[0]).toMatchObject({ result: 'ok', provider: 'demo' });
    expect(
      JSON.stringify([list, detail, (await get(app, '/stats')).json()]),
    ).not.toContain(secret);
    expect((await get(app, '?q=Geheimer')).json().items).toEqual([]);
  });

  it('ignores a database URL and the content switch in demo mode', async () => {
    const app = await start(
      {
        CSP_DEMO: 'true',
        CSP_ADMIN_DATABASE_URL: 'postgres://user:pass@127.0.0.1:1/db',
        CSP_ADMIN_CHATS_STORE_CONTENT: 'true',
      },
      demo(),
    );
    await ask(app, {}, 'Noch ein Text');
    await vi.waitFor(async () =>
      expect((await get(app, '?q=Noch')).statusCode).toBe(200),
    );
    expect((await get(app, '?q=Noch')).json().items).toEqual([]);
  });

  it('purges seed data older than the retention right after the start', async () => {
    const app = await start(
      { CSP_DEMO: 'true', CSP_ADMIN_CHATS_RETENTION_DAYS: '1' },
      demo(),
    );
    // Seven of the ten seeded conversations are younger than one day.
    expect((await get(app, '?limit=100')).json().items).toHaveLength(7);
  });

  it('registers the chats topic without authorize or snapshot', async () => {
    let seen: AdminContext | undefined;
    const spy: ServerPlugin = {
      ...base,
      id: 'spy',
      requires: ['admin', 'admin-chats'],
      setup(ctx) {
        seen = ctx.admin;
      },
    };
    await start({ CSP_DEMO: 'true' }, [...demo(), spy]);
    expect(seen!.topic('chats')).toEqual({});
  });

  it('publishes without message text, reading publish at call time', async () => {
    const calls: [string, Record<string, unknown>][] = [];
    let seen: AdminContext | undefined;
    const spy: ServerPlugin = {
      ...base,
      id: 'spy',
      requires: ['admin', 'admin-chats'],
      setup(ctx) {
        seen = ctx.admin;
        // Replaced after setup of admin-chats, like a realtime plugin would.
        ctx.admin!.publish = (topic, payload) => {
          calls.push([topic, payload as Record<string, unknown>]);
        };
      },
    };
    const app = await start({ CSP_DEMO: 'true' }, [...demo(), spy]);
    const secret = 'Streng geheimer Text';
    await ask(app, { conversationId: ID }, secret);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls.map(([topic]) => topic)).toEqual(['chats', 'chats']);
    expect(calls[0][1]).toMatchObject({ type: 'request', conversationId: ID });
    expect(Object.keys(calls[0][1]).sort()).toEqual([
      'at',
      'conversationId',
      'requestId',
      'type',
    ]);
    expect(Object.keys(calls[1][1]).sort()).toEqual([
      'at',
      'conversationId',
      'durationMs',
      'provider',
      'requestId',
      'result',
      'type',
    ]);
    expect(calls[1][1]).toMatchObject({ type: 'finished', result: 'ok' });
    expect(JSON.stringify(calls)).not.toContain(secret);
    expect(JSON.stringify(calls)).not.toContain('Demo');
    expect(seen).toBeDefined();
  });

  it('survives a throwing or rejecting publish and works without realtime', async () => {
    for (const publish of [
      () => {
        throw new Error('boom');
      },
      async () => Promise.reject(new Error('boom')),
      undefined,
    ]) {
      const plugins: ServerPlugin[] = [
        ...demo(),
        {
          ...base,
          id: 'spy',
          requires: ['admin', 'admin-chats'],
          setup(ctx) {
            if (publish) ctx.admin!.publish = publish;
          },
        },
      ];
      const app = await start({ CSP_DEMO: 'true' }, plugins);
      const before = (await get(app, '/stats')).json().requests;
      expect((await ask(app)).body).toContain('event: done');
      await vi.waitFor(async () =>
        expect((await get(app, '/stats')).json().requests).toBe(before + 1),
      );
    }
  });
});

const TEST_DB = process.env.CSP_TEST_DATABASE_URL;
/** Own schema per test; the returned URL puts it first on the search_path. */
async function useSchema() {
  const schema = `csp_chats_test_${randomUUID().replaceAll('-', '')}`;
  const setup = await openAdminDatabase(TEST_DB!);
  await setup.db.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(TEST_DB!);
  url.searchParams.set('options', `-c search_path=${schema}`);
  const scoped = await openAdminDatabase(url.toString());
  cleanups.push(async () => {
    await scoped.close();
    await setup.db.query(`DROP SCHEMA ${schema} CASCADE`);
    await setup.close();
  });
  return { pool: scoped.db, url: url.toString() };
}

type Options = { storeContent?: boolean; retentionDays?: number };
const stores: [string, (o?: Options) => Promise<ChatStore>][] = [
  [
    'memory',
    async (o = {}) =>
      createMemoryStore({ storeContent: true, retentionDays: 30, ...o }),
  ],
  [
    'postgres',
    async (o = {}) => {
      const { pool } = await useSchema();
      await pool.migrate('admin-chats', migrations);
      return createPgStore(pool, {
        storeContent: true,
        retentionDays: 30,
        ...o,
      });
    },
  ],
];

describe.each(stores)('%s store', (name, make) => {
  const it_ = it.skipIf(name === 'postgres' && !TEST_DB);
  const list = (store: ChatStore, query: object = {}) =>
    store.list({ limit: 100, ...query });

  it_(
    'records requests, groups them by conversation and lists them',
    async () => {
      const store = await make();
      const id = randomUUID();
      const first = event({
        conversationId: id,
        at: NOW - 3000,
        message: 'Frage A',
      });
      const second = event({
        conversationId: id,
        at: NOW - 1000,
        result: 'error',
        message: 'Frage B',
      });
      await store.record(first);
      await store.record(second);
      await store.record(event());
      const { items } = await list(store);
      expect(items).toHaveLength(2);
      const grouped = items.find((i) => i.id === id)!;
      expect(grouped).toEqual({
        id,
        source: 'ai',
        status: 'error',
        startedAt: new Date(first.startedAt).toISOString(),
        lastActivityAt: new Date(second.at).toISOString(),
        requestCount: 2,
        errorCount: 1,
        preview: 'Frage A',
      });
      const detail = (await store.detail(id.toUpperCase()))!;
      expect(detail.contentStored).toBe(true);
      // Two messages for the answered request, one for the failed one (no partial answer).
      expect(
        detail.messages.map((m) => [m.requestId, m.role, m.content]),
      ).toEqual([
        [first.requestId, 'user', 'Frage A'],
        [first.requestId, 'assistant', first.answer],
        [second.requestId, 'user', 'Frage B'],
      ]);
      expect(detail.events.map((e) => e.requestId)).toEqual([
        first.requestId,
        second.requestId,
      ]);
      expect(detail.events[1]).toEqual({
        requestId: second.requestId,
        at: new Date(second.at).toISOString(),
        result: 'error',
        durationMs: 500,
        provider: 'ollama',
        responderRole: 'on-duty',
        sourceIds: ['schedule', 'status'],
      });
      expect(await store.detail(randomUUID())).toBeNull();
    },
  );

  it_(
    'stores no assistant message for an aborted request and keeps the status of the latest one',
    async () => {
      const store = await make();
      const id = randomUUID();
      await store.record(event({ conversationId: id, at: NOW - 1000 }));
      // Arrives late but is older: must not override the status.
      await store.record(
        event({ conversationId: id, at: NOW - 5000, result: 'aborted' }),
      );
      const [item] = (await list(store)).items;
      expect(item.status).toBe('ok');
      expect(item.requestCount).toBe(2);
      const detail = (await store.detail(id))!;
      expect(
        detail.messages.filter((m) => m.role === 'assistant'),
      ).toHaveLength(1);
    },
  );

  it_('counts a repeated finished event once', async () => {
    const store = await make();
    const e = event({ result: 'error' });
    await store.record(e);
    await store.record({ ...e });
    const { items } = await list(store);
    expect(items).toHaveLength(1);
    expect(items[0].requestCount).toBe(1);
    const detail = (await store.detail(e.conversationId))!;
    expect(detail.events).toHaveLength(1);
    expect(detail.messages).toHaveLength(1);
    const stats = await store.stats('24h', NOW);
    expect([stats.requests, stats.errors]).toEqual([1, 1]);
  });

  it_('stores no text without content storage, but still counts', async () => {
    const store = await make({ storeContent: false });
    const e = event({
      message: 'Nur ein Geheimtext',
      answer: 'Antwort-Geheim',
    });
    await store.record(e);
    const detail = (await store.detail(e.conversationId))!;
    expect(detail.contentStored).toBe(false);
    expect(detail.messages).toEqual([]);
    expect(JSON.stringify(detail)).not.toContain('Geheim');
    const { items } = await list(store);
    expect(items[0]).toMatchObject({ preview: null, requestCount: 1 });
    expect((await list(store, { q: 'Geheim' })).items).toEqual([]);
    expect((await store.stats('24h', NOW)).requests).toBe(1);
  });

  it_('strips NUL characters and caps the stored answer', async () => {
    const store = await make();
    const e = event({ message: 'a\u0000b', answer: 'x'.repeat(20000) });
    await store.record(e);
    const detail = (await store.detail(e.conversationId))!;
    expect(detail.messages[0].content).toBe('ab');
    expect(detail.messages[1].content).toHaveLength(16000);
  });

  it_(
    'filters by status, period and text (case-insensitive, wildcards escaped)',
    async () => {
      const store = await make();
      await store.record(
        event({ at: NOW - 3 * HOUR, message: 'Der VPN ist 100% kaputt' }),
      );
      await store.record(
        event({
          at: NOW - 2 * HOUR,
          result: 'error',
          message: 'Drucker_1 streikt',
        }),
      );
      await store.record(
        event({
          at: NOW - 1 * HOUR,
          result: 'aborted',
          message: 'Passwort vergessen',
        }),
      );
      const ids = async (query: object) =>
        (await list(store, query)).items.map((i) => i.preview);
      expect(await ids({})).toEqual([
        'Passwort vergessen',
        'Drucker_1 streikt',
        'Der VPN ist 100% kaputt',
      ]);
      expect(await ids({ status: 'error' })).toEqual(['Drucker_1 streikt']);
      expect(await ids({ source: 'ai', status: 'ok' })).toEqual([
        'Der VPN ist 100% kaputt',
      ]);
      expect(await ids({ from: NOW - 2 * HOUR })).toHaveLength(2);
      expect(await ids({ to: NOW - 2 * HOUR })).toHaveLength(2);
      expect(await ids({ from: NOW - 2 * HOUR, to: NOW - 2 * HOUR })).toEqual([
        'Drucker_1 streikt',
      ]);
      expect(await ids({ q: 'vpn' })).toEqual(['Der VPN ist 100% kaputt']);
      expect(await ids({ q: '100%' })).toEqual(['Der VPN ist 100% kaputt']);
      // `%` and `_` are literal characters, not wildcards.
      expect(await ids({ q: '0% k' })).toEqual(['Der VPN ist 100% kaputt']);
      expect(await ids({ q: 'er%kaputt' })).toEqual([]);
      expect(await ids({ q: 'Drucker_1' })).toEqual(['Drucker_1 streikt']);
      expect(await ids({ q: 'Drucker__' })).toEqual([]);
      expect(await ids({ q: 'x\\y' })).toEqual([]);
    },
  );

  it_(
    'walks all conversations exactly once by cursor, also with equal timestamps',
    async () => {
      const store = await make();
      const all = new Set<string>();
      for (let i = 0; i < 230; i++) {
        // Groups of ten share one timestamp.
        const e = event({ at: NOW - Math.floor(i / 10) * 1000 });
        all.add(e.conversationId);
        await store.record(e);
      }
      const seen: string[] = [];
      let after: { at: number; id: string } | undefined;
      do {
        const page = await store.list({
          limit: 100,
          ...(after ? { after } : {}),
        });
        expect(page.items.length).toBeLessThanOrEqual(100);
        seen.push(...page.items.map((i) => i.id));
        after = page.next ?? undefined;
      } while (after);
      expect(seen).toHaveLength(230);
      expect(new Set(seen)).toEqual(all);
    },
  );

  it_('computes statistics for 24 hours, 7 and 30 days', async () => {
    const store = await make();
    const quiet = await store.stats('24h', NOW);
    expect(quiet).toMatchObject({
      requests: 0,
      errors: 0,
      aborted: 0,
      conversations: 0,
      errorRate: null,
    });
    expect(quiet.series).toHaveLength(25);
    expect(quiet.series.every((h) => h.requests === 0 && h.errors === 0)).toBe(
      true,
    );
    const conversation = randomUUID();
    await store.record(
      event({ at: NOW - 10 * 60_000, conversationId: conversation }),
    );
    await store.record(
      event({
        at: NOW - 70 * 60_000,
        result: 'error',
        conversationId: conversation,
      }),
    );
    await store.record(event({ at: NOW - 3 * HOUR, result: 'aborted' }));
    await store.record(event({ at: NOW - 3 * HOUR - 1000, result: 'error' }));
    await store.record(event({ at: NOW - 30 * HOUR }));
    await store.record(event({ at: NOW - 8 * DAY }));
    await store.record(event({ at: NOW - 40 * DAY }));
    await store.record(event({ at: NOW + HOUR }));
    const day = await store.stats('24h', NOW);
    expect(day).toMatchObject({
      window: '24h',
      from: new Date(NOW - DAY).toISOString(),
      to: new Date(NOW).toISOString(),
      requests: 4,
      errors: 2,
      aborted: 1,
      conversations: 3,
      errorRate: 0.5,
    });
    // One entry per UTC hour the window touches: 25 for 24 hours, zeros included.
    expect(day.series).toHaveLength(25);
    expect(day.series[0].hour).toBe('2026-06-14T12:00:00.000Z');
    expect(day.series.at(-1)).toEqual({
      hour: '2026-06-15T12:00:00.000Z',
      requests: 1,
      errors: 0,
    });
    expect(day.series.reduce((n, h) => n + h.requests, 0)).toBe(4);
    expect(day.series.reduce((n, h) => n + h.errors, 0)).toBe(2);
    expect(day.series.filter((h) => h.requests === 0).length).toBe(22);
    expect((await store.stats('7d', NOW)).requests).toBe(5);
    const month = await store.stats('30d', NOW);
    expect(month.requests).toBe(6);
    expect(month.series).toHaveLength(721);
  });

  it_(
    'purges expired messages, events and conversations and keeps fresh ones',
    async () => {
      const store = await make({ retentionDays: 30 });
      const old = event({ at: NOW - 40 * DAY, message: 'alt' });
      const mixed = randomUUID();
      const mixedOld = event({
        conversationId: mixed,
        at: NOW - 35 * DAY,
        message: 'alt gemischt',
      });
      const mixedFresh = event({
        conversationId: mixed,
        at: NOW - 1 * DAY,
        message: 'frisch gemischt',
      });
      const fresh = event({ at: NOW - 29 * DAY, message: 'frisch' });
      for (const e of [old, mixedOld, mixedFresh, fresh]) await store.record(e);
      await store.purge(NOW);
      const ids = (await list(store)).items.map((i) => i.id);
      expect(ids).toHaveLength(2);
      expect(ids).toContain(mixed);
      expect(ids).toContain(fresh.conversationId);
      expect(await store.detail(old.conversationId)).toBeNull();
      const detail = (await store.detail(mixed))!;
      expect(detail.events.map((e) => e.requestId)).toEqual([
        mixedFresh.requestId,
      ]);
      expect(detail.messages.map((m) => m.content)).toEqual([
        'frisch gemischt',
        mixedFresh.answer,
      ]);
      expect(
        (await list(store)).items.find((i) => i.id === mixed)!.requestCount,
      ).toBe(1);
      // An advanced clock expires the rest.
      await store.purge(NOW + 40 * DAY);
      expect((await list(store)).items).toEqual([]);
      // A purged request id can be recorded again.
      await store.record(old);
      expect((await list(store)).items).toHaveLength(1);
    },
  );

  it_(
    'lists conversations for classification: keyset order, user text only, cut and capped',
    async () => {
      const store = await make();
      const MIN = 60_000;
      const [a, b, c, d] = [
        randomUUID(),
        randomUUID(),
        randomUUID(),
        randomUUID(),
      ];
      for (let i = 0; i < 7; i++)
        await store.record(
          event({
            conversationId: a,
            at: NOW - 20 * MIN + i * 1000,
            message: `Frage A${i}`,
          }),
        );
      await store.record(
        event({
          conversationId: b,
          at: NOW - 10 * MIN,
          message: 'x'.repeat(1500),
        }),
      );
      await store.record(
        event({ conversationId: c, at: NOW - HOUR, message: 'Frage C' }),
      );
      // Same last activity as `b`: the id decides.
      await store.record(
        event({ conversationId: d, at: NOW - 10 * MIN, message: 'Frage D' }),
      );
      const query = {
        lastActivityFrom: NOW - DAY,
        lastActivityTo: NOW,
        limit: 10,
      };
      const all = await store.listForClassification(query);
      const tied = [b, d].sort();
      expect(all.items.map((i) => i.id)).toEqual([c, a, ...tied]);
      expect(all.next).toBeNull();
      const first = all.items.find((i) => i.id === a)!;
      expect(first.userMessages).toEqual([
        'Frage A0',
        'Frage A1',
        'Frage A2',
        'Frage A3',
        'Frage A4',
      ]);
      expect(first.startedAt).toBe(NOW - 20 * MIN - 500);
      expect(first.lastActivityAt).toBe(NOW - 20 * MIN + 6000);
      expect(all.items.find((i) => i.id === b)!.userMessages[0]).toHaveLength(
        1000,
      );
      // Assistant answers never appear.
      expect(JSON.stringify(all)).not.toContain('Synthetische Antwort');
      // Keyset paging reproduces the full order.
      const one = await store.listForClassification({ ...query, limit: 2 });
      expect(one.items.map((i) => i.id)).toEqual([c, a]);
      expect(one.next).toEqual({ at: first.lastActivityAt, id: a });
      const two = await store.listForClassification({
        ...query,
        limit: 2,
        after: one.next!,
      });
      expect(two.items.map((i) => i.id)).toEqual(tied);
      expect(two.next).toEqual({
        at: NOW - 10 * MIN,
        id: tied[1],
      });
      const three = await store.listForClassification({
        ...query,
        limit: 2,
        after: two.next!,
      });
      expect(three).toEqual({ items: [], next: null });
      // Bounds on the last activity: from and to are inclusive.
      const ranged = await store.listForClassification({
        ...query,
        lastActivityFrom: NOW - HOUR,
        lastActivityTo: NOW - 20 * MIN + 6000,
      });
      expect(ranged.items.map((i) => i.id)).toEqual([c, a]);
      expect(
        (
          await store.listForClassification({
            ...query,
            lastActivityTo: NOW - HOUR - 1,
          })
        ).items,
      ).toEqual([]);
    },
  );

  it_(
    'lists nothing for classification when no content is stored',
    async () => {
      const store = await make({ storeContent: false });
      await store.record(event({ message: 'Frage' }));
      expect(
        await store.listForClassification({
          lastActivityFrom: 0,
          lastActivityTo: NOW,
          limit: 10,
        }),
      ).toEqual({ items: [], next: null });
    },
  );
});

describe('memory store bounds', () => {
  it('keeps at most 1000 conversations and 200 messages per conversation', async () => {
    const store = createMemoryStore({ storeContent: true, retentionDays: 365 });
    const first = event({ at: NOW - 5 * DAY });
    await store.record(first);
    for (let i = 0; i < MAX_CONVERSATIONS; i++)
      await store.record(event({ at: NOW - 4 * DAY + i }));
    const { items } = await store.list({ limit: 100 });
    expect(items).toHaveLength(100);
    expect(await store.detail(first.conversationId)).toBeNull();
    const id = randomUUID();
    for (let i = 0; i < 150; i++)
      await store.record(event({ conversationId: id, at: NOW - i }));
    expect((await store.detail(id))!.messages).toHaveLength(MAX_MESSAGES);
    let total = 0;
    let after: { at: number; id: string } | undefined;
    do {
      const page = await store.list({
        limit: 100,
        ...(after ? { after } : {}),
      });
      total += page.items.length;
      after = page.next ?? undefined;
    } while (after);
    expect(total).toBe(MAX_CONVERSATIONS);
  });
});

describe('escapeLike', () => {
  it('escapes backslash, percent and underscore', () => {
    expect(escapeLike('a\\b%c_d')).toBe('a\\\\b\\%c\\_d');
  });
});

/** Mounts the real routes on a store that records every request, like the plugin does. */
const withStore = (store: ChatStore, now: () => number = Date.now) => [
  admin,
  chat,
  {
    ...base,
    id: 'chats-test',
    messages: adminChatsMessages,
    requires: ['admin', 'chat'],
    async setup(ctx) {
      await ctx.admin!.registerModule({
        id: 'chats',
        routes: chatRoutes({
          t: ctx.t,
          store: () => store,
          now,
          pollSeconds: 15,
        }),
      });
      ctx.chat!.observe!((e) => {
        if (e.type === 'finished') void store.record(e);
      });
    },
  } satisfies ServerPlugin,
];

describe('GET /admin/api/v1/chats', () => {
  const env = { CSP_DEMO: 'true', CSP_CHAT_RATE_LIMIT: '1000' };
  const memory = () =>
    createMemoryStore({ storeContent: true, retentionDays: 30 });

  it('groups requests by conversationId and keeps requests without one apart', async () => {
    const app = await start(env, withStore(memory()));
    await ask(app, { conversationId: ID }, 'Erste Frage');
    await ask(app, { conversationId: ID }, 'Zweite Frage');
    await ask(app, {}, 'Einzelfrage A');
    await ask(app, {}, 'Einzelfrage B');
    await vi.waitFor(async () =>
      expect((await get(app, '')).json().items).toHaveLength(3),
    );
    await vi.waitFor(async () =>
      expect(
        (await get(app, ''))
          .json()
          .items.find((i: { id: string }) => i.id === ID)?.requestCount,
      ).toBe(2),
    );
    const { items, nextCursor } = (await get(app, '')).json();
    expect(nextCursor).toBeNull();
    expect(
      items.filter((i: { requestCount: number }) => i.requestCount === 1),
    ).toHaveLength(2);
    const grouped = items.find((i: { id: string }) => i.id === ID);
    expect(Object.keys(grouped).sort()).toEqual([
      'errorCount',
      'id',
      'lastActivityAt',
      'preview',
      'requestCount',
      'source',
      'startedAt',
      'status',
    ]);
    expect(grouped.preview).toBe('Erste Frage');
    const detail = (await get(app, `/${ID}`)).json();
    expect(Object.keys(detail).sort()).toEqual([
      'contentStored',
      'events',
      'id',
      'lastActivityAt',
      'messages',
      'source',
      'startedAt',
      'status',
    ]);
    expect(detail.messages.map((m: { role: string }) => m.role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(detail.messages[0]).toMatchObject({ content: 'Erste Frage' });
    expect(Object.keys(detail.messages[0]).sort()).toEqual([
      'content',
      'createdAt',
      'id',
      'requestId',
      'role',
    ]);
    expect(detail.events).toHaveLength(2);
    expect(Object.keys(detail.events[0]).sort()).toEqual([
      'at',
      'durationMs',
      'provider',
      'requestId',
      'responderRole',
      'result',
      'sourceIds',
    ]);
    expect((await get(app, '?q=zweite')).json().items).toHaveLength(1);
    expect((await get(app, '?q=einzelfrage')).json().items).toHaveLength(2);
    // Content is data: it is returned as JSON text, never interpreted.
    expect((await get(app, `/${ID}`)).headers['content-type']).toContain(
      'application/json',
    );
  });

  it('keeps stored content as inert JSON text', async () => {
    const app = await start(env, withStore(memory()));
    const html = '<img src=x onerror=alert(1)> {{7*7}}';
    await ask(app, { conversationId: ID }, html);
    await vi.waitFor(async () =>
      expect((await get(app, `/${ID}`)).statusCode).toBe(200),
    );
    const res = await get(app, `/${ID}`);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.json().messages[0].content).toBe(html);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('rejects invalid queries with a localized 400 and unknown ids with 404', async () => {
    for (const [locale, invalid, missing] of [
      ['de-Sie', 'ungültig', 'nicht gefunden'],
      ['en', 'invalid', 'not found'],
    ]) {
      const app = await start(env, withStore(memory()), { locale });
      for (const url of [
        '?limit=0',
        '?limit=101',
        '?limit=abc',
        '?limit=1&limit=2',
        '?status=foo',
        '?source=support',
        '?from=2026-02-01T00:00:00Z&to=2026-01-01T00:00:00Z',
        '?from=yesterday',
        '?from=2026-02-30',
        '?q=a',
        '?q=%20a%20',
        `?q=${'x'.repeat(101)}`,
        '?cursor=garbage',
        `?cursor=${Buffer.from('{"a":1,"i":"x"}').toString('base64url')}`,
        `?cursor=${Buffer.from(JSON.stringify({ a: 1, i: ID, extra: 1 })).toString('base64url')}`,
        '?x=1',
        '/not-a-uuid',
        '/stats?window=1y',
        '/stats?window=24h&x=1',
        '/stats?window=',
      ]) {
        const res = await get(app, url);
        expect(res.statusCode, url).toBe(400);
        expect(res.json().error.toLowerCase(), url).toContain(invalid);
      }
      const unknown = await get(app, `/${randomUUID()}`);
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json().error.toLowerCase()).toContain(missing);
      for (const url of [
        '?limit=1',
        '?limit=100',
        '?status=ok&source=ai&q=ab',
        '?from=2026-01-01T00:00:00Z&to=2026-12-31T23:59:59.999Z',
        '?from=2026-01-01T00:00:00%2B01:00',
        '/stats',
        '/stats?window=7d',
        '/stats?window=30d',
      ])
        expect((await get(app, url)).statusCode, url).toBe(200);
    }
  });

  it('walks pages of at most 100 and returns every conversation exactly once', async () => {
    const store = memory();
    const created = new Set<string>();
    for (let i = 0; i < 250; i++) {
      const e = event({ at: NOW - Math.floor(i / 7) * 1000 });
      created.add(e.conversationId);
      await store.record(e);
    }
    const app = await start(
      env,
      withStore(store, () => NOW),
    );
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await get(
        app,
        `?limit=100${cursor ? `&cursor=${cursor}` : ''}`,
      );
      expect(res.statusCode).toBe(200);
      const page = res.json();
      expect(page.items.length).toBeLessThanOrEqual(100);
      seen.push(...page.items.map((i: { id: string }) => i.id));
      cursor = page.nextCursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toHaveLength(250);
    expect(new Set(seen)).toEqual(created);
    expect((await get(app, '')).json().items).toHaveLength(25);
  });

  it('serves statistics with the numbers of the recorded requests', async () => {
    const store = memory();
    await store.record(event({ at: NOW - HOUR }));
    await store.record(event({ at: NOW - 2 * HOUR, result: 'error' }));
    await store.record(event({ at: NOW - 3 * HOUR, result: 'error' }));
    await store.record(event({ at: NOW - 4 * HOUR }));
    await store.record(event({ at: NOW - 2 * DAY }));
    const app = await start(
      env,
      withStore(store, () => NOW),
    );
    const stats = (await get(app, '/stats?window=24h')).json();
    expect(stats).toMatchObject({
      window: '24h',
      conversations: 4,
      requests: 4,
      errors: 2,
      aborted: 0,
      errorRate: 0.5,
    });
    expect(stats.series).toHaveLength(25);
    expect((await get(app, '/stats')).json()).toEqual(stats);
    expect((await get(app, '/stats?window=7d')).json().requests).toBe(5);
    const empty = await start(
      env,
      withStore(memory(), () => NOW),
    );
    const none = (await get(empty, '/stats')).json();
    expect(none).toMatchObject({ requests: 0, errors: 0, errorRate: null });
    expect(none.series).toHaveLength(25);
  });

  it('stores no text without content storage and still counts', async () => {
    const store = createMemoryStore({ storeContent: false, retentionDays: 30 });
    const app = await start(env, withStore(store));
    const secret = 'Vertraulicher Inhalt';
    await ask(app, { conversationId: ID }, secret);
    await vi.waitFor(async () =>
      expect((await get(app, '/stats')).json().requests).toBe(1),
    );
    const detail = (await get(app, `/${ID}`)).json();
    expect(detail).toMatchObject({ contentStored: false, messages: [] });
    expect(JSON.stringify(detail)).not.toContain(secret);
    expect((await get(app, '?q=vertraulich')).json().items).toEqual([]);
    expect((await get(app, '')).json().items[0]).toMatchObject({
      preview: null,
    });
  });
});

describe('recording', () => {
  /** An admin stand-in whose database is under the test's control. */
  const fakeAdmin = (db: Partial<AdminDatabase>) => {
    const registered: string[] = [];
    const plugin: ServerPlugin = {
      ...base,
      id: 'admin',
      setup(ctx) {
        ctx.admin = {
          demo: false,
          modules: { has: (id) => registered.includes(id) },
          identity: () => {
            throw new Error('unused');
          },
          authenticate: async () => ({ ok: false, reason: 'unauthorized' }),
          publish: () => {},
          registerTopic: () => {},
          topic: () => undefined,
          attachTransport: () => {},
          registerModule: async (m) => void registered.push(m.id),
          db: {
            query: async () => ({ rows: [], rowCount: 0 }),
            migrate: async () => {},
            health: async () => ({ ok: true }),
            transaction: async () => {
              throw new Error('unexpected');
            },
            ...db,
          },
          requireDb: () => {
            throw new Error('unused');
          },
          provideService: () => {},
          service: () => undefined,
        } as AdminContext;
      },
    };
    return { plugin, registered };
  };
  const env = { CSP_DEMO: 'true', CSP_CHAT_RATE_LIMIT: '1000' };

  it('drops events beyond 200 pending writes with a warning that carries no content', async () => {
    const out = vi.spyOn(process.stdout, 'write');
    let open = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    const inserts: string[] = [];
    const { plugin } = fakeAdmin({
      transaction: async (fn) => {
        await gate;
        return fn({
          query: async (sql: string) => {
            if (sql.includes('INSERT INTO admin_chats_events'))
              inserts.push(sql);
            return { rows: [], rowCount: 1 };
          },
        } as never);
      },
    });
    const app = await start(
      { ...env, CSP_DEMO: 'false', CSP_CHAT_DEMO: 'true' },
      [plugin, chat, adminChats],
    );
    const secret = 'Streng vertraulich';
    for (let i = 0; i < 230; i++)
      expect((await ask(app, {}, secret)).statusCode).toBe(200);
    const log = out.mock.calls.join('');
    expect(log).toContain('write queue is full');
    expect(log).not.toContain(secret);
    // One write is in flight and 200 wait; the other 29 were dropped.
    open();
    await vi.waitFor(() => expect(inserts).toHaveLength(201));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(inserts).toHaveLength(201);
  });

  it('logs a failed write without content, connection details or SQL, and keeps the chat working', async () => {
    const out = vi.spyOn(process.stdout, 'write');
    const { plugin } = fakeAdmin({
      transaction: async () => {
        throw new Error(
          'password authentication failed for user "svc" host db.example.invalid INSERT INTO admin_chats_messages',
        );
      },
    });
    const app = await start(
      { ...env, CSP_DEMO: 'false', CSP_CHAT_DEMO: 'true' },
      [plugin, chat, adminChats],
    );
    const secret = 'Streng vertraulich';
    expect((await ask(app, {}, secret)).body).toContain('event: done');
    await vi.waitFor(() =>
      expect(out.mock.calls.join('')).toContain('could not record'),
    );
    const log = out.mock.calls.join('');
    for (const leak of ['svc', 'db.example.invalid', 'INSERT', secret])
      expect(log).not.toContain(leak);
    expect((await ask(app)).statusCode).toBe(200);
  });

  it('migrates once at start and fails the start with a failing migration', async () => {
    const migrate = vi.fn(async () => {});
    const { plugin, registered } = fakeAdmin({ migrate });
    await start({ ...env, CSP_DEMO: 'false', CSP_CHAT_DEMO: 'true' }, [
      plugin,
      chat,
      adminChats,
    ]);
    expect(migrate).toHaveBeenCalledOnce();
    expect(migrate).toHaveBeenCalledWith('admin-chats', migrations);
    expect(registered).toEqual(['chats']);
    const failing = fakeAdmin({
      migrate: async () => {
        throw new Error('migration admin-chats/1 failed');
      },
    });
    const error = await start(
      { ...env, CSP_DEMO: 'false', CSP_CHAT_DEMO: 'true' },
      [failing.plugin, chat, adminChats],
    ).catch((e) => e);
    expect(String(error.message)).toContain('admin-chats/1');
  });

  it('does not write when the chat is rejected', async () => {
    const inserts: unknown[][] = [];
    const { plugin } = fakeAdmin({
      transaction: async (fn) =>
        fn({
          query: async (sql: string, params?: unknown[]) => {
            if (sql.includes('INSERT INTO admin_chats_events'))
              inserts.push(params ?? []);
            return { rows: [], rowCount: 1 };
          },
        } as never),
    });
    const app = await start(
      {
        ...env,
        CSP_DEMO: 'false',
        CSP_CHAT_DEMO: 'true',
        CSP_CHAT_RATE_LIMIT: '1',
      },
      [plugin, chat, adminChats],
    );
    expect((await ask(app, { conversationId: 'bad' })).statusCode).toBe(400);
    expect((await ask(app)).statusCode).toBe(200);
    expect((await ask(app)).statusCode).toBe(429);
    await vi.waitFor(() => expect(inserts).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(inserts).toHaveLength(1);
  });
});

describe('with a PostgreSQL database', () => {
  const dbIt = it.skipIf(!TEST_DB);
  const run = async (
    url: string,
    extra: Record<string, string> = {},
    options: Parameters<typeof createAdminChatsPlugin>[0] = {},
  ) =>
    start(
      {
        ...OIDC,
        CSP_ADMIN_DATABASE_URL: url,
        CSP_CHAT_DEMO: 'true',
        CSP_CHAT_RATE_LIMIT: '1000',
        CSP_DEMO: 'false',
        ...extra,
      },
      [admin, chat, createAdminChatsPlugin(options)],
    );
  const api = async (app: Awaited<ReturnType<typeof start>>, url: string) =>
    get(app, url, {
      authorization: `Bearer ${await token(['portal-admin'])}`,
    });

  dbIt(
    'migrates, records, lists, searches and purges through the plugin',
    async () => {
      const { pool, url } = await useSchema();
      const app = await run(url);
      expect(
        (await app.inject({ url: '/admin/api/v1/chats' })).statusCode,
      ).toBe(401);
      await ask(app, { conversationId: ID }, 'Erste Postgres-Frage');
      await ask(app, { conversationId: ID }, 'Zweite Postgres-Frage');
      await ask(app, {}, 'Dritte Postgres-Frage');
      await vi.waitFor(async () =>
        expect((await api(app, '/stats')).json().requests).toBe(3),
      );
      const list = (await api(app, '')).json();
      expect(list.items).toHaveLength(2);
      expect(list.items.find((i: { id: string }) => i.id === ID)).toMatchObject(
        { requestCount: 2, errorCount: 0, status: 'ok' },
      );
      const detail = (await api(app, `/${ID}`)).json();
      expect(detail.contentStored).toBe(true);
      expect(detail.messages).toHaveLength(4);
      expect((await api(app, '?q=ZWEITE')).json().items).toHaveLength(1);
      // The schema has no column for network data or identities.
      const columns = (
        await pool.query<{ column_name: string }>(
          `SELECT column_name FROM information_schema.columns
         WHERE table_schema = current_schema() AND table_name LIKE 'admin_chats_%'`,
        )
      ).rows.map((r) => r.column_name);
      expect(columns.length).toBeGreaterThan(10);
      for (const column of columns)
        expect(column).not.toMatch(
          /(^|_)(ip|user_agent|agent|header|identity|user)(_|$)/,
        );
      // A later start with an advanced clock purges what is expired.
      await app.close();
      apps.splice(apps.indexOf(app), 1);
      const later = await run(url, {}, { now: () => Date.now() + 40 * DAY });
      await vi.waitFor(async () =>
        expect((await api(later, '')).json().items).toEqual([]),
      );
      expect(
        (
          await pool.query(
            'SELECT count(*)::int AS n FROM admin_chats_messages',
          )
        ).rows[0].n,
      ).toBe(0);
    },
  );

  dbIt(
    'writes no message text with STORE_CONTENT=false but still counts',
    async () => {
      const { pool, url } = await useSchema();
      const app = await run(url, { CSP_ADMIN_CHATS_STORE_CONTENT: 'false' });
      await ask(app, { conversationId: ID }, 'Nicht speichern');
      await vi.waitFor(async () =>
        expect((await api(app, '/stats')).json().requests).toBe(1),
      );
      expect(
        (
          await pool.query(
            'SELECT count(*)::int AS n FROM admin_chats_messages',
          )
        ).rows[0].n,
      ).toBe(0);
      const detail = (await api(app, `/${ID}`)).json();
      expect(detail).toMatchObject({ contentStored: false, messages: [] });
      expect(detail.events).toHaveLength(1);
      expect((await api(app, '?q=speichern')).json().items).toEqual([]);
    },
  );

  dbIt('keeps migrating idempotent across restarts', async () => {
    const { pool, url } = await useSchema();
    await run(url);
    await run(url);
    expect(
      (
        await pool.query(
          "SELECT version FROM csp_admin_migrations WHERE module = 'admin-chats'",
        )
      ).rows,
    ).toEqual([{ version: 1 }]);
  });
});
