import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/build.js';
import {
  SDK_VERSION,
  type ServerPlugin,
  type TicketEvent,
  type TicketProvider,
} from '../packages/sdk/src/index.js';
import admin, {
  ADMIN_DEMO_TOKEN,
} from '../packages/plugin-admin/src/server.js';
import { openAdminDatabase } from '../packages/plugin-admin/src/db.js';
import signl4 from '../packages/plugin-signl4/src/server.js';
import adminTickets, {
  createAdminTicketsPlugin,
} from '../packages/plugin-admin-tickets/src/server.js';
import browserAdminTickets, {
  ticketsView,
  type TicketsSummary,
} from '../packages/plugin-admin-tickets/src/browser.js';
import {
  DEFAULT_RETENTION_DAYS,
  configSchema,
  ticketsSettings,
} from '../packages/plugin-admin-tickets/src/config.js';
import { safeTicketHref } from '../packages/plugin-admin-tickets/src/href.js';
import {
  MAX_TICKETS,
  createMemoryStore,
} from '../packages/plugin-admin-tickets/src/memory.js';
import {
  createPgStore,
  migrations,
} from '../packages/plugin-admin-tickets/src/pg.js';
import {
  MAX_EVENTS_PER_FETCH,
  createPoller,
  type Poller,
} from '../packages/plugin-admin-tickets/src/poller.js';
import { adminTicketsMessages } from '../packages/plugin-admin-tickets/src/messages.js';
import { ticketRoutes } from '../packages/plugin-admin-tickets/src/routes.js';
import {
  DAY_MS,
  HOUR_MS,
  type TicketRecord,
  type TicketStore,
} from '../packages/plugin-admin-tickets/src/store.js';
import { validateEvent } from '../packages/plugin-admin-tickets/src/validate.js';

const NOW = Date.parse('2026-06-15T12:30:00.000Z');
const bearer = { authorization: `Bearer ${ADMIN_DEMO_TOKEN}` };
const base = {
  sdkVersion: `^${SDK_VERSION}`,
  configSchema: { parse: () => {} } as never,
};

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

type App = Awaited<ReturnType<typeof createServer>>;
const apps: App[] = [];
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
const get = (app: App, url: string, headers: Record<string, string> = bearer) =>
  app.inject({ url: `/admin/api/v1/tickets${url}`, headers });

/** A valid event of source `t`, created an hour before `NOW`. */
const event = (o: Partial<TicketEvent> = {}): TicketEvent => ({
  externalId: randomUUID(),
  source: 't',
  createdAt: NOW - HOUR_MS,
  title: 'Synthetisches Ticket',
  ...o,
});
const record = (o: Partial<TicketRecord> = {}): TicketRecord =>
  event(o) as TicketRecord;

describe('configuration', () => {
  it('defaults to 30 days and treats empty values as unset', () => {
    expect(ticketsSettings({})).toEqual({ retentionDays: 30 });
    expect(DEFAULT_RETENTION_DAYS).toBe(30);
    expect(ticketsSettings({ CSP_ADMIN_TICKETS_RETENTION_DAYS: '' })).toEqual({
      retentionDays: 30,
    });
    expect(
      ticketsSettings({ CSP_ADMIN_TICKETS_RETENTION_DAYS: '365' }),
    ).toEqual({ retentionDays: 365 });
    expect(ticketsSettings({ CSP_ADMIN_TICKETS_RETENTION_DAYS: '1' })).toEqual({
      retentionDays: 1,
    });
  });
  for (const value of ['0', '366', 'abc', '1.5', '-1'])
    it(`fails the start for CSP_ADMIN_TICKETS_RETENTION_DAYS=${value}`, async () => {
      const name = 'CSP_ADMIN_TICKETS_RETENTION_DAYS';
      expect(() => configSchema.parse({ [name]: value })).toThrow(name);
      const error = await start({ CSP_DEMO: 'true', [name]: value }, [
        admin,
        adminTickets,
      ]).catch((e) => e);
      expect(error).toBeInstanceOf(Error);
      expect(String(error.message)).toContain(name);
    });
  it('is only checked when the plugin is installed', async () => {
    const app = await start(
      { CSP_DEMO: 'true', CSP_ADMIN_TICKETS_RETENTION_DAYS: 'abc' },
      [admin],
    );
    expect((await get(app, '/summary')).statusCode).toBe(404);
  });
  it('keeps a manifest that matches the server and browser exports', async () => {
    const manifest = (
      await import('../packages/plugin-admin-tickets/package.json')
    ).default;
    expect(manifest.cspPlugin).toMatchObject({
      id: 'admin-tickets',
      requires: ['admin'],
      browser: './browser',
      server: './server',
    });
    expect(adminTickets).toMatchObject({
      id: 'admin-tickets',
      requires: manifest.cspPlugin.requires,
    });
    expect(browserAdminTickets).toMatchObject({
      id: 'admin-tickets',
      module: 'tickets',
      sdkVersion: manifest.cspPlugin.sdkVersion,
    });
    expect(Object.keys(manifest.dependencies).sort()).toEqual([
      '@kieksme/csp-sdk',
      'zod',
    ]);
    expect(manifest.peerDependencies).toEqual({ react: '^19.0.0' });
    expect(manifest.scripts.build).toContain('--external react');
    expect(Object.keys(manifest.exports).sort()).toEqual([
      './browser',
      './server',
    ]);
    const signl4Manifest = (
      await import('../packages/plugin-signl4/package.json')
    ).default;
    expect(signl4Manifest.cspPlugin.optionalRequires).toEqual([
      'admin-tickets',
      'mcp',
    ]);
    expect(signl4).toMatchObject({
      optionalRequires: ['admin-tickets', 'mcp'],
    });
    expect((signl4 as { requires?: string[] }).requires ?? []).not.toContain(
      'admin-tickets',
    );
    expect(signl4Manifest.cspPlugin).not.toHaveProperty('admin');
  });
});

describe('safeTicketHref', () => {
  it('accepts absolute http(s) links without credentials unchanged', () => {
    expect(safeTicketHref('https://tickets.example.invalid/T-1')).toBe(
      'https://tickets.example.invalid/T-1',
    );
    expect(safeTicketHref('http://tickets.example.invalid/?q=1#x')).toBe(
      'http://tickets.example.invalid/?q=1#x',
    );
  });
  it.each([
    'javascript:alert(1)',
    'data:text/html,<b>x</b>',
    'ftp://tickets.example.invalid/T-1',
    'https://user:pw@tickets.example.invalid/',
    'https://user@tickets.example.invalid/',
    '/relative/path',
    '//tickets.example.invalid/',
    'https://tickets.example.invalid/a b',
    'https://tickets.example.invalid/\nx',
    '',
    'https://tickets.example.invalid/' + 'a'.repeat(2048),
  ])('rejects %j', (value) => {
    expect(safeTicketHref(value)).toBeUndefined();
  });
  it('rejects non-strings', () => {
    for (const value of [undefined, null, 5, {}, ['https://a.invalid/']])
      expect(safeTicketHref(value)).toBeUndefined();
    expect(safeTicketHref('javascript:alert(1)')).toBeUndefined();
  });
});

