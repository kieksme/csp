import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/build.js';
import {
  SDK_VERSION,
  StorageNotConfiguredError,
  isStorageNotConfigured,
  type AdminContext,
  type AdminMigration,
  type ServerContext,
  type ServerPlugin,
} from '../packages/sdk/src/index.js';
import admin, {
  ADMIN_DEMO_TOKEN,
} from '../packages/plugin-admin/src/server.js';
import {
  openAdminDatabase,
  validateMigrations,
} from '../packages/plugin-admin/src/db.js';

// Synthetic values only: every host is .invalid or a dead local port.
const OIDC = {
  CSP_ADMIN_OIDC_PRESET: 'keycloak',
  CSP_ADMIN_OIDC_ISSUER: 'https://sso.example.invalid/realms/test',
  CSP_ADMIN_OIDC_CLIENT_ID: 'test-client',
  CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
};
const DEAD_URL = 'postgres://user:secret-pass@127.0.0.1:1/db';
const base = {
  sdkVersion: `^${SDK_VERSION}`,
  configSchema: { parse: () => {} } as never,
};
const offline = (async () => {
  throw new Error('no network in tests');
}) as typeof fetch;

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
const cleanups: (() => Promise<void>)[] = [];
async function start(
  env: Record<string, string>,
  plugins: ServerPlugin[] = [admin],
  locale = 'de-Sie',
) {
  const app = await createServer({
    config: publicConfig({
      CSP_DEMO: 'true',
      CSP_CONTACT_PHONE: '+49000',
      CSP_LOCALE: locale,
    }),
    env,
    fetch: offline,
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

/** Module plugin that runs `run` during its setup, after admin. */
const module = (
  id: string,
  run: (ctx: ServerContext & { admin: AdminContext }) => unknown,
): ServerPlugin => ({
  ...base,
  id,
  requires: ['admin'],
  setup: (ctx) => run(ctx as ServerContext & { admin: AdminContext }) as void,
});
const bearer = { authorization: `Bearer ${ADMIN_DEMO_TOKEN}` };

describe('configuration', () => {
  for (const url of [
    'not a url',
    'mysql://user:geheim@host.example.invalid/db',
  ])
    for (const demo of [{}, { CSP_DEMO: 'true' }] as Record<string, string>[])
      it(`rejects ${url.split(':')[0]} without echoing the value (${demo.CSP_DEMO ? 'demo' : 'oidc'})`, async () => {
        const error = await start({
          ...OIDC,
          ...demo,
          CSP_ADMIN_DATABASE_URL: url,
        }).catch((e) => e);
        expect(error).toBeInstanceOf(Error);
        const text = String(error.message);
        expect(text).toContain('CSP_ADMIN_DATABASE_URL');
        expect(text).not.toContain('geheim');
        expect(text).not.toContain(url);
      });
  it('treats an empty value as unset', async () => {
    let seen: AdminContext | undefined;
    await start({ ...OIDC, CSP_ADMIN_DATABASE_URL: '' }, [
      module('probe', (ctx) => void (seen = ctx.admin)),
      admin,
    ]);
    expect(seen!.db).toBeUndefined();
  });
});

describe('without a database', () => {
  for (const [label, env] of [
    ['demo', { CSP_DEMO: 'true' }],
    ['OIDC', OIDC],
  ] as const)
    it(`starts in ${label} mode with db undefined`, async () => {
      let seen: AdminContext | undefined;
      await start(env, [
        module('probe', (ctx) => void (seen = ctx.admin)),
        admin,
      ]);
      expect(seen!.db).toBeUndefined();
      expect(seen!.demo).toBe(label === 'demo');
      expect(() => seen!.requireDb('probe')).toThrow(StorageNotConfiguredError);
    });

  const answers = {
    'de-Sie': 'Speicher nicht konfiguriert',
    'de-Du': 'Speicher nicht konfiguriert',
    en: 'Storage not configured',
  };
  for (const [locale, expected] of Object.entries(answers))
    it(`answers 503 for a storage module and leaves others alone (${locale})`, async () => {
      const app = await start(
        { CSP_DEMO: 'true' },
        [
          module('storage', (ctx) =>
            ctx.admin.registerModule({
              id: 'storage',
              routes: (scope) => {
                scope.get('/need', async () => {
                  ctx.admin.requireDb('storage');
                  return { ok: true };
                });
                scope.get('/boom', async () => {
                  throw new Error('boom');
                });
              },
            }),
          ),
          module('other', (ctx) =>
            ctx.admin.registerModule({
              id: 'other',
              routes: (scope) => {
                scope.get('/ok', async () => ({ ok: true }));
              },
            }),
          ),
          admin,
        ],
        locale,
      );
      const get = (url: string) =>
        app.inject({ url: `/admin/api/v1${url}`, headers: bearer });
      const res = await get('/storage/need');
      expect(res.statusCode).toBe(503);
      expect(res.json().error).toContain(expected);
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect((await get('/other/ok')).json()).toEqual({ ok: true });
      expect((await get('/me')).statusCode).toBe(200);
      // Other errors keep reaching the core error handler.
      const boom = await get('/storage/boom');
      expect(boom.statusCode).toBe(500);
      expect(boom.json().error).not.toContain(expected);
      // The guard still runs first.
      expect(
        (await app.inject({ url: '/admin/api/v1/storage/need' })).statusCode,
      ).toBe(401);
    });

  it('recognises the error by code, not by class', () => {
    expect(isStorageNotConfigured(new StorageNotConfiguredError('m'))).toBe(
      true,
    );
    expect(isStorageNotConfigured({ code: 'storage_not_configured' })).toBe(
      true,
    );
    expect(isStorageNotConfigured(new Error('x'))).toBe(false);
    expect(isStorageNotConfigured(null)).toBe(false);
    expect(new StorageNotConfiguredError('m').module).toBe('m');
  });

  it('does not connect in demo mode even with a URL', async () => {
    const warn = vi.spyOn(process.stdout, 'write');
    let seen: AdminContext | undefined;
    await start({ CSP_DEMO: 'true', CSP_ADMIN_DATABASE_URL: DEAD_URL }, [
      module('probe', (ctx) => void (seen = ctx.admin)),
      admin,
    ]);
    expect(seen!.db).toBeUndefined();
    expect(seen!.demo).toBe(true);
    expect(warn.mock.calls.join('')).not.toContain('secret-pass');
  });

  it('aborts the start for an unreachable database without leaking the URL', async () => {
    const out = vi.spyOn(process.stdout, 'write');
    const err = vi.spyOn(process.stderr, 'write');
    const error = await start({
      ...OIDC,
      CSP_ADMIN_DATABASE_URL: DEAD_URL,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('Admin database is not reachable');
    expect(error.cause).toBeUndefined();
    const everything = [
      String(error.message),
      String(error.stack),
      JSON.stringify(error, Object.getOwnPropertyNames(error)),
      out.mock.calls.join(''),
      err.mock.calls.join(''),
    ].join('\n');
    expect(everything).not.toContain('secret-pass');
    expect(everything).not.toContain('127.0.0.1:1');
  });
});

describe('migration input validation', () => {
  const ok: AdminMigration = { version: 1, name: 'init', sql: 'SELECT 1' };
  it('accepts a valid list', () => {
    expect(() =>
      validateMigrations('good-module', [ok, { ...ok, version: 5 }]),
    ).not.toThrow();
    expect(() => validateMigrations('good-module', [])).not.toThrow();
  });
  it('rejects bad module names', () => {
    for (const name of ['', 'Upper', '1a', 'a_b', '../x', 'a b'])
      expect(() => validateMigrations(name, [ok])).toThrow(
        'Invalid admin migration module',
      );
  });
  it('rejects versions that are not positive, ascending integers', () => {
    for (const versions of [[0], [-1], [1.5], [2, 1], [1, 1], [NaN]])
      expect(() =>
        validateMigrations(
          'm',
          versions.map((version) => ({ ...ok, version })),
        ),
      ).toThrow('strictly ascending');
  });
  it('rejects an empty name or sql', () => {
    expect(() => validateMigrations('m', [{ ...ok, name: '' }])).toThrow(
      'needs a name and sql',
    );
    expect(() => validateMigrations('m', [{ ...ok, sql: '' }])).toThrow(
      'needs a name and sql',
    );
  });
});

const TEST_DB = process.env.CSP_TEST_DATABASE_URL;
const dbIt = it.skipIf(!TEST_DB);

/** Own schema per test; the returned URL puts it first on the search_path. */
async function useSchema() {
  const schema = `csp_admin_test_${randomUUID().replaceAll('-', '')}`;
  // Plain access for set-up, assertions and clean-up, independent of the plugin under test.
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
  return { schema, pool: scoped.db, url: url.toString() };
}
const migrating = (
  id: string,
  migrations: AdminMigration[],
  order?: string[],
) =>
  module(id, async (ctx) => {
    await ctx.admin.requireDb(id).migrate(id, migrations);
    order?.push(id);
  });
const things: AdminMigration[] = [
  {
    version: 1,
    name: 'create things',
    sql: 'CREATE TABLE things (id integer PRIMARY KEY)',
  },
  {
    version: 2,
    name: 'add label',
    sql: 'ALTER TABLE things ADD COLUMN label text',
  },
];
const refs: AdminMigration[] = [
  {
    version: 1,
    name: 'create refs',
    sql: 'CREATE TABLE refs (thing integer REFERENCES things(id))',
  },
];

describe('with a PostgreSQL database', () => {
  dbIt(
    'runs module migrations in order and skips them on restart',
    async () => {
      const { pool, url } = await useSchema();
      const env = { ...OIDC, CSP_ADMIN_DATABASE_URL: url };
      const order: string[] = [];
      const plugins = () => [
        migrating('things', things, order),
        migrating('refs', refs, order),
        admin,
      ];
      await start(env, plugins());
      expect(order).toEqual(['things', 'refs']);
      const snapshot = () =>
        pool.query(
          'SELECT module, version, name, checksum, applied_at::text FROM csp_admin_migrations ORDER BY module, version',
        );
      const first = (await snapshot()).rows;
      expect(first.map((r) => `${r.module}/${r.version}`)).toEqual([
        'refs/1',
        'things/1',
        'things/2',
      ]);
      expect(first[0].checksum).toMatch(/^[a-f0-9]{64}$/);
      await pool.query('INSERT INTO things (id, label) VALUES (1, $1)', ['a']);
      await pool.query('INSERT INTO refs (thing) VALUES (1)');
      await start(env, plugins());
      expect((await snapshot()).rows).toEqual(first);
    },
  );

  dbIt('applies a pending lower version and ignores unknown ones', async () => {
    const { pool, url } = await useSchema();
    const env = { ...OIDC, CSP_ADMIN_DATABASE_URL: url };
    const v1 = {
      version: 1,
      name: 'one',
      sql: 'CREATE TABLE low_one (id int)',
    };
    const v2 = {
      version: 2,
      name: 'two',
      sql: 'CREATE TABLE low_two (id int)',
    };
    const versions = async () =>
      (
        await pool.query(
          'SELECT version FROM csp_admin_migrations ORDER BY version',
        )
      ).rows.map((r) => r.version);
    await start(env, [migrating('low', [v2]), admin]);
    expect(await versions()).toEqual([2]);
    // Version 1 is pending although 2 is already applied.
    await start(env, [migrating('low', [v1, v2]), admin]);
    expect(await versions()).toEqual([1, 2]);
    // Code rolled back: the version unknown to it is ignored.
    await start(env, [migrating('low', [v1]), admin]);
    expect(await versions()).toEqual([1, 2]);
  });

  dbIt('lets two parallel starts migrate exactly once', async () => {
    const { pool, url } = await useSchema();
    const env = { ...OIDC, CSP_ADMIN_DATABASE_URL: url };
    // No IF NOT EXISTS: a double run would fail.
    const plugins = () => [
      migrating('parallel', [
        { version: 1, name: 'one', sql: 'CREATE TABLE parallel_one (id int)' },
        { version: 2, name: 'two', sql: 'CREATE TABLE parallel_two (id int)' },
      ]),
      admin,
    ];
    await Promise.all([start(env, plugins()), start(env, plugins())]);
    expect(
      (
        await pool.query(
          'SELECT version FROM csp_admin_migrations ORDER BY version',
        )
      ).rows,
    ).toEqual([{ version: 1 }, { version: 2 }]);
  });

  dbIt('refuses a changed, already applied migration', async () => {
    const { pool, url } = await useSchema();
    const env = { ...OIDC, CSP_ADMIN_DATABASE_URL: url };
    await start(env, [migrating('things', [things[0]]), admin]);
    const changed = [
      { ...things[0], sql: 'CREATE TABLE things (id bigint PRIMARY KEY)' },
      { version: 2, name: 'extra', sql: 'CREATE TABLE extra (id int)' },
    ];
    const error = await start(env, [migrating('things', changed), admin]).catch(
      (e) => e,
    );
    expect(String(error.message)).toContain('things/1');
    expect(String(error.message)).toContain('changed');
    expect(
      (await pool.query("SELECT to_regclass('extra') AS t")).rows[0].t,
    ).toBeNull();
  });

  dbIt('rolls a failing migration back and aborts the start', async () => {
    const { pool, url } = await useSchema();
    const env = { ...OIDC, CSP_ADMIN_DATABASE_URL: url };
    const error = await start(env, [
      migrating('broken', [
        { version: 1, name: 'ok', sql: 'CREATE TABLE broken_ok (id int)' },
        {
          version: 2,
          name: 'fails',
          sql: 'CREATE TABLE broken_two (id int); SELECT 1/0',
        },
      ]),
      admin,
    ]).catch((e) => e);
    expect(String(error.message)).toContain('broken/2');
    expect(error.cause).toBeUndefined();
    expect(String(error.message)).not.toContain(url);
    const { rows } = await pool.query(
      "SELECT to_regclass('broken_ok') AS a, to_regclass('broken_two') AS b, (SELECT count(*) FROM csp_admin_migrations)::int AS n",
    );
    expect(rows[0]).toEqual({ a: null, b: null, n: 0 });
  });

  dbIt(
    'rejects bad and repeated migrate calls before touching tables',
    async () => {
      const { pool, url } = await useSchema();
      let db: NonNullable<AdminContext['db']> | undefined;
      await start({ ...OIDC, CSP_ADMIN_DATABASE_URL: url }, [
        module('probe', (ctx) => void (db = ctx.admin.db)),
        admin,
      ]);
      await expect(
        db!.migrate('Bad', [{ version: 1, name: 'x', sql: 'SELECT 1' }]),
      ).rejects.toThrow('Invalid admin migration module');
      expect(
        (await pool.query("SELECT to_regclass('csp_admin_migrations') AS t"))
          .rows[0].t,
      ).toBeNull();
      const one = [{ version: 1, name: 'x', sql: 'SELECT 1' }];
      await db!.migrate('twice', one);
      await expect(db!.migrate('twice', one)).rejects.toThrow('already ran');
    },
  );

  dbIt(
    'commits and rolls back transactions, reports health, ends the pool on close',
    async () => {
      const { url } = await useSchema();
      let db: NonNullable<AdminContext['db']> | undefined;
      const app = await start({ ...OIDC, CSP_ADMIN_DATABASE_URL: url }, [
        module('tx', async (ctx) => {
          db = ctx.admin.db;
          await db!.migrate('tx', [
            { version: 1, name: 'init', sql: 'CREATE TABLE tx_t (id int)' },
          ]);
        }),
        admin,
      ]);
      expect(await db!.health()).toEqual({ ok: true });
      await db!.transaction((c) => c.query('INSERT INTO tx_t VALUES (1)'));
      await expect(
        db!.transaction(async (c) => {
          await c.query('INSERT INTO tx_t VALUES (2)');
          throw new Error('stop');
        }),
      ).rejects.toThrow('stop');
      const rows = await db!.query<{ id: number }>('SELECT id FROM tx_t');
      expect(rows.rows).toEqual([{ id: 1 }]);
      expect(rows.rowCount).toBe(1);
      await app.close();
      apps.splice(apps.indexOf(app), 1);
      await expect(db!.query('SELECT 1')).rejects.toThrow();
      expect(await db!.health()).toEqual({ ok: false });
    },
  );
});
