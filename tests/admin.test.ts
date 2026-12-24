import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/build.js';
import { SDK_VERSION, type ServerPlugin } from '../packages/sdk/src/index.js';
import admin, {
  ADMIN_DEMO_TOKEN,
  createAdminPlugin,
} from '../packages/plugin-admin/src/server.js';
import browserAdmin from '../packages/plugin-admin/src/browser.js';

// Synthetic IdP: every host is .invalid and every key is generated here.
const TENANT = '11111111-2222-4333-8444-555555555555';
const OID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OTHER_OID = '99999999-8888-4777-8666-555555555555';
const KEYCLOAK = 'https://sso.example.invalid/realms/test';
const GENERIC = 'https://idp.example.invalid';
const ENTRA = `https://login.microsoftonline.com/${TENANT}/v2.0`;
const CLIENT = 'test-client';
const config = publicConfig({ CSP_DEMO: 'true', CSP_CONTACT_PHONE: '+49000' });

interface Key {
  kid: string;
  privateKey: CryptoKey;
  jwk: JWK;
}
async function makeKey(kid: string, alg = 'RS256'): Promise<Key> {
  const { privateKey, publicKey } = await generateKeyPair(alg, {
    extractable: true,
  });
  return {
    kid,
    privateKey,
    jwk: { ...(await exportJWK(publicKey)), kid, alg, use: 'sig' },
  };
}
const primary = await makeKey('k1');
const rotated = await makeKey('k2');

/** Serves discovery and JWKS for the given issuers; counts requests. */
function idp(
  issuers: string[],
  options: {
    keys?: () => Key[];
    discoveryIssuer?: string;
    fail?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const fetcher = vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    if (options.fail) throw new Error('network down');
    for (const issuer of issuers) {
      const base = issuer.replace(/\/$/, '');
      if (url === base + '/.well-known/openid-configuration')
        return Response.json({
          issuer: options.discoveryIssuer ?? issuer,
          jwks_uri: base + '/keys',
        });
      if (url === base + '/keys')
        return Response.json({
          keys: (options.keys?.() ?? [primary]).map((k) => k.jwk),
        });
    }
    return new Response('not found', { status: 404 });
  });
  return Object.assign(fetcher, { calls }) as typeof fetch & {
    calls: string[];
  };
}

async function sign(
  claims: Record<string, unknown>,
  o: {
    issuer?: string;
    audience?: string;
    key?: Key;
    exp?: string | number;
    alg?: string;
  } = {},
) {
  const key = o.key ?? primary;
  let jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: o.alg ?? 'RS256', kid: key.kid })
    .setIssuer(o.issuer ?? KEYCLOAK)
    .setAudience(o.audience ?? CLIENT)
    .setIssuedAt()
    .setExpirationTime(o.exp ?? '5m');
  if (!('sub' in claims)) jwt = jwt.setSubject('user-1');
  return jwt.sign(key.privateKey);
}
const b64 = (v: unknown) =>
  Buffer.from(JSON.stringify(v)).toString('base64url');

const presets = {
  keycloak: {
    env: {
      CSP_ADMIN_OIDC_PRESET: 'keycloak',
      CSP_ADMIN_OIDC_ISSUER: KEYCLOAK,
      CSP_ADMIN_OIDC_CLIENT_ID: CLIENT,
      CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
    },
    issuer: KEYCLOAK,
    claims: (roles: string[]) => ({ realm_access: { roles }, name: 'Ada' }),
    provider: 'keycloak',
  },
  generic: {
    env: {
      CSP_ADMIN_OIDC_PRESET: 'generic',
      CSP_ADMIN_OIDC_ISSUER: GENERIC + '/',
      CSP_ADMIN_OIDC_CLIENT_ID: CLIENT,
      CSP_ADMIN_OIDC_ROLES_CLAIM: 'resource.groups',
      CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
    },
    issuer: GENERIC + '/',
    claims: (roles: string[]) => ({
      resource: { groups: roles },
      preferred_username: 'ada',
    }),
    provider: 'oidc',
  },
  entra: {
    env: {
      CSP_ADMIN_OIDC_PRESET: 'entra',
      CSP_ADMIN_OIDC_TENANT_ID: TENANT,
      CSP_ADMIN_OIDC_CLIENT_ID: CLIENT,
      CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
    },
    issuer: ENTRA,
    claims: (roles: string[]) => ({
      roles,
      tid: TENANT,
      oid: OID,
      scp: 'Other Admin.Access',
      name: 'Ada',
    }),
    provider: 'entra',
  },
} as const;

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
async function start(
  env: Record<string, string>,
  fetcher: typeof fetch = idp([KEYCLOAK, GENERIC + '/', ENTRA]),
  plugins: ServerPlugin[] = [admin],
) {
  const app = await createServer({ config, env, fetch: fetcher, plugins });
  apps.push(app);
  return app;
}
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(apps.splice(0).map((a) => a.close()));
});
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const me = (app: Awaited<ReturnType<typeof start>>, token?: string) =>
  app.inject({
    url: '/admin/api/v1/me',
    headers: token ? bearer(token) : {},
  });