describe('validateEvent', () => {
  const check = (e: unknown, retentionDays = 30) =>
    validateEvent(e, { source: 't', now: NOW, retentionDays });
  it('accepts a valid event and keeps its fields', () => {
    expect(
      check(
        event({
          externalId: 'A-1',
          severity: 2,
          status: 'Offen',
          href: 'https://tickets.example.invalid/A-1',
        }),
      ),
    ).toEqual({
      source: 't',
      externalId: 'A-1',
      createdAt: NOW - HOUR_MS,
      title: 'Synthetisches Ticket',
      severity: 2,
      status: 'Offen',
      href: 'https://tickets.example.invalid/A-1',
    });
  });
  it('rejects a foreign source, a bad id and a bad time', () => {
    expect(check(event({ source: 'other' }))).toBeUndefined();
    expect(check(event({ externalId: '' }))).toBeUndefined();
    expect(check(event({ externalId: 'x'.repeat(201) }))).toBeUndefined();
    expect(check(event({ externalId: 'a\u0000b' }))).toBeUndefined();
    expect(check(event({ externalId: 'x'.repeat(200) }))).toBeDefined();
    expect(check(event({ createdAt: NOW + 6 * 60_000 }))).toBeUndefined();
    expect(check(event({ createdAt: NOW + 4 * 60_000 }))).toBeDefined();
    expect(check(event({ createdAt: Number.NaN }))).toBeUndefined();
    expect(check(event({ createdAt: Infinity }))).toBeUndefined();
    expect(check(event({ createdAt: NOW - 31 * DAY_MS }))).toBeUndefined();
    expect(check(event({ createdAt: NOW - 29 * DAY_MS }))).toBeDefined();
    expect(check(event({ createdAt: NOW - 2 * DAY_MS }), 1)).toBeUndefined();
    for (const bad of [null, undefined, 'x', 7, []])
      expect(check(bad)).toBeUndefined();
  });
  it('cleans, trims and truncates the title; an empty title is invalid', () => {
    expect(
      check(event({ title: '  Hallo\u0000 Welt\n\u0007x  ' }))?.title,
    ).toBe('Hallo Welt x');
    expect(check(event({ title: 'ä'.repeat(300) }))?.title).toHaveLength(200);
    expect(check(event({ title: '😀'.repeat(300) }))?.title).toBe(
      '😀'.repeat(200),
    );
    expect(check(event({ title: '   ' }))).toBeUndefined();
    expect(check(event({ title: '\u0000\u0001' }))).toBeUndefined();
    expect(check({ ...event(), title: 5 })).toBeUndefined();
  });
  it('validates status and severity', () => {
    expect(check(event({ status: 'x'.repeat(64) }))?.status).toHaveLength(64);
    expect(check(event({ status: 'x'.repeat(65) }))).toBeUndefined();
    expect(check(event({ status: '  ' }))).not.toHaveProperty('status');
    expect(check(event({ severity: 1.5 }))).toBeUndefined();
    expect(check(event({ severity: Number.NaN }))).toBeUndefined();
    expect(check({ ...event(), severity: '2' })).toBeUndefined();
    expect(check(event({ severity: -3 }))?.severity).toBe(-3);
    expect(check(event({ severity: 0 }))?.severity).toBe(0);
    expect(check(event({ severity: 2 ** 40 }))).toBeUndefined();
  });
  it('drops only the link when it is unusable', () => {
    for (const href of [
      'javascript:alert(1)',
      'data:text/plain,x',
      'ftp://tickets.example.invalid/1',
      'https://user:pw@tickets.example.invalid/1',
      'https://tickets.example.invalid/' + 'a'.repeat(2048),
    ]) {
      const checked = check(event({ href }));
      expect(checked).toBeDefined();
      expect(checked).not.toHaveProperty('href');
    }
  });
});

const TEST_DB = process.env.CSP_TEST_DATABASE_URL;
/** Own schema per test; the returned URL puts it first on the search_path. */
async function useSchema() {
  const schema = `csp_tickets_test_${randomUUID().replaceAll('-', '')}`;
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
  return scoped.db;
}

type Make = (retentionDays?: number) => Promise<TicketStore>;
const stores: [string, Make][] = [
  [
    'memory',
    async (retentionDays = 30) => createMemoryStore({ retentionDays }),
  ],
  [
    'postgres',
    async (retentionDays = 30) => {
      const pool = await useSchema();
      await pool.migrate('admin-tickets', migrations);
      return createPgStore(pool, { retentionDays });
    },
  ],
];

describe.each(stores)('%s store', (name, make) => {
  const it_ = it.skipIf(name === 'postgres' && !TEST_DB);
  const all = (store: TicketStore, sources = ['t']) =>
    store.list({ sources, limit: 100 }).then((p) => p.items);

  it_('counts a ticket once however often it is delivered', async () => {
    const store = await make();
    const e = record({ externalId: 'A-1' });
    expect(await store.upsert([e], NOW)).toBe(1);
    expect(await store.upsert([e], NOW + 60_000)).toBe(0);
    expect(await store.upsert([e, e], NOW + 120_000)).toBe(0);
    expect(await all(store)).toHaveLength(1);
    expect([
      ...(await store.count(['t'], NOW - DAY_MS, NOW + 1)).values(),
    ]).toEqual([1]);
  });

  it_(
    'keeps the creation time and updates only title, status, severity and link',
    async () => {
      const store = await make();
      await store.upsert(
        [
          record({
            externalId: 'A-1',
            title: 'Vorher',
            status: 'Offen',
            severity: 1,
            href: 'https://tickets.example.invalid/1',
          }),
        ],
        NOW,
      );
      const [before] = await all(store);
      await store.upsert(
        [
          record({
            externalId: 'A-1',
            createdAt: NOW - 10 * DAY_MS,
            title: 'Nachher',
            status: 'Erledigt',
            severity: 3,
          }),
        ],
        NOW + HOUR_MS,
      );
      const rows = await all(store);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: before.id,
        createdAt: NOW - HOUR_MS,
        title: 'Nachher',
        status: 'Erledigt',
        severity: 3,
      });
      // The link was not delivered again: it is cleared with the other fields.
      expect(rows[0]).not.toHaveProperty('href');
    },
  );

  it_(
    'counts one id per source, and a batch with a repeated id once',
    async () => {
      const store = await make();
      expect(
        await store.upsert(
          [
            record({ source: 'a', externalId: 'X' }),
            record({ source: 'b', externalId: 'X' }),
            record({ source: 'a', externalId: 'X', title: 'Später' }),
          ],
          NOW,
        ),
      ).toBe(2);
      const counts = await store.count(['a', 'b'], NOW - DAY_MS, NOW + 1);
      expect(Object.fromEntries(counts)).toEqual({ a: 1, b: 1 });
      expect((await all(store, ['a']))[0].title).toBe('Später');
    },
  );

  it_(
    'stays correct when two replicas deliver the same ticket at once',
    async () => {
      const store = await make();
      const e = record({ externalId: 'RACE' });
      const added = await Promise.all([
        store.upsert([e], NOW),
        store.upsert([e], NOW),
        store.upsert([e], NOW),
      ]);
      expect(added.reduce((a, b) => a + b, 0)).toBe(1);
      expect(await all(store)).toHaveLength(1);
    },
  );

  it_('counts by creation time in a half-open window', async () => {
    const store = await make();
    await store.upsert(
      [
        record({ externalId: 'in', createdAt: NOW - 3 * HOUR_MS }),
        record({ externalId: 'edge', createdAt: NOW - DAY_MS }),
        record({ externalId: 'old', createdAt: NOW - DAY_MS - 1 }),
        record({ externalId: 'prev', createdAt: NOW - 30 * HOUR_MS }),
        record({ externalId: 'now', createdAt: NOW }),
      ],
      // Seen just now: the first sighting plays no role for the count.
      NOW,
    );
    const from = NOW - DAY_MS;
    const count = async (a: number, b: number) =>
      (await store.count(['t'], a, b)).get('t') ?? 0;
    expect(await count(from, NOW + 1)).toBe(3);
    expect(await count(from, NOW)).toBe(2);
    expect(await count(from - DAY_MS, from)).toBe(2);
    expect(await count(NOW + 1, NOW + 2)).toBe(0);
  });

  it_('buckets by UTC hour and day, summing to the count', async () => {
    const store = await make();
    const at = (iso: string) => Date.parse(iso);
    await store.upsert(
      [
        record({ externalId: '1', createdAt: at('2026-06-15T11:59:59.999Z') }),
        record({ externalId: '2', createdAt: at('2026-06-15T12:00:00.000Z') }),
        record({ externalId: '3', createdAt: at('2026-06-15T12:10:00.000Z') }),
        record({ externalId: '4', createdAt: at('2026-06-14T23:59:00.000Z') }),
      ],
      NOW,
    );
    const from = at('2026-06-14T12:30:00.000Z');
    const hours = await store.buckets(['t'], from, NOW + 1, HOUR_MS);
    expect(Object.fromEntries(hours)).toEqual({
      [at('2026-06-14T23:00:00.000Z')]: 1,
      [at('2026-06-15T11:00:00.000Z')]: 1,
      [at('2026-06-15T12:00:00.000Z')]: 2,
    });
    const days = await store.buckets(['t'], from, NOW + 1, DAY_MS);
    expect(Object.fromEntries(days)).toEqual({
      [at('2026-06-14T00:00:00.000Z')]: 1,
      [at('2026-06-15T00:00:00.000Z')]: 3,
    });
  });

  it_(
    'lists newest first, breaks ties by id and pages without gaps',
    async () => {
      const store = await make();
      const same = NOW - HOUR_MS;
      await store.upsert(
        [
          record({ externalId: 'a', createdAt: same }),
          record({ externalId: 'b', createdAt: same }),
          record({ externalId: 'c', createdAt: same }),
          record({ externalId: 'new', createdAt: NOW - 1000 }),
          record({ externalId: 'old', createdAt: NOW - 5 * HOUR_MS }),
        ],
        NOW,
      );
      const seen: number[] = [];
      let after: { at: number; id: number } | undefined;
      for (let i = 0; i < 10; i++) {
        const page = await store.list({
          sources: ['t'],
          limit: 2,
          ...(after ? { after } : {}),
        });
        seen.push(...page.items.map((r) => r.id));
        if (!page.next) break;
        after = page.next;
      }
      const everything = await all(store);
      expect(seen).toEqual(everything.map((r) => r.id));
      expect(new Set(seen).size).toBe(5);
      expect(everything.map((r) => r.createdAt)).toEqual(
        [...everything.map((r) => r.createdAt)].sort((x, y) => y - x),
      );
      const ties = everything.filter((r) => r.createdAt === same);
      expect(ties.map((r) => r.id)).toEqual(
        [...ties.map((r) => r.id)].sort((x, y) => y - x),
      );
      expect(
        (await store.list({ sources: ['t'], limit: 5 })).next,
      ).not.toBeNull();
      expect((await store.list({ sources: ['t'], limit: 6 })).next).toBeNull();
    },
  );

  it_('hides rows of sources that are not asked for', async () => {
    const store = await make();
    await store.upsert(
      [
        record({ source: 'gone', externalId: '1' }),
        record({ source: 't', externalId: '2' }),
      ],
      NOW,
    );
    expect((await all(store, ['t'])).map((r) => r.source)).toEqual(['t']);
    expect(await all(store, [])).toEqual([]);
    expect([...(await store.count(['t'], 0, NOW + 1)).keys()]).toEqual(['t']);
    expect(await store.count([], 0, NOW + 1)).toEqual(new Map());
    expect(await store.buckets([], 0, NOW + 1, HOUR_MS)).toEqual(new Map());
    expect([
      ...(await store.buckets(['t'], 0, NOW + 1, DAY_MS)).values(),
    ]).toEqual([1]);
  });

  it_('purges by creation time, whatever the source', async () => {
    const store = await make(7);
    await store.upsert(
      [
        record({ externalId: 'old', createdAt: NOW - 8 * DAY_MS }),
        record({
          externalId: 'gone',
          source: 'gone',
          createdAt: NOW - 9 * DAY_MS,
        }),
        record({ externalId: 'young', createdAt: NOW - 6 * DAY_MS }),
        record({ externalId: 'edge', createdAt: NOW - 7 * DAY_MS }),
      ],
      NOW,
    );
    await store.purge(NOW);
    expect(
      (await all(store, ['t', 'gone'])).map((r) => r.createdAt).sort(),
    ).toEqual([NOW - 7 * DAY_MS, NOW - 6 * DAY_MS].sort());
  });

  it_('reads absent optional fields as absent', async () => {
    const store = await make();
    await store.upsert([record({ externalId: 'min' })], NOW);
    const [row] = await all(store);
    expect(Object.keys(row).sort()).toEqual([
      'createdAt',
      'id',
      'source',
      'title',
    ]);
  });
});