describe('admin API with an OIDC provider', () => {
  for (const [name, p] of Object.entries(presets)) {
    describe(name, () => {
      it('answers 401, 403 and 200 with the exact key set', async () => {
        const app = await start(p.env);
        expect((await me(app)).statusCode).toBe(401);
        expect(
          (
            await app.inject({
              url: '/admin/api/v1/me',
              headers: { authorization: 'Basic abc' },
            })
          ).statusCode,
        ).toBe(401);
        expect((await me(app, ADMIN_DEMO_TOKEN)).statusCode).toBe(401);
        const denied = await me(
          app,
          await sign(p.claims(['other']), { issuer: p.issuer }),
        );
        expect(denied.statusCode).toBe(403);
        const token = await sign(p.claims(['portal-admin']), {
          issuer: p.issuer,
        });
        const ok = await me(app, token);
        expect(ok.statusCode).toBe(200);
        const body = ok.json();
        expect(Object.keys(body).sort()).toEqual(
          name === 'entra'
            ? ['id', 'name', 'oid', 'provider', 'role']
            : ['id', 'name', 'provider', 'role'],
        );
        expect(body.provider).toBe(p.provider);
        expect(body.id).toBe(name === 'entra' ? OID : 'user-1');
        expect(ok.body).not.toContain(token);
        expect(ok.body).not.toContain('portal-admin');
        expect(ok.body).not.toContain('Admin.Access');
      });
    });
  }

  describe('roles', () => {
    const map = JSON.stringify({
      'ops-view': 'viewer',
      'ops-config': 'configurator',
      'ops-admin': 'operator',
    });
    const probe: ServerPlugin = {
      id: 'probe',
      sdkVersion: SDK_VERSION,
      requires: ['admin'],
      configSchema: { parse: () => ({}) } as never,
      async setup(ctx) {
        for (const [id, writeRole] of [
          ['ops', undefined],
          ['cfg', 'configurator'],
        ] as const)
          await ctx.admin!.registerModule({
            id,
            writeRole,
            routes(scope) {
              scope.get('/x', async () => ({ ok: true }));
              scope.post('/x', async () => ({ ok: true }));
            },
          });
      },
    };
    const env = { ...presets.keycloak.env, CSP_ADMIN_ROLE_MAP: map };
    const call = async (
      app: Awaited<ReturnType<typeof start>>,
      groups: string[],
      method: 'GET' | 'POST',
      url: string,
    ) =>
      (
        await app.inject({
          method,
          url,
          headers: bearer(
            await sign({ realm_access: { roles: groups }, name: 'Ada' }),
          ),
        })
      ).statusCode;
    it('reports the highest mapped role and ignores unmapped groups', async () => {
      const app = await start(env);
      const role = async (groups: string[]) =>
        (
          await me(
            app,
            await sign({ realm_access: { roles: groups }, name: 'Ada' }),
          )
        ).json().role;
      expect(await role(['ops-view'])).toBe('viewer');
      expect(await role(['other', 'ops-config', 'ops-view'])).toBe(
        'configurator',
      );
      expect(await role(['ops-view', 'ops-admin'])).toBe('operator');
      expect(
        (
          await me(
            app,
            await sign({ realm_access: { roles: ['other'] }, name: 'Ada' }),
          )
        ).statusCode,
      ).toBe(403);
    });
    it('lets viewers read only and enforces the write role per module', async () => {
      const app = await start(env, undefined, [admin, probe]);
      expect(await call(app, ['ops-view'], 'GET', '/admin/api/v1/ops/x')).toBe(
        200,
      );
      expect(await call(app, ['ops-view'], 'POST', '/admin/api/v1/ops/x')).toBe(
        403,
      );
      expect(
        await call(app, ['ops-config'], 'POST', '/admin/api/v1/ops/x'),
      ).toBe(403);
      expect(
        await call(app, ['ops-admin'], 'POST', '/admin/api/v1/ops/x'),
      ).toBe(200);
      expect(await call(app, ['ops-view'], 'POST', '/admin/api/v1/cfg/x')).toBe(
        403,
      );
      expect(
        await call(app, ['ops-config'], 'POST', '/admin/api/v1/cfg/x'),
      ).toBe(200);
      expect(
        await call(app, ['ops-admin'], 'POST', '/admin/api/v1/cfg/x'),
      ).toBe(200);
    });
  });

  it('uses a default name when the token has none, and slices long names', async () => {
    const app = await start(presets.keycloak.env);
    const claims = { realm_access: { roles: ['portal-admin'] } };
    const plain = await me(app, await sign(claims));
    expect(plain.json().name).toBe('Administrator');
    const long = await me(
      app,
      await sign({ ...claims, name: 'x'.repeat(300) }),
    );
    expect(long.json().name).toHaveLength(200);
  });

  it('treats a role claim of the wrong type, or via the prototype, as no roles', async () => {
    const app = await start(presets.keycloak.env);
    for (const claims of [
      { realm_access: { roles: 'portal-admin' } },
      { realm_access: { roles: [1, 'portal-admin'] } },
      { realm_access: 'portal-admin' },
      {},
    ])
      expect((await me(app, await sign(claims))).statusCode).toBe(403);
  });

  describe('rejects with the same generic 401', () => {
    const roles = ['portal-admin'];
    async function expectRejected(
      env: Record<string, string>,
      tokens: Record<string, string>,
    ) {
      const app = await start(env);
      const bodies = new Set<string>();
      for (const [label, token] of Object.entries(tokens)) {
        const res = await me(app, token);
        expect(res.statusCode, label).toBe(401);
        expect(res.headers['www-authenticate']).toBe('Bearer');
        bodies.add(res.body);
      }
      expect(bodies.size).toBe(1);
      expect(JSON.parse([...bodies][0])).toEqual({
        error: expect.any(String),
      });
    }
    it('for keycloak tokens', async () => {
      const claims = { realm_access: { roles } };
      const good = await sign(claims);
      const [h, p, s] = good.split('.');
      const hs = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'HS256', kid: 'k1' })
        .setIssuer(KEYCLOAK)
        .setAudience(CLIENT)
        .setSubject('user-1')
        .setIssuedAt()
        .setExpirationTime('5m')
        .sign(new TextEncoder().encode('0123456789abcdef0123456789abcdef'));
      await expectRejected(presets.keycloak.env, {
        'wrong audience': await sign(claims, { audience: 'other' }),
        'wrong issuer': await sign(claims, { issuer: GENERIC }),
        expired: await sign(claims, {
          exp: Math.floor(Date.now() / 1000) - 600,
        }),
        tampered: `${h}.${b64({ ...JSON.parse(Buffer.from(p, 'base64url').toString()), sub: 'root' })}.${s}`,
        'alg none': `${b64({ alg: 'none', typ: 'JWT' })}.${p}.`,
        hs256: hs,
        'missing sub': await sign({ ...claims, sub: undefined }),
        garbage: 'not-a-token',
      });
    });
    it('for keycloak without the configured scope', async () => {
      const env = { ...presets.keycloak.env, CSP_ADMIN_OIDC_SCOPE: 'admin' };
      const claims = { realm_access: { roles } };
      await expectRejected(env, {
        'missing scope': await sign(claims),
        'other scope': await sign({ ...claims, scope: 'openid profile' }),
        'scope not a string': await sign({ ...claims, scope: ['admin'] }),
      });
      const app = await start(env);
      expect(
        (await me(app, await sign({ ...claims, scope: 'openid admin' })))
          .statusCode,
      ).toBe(200);
    });
    it('for entra tokens', async () => {
      const base = presets.entra.claims(roles);
      await expectRejected(presets.entra.env, {
        'wrong tid': await sign({ ...base, tid: OTHER_OID }, { issuer: ENTRA }),
        'non-guid oid': await sign(
          { ...base, oid: 'not-a-guid' },
          { issuer: ENTRA },
        ),
        'missing oid': await sign(
          { ...base, oid: undefined },
          { issuer: ENTRA },
        ),
        'missing scope': await sign(
          { ...base, scp: 'Other' },
          { issuer: ENTRA },
        ),
        'no scp': await sign({ ...base, scp: undefined }, { issuer: ENTRA }),
      });
    });
  });

  it('verifies a token signed with a new kid after key rotation', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let current = [primary];
    const fetcher = idp([KEYCLOAK], { keys: () => current });
    const app = await start(presets.keycloak.env, fetcher);
    const claims = { realm_access: { roles: ['portal-admin'] } };
    expect((await me(app, await sign(claims))).statusCode).toBe(200);
    current = [primary, rotated];
    // jose refetches an unknown kid only after its cooldown.
    vi.advanceTimersByTime(31_000);
    expect(
      (await me(app, await sign(claims, { key: rotated }))).statusCode,
    ).toBe(200);
    // Discovery is cached; only the key set was fetched again.
    expect(
      fetcher.calls.filter((u) => u.endsWith('/openid-configuration')),
    ).toHaveLength(1);
  });

  it('answers 503 for an issuer mismatch or an unreachable provider, and retries later', async () => {
    const claims = { realm_access: { roles: ['portal-admin'] } };
    const token = await sign(claims);
    const mismatch = await start(
      presets.keycloak.env,
      idp([KEYCLOAK], { discoveryIssuer: GENERIC }),
    );
    expect((await me(mismatch, token)).statusCode).toBe(503);
    const down = idp([KEYCLOAK], { fail: true });
    const app = await start(presets.keycloak.env, down);
    const res = await me(app, token);
    expect(res.statusCode).toBe(503);
    expect(res.body).not.toContain('network down');
    await me(app, token);
    // The negative cache spares the provider.
    expect(down.calls).toHaveLength(1);
    const noKeys = await start(
      presets.keycloak.env,
      vi.fn(async (input: string | URL | Request) =>
        String(input).endsWith('/openid-configuration')
          ? Response.json({ issuer: KEYCLOAK, jwks_uri: KEYCLOAK + '/keys' })
          : new Response('nope', { status: 500 }),
      ) as unknown as typeof fetch,
    );
    expect((await me(noKeys, token)).statusCode).toBe(503);
  });

  it('refuses a discovery document with a non-https jwks_uri', async () => {
    const app = await start(
      presets.keycloak.env,
      vi.fn(async () =>
        Response.json({
          issuer: KEYCLOAK,
          jwks_uri: 'http://sso.invalid/keys',
        }),
      ) as unknown as typeof fetch,
    );
    expect(
      (await me(app, await sign({ realm_access: { roles: ['portal-admin'] } })))
        .statusCode,
    ).toBe(503);
  });
});