describe('memory store bounds', () => {
  it('keeps at most MAX_TICKETS tickets and evicts the oldest', async () => {
    const store = createMemoryStore({ retentionDays: 30 });
    const events = Array.from({ length: MAX_TICKETS + 5 }, (_, i) =>
      record({
        externalId: String(i),
        createdAt: NOW - (MAX_TICKETS + 5 - i) * 1000,
      }),
    );
    await store.upsert(events, NOW);
    const { items } = await store.list({ sources: ['t'], limit: 100 });
    expect(items[0].title).toBeDefined();
    const total = (await store.count(['t'], 0, NOW + 1)).get('t');
    expect(total).toBe(MAX_TICKETS);
    // The five oldest are gone: a delivered duplicate counts as new again.
    expect(await store.upsert([events[0]], NOW)).toBe(1);
  });
});

describe.skipIf(!TEST_DB)('postgres schema', () => {
  it('stores only the specified columns with the unique key and the sort index', async () => {
    const pool = await useSchema();
    await pool.migrate('admin-tickets', migrations);
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'admin_tickets_events'
       ORDER BY column_name`,
    );
    expect(columns.rows.map((c) => c.column_name)).toEqual([
      'created_at',
      'external_id',
      'first_seen_at',
      'href',
      'id',
      'severity',
      'source',
      'status',
      'title',
    ]);
    const indexes = await pool.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'admin_tickets_events'`,
    );
    const defs = indexes.rows.map((i) => i.indexdef).join('\n');
    expect(defs).toContain('(source, external_id)');
    expect(defs).toContain('(created_at DESC, id DESC)');
  });

  it('keeps first_seen_at and created_at of a ticket that is delivered again', async () => {
    const pool = await useSchema();
    await pool.migrate('admin-tickets', migrations);
    const store = createPgStore(pool, { retentionDays: 30 });
    await store.upsert([record({ externalId: 'A' })], NOW);
    await store.upsert(
      [record({ externalId: 'A', createdAt: NOW })],
      NOW + DAY_MS,
    );
    const { rows } = await pool.query<{
      created_at: Date;
      first_seen_at: Date;
    }>('SELECT created_at, first_seen_at FROM admin_tickets_events');
    expect(rows).toHaveLength(1);
    expect(rows[0].created_at.getTime()).toBe(NOW - HOUR_MS);
    expect(rows[0].first_seen_at.getTime()).toBe(NOW);
  });
});

/** Mutable clock shared by the poller and the routes of a harness. */
const clock = { now: NOW };

interface HarnessOptions {
  providers?: TicketProvider[];
  retentionDays?: number;
  timeoutMs?: number;
}
/**
 * The admin plugin in demo mode (for the guard and the demo token) plus a
 * stand-in for `admin-tickets` built from the real parts over the given
 * store, without the demo provider.
 */
async function harness(make: Make, options: HarnessOptions = {}) {
  const retentionDays = options.retentionDays ?? 30;
  clock.now = NOW;
  const store = await make(retentionDays);
  const warn = vi.fn();
  const ingested: { count: number; at: number }[] = [];
  let poller!: Poller;
  const standIn: ServerPlugin = {
    ...base,
    id: 'admin-tickets',
    requires: ['admin'],
    messages: adminTicketsMessages,
    async setup(ctx) {
      poller = createPoller({
        store: () => store,
        now: () => clock.now,
        retentionDays,
        timeoutMs: options.timeoutMs ?? 1000,
        warn,
        onIngested: (count, at) => ingested.push({ count, at }),
      });
      ctx.capabilities.provide('ticket-registry', poller.registry);
      ctx.app.addHook('onReady', async () => poller.markStarted());
      await ctx.admin!.registerModule({
        id: 'tickets',
        routes: ticketRoutes({
          t: ctx.t,
          store: () => store,
          sources: () => poller.status(),
          now: () => clock.now,
        }),
      });
    },
  };
  const providers: ServerPlugin = {
    ...base,
    id: 'test-providers',
    optionalRequires: ['admin-tickets'],
    setup(ctx) {
      for (const p of options.providers ?? [])
        ctx.capabilities.get('ticket-registry')?.registerProvider(p);
    },
  };
  const app = await start({ CSP_DEMO: 'true' }, [admin, standIn, providers]);
  await app.ready();
  return {
    app,
    store,
    warn,
    ingested,
    poller,
    poll: () => poller.run(),
    summary: async (query = '') => (await get(app, `/summary${query}`)).json(),
  };
}

const provider = (
  id: string,
  fetchSince: TicketProvider['fetchSince'],
  name = id.toUpperCase(),
): TicketProvider => ({ id, name, fetchSince });

describe('poller', () => {
  const make = stores[0][1];

  it('hands every provider the since of its last successful run minus five minutes', async () => {
    const since: number[] = [];
    const h = await harness(make, {
      providers: [
        provider('t', async (s) => {
          since.push(s);
          return [];
        }),
      ],
      retentionDays: 10,
    });
    // `ready` started the first run with the retention as the lower bound.
    await h.poll();
    clock.now = NOW + 60_000;
    await h.poll();
    clock.now = NOW + 120_000;
    await h.poll();
    expect(since[0]).toBe(NOW - 10 * DAY_MS);
    expect(since.slice(1)).toEqual([
      NOW - 5 * 60_000,
      NOW + 60_000 - 5 * 60_000,
    ]);
  });

  it('keeps the old since after a failed run', async () => {
    const since: number[] = [];
    let fail = false;
    const h = await harness(make, {
      providers: [
        provider('t', async (s) => {
          since.push(s);
          if (fail) throw new Error('boom');
          return [];
        }),
      ],
    });
    await h.poll();
    clock.now = NOW + 60_000;
    fail = true;
    await h.poll();
    clock.now = NOW + 120_000;
    fail = false;
    await h.poll();
    expect(since.at(-1)).toBe(since.at(-2));
    expect(since.at(-1)).toBe(NOW - 5 * 60_000);
  });

  it('runs one cycle at a time', async () => {
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const h = await harness(make, {
      providers: [
        provider('t', async () => {
          calls++;
          await gate;
          return [];
        }),
      ],
    });
    const first = h.poll();
    const second = h.poll();
    expect(second).toBe(first);
    release();
    await first;
    expect(calls).toBe(1);
  });

  it('stores at most 1000 events per call and logs without contents', async () => {
    const many = Array.from({ length: MAX_EVENTS_PER_FETCH + 500 }, (_, i) =>
      event({ externalId: `E-${i}`, title: `Geheimer Titel ${i}` }),
    );
    const h = await harness(make, {
      providers: [provider('t', async () => many)],
    });
    await h.poll();
    const total = (await h.summary()).total;
    expect(total).toBe(MAX_EVENTS_PER_FETCH);
    expect(h.warn.mock.calls.join('\n')).not.toContain('Geheimer');
    expect(h.warn).toHaveBeenCalled();
  });

  it('drops invalid events one by one and stores the valid ones of the same run', async () => {
    const h = await harness(make, {
      providers: [
        provider('t', async () => [
          event({ externalId: 'ok-1', title: 'Gültig 1' }),
          event({ source: 'other', externalId: 'wrong-source' }),
          event({ externalId: '' }),
          event({ externalId: 'future', createdAt: NOW + 10 * 60_000 }),
          event({ externalId: 'js', href: 'javascript:alert(1)' }),
          event({ externalId: 'data', href: 'data:text/html,x' }),
          event({ externalId: 'ftp', href: 'ftp://tickets.example.invalid/1' }),
          event({
            externalId: 'cred',
            href: 'https://u:p@tickets.example.invalid/',
          }),
          event({
            externalId: 'good-link',
            href: 'https://tickets.example.invalid/T-1',
          }),
          null as never,
        ]),
      ],
    });
    await h.poll();
    const items = (await get(h.app, '?limit=100')).json().items;
    expect(items.map((i: { title: string }) => i.title)).toHaveLength(6);
    const byTitle = Object.fromEntries(
      items.map((i: { id: number }, n: number) => [n, i]),
    );
    expect(Object.values(byTitle).filter((i: any) => i.href)).toHaveLength(1);
    expect(items.find((i: any) => i.href).href).toBe(
      'https://tickets.example.invalid/T-1',
    );
    expect(h.warn.mock.calls.join('\n')).toContain('dropped 4 invalid events');
  });

  it('does not store an event older than the retention', async () => {
    const h = await harness(make, {
      retentionDays: 7,
      providers: [
        provider('t', async () => [
          event({ externalId: 'old', createdAt: NOW - 8 * DAY_MS }),
          event({ externalId: 'young', createdAt: NOW - 6 * DAY_MS }),
        ]),
      ],
    });
    await h.poll();
    expect((await get(h.app, '?limit=100')).json().items).toHaveLength(1);
    expect((await h.summary('?window=30d')).total).toBe(1);
  });

  it('reports a new ticket once per run, not a repeated one', async () => {
    const h = await harness(make, {
      providers: [
        provider('t', async () => [
          event({ externalId: 'a' }),
          event({ externalId: 'b' }),
        ]),
      ],
    });
    await h.poll();
    await h.poll();
    expect(h.ingested).toHaveLength(1);
    expect(h.ingested[0]).toEqual({ count: 2, at: NOW });
  });
});

describe('provider registry', () => {
  it('lets another plugin register a provider without touching the core', async () => {
    const h = await harness(stores[0][1], {
      providers: [
        provider('jira', async () => [event({ source: 'jira' })], 'Jira'),
      ],
    });
    await h.poll();
    const summary = await h.summary();
    expect(summary.sources).toEqual([
      {
        id: 'jira',
        name: 'Jira',
        count: 1,
        previousCount: 0,
        state: 'ok',
        lastSuccessAt: new Date(NOW).toISOString(),
      },
    ]);
    expect(summary.configured).toBe(true);
  });

  it('throws on an invalid or duplicate id and after the start', async () => {
    const errors: string[] = [];
    let late!: () => void;
    const probe: ServerPlugin = {
      ...base,
      id: 'probe',
      optionalRequires: ['admin-tickets'],
      setup(ctx) {
        const reg = ctx.capabilities.get('ticket-registry')!;
        const attempt = (p: Partial<TicketProvider>) => {
          try {
            reg.registerProvider(p as TicketProvider);
            errors.push('ok');
          } catch (e) {
            errors.push((e as Error).message);
          }
        };
        const fetchSince = async () => [];
        for (const id of ['Bad', '1a', '', 'a_b', 'a b'])
          attempt({ id, name: 'X', fetchSince });
        attempt({ id: 'fine', name: 'Fine', fetchSince });
        attempt({ id: 'fine', name: 'Again', fetchSince });
        attempt({ id: 'noname', name: '', fetchSince });
        attempt({ id: 'nofetch', name: 'N' });
        late = () => attempt({ id: 'late', name: 'Late', fetchSince });
      },
    };
    const app = await start({ CSP_DEMO: 'true' }, [admin, adminTickets, probe]);
    await app.ready();
    late();
    expect(
      errors.slice(0, 5).every((m) => m === 'Invalid ticket provider'),
    ).toBe(true);
    expect(errors[5]).toBe('ok');
    expect(errors[6]).toContain('Duplicate ticket provider: fine');
    expect(errors[7]).toBe('Invalid ticket provider');
    expect(errors[8]).toBe('Invalid ticket provider');
    expect(errors[9]).toContain('only be registered during setup');
  });
});