describe('startup validation', () => {
  const rejects = async (env: Record<string, string>, name: string) => {
    await expect(start(env)).rejects.toThrow(name);
  };
  it('fails closed without an IdP or an authorization rule', async () => {
    await rejects({}, 'CSP_ADMIN_OIDC_PRESET');
    await rejects({ CSP_DEMO: 'false' }, 'CSP_ADMIN_OIDC_PRESET');
    const { CSP_ADMIN_ROLE_MAP: _, ...noRule } = presets.keycloak.env;
    await rejects(noRule, 'CSP_ADMIN_ROLE_MAP');
    for (const invalid of [
      'not json',
      '[]',
      '{}',
      '{"a":"root"}',
      '{"":"viewer"}',
    ])
      await rejects(
        { ...noRule, CSP_ADMIN_ROLE_MAP: invalid },
        'CSP_ADMIN_ROLE_MAP',
      );
  });
  it('validates the preset-specific values', async () => {
    const { CSP_ADMIN_OIDC_TENANT_ID: _, ...noTenant } = presets.entra.env;
    await rejects(noTenant, 'CSP_ADMIN_OIDC_TENANT_ID');
    const { CSP_ADMIN_OIDC_ISSUER: __, ...noIssuer } = presets.keycloak.env;
    await rejects(noIssuer, 'CSP_ADMIN_OIDC_ISSUER');
    await rejects(
      { ...noIssuer, CSP_ADMIN_OIDC_PRESET: 'generic' },
      'CSP_ADMIN_OIDC_ISSUER',
    );
    await rejects(
      { ...presets.entra.env, CSP_ADMIN_OIDC_ISSUER: KEYCLOAK },
      'CSP_ADMIN_OIDC_ISSUER',
    );
    await rejects(
      { ...presets.keycloak.env, CSP_ADMIN_OIDC_TENANT_ID: TENANT },
      'CSP_ADMIN_OIDC_TENANT_ID',
    );
    await rejects(
      { ...presets.entra.env, CSP_ADMIN_OIDC_TENANT_ID: 'tenant' },
      'CSP_ADMIN_OIDC_TENANT_ID',
    );
    await rejects(
      { ...presets.keycloak.env, CSP_ADMIN_OIDC_PRESET: 'okta' },
      'CSP_ADMIN_OIDC_PRESET',
    );
    const { CSP_ADMIN_OIDC_CLIENT_ID: ___, ...noClient } = presets.keycloak.env;
    await rejects(noClient, 'CSP_ADMIN_OIDC_CLIENT_ID');
  });
  it('accepts https issuers only, without credentials, query or fragment', async () => {
    for (const issuer of [
      'http://sso.example.invalid/realms/x',
      'https://user:pw@sso.example.invalid/realms/x',
      'https://sso.example.invalid/realms/x?a=1',
      'https://sso.example.invalid/realms/x#frag',
      'not a url',
    ])
      await rejects(
        { ...presets.keycloak.env, CSP_ADMIN_OIDC_ISSUER: issuer },
        'CSP_ADMIN_OIDC_ISSUER',
      );
  });
  it('rejects forbidden claim path segments and out-of-range limits', async () => {
    for (const path of [
      '__proto__',
      'a.constructor',
      'prototype.x',
      'a..b',
      '.a',
    ])
      await rejects(
        { ...presets.keycloak.env, CSP_ADMIN_OIDC_ROLES_CLAIM: path },
        'CSP_ADMIN_OIDC_ROLES_CLAIM',
      );
    for (const limit of ['0', '10001', '1.5', 'many', '-1'])
      await rejects(
        { ...presets.keycloak.env, CSP_ADMIN_RATE_LIMIT_PER_MINUTE: limit },
        'CSP_ADMIN_RATE_LIMIT_PER_MINUTE',
      );
  });
  it('starts the demo login without any admin variable, and needs the full config with an IdP value', async () => {
    await start({ CSP_DEMO: 'true' });
    await rejects(
      { CSP_DEMO: 'true', CSP_ADMIN_OIDC_CLIENT_ID: CLIENT },
      'CSP_ADMIN_OIDC_PRESET',
    );
    await rejects(
      {
        CSP_DEMO: 'true',
        ...presets.keycloak.env,
        CSP_ADMIN_ROLE_MAP: '',
      },
      'CSP_ADMIN_ROLE_MAP',
    );
    // Empty strings count as unset.
    await start({ CSP_DEMO: 'true', CSP_ADMIN_OIDC_PRESET: '' });
    await start({ CSP_DEMO: 'true', ...presets.keycloak.env });
  });
  it('does not contact the IdP at startup', async () => {
    const fetcher = idp([KEYCLOAK]);
    await start(presets.keycloak.env, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('demo login', () => {
  const env = { CSP_DEMO: 'true' };
  it('maps the demo token to the marked identity and rejects everything else', async () => {
    const app = await start(env);
    expect((await me(app)).statusCode).toBe(401);
    const ok = await me(app, ADMIN_DEMO_TOKEN);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({
      id: 'demo-admin',
      name: 'Demo-Administrator (synthetisch)',
      provider: 'demo',
      role: 'operator',
      demo: true,
    });
    expect((await me(app, 'other')).statusCode).toBe(401);
    expect(
      (await me(app, await sign({ realm_access: { roles: ['portal-admin'] } })))
        .statusCode,
    ).toBe(401);
  });
  it('does not accept the demo token once an IdP is configured', async () => {
    const app = await start({ ...env, ...presets.keycloak.env });
    expect((await me(app, ADMIN_DEMO_TOKEN)).statusCode).toBe(401);
  });
  it('warns once at setup', async () => {
    const warn = vi.fn();
    await start(env, undefined, [
      {
        id: 'spy',
        sdkVersion: `^${SDK_VERSION}`,
        optionalRequires: [],
        configSchema: { parse: () => undefined } as never,
        setup: () => {},
      },
      {
        ...admin,
        setup: (ctx) =>
          admin.setup(
            Object.assign(Object.create(ctx), {
              app: Object.assign(Object.create(ctx.app), {
                log: { ...ctx.app.log, warn },
              }),
            }),
          ),
      },
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('demo login');
  });
});

describe('plugin presence', () => {
  it('answers 404 under /admin without the plugin and leaves /health unchanged', async () => {
    const app = await start({ CSP_DEMO: 'true' }, undefined, []);
    for (const url of ['/admin', '/admin/api/v1/me', '/admin/api/v1/x'])
      expect((await app.inject({ url })).statusCode, url).toBe(404);
    const health = await app.inject({ url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toEqual({ status: 'ok', plugins: [] });
    expect(health.headers['x-frame-options']).toBeUndefined();
  });
  it('serves the SPA shell from the asset directory and 404 without a build', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'csp-admin-presence-'));
    try {
      await writeFile(join(dir, 'index.html'), '<!doctype html>shell');
      const built = await start({ CSP_DEMO: 'true' }, undefined, [
        createAdminPlugin({ assetsDir: dir }),
      ]);
      for (const url of ['/admin', '/admin/', '/admin/index.html']) {
        const res = await built.inject({ url });
        expect(res.statusCode, url).toBe(200);
        expect(res.body).toBe('<!doctype html>shell');
      }
      const unbuilt = await start({ CSP_DEMO: 'true' }, undefined, [
        createAdminPlugin({ assetsDir: join(dir, 'missing') }),
      ]);
      for (const url of ['/admin', '/admin/', '/admin/index.html'])
        expect((await unbuilt.inject({ url })).statusCode, url).toBe(404);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('has a browser export without sections', () => {
    expect(browserAdmin).toMatchObject({ id: 'admin', sections: [] });
  });
});

describe('guard coverage', () => {
  it('protects unknown paths, direct app routes and encoded or cased paths', async () => {
    const rogue: ServerPlugin = {
      id: 'rogue',
      sdkVersion: `^${SDK_VERSION}`,
      requires: ['admin'],
      configSchema: { parse: () => undefined } as never,
      setup: (ctx) => {
        ctx.app.get('/admin/api/v1/rogue', async () => ({ leaked: true }));
        ctx.app.get('/administrator', async () => ({ ok: true }));
      },
    };
    const app = await start({ CSP_DEMO: 'true' }, undefined, [rogue, admin]);
    for (const url of [
      '/admin/api/v1/rogue',
      '/admin/api/v1/unknown',
      '/admin/api',
      '/admin/api/',
      '/ADMIN/API/v1/rogue',
      '/%61dmin/api/v1/rogue',
      '/admin%2Fapi/v1/rogue',
      '/admin/api/v1/rogue?x=/health',
    ]) {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(401);
      expect(res.body).not.toContain('leaked');
    }
    const headers = bearer(ADMIN_DEMO_TOKEN);
    expect(
      (await app.inject({ url: '/admin/api/v1/rogue', headers })).json(),
    ).toEqual({ leaked: true });
    expect(
      (await app.inject({ url: '/admin/api/v1/unknown', headers })).statusCode,
    ).toBe(404);
    // Matching is by path segment: /administrator is not an admin path.
    const other = await app.inject({ url: '/administrator' });
    expect(other.statusCode).toBe(200);
    expect(other.headers['x-frame-options']).toBeUndefined();
  });
  it('does not read the token from query or cookie', async () => {
    const app = await start({ CSP_DEMO: 'true' });
    expect(
      (
        await app.inject({
          url: `/admin/api/v1/me?access_token=${ADMIN_DEMO_TOKEN}`,
          headers: { cookie: `token=${ADMIN_DEMO_TOKEN}` },
        })
      ).statusCode,
    ).toBe(401);
  });
});

describe('response headers', () => {
  it('are set on 200, 401, 404, 403 and 429 under /admin but not elsewhere', async () => {
    const app = await start({
      ...presets.keycloak.env,
      CSP_ADMIN_RATE_LIMIT_PER_MINUTE: '4',
    });
    const token = await sign({ realm_access: { roles: ['portal-admin'] } });
    const forbidden = await sign({ realm_access: { roles: [] } });
    const responses = [
      [200, await me(app, token)],
      [401, await me(app)],
      // A missing file is a 404 whether or not the SPA is built.
      [404, await app.inject({ url: '/admin/missing.js' })],
      [
        404,
        await app.inject({
          url: '/admin/api/v1/nothing',
          headers: bearer(token),
        }),
      ],
      [403, await me(app, forbidden)],
    ] as const;
    for (const [status, res] of responses) {
      expect(res.statusCode).toBe(status);
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['content-security-policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      );
      expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
    }
    const limited = await me(app, token);
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['x-frame-options']).toBe('DENY');
    const health = await app.inject({ url: '/health' });
    expect(health.headers['x-frame-options']).toBeUndefined();
    expect(health.headers['content-security-policy']).toBeUndefined();
    expect(health.headers['referrer-policy']).toBeUndefined();
  });
  it('answers 503 with the headers', async () => {
    const app = await start(
      presets.keycloak.env,
      idp([KEYCLOAK], { fail: true }),
    );
    const res = await me(app, await sign({}));
    expect(res.statusCode).toBe(503);
    expect(res.headers['x-frame-options']).toBe('DENY');
  });
});

describe('rate limit', () => {
  it('limits /admin/api per client, counts 401s and spares other routes', async () => {
    const app = await start({
      CSP_DEMO: 'true',
      CSP_ADMIN_RATE_LIMIT_PER_MINUTE: '3',
    });
    for (let i = 0; i < 10; i++)
      expect((await app.inject({ url: '/health' })).statusCode).toBe(200);
    for (let i = 0; i < 3; i++) expect((await me(app)).statusCode).toBe(401);
    const res = await me(app, ADMIN_DEMO_TOKEN);
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect(res.json()).toEqual({ error: expect.any(String) });
    expect((await app.inject({ url: '/health' })).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          url: '/admin/api/v1/me',
          remoteAddress: '203.0.113.9',
          headers: bearer(ADMIN_DEMO_TOKEN),
        })
      ).statusCode,
    ).toBe(200);
  });
  it('starts a new window after a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const app = await start({
      CSP_DEMO: 'true',
      CSP_ADMIN_RATE_LIMIT_PER_MINUTE: '1',
    });
    expect((await me(app, ADMIN_DEMO_TOKEN)).statusCode).toBe(200);
    expect((await me(app, ADMIN_DEMO_TOKEN)).statusCode).toBe(429);
    vi.advanceTimersByTime(61_000);
    expect((await me(app, ADMIN_DEMO_TOKEN)).statusCode).toBe(200);
  });
  it('keeps memory bounded', async () => {
    const app = await start({ CSP_DEMO: 'true' });
    for (let i = 0; i < 10_050; i++)
      await app.inject({
        url: '/admin/api/v1/me',
        remoteAddress: `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`,
      });
    // The oldest client was evicted and starts a fresh window.
    expect(
      (
        await app.inject({
          url: '/admin/api/v1/me',
          remoteAddress: '10.0.0.0',
          headers: bearer(ADMIN_DEMO_TOKEN),
        })
      ).statusCode,
    ).toBe(200);
  }, 60_000);
});

describe('module contract', () => {
  const env = { CSP_DEMO: 'true' };
  const base = {
    sdkVersion: `^${SDK_VERSION}`,
    configSchema: { parse: () => {} } as never,
  };
  it('registers module routes behind the guard, with the caller identity', async () => {
    let has: boolean | undefined;
    let outside: unknown;
    const mod: ServerPlugin = {
      ...base,
      id: 'example',
      requires: ['admin'],
      async setup(ctx) {
        await ctx.admin!.registerModule({
          id: 'example',
          routes: (scope) => {
            scope.get('/who', async (req) => ctx.admin!.identity(req));
          },
        });
        has = ctx.admin!.modules.has('example');
        outside = ctx.admin!.modules.has('missing');
      },
    };
    const app = await start(env, undefined, [mod, admin]);
    expect(has).toBe(true);
    expect(outside).toBe(false);
    expect(
      (await app.inject({ url: '/admin/api/v1/example/who' })).statusCode,
    ).toBe(401);
    const ok = await app.inject({
      url: '/admin/api/v1/example/who',
      headers: bearer(ADMIN_DEMO_TOKEN),
    });
    expect(ok.json()).toMatchObject({ id: 'demo-admin', provider: 'demo' });
    expect(ok.headers['x-frame-options']).toBe('DENY');
    // A module only gets routes below its own prefix.
    expect(
      (
        await app.inject({
          url: '/admin/api/v1/who',
          headers: bearer(ADMIN_DEMO_TOKEN),
        })
      ).statusCode,
    ).toBe(404);
  });
  it('rejects duplicate, reserved and malformed module ids', async () => {
    const results: string[] = [];
    const mod: ServerPlugin = {
      ...base,
      id: 'probe',
      requires: ['admin'],
      async setup(ctx) {
        const routes = () => {};
        await ctx.admin!.registerModule({ id: 'a', routes });
        for (const id of [
          'a',
          'me',
          'modules',
          'A',
          '1a',
          'a_b',
          '',
          '../x',
          'a/b',
        ])
          await ctx
            .admin!.registerModule({ id, routes })
            .catch(() => results.push(id));
      },
    };
    await start(env, undefined, [mod, admin]);
    expect(results).toEqual([
      'a',
      'me',
      'modules',
      'A',
      '1a',
      'a_b',
      '',
      '../x',
      'a/b',
    ]);
  });
  it('lets a plugin with optionalRequires see ctx.admin, listed before admin', async () => {
    let seen: unknown;
    const optional: ServerPlugin = {
      ...base,
      id: 'optional',
      optionalRequires: ['admin', 'not-installed'],
      setup(ctx) {
        seen = ctx.admin;
      },
    };
    await start(env, undefined, [optional, admin]);
    expect(seen).toBeDefined();
  });
  it('sets up without admin when it is not listed', async () => {
    let seen: unknown = 'unset';
    const optional: ServerPlugin = {
      ...base,
      id: 'optional',
      optionalRequires: ['admin'],
      setup(ctx) {
        seen = ctx.admin;
      },
    };
    await start(env, undefined, [optional]);
    expect(seen).toBeUndefined();
  });
  it('detects cycles through optional edges', async () => {
    const a: ServerPlugin = {
      ...base,
      id: 'a',
      optionalRequires: ['b'],
      setup() {},
    };
    const b: ServerPlugin = { ...base, id: 'b', requires: ['a'], setup() {} };
    await expect(start(env, undefined, [a, b])).rejects.toThrow(
      'Circular plugin dependencies',
    );
  });
  it('keeps the plugin order for plugins without optionalRequires', async () => {
    const order: string[] = [];
    const plugin = (id: string, requires?: string[]): ServerPlugin => ({
      ...base,
      id,
      requires,
      setup() {
        order.push(id);
      },
    });
    await start(env, undefined, [plugin('b', ['c']), plugin('a'), plugin('c')]);
    expect(order).toEqual(['a', 'c', 'b']);
  });
  it('exposes a no-op publish that never throws, and identity throws outside a request', async () => {
    let ctxAdmin:
      import('../packages/sdk/src/index.js').AdminContext | undefined;
    const mod: ServerPlugin = {
      ...base,
      id: 'probe',
      requires: ['admin'],
      setup(ctx) {
        ctxAdmin = ctx.admin;
      },
    };
    await start(env, undefined, [mod, admin]);
    expect(await ctxAdmin!.publish('topic', { a: 1 })).toBeUndefined();
    expect(() => ctxAdmin!.identity({} as never)).toThrow('No admin identity');
  });
});

describe('GET /admin/api/v1/modules', () => {
  const env = { CSP_DEMO: 'true' };
  const base = {
    sdkVersion: `^${SDK_VERSION}`,
    configSchema: { parse: () => {} } as never,
  };
  const module = (id: string): ServerPlugin => ({
    ...base,
    id,
    requires: ['admin'],
    async setup(ctx) {
      await ctx.admin!.registerModule({ id, routes: () => {} });
    },
  });
  it('answers 401 without a token and lists the registered module ids with one', async () => {
    const app = await start(env, undefined, [
      module('first'),
      module('second'),
      admin,
    ]);
    expect(
      (await app.inject({ url: '/admin/api/v1/modules' })).statusCode,
    ).toBe(401);
    const res = await app.inject({
      url: '/admin/api/v1/modules',
      headers: bearer(ADMIN_DEMO_TOKEN),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ modules: ['first', 'second'] });
  });
  it('is empty without modules', async () => {
    const app = await start(env);
    const res = await app.inject({
      url: '/admin/api/v1/modules',
      headers: bearer(ADMIN_DEMO_TOKEN),
    });
    expect(res.json()).toEqual({ modules: [] });
  });
  it('reserves the id `modules`, like `me`', async () => {
    let error: unknown;
    const mod: ServerPlugin = {
      ...base,
      id: 'probe',
      requires: ['admin'],
      async setup(ctx) {
        await ctx
          .admin!.registerModule({ id: 'modules', routes: () => {} })
          .catch((e) => (error = e));
      },
    };
    await start(env, undefined, [mod, admin]);
    expect(String(error)).toContain('Invalid or duplicate admin module');
  });
});

describe('default SPA directory', () => {
  const env = { CSP_DEMO: 'true' };
  const packaged = new URL(
    '../packages/plugin-admin/dist/spa/index.html',
    import.meta.url,
  );
  let dir: string;
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });
  const inCwd = async (build: boolean) => {
    dir = await mkdtemp(join(tmpdir(), 'csp-admin-cwd-'));
    if (build) {
      await mkdir(join(dir, 'dist-api', 'admin'), { recursive: true });
      await writeFile(
        join(dir, 'dist-api', 'admin', 'index.html'),
        '<!doctype html>instance',
      );
    }
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    return start(env, undefined, [createAdminPlugin()]);
  };
  it('prefers <cwd>/dist-api/admin when it holds an index.html', async () => {
    const app = await inCwd(true);
    const res = await app.inject({ url: '/admin/' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('<!doctype html>instance');
  });
  it('serves the packaged SPA without an instance build', async () => {
    const app = await inCwd(false);
    const res = await app.inject({ url: '/admin/' });
    // Unit tests run before the build; without a packaged SPA there is nothing to serve.
    if (existsSync(packaged)) {
      expect(res.statusCode).toBe(200);
      expect(res.body).toBe(await readFile(packaged, 'utf8'));
    } else expect(res.statusCode).toBe(404);
  });
  it('lets options.assetsDir win over the instance build', async () => {
    dir = await mkdtemp(join(tmpdir(), 'csp-admin-cwd-'));
    const other = join(dir, 'other');
    await mkdir(join(dir, 'dist-api', 'admin'), { recursive: true });
    await mkdir(other);
    await writeFile(join(dir, 'dist-api', 'admin', 'index.html'), 'instance');
    await writeFile(join(other, 'index.html'), 'explicit');
    vi.spyOn(process, 'cwd').mockReturnValue(dir);
    const app = await start(env, undefined, [
      createAdminPlugin({ assetsDir: other }),
    ]);
    expect((await app.inject({ url: '/admin/' })).body).toBe('explicit');
  });
});