describe.each(stores)('%s store behind the routes', (name, make) => {
  const it_ = it.skipIf(name === 'postgres' && !TEST_DB);

  it_(
    'counts a ticket delivered in three runs once (summary and list)',
    async () => {
      let calls = 0;
      const h = await harness(make, {
        providers: [
          provider('t', async () => {
            calls++;
            return [event({ externalId: 'SAME', title: 'Einmal' })];
          }),
        ],
      });
      await h.poll();
      await h.poll();
      await h.poll();
      expect(calls).toBeGreaterThanOrEqual(3);
      expect((await h.summary()).total).toBe(1);
      const list = (await get(h.app, '')).json();
      expect(list.items).toHaveLength(1);
      expect(list.items[0]).toMatchObject({
        source: 't',
        sourceName: 'T',
        title: 'Einmal',
        createdAt: new Date(NOW - HOUR_MS).toISOString(),
      });
      expect(list.nextCursor).toBeNull();
    },
  );

  it_(
    'counts by creation time: a ticket outside the window does not count',
    async () => {
      const h = await harness(make, {
        providers: [
          provider('t', async () => [
            event({ externalId: 'in', createdAt: NOW - 3 * HOUR_MS }),
            // 30 hours old: previous 24h window, inside 7d, seen just now.
            event({ externalId: 'prev', createdAt: NOW - 30 * HOUR_MS }),
            event({ externalId: 'week', createdAt: NOW - 3 * DAY_MS }),
          ]),
        ],
      });
      await h.poll();
      const day = await h.summary('?window=24h');
      expect([day.total, day.previousTotal]).toEqual([1, 1]);
      expect(day.sources[0]).toMatchObject({ count: 1, previousCount: 1 });
      const week = await h.summary('?window=7d');
      expect([week.total, week.previousTotal]).toEqual([3, 0]);
      expect((await h.summary('?window=30d')).total).toBe(3);
      expect(day.window).toBe('24h');
      expect(day.to).toBe(new Date(NOW).toISOString());
      expect(day.from).toBe(new Date(NOW - DAY_MS).toISOString());
    },
  );

  it_(
    'shows a failing source as failed next to a working one and recovers',
    async () => {
      let failA = true;
      let hangA = false;
      const h = await harness(make, {
        timeoutMs: 30,
        providers: [
          provider(
            'a',
            async (_since, { signal }) => {
              if (hangA)
                return new Promise<TicketEvent[]>((_, reject) =>
                  signal.addEventListener('abort', () =>
                    reject(new Error('aborted')),
                  ),
                );
              if (failA) throw new Error('boom');
              return [event({ source: 'a', externalId: 'a1' })];
            },
            'Quelle A',
          ),
          provider(
            'b',
            async () => [event({ source: 'b', externalId: 'b1' })],
            'Quelle B',
          ),
        ],
      });
      await h.poll();
      let summary = await h.summary();
      expect(summary.partial).toBe(true);
      expect(summary.total).toBe(1);
      expect(summary.sources).toMatchObject([
        { id: 'a', state: 'failed', count: 0, lastSuccessAt: null },
        { id: 'b', state: 'ok', count: 1 },
      ]);

      // A timeout is a failure as well.
      failA = false;
      hangA = true;
      await h.poll();
      summary = await h.summary();
      expect(summary.sources[0].state).toBe('failed');
      expect(summary.sources[1].state).toBe('ok');

      hangA = false;
      clock.now = NOW + 60_000;
      await h.poll();
      summary = await h.summary();
      expect(summary.partial).toBe(false);
      expect(summary.sources).toMatchObject([
        { id: 'a', state: 'ok', count: 1 },
        { id: 'b', state: 'ok', count: 1 },
      ]);
      expect(summary.total).toBe(2);
    },
  );

  it_(
    'keeps the stored count of a source that fails later and marks it',
    async () => {
      let fail = false;
      const h = await harness(make, {
        providers: [
          provider('t', async () => {
            if (fail) throw new Error('boom');
            return [event({ externalId: 'kept' })];
          }),
        ],
      });
      await h.poll();
      fail = true;
      clock.now = NOW + 60_000;
      await h.poll();
      const summary = await h.summary();
      expect(summary.partial).toBe(true);
      expect(summary.sources[0]).toMatchObject({
        state: 'failed',
        count: 1,
        lastSuccessAt: new Date(NOW + 0).toISOString(),
      });
    },
  );

  it_('treats a provider that returns no array as failed', async () => {
    const h = await harness(make, {
      providers: [provider('t', (async () => ({ nope: true })) as never)],
    });
    await h.poll();
    expect((await h.summary()).sources[0].state).toBe('failed');
  });

  it_(
    'reports pending before the first run and counts it as partial',
    async () => {
      const h = await harness(make, {
        providers: [provider('t', async () => [])],
      });
      // Before any run the state is pending, never a plain 0.
      const fresh = createPoller({
        store: () => h.store,
        now: () => NOW,
        retentionDays: 30,
        timeoutMs: 10,
        warn: () => {},
        onIngested: () => {},
      });
      fresh.registry.registerProvider(provider('x', async () => []));
      expect(fresh.status()).toEqual([
        { id: 'x', name: 'X', state: 'pending', lastSuccessAt: null },
      ]);
      await h.poll();
      expect((await h.summary()).partial).toBe(false);
    },
  );

  it_(
    'answers configured: false without a provider and still starts',
    async () => {
      const h = await harness(make);
      const summary = await h.summary();
      expect(summary).toMatchObject({
        configured: false,
        partial: false,
        total: 0,
        previousTotal: 0,
        sources: [],
      });
      expect((await get(h.app, '')).json()).toEqual({
        items: [],
        nextCursor: null,
      });
      const series = (await get(h.app, '/series')).json();
      expect(
        series.buckets.every((b: { count: number }) => b.count === 0),
      ).toBe(true);
    },
  );

  it_(
    'ignores rows of a source that is not registered (any more)',
    async () => {
      const h = await harness(make, {
        providers: [provider('t', async () => [event({ externalId: 'mine' })])],
      });
      await h.store.upsert(
        [
          record({ source: 'gone', externalId: 'x1' }),
          record({ source: 'gone', externalId: 'x2', title: 'Fremd' }),
        ],
        NOW,
      );
      await h.poll();
      const summary = await h.summary();
      expect(summary.total).toBe(1);
      expect(summary.sources.map((s: { id: string }) => s.id)).toEqual(['t']);
      const list = (await get(h.app, '?limit=100')).json();
      expect(list.items).toHaveLength(1);
      const series = (await get(h.app, '/series')).json();
      expect(
        series.buckets.reduce(
          (n: number, b: { count: number }) => n + b.count,
          0,
        ),
      ).toBe(1);
      // Retention still removes the foreign rows.
      await h.store.purge(NOW + 40 * DAY_MS);
      expect(
        (await h.store.count(['gone'], 0, NOW + 1)).get('gone'),
      ).toBeUndefined();
    },
  );

  it_(
    'pages the list completely and without duplicates, last page has no cursor',
    async () => {
      const h = await harness(make, {
        providers: [
          provider('t', async () =>
            Array.from({ length: 5 }, (_, i) =>
              event({
                externalId: `P-${i}`,
                // Three share one time, so the id decides.
                createdAt: NOW - (i < 3 ? 2 : i) * HOUR_MS,
              }),
            ),
          ),
        ],
      });
      await h.poll();
      const ids: number[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res: any = (
          await get(h.app, `?limit=2${cursor ? `&cursor=${cursor}` : ''}`)
        ).json();
        ids.push(...res.items.map((i: { id: number }) => i.id));
        cursor = res.nextCursor;
        pages++;
        if (cursor) expect(res.items).toHaveLength(2);
      } while (cursor && pages < 10);
      expect(pages).toBe(3);
      expect(ids).toHaveLength(5);
      expect(new Set(ids).size).toBe(5);
      const full = (await get(h.app, '?limit=100')).json().items;
      expect(ids).toEqual(full.map((i: { id: number }) => i.id));
    },
  );

  it_(
    'delivers a gapless UTC series that sums to the tickets in the window',
    async () => {
      const h = await harness(make, {
        providers: [
          provider('t', async () => [
            event({ externalId: '1', createdAt: NOW - 20 * 60_000 }),
            event({ externalId: '2', createdAt: NOW - 3 * HOUR_MS }),
            event({ externalId: '3', createdAt: NOW - 3 * HOUR_MS - 1000 }),
            event({ externalId: '4', createdAt: NOW - 23 * HOUR_MS }),
            event({ externalId: '5', createdAt: NOW - 30 * HOUR_MS }),
          ]),
        ],
      });
      await h.poll();
      const series = (await get(h.app, '/series?window=24h&bucket=1h')).json();
      expect(series).toMatchObject({
        window: '24h',
        bucket: '1h',
        partial: false,
      });
      expect([24, 25]).toContain(series.buckets.length);
      const starts = series.buckets.map((b: { start: string }) =>
        Date.parse(b.start),
      );
      for (const [i, start] of starts.entries()) {
        expect(start % HOUR_MS).toBe(0);
        if (i > 0) expect(start - starts[i - 1]).toBe(HOUR_MS);
      }
      const sum = series.buckets.reduce(
        (n: number, b: { count: number }) => n + b.count,
        0,
      );
      expect(sum).toBe(4);
      expect(sum).toBe((await h.summary()).total);
      expect(
        series.buckets.filter((b: { count: number }) => b.count === 0).length,
      ).toBeGreaterThan(15);
      const days = (await get(h.app, '/series?window=7d&bucket=1d')).json();
      expect([7, 8]).toContain(days.buckets.length);
      expect(
        days.buckets.reduce(
          (n: number, b: { count: number }) => n + b.count,
          0,
        ),
      ).toBe(5);
      const defaults = (await get(h.app, '/series')).json();
      expect(defaults).toMatchObject({ window: '24h', bucket: '1h' });
    },
  );

  it_('marks the series as partial while a source is not ok', async () => {
    const h = await harness(make, {
      providers: [
        provider('t', async () => {
          throw new Error('boom');
        }),
      ],
    });
    await h.poll();
    expect((await get(h.app, '/series')).json().partial).toBe(true);
  });

  it_('returns severity, status and a safe link in the list', async () => {
    const h = await harness(make, {
      providers: [
        provider('t', async () => [
          event({
            externalId: 'full',
            severity: 2,
            status: 'Offen',
            href: 'https://tickets.example.invalid/T-1',
          }),
        ]),
      ],
    });
    await h.poll();
    expect((await get(h.app, '')).json().items[0]).toMatchObject({
      severity: 2,
      status: 'Offen',
      href: 'https://tickets.example.invalid/T-1',
    });
  });

  it_('keeps stored titles as inert JSON text', async () => {
    const h = await harness(make, {
      providers: [
        provider('t', async () => [
          event({ externalId: 'x', title: '<img src=x onerror=alert(1)>' }),
        ]),
      ],
    });
    await h.poll();
    const res = await get(h.app, '');
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.json().items[0].title).toBe('<img src=x onerror=alert(1)>');
  });

  it_('rejects invalid parameters with a localized 400', async () => {
    const h = await harness(make, {
      providers: [provider('t', async () => [event()])],
    });
    await h.poll();
    const valid = (await get(h.app, '?limit=1')).json();
    const real = (await get(h.app, '?limit=1')).json();
    expect(real).toBeDefined();
    for (const url of [
      '/summary?window=1y',
      '/summary?window=',
      '/summary?window=24h&window=7d',
      '/summary?unknown=1',
      '/summary?bucket=1h',
      '/series?bucket=5m',
      '/series?window=1y',
      '/series?limit=1',
      '?limit=0',
      '?limit=101',
      '?limit=abc',
      '?limit=1.5',
      '?limit=-1',
      '?unknown=1',
      '?cursor=!!!',
      '?cursor=' + 'a'.repeat(300),
      '?cursor=' + Buffer.from('{"a":1,"i":"x"}').toString('base64url'),
      '?cursor=' + Buffer.from('{"a":1,"i":1,"z":2}').toString('base64url'),
      '?cursor=' + Buffer.from('{"i":1,"a":1}').toString('base64url'),
      '?cursor=' + Buffer.from('{"a":-1,"i":1}').toString('base64url'),
      '?cursor=' + Buffer.from('{"a":1,"i":0}').toString('base64url'),
      '?cursor=' + Buffer.from('not json').toString('base64url'),
    ]) {
      const res = await get(h.app, url);
      expect(res.statusCode, url).toBe(400);
      expect(res.json().error).toBe(
        'Die Anfrage ist ungültig. Bitte prüfen Sie die Parameter.',
      );
    }
    expect(valid.items).toHaveLength(1);
    // A cursor that the route issued itself is accepted.
    expect(
      (await get(h.app, '?limit=1&cursor=' + valid.nextCursor)).statusCode,
    ).toBe(200);
  });

  it_('guards every route and allows only GET', async () => {
    const h = await harness(make, {
      providers: [provider('t', async () => [])],
    });
    for (const url of ['/summary', '/series', '']) {
      expect((await get(h.app, url, bearer)).statusCode).toBe(200);
      expect((await get(h.app, url, {})).statusCode).toBe(401);
      expect(
        (await get(h.app, url, { authorization: 'Bearer nope' })).statusCode,
      ).toBe(401);
      for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const)
        expect(
          (
            await h.app.inject({
              method,
              url: `/admin/api/v1/tickets${url}`,
              headers: bearer,
            })
          ).statusCode,
        ).toBe(404);
    }
  });
});

describe('real plugin', () => {
  it('stays inactive without the admin plugin and logs one warning', async () => {
    const out = vi.spyOn(process.stdout, 'write');
    // `requires: ['admin']` is checked by the core before `setup` runs.
    const standalone = {
      ...adminTickets,
      requires: [] as string[],
    } as ServerPlugin;
    const app = await start({ CSP_DEMO: 'true' }, [standalone]);
    expect(
      (
        await app.inject({
          url: '/admin/api/v1/tickets/summary',
          headers: bearer,
        })
      ).statusCode,
    ).toBe(404);
    expect(out.mock.calls.join('')).toContain('admin-tickets is inactive');
  });

  it('requires the admin plugin', async () => {
    const error = await start({ CSP_DEMO: 'true' }, [adminTickets]).catch(
      (e) => e,
    );
    expect(String(error.message)).toContain('requires admin');
  });

  for (const [locale, text] of [
    ['de-Sie', 'Speicher nicht konfiguriert'],
    ['en', 'Storage not configured'],
  ])
    it(`answers 503 without a database, starts anyway and registers no provider (${locale})`, async () => {
      let tickets: unknown = 'unset';
      const spy: ServerPlugin = {
        ...base,
        id: 'spy',
        optionalRequires: ['admin-tickets'],
        setup(ctx) {
          tickets = ctx.capabilities.get('ticket-registry');
        },
      };
      const app = await start({ ...OIDC }, [admin, adminTickets, spy], {
        locale,
      });
      const headers = {
        authorization: `Bearer ${await token(['portal-admin'])}`,
      };
      for (const url of ['/summary', '/series', '']) {
        const res = await get(app, url, headers);
        expect(res.statusCode).toBe(503);
        expect(res.json().error).toContain(text);
      }
      // 503 wins over validation errors.
      expect((await get(app, '?limit=0', headers)).statusCode).toBe(503);
      expect((await get(app, '/summary?window=1y', headers)).statusCode).toBe(
        503,
      );
      expect(tickets).toBeUndefined();
      expect((await app.inject({ url: '/health' })).statusCode).toBe(200);
    });

  it('guards every route: 401 without or with a bad token, 403 without the role', async () => {
    const app = await start({ ...OIDC }, [admin, adminTickets]);
    const forbidden = { authorization: `Bearer ${await token(['other'])}` };
    for (const url of ['/summary', '/series', '']) {
      expect((await get(app, url, {})).statusCode).toBe(401);
      expect(
        (await get(app, url, { authorization: 'Bearer not-a-jwt' })).statusCode,
      ).toBe(401);
      expect((await get(app, url, bearer)).statusCode).toBe(401);
      expect((await get(app, url, forbidden)).statusCode).toBe(403);
      for (const method of ['POST', 'PUT', 'DELETE'] as const)
        expect(
          (
            await app.inject({
              method,
              url: `/admin/api/v1/tickets${url}`,
              headers: {
                authorization: `Bearer ${await token(['portal-admin'])}`,
              },
            })
          ).statusCode,
        ).toBe(404);
    }
  });

  it('registers no route outside /admin/api/v1/tickets', async () => {
    const app = await start({ CSP_DEMO: 'true' }, [admin, adminTickets]);
    const own = app
      .printRoutes({ commonPrefix: false })
      .split('\n')
      .filter((line) => /ticket/i.test(line));
    expect(own.length).toBeGreaterThan(0);
    for (const line of own) expect(line).toContain('api/v1/tickets');
    for (const path of ['/tickets', '/api/v1/tickets'])
      expect(
        (await app.inject({ url: path, headers: bearer })).statusCode,
      ).toBe(404);
  });

  describe('demo mode', () => {
    const demoApp = async (
      env: Record<string, string> = {},
      extra: ServerPlugin[] = [],
    ) => {
      const tickets = createAdminTicketsPlugin({ now: () => Date.now() });
      const app = await start({ CSP_DEMO: 'true', ...env }, [
        admin,
        signl4,
        tickets,
        ...extra,
      ]);
      await app.ready();
      await tickets.poll();
      return { app, tickets };
    };

    it('shows the synthetic demo tickets and the demo alert of SIGNL4, without a database', async () => {
      const { app } = await demoApp({
        CSP_ADMIN_DATABASE_URL: 'postgres://nobody@db.example.invalid/none',
      });
      const list = (await get(app, '?limit=100')).json();
      const demo = list.items.filter((i: any) => i.source === 'demo-tickets');
      expect(demo).toHaveLength(8);
      expect(
        list.items.some(
          (i: any) => i.source === 'signl4' && i.sourceName === 'SIGNL4',
        ),
      ).toBe(true);
      expect(
        demo.some((i: any) => /^https:\/\/.*example\.invalid\//.test(i.href)),
      ).toBe(true);
      expect(demo.some((i: any) => !i.href)).toBe(true);
      expect(demo.every((i: any) => /Beispiel/.test(i.title))).toBe(true);
      const summary = (await get(app, '/summary')).json();
      expect(summary.configured).toBe(true);
      expect(summary.partial).toBe(false);
      expect(summary.sources.map((s: any) => s.id).sort()).toEqual([
        'demo-tickets',
        'signl4',
      ]);
      expect(summary.total).toBeGreaterThanOrEqual(6);
      expect(
        summary.sources.find((s: any) => s.id === 'demo-tickets').name,
      ).toContain('synthetisch');
    });

    it('localizes the demo source name', async () => {
      const { app } = await demoApp();
      expect(
        (await get(app, '/summary'))
          .json()
          .sources.find((s: any) => s.id === 'demo-tickets').name,
      ).toBe('Demo-Tickets (synthetisch)');
      const en = createAdminTicketsPlugin();
      const english = await start({ CSP_DEMO: 'true' }, [admin, en], {
        locale: 'en',
      });
      await english.ready();
      await en.poll();
      expect((await get(english, '/summary')).json().sources[0].name).toBe(
        'Demo tickets (synthetic)',
      );
    });

    it('counts the same alert once over repeated polls', async () => {
      const { app, tickets } = await demoApp();
      const before = (await get(app, '/summary')).json();
      await tickets.poll();
      await tickets.poll();
      const after = (await get(app, '/summary')).json();
      expect(after.total).toBe(before.total);
      const list = (await get(app, '?limit=100')).json().items;
      expect(list.filter((i: any) => i.source === 'signl4')).toHaveLength(1);
    });

    it('registers the topic without authorize or snapshot', async () => {
      let topic: unknown;
      const spy: ServerPlugin = {
        ...base,
        id: 'spy',
        requires: ['admin', 'admin-tickets'],
        setup(ctx) {
          topic = ctx.admin!.topic('tickets');
        },
      };
      await demoApp({}, [spy]);
      expect(topic).toEqual({});
    });

    it('publishes the count and the time but no title or link, reading publish at call time', async () => {
      const calls: [string, any][] = [];
      const spy: ServerPlugin = {
        ...base,
        id: 'spy',
        requires: ['admin', 'admin-tickets'],
        setup(ctx) {
          ctx.admin!.publish = (topic, payload) => {
            calls.push([topic, payload]);
          };
        },
      };
      const { tickets } = await demoApp({}, [spy]);
      expect(calls.length).toBeGreaterThanOrEqual(1);
      const [topic, payload] = calls[0];
      expect(topic).toBe('tickets');
      expect(Object.keys(payload).sort()).toEqual(['at', 'count', 'type']);
      expect(payload.type).toBe('ingested');
      expect(payload.count).toBeGreaterThanOrEqual(8);
      expect(JSON.stringify(calls)).not.toMatch(/Beispiel|example\.invalid/);
      // Nothing new: nothing is published.
      const published = calls.length;
      await tickets.poll();
      expect(calls).toHaveLength(published);
    });

    it('survives a throwing or rejecting publish', async () => {
      for (const publish of [
        () => {
          throw new Error('boom');
        },
        async () => Promise.reject(new Error('boom')),
      ]) {
        const spy: ServerPlugin = {
          ...base,
          id: 'spy',
          requires: ['admin', 'admin-tickets'],
          setup(ctx) {
            ctx.admin!.publish = publish;
          },
        };
        const { app } = await demoApp({}, [spy]);
        expect(
          (await get(app, '/summary')).json().total,
        ).toBeGreaterThanOrEqual(6);
        await Promise.all(apps.splice(0).map((a) => a.close()));
      }
    });

    it('never registers the demo provider outside the demo mode', async () => {
      const tickets = createAdminTicketsPlugin();
      const app = await start({ ...OIDC }, [admin, tickets]);
      await app.ready();
      await tickets.poll();
      const headers = {
        authorization: `Bearer ${await token(['portal-admin'])}`,
      };
      expect((await get(app, '/summary', headers)).statusCode).toBe(503);
    });
  });

  describe('load order', () => {
    const permutations = (list: string[]): string[][] =>
      list.length <= 1
        ? [list]
        : list.flatMap((item, i) =>
            permutations([...list.slice(0, i), ...list.slice(i + 1)]).map(
              (rest) => [item, ...rest],
            ),
          );
    const available: Record<string, () => ServerPlugin> = {
      admin: () => admin,
      signl4: () => signl4,
      'admin-tickets': () => createAdminTicketsPlugin(),
    };
    for (const order of permutations(['admin', 'signl4', 'admin-tickets']))
      it(`starts with ${order.join(', ')} and signl4 becomes a source`, async () => {
        const plugins = order.map((id) => available[id]());
        const tickets = plugins.find(
          (p) => p.id === 'admin-tickets',
        ) as ReturnType<typeof createAdminTicketsPlugin>;
        const app = await start({ CSP_DEMO: 'true' }, plugins);
        expect((await app.inject({ url: '/health' })).statusCode).toBe(200);
        await app.ready();
        await tickets.poll();
        expect(
          (await get(app, '/summary')).json().sources.map((s: any) => s.id),
        ).toContain('signl4');
      });

    it('starts signl4 without admin-tickets and without admin', async () => {
      const app = await start({ CSP_DEMO: 'true' }, [signl4]);
      expect((await app.inject({ url: '/health' })).statusCode).toBe(200);
      expect(
        (await app.inject({ url: '/api/v1/alerts' })).json().data,
      ).toHaveLength(1);
      const withAdmin = await start({ CSP_DEMO: 'true' }, [signl4, admin]);
      expect((await withAdmin.inject({ url: '/health' })).statusCode).toBe(200);
    });
  });
});

describe.skipIf(!TEST_DB)('real plugin with PostgreSQL', () => {
  it('migrates, stores through the poller and reads back', async () => {
    const schema = `csp_tickets_plugin_${randomUUID().replaceAll('-', '')}`;
    const setup = await openAdminDatabase(TEST_DB!);
    await setup.db.query(`CREATE SCHEMA ${schema}`);
    cleanups.push(async () => {
      await setup.db.query(`DROP SCHEMA ${schema} CASCADE`);
      await setup.close();
    });
    const url = new URL(TEST_DB!);
    url.searchParams.set('options', `-c search_path=${schema}`);
    const tickets = createAdminTicketsPlugin({ now: () => NOW });
    const source: ServerPlugin = {
      ...base,
      id: 'test-source',
      optionalRequires: ['admin-tickets'],
      setup(ctx) {
        ctx.capabilities
          .get('ticket-registry')
          ?.registerProvider(
            provider(
              't',
              async () => [event({ externalId: 'pg-1' })],
              'Quelle',
            ),
          );
      },
    };
    const app = await start(
      {
        ...OIDC,
        CSP_ADMIN_DATABASE_URL: url.toString(),
      },
      [admin, tickets, source],
    );
    await app.ready();
    await tickets.poll();
    await tickets.poll();
    const headers = {
      authorization: `Bearer ${await token(['portal-admin'])}`,
    };
    const summary = (await get(app, '/summary', headers)).json();
    expect(summary.total).toBe(1);
    expect((await get(app, '', headers)).json().items).toHaveLength(1);
    const rows = await setup.db.query(
      `SELECT count(*)::int AS n FROM ${schema}.admin_tickets_events`,
    );
    expect(rows.rows[0]).toEqual({ n: 1 });
  });
});

describe('SIGNL4 as a ticket source', () => {
  const REAL = {
    CSP_SIGNL4_API_KEY: 'test-key',
    CSP_SIGNL4_TEAM_ID: 'customer-team',
    CSP_SIGNL4_USER_ID: 'customer-user',
  };
  const alert = (
    id: string,
    createdAt: string,
    o: Record<string, unknown> = {},
  ) => ({
    id,
    title: `Alarm ${id}`,
    text: 'Beschreibung nur zur Anzeige',
    lastModified: createdAt,
    severity: 2,
    status: { statusCode: 1 },
    history: { created: createdAt },
    ...o,
  });

  /** Mocked SIGNL4 API; records every call so that writes can be ruled out. */
  function signl4Api() {
    const calls: { method: string; path: string }[] = [];
    const state: { alerts: unknown[]; status: number } = {
      alerts: [],
      status: 200,
    };
    const fetcher = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(
          String(input instanceof Request ? input.url : input),
        );
        calls.push({ method: init?.method ?? 'GET', path: url.pathname });
        if (url.pathname === '/api/v3/signls/paged') {
          if (state.status !== 200)
            return new Response('boom', { status: state.status });
          return Response.json({ results: state.alerts, hasMore: false });
        }
        throw new Error('Unexpected SIGNL4 endpoint: ' + url.pathname);
      },
    ) as unknown as typeof fetch;
    return { calls, state, fetcher };
  }

  // The shared harness runs in demo mode, which also puts SIGNL4 into demo mode;
  // these cases need the real SIGNL4 code path, so they start the server with OIDC and the real SIGNL4 env.
  async function startReal(
    api: ReturnType<typeof signl4Api>,
    extra: TicketProvider[] = [],
  ) {
    const store = createMemoryStore({ retentionDays: 30 });
    let poller!: Poller;
    const standIn: ServerPlugin = {
      ...base,
      id: 'admin-tickets',
      requires: ['admin'],
      messages: adminTicketsMessages,
      async setup(ctx) {
        poller = createPoller({
          store: () => store,
          now: () => Date.now(),
          retentionDays: 30,
          timeoutMs: 1000,
          warn: () => {},
          onIngested: () => {},
        });
        ctx.capabilities.provide('ticket-registry', poller.registry);
        ctx.app.addHook('onReady', async () => poller.markStarted());
        await ctx.admin!.registerModule({
          id: 'tickets',
          routes: ticketRoutes({
            t: ctx.t,
            store: () => store,
            sources: () => poller.status(),
            now: () => Date.now(),
          }),
        });
      },
    };
    const others: ServerPlugin = {
      ...base,
      id: 'others',
      optionalRequires: ['admin-tickets'],
      setup(ctx) {
        for (const p of extra)
          ctx.capabilities.get('ticket-registry')?.registerProvider(p);
      },
    };
    const app = await start(
      { ...OIDC, ...REAL },
      [signl4, admin, standIn, others],
      {
        fetch: (async (input: string | URL | Request, init?: RequestInit) => {
          const url = String(input instanceof Request ? input.url : input);
          return url.startsWith(KEYCLOAK)
            ? idp(input, init)
            : api.fetcher(input, init);
        }) as typeof fetch,
      },
    );
    await app.ready();
    const headers = {
      authorization: `Bearer ${await token(['portal-admin'])}`,
    };
    return {
      app,
      store,
      poll: () => poller.run(),
      summary: async () => (await get(app, '/summary', headers)).json(),
      list: async () => (await get(app, '?limit=100', headers)).json().items,
    };
  }

  it('maps alerts to tickets, counts one alert once and ignores old ones', async () => {
    const api = signl4Api();
    const recent = new Date(Date.now() - 2 * HOUR_MS).toISOString();
    const old = new Date(Date.now() - 40 * DAY_MS).toISOString();
    api.state.alerts = [
      alert('a-1', recent),
      alert('a-2', recent, {
        title: null,
        severity: 3,
        status: { statusCode: 2 },
      }),
      alert('a-old', old),
    ];
    const h = await startReal(api);
    await h.poll();
    await h.poll();
    await h.poll();
    const summary = await h.summary();
    const source = summary.sources.find((s: any) => s.id === 'signl4');
    expect(source).toMatchObject({ name: 'SIGNL4', state: 'ok', count: 2 });
    expect(summary.total).toBe(2);
    const items = await h.list();
    expect(items).toHaveLength(2);
    expect(items.find((i: any) => i.severity === 3)).toMatchObject({
      status: 'Bestätigt',
      title: 'Alert',
    });
    expect(items.every((i: any) => !('href' in i))).toBe(true);
    // Description text is never stored or returned.
    expect(JSON.stringify(items)).not.toContain('Beschreibung');
  });

  it('skips alerts without a parsable creation time and counts a repeated poll once', async () => {
    const api = signl4Api();
    api.state.alerts = [
      alert('ok', new Date(Date.now() - HOUR_MS).toISOString()),
      alert('bad', 'not-a-date'),
    ];
    const h = await startReal(api);
    await h.poll();
    expect((await h.summary()).total).toBe(1);
  });

  it('shows signl4 as failed, not as 0, on HTTP 500 while other sources go on', async () => {
    const api = signl4Api();
    api.state.status = 500;
    const other = provider(
      'other',
      async () => [
        event({
          source: 'other',
          externalId: 'o1',
          createdAt: Date.now() - HOUR_MS,
        }),
      ],
      'Andere',
    );
    const h = await startReal(api, [other]);
    await h.poll();
    const summary = await h.summary();
    expect(summary.partial).toBe(true);
    expect(summary.sources).toMatchObject([
      { id: 'signl4', state: 'failed', count: 0 },
      { id: 'other', state: 'ok', count: 1 },
    ]);
  });

  it('shows signl4 as failed on stale data and recovers afterwards', async () => {
    const api = signl4Api();
    api.state.alerts = [
      alert('s-1', new Date(Date.now() - HOUR_MS).toISOString()),
    ];
    const h = await startReal(api);
    await h.poll();
    expect((await h.summary()).sources[0]).toMatchObject({
      state: 'ok',
      count: 1,
    });
    // The cache entry expires and SIGNL4 fails: old data is served as stale, which is a failure.
    const real = Date.now();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(real + 31_000);
    api.state.status = 500;
    await h.poll();
    expect((await h.summary()).sources[0]).toMatchObject({
      state: 'failed',
      count: 1,
    });
    spy.mockReturnValue(real + 90_000);
    api.state.status = 200;
    await h.poll();
    const summary = await h.summary();
    expect(summary.sources[0].state).toBe('ok');
    expect(summary.partial).toBe(false);
  });

  it('only uses the existing read request and never writes or acknowledges', async () => {
    const api = signl4Api();
    api.state.alerts = [
      alert('r-1', new Date(Date.now() - HOUR_MS).toISOString()),
    ];
    const h = await startReal(api);
    await h.poll();
    await h.poll();
    expect(new Set(api.calls.map((c) => `${c.method} ${c.path}`))).toEqual(
      new Set(['POST /api/v3/signls/paged']),
    );
    for (const call of api.calls)
      expect(call.path).not.toMatch(/ack|close|signls$|annotate/);
  });

  it('registers nothing without admin-tickets and keeps its routes', async () => {
    const api = signl4Api();
    api.state.alerts = [
      alert('n-1', new Date(Date.now() - HOUR_MS).toISOString()),
    ];
    const out = vi.spyOn(process.stdout, 'write');
    const app = await start({ ...REAL }, [signl4], { fetch: api.fetcher });
    const res = await app.inject({ url: '/api/v1/alerts' });
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toHaveLength(1);
    expect(out.mock.calls.join('')).not.toMatch(/ticket/i);
    expect(
      (await app.inject({ url: '/admin/api/v1/tickets/summary' })).statusCode,
    ).toBe(404);
  });
});

describe('browser view selection', () => {
  const summary = (o: Partial<TicketsSummary> = {}): TicketsSummary => ({
    window: '24h',
    from: new Date(NOW - DAY_MS).toISOString(),
    to: new Date(NOW).toISOString(),
    configured: true,
    partial: false,
    total: 3,
    previousTotal: 1,
    sources: [
      {
        id: 't',
        name: 'T',
        count: 3,
        previousCount: 1,
        state: 'ok',
        lastSuccessAt: null,
      },
    ],
    ...o,
  });
  it('picks unconfigured for configured: false and for an empty source list', () => {
    expect(
      ticketsView(summary({ configured: false, sources: [], total: 0 })),
    ).toBe('unconfigured');
    expect(ticketsView(summary({ sources: [] }))).toBe('unconfigured');
    expect(ticketsView(summary({ configured: false }))).toBe('unconfigured');
  });
  it('picks partial when a source is not ok, whatever the total', () => {
    const failed = {
      id: 'f',
      name: 'F',
      count: 0,
      previousCount: 0,
      state: 'failed' as const,
      lastSuccessAt: null,
    };
    expect(ticketsView(summary({ partial: true, sources: [failed] }))).toBe(
      'partial',
    );
    expect(
      ticketsView(summary({ total: 0, partial: true, sources: [failed] })),
    ).toBe('partial');
    // A pending source counts, even if `partial` were missing.
    expect(
      ticketsView(summary({ sources: [{ ...failed, state: 'pending' }] })),
    ).toBe('partial');
  });
  it('picks empty without tickets and ready for the normal case', () => {
    expect(
      ticketsView(
        summary({
          total: 0,
          previousTotal: 0,
          sources: [
            {
              id: 't',
              name: 'T',
              count: 0,
              previousCount: 0,
              state: 'ok',
              lastSuccessAt: null,
            },
          ],
        }),
      ),
    ).toBe('empty');
    expect(ticketsView(summary())).toBe('ready');
  });
  it('has one section after the start page and uses the module id', () => {
    expect(browserAdminTickets.sections).toHaveLength(1);
    expect(browserAdminTickets.sections[0]).toMatchObject({
      id: 'tickets',
      label: 'admin-tickets.nav',
    });
    expect(browserAdminTickets.messages?.['de-Sie']['admin-tickets.nav']).toBe(
      'Tickets',
    );
  });
});
