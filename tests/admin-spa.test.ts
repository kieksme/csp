import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/build.js';
import {
  ADMIN_DEMO_TOKEN,
  createAdminPlugin,
} from '../packages/plugin-admin/src/server.js';
import { ADMIN_DEMO_TOKEN as SHARED_DEMO_TOKEN } from '../packages/plugin-admin/src/demo-token.js';
import {
  createModuleApi,
  resolveApiPath,
} from '../packages/plugin-admin/spa/src/api.js';
import {
  collectModules,
  routeOf,
} from '../packages/plugin-admin/spa/src/modules.js';
import { AdminApiError, isAdminApiError } from '../packages/sdk/src/index.js';
import {
  createAuthClient,
  userManagerSettings,
} from '../packages/plugin-admin/spa/src/auth.js';
import {
  localeOf,
  parseClientConfig,
} from '../packages/plugin-admin/spa/src/client-config.js';
import {
  AuthError,
  classifyAuthError,
  stateForStatus,
} from '../packages/plugin-admin/spa/src/status.js';

const TENANT = '11111111-2222-4333-8444-555555555555';
const KEYCLOAK = 'https://sso.example.invalid/realms/test';
const HTML = '<!doctype html><title>fixture</title><div id="root"></div>';
const SECRET = 'outside-the-asset-directory';
const demoEnv = { CSP_DEMO: 'true' };
const keycloakEnv = {
  CSP_ADMIN_OIDC_PRESET: 'keycloak',
  CSP_ADMIN_OIDC_ISSUER: KEYCLOAK,
  CSP_ADMIN_OIDC_CLIENT_ID: 'test-client',
  CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
};
const baseEnv = { CSP_DEMO: 'true', CSP_CONTACT_PHONE: '+49000' };
const LEGACY_CSP =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const SPA_CSP = (connect: string) =>
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src ${connect}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

let base: string;
let assetsDir: string;
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'csp-admin-spa-'));
  assetsDir = join(base, 'spa');
  await mkdir(join(assetsDir, 'assets'), { recursive: true });
  await writeFile(join(assetsDir, 'index.html'), HTML);
  await writeFile(join(assetsDir, 'assets', 'app.js'), 'console.log(1);');
  await writeFile(join(assetsDir, 'assets', 'app.css'), 'body{}');
  await writeFile(join(assetsDir, 'favicon.svg'), '<svg/>');
  // Must never shadow the public endpoint.
  await writeFile(join(assetsDir, 'client-config.json'), '{"shadowed":true}');
  await writeFile(join(base, 'secret.txt'), SECRET);
  await writeFile(join(base, 'package.json'), SECRET);
});
afterAll(() => rm(base, { recursive: true, force: true }));

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
async function start(
  env: Record<string, string>,
  options: {
    dir?: string;
    plugin?: boolean;
    extra?: Record<string, string>;
  } = {},
) {
  const app = await createServer({
    config: publicConfig({ ...baseEnv, ...options.extra }),
    env,
    plugins:
      options.plugin === false
        ? []
        : [createAdminPlugin({ assetsDir: options.dir ?? assetsDir })],
  });
  apps.push(app);
  return app;
}
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});
const bearer = { authorization: `Bearer ${ADMIN_DEMO_TOKEN}` };

describe('SPA delivery', () => {
  it('serves index.html with the SPA CSP for /admin, /admin/ and index.html (demo)', async () => {
    const app = await start(demoEnv);
    for (const url of ['/admin', '/admin/', '/admin/index.html']) {
      for (const method of ['GET', 'HEAD'] as const) {
        const res = await app.inject({ method, url });
        expect(res.statusCode, `${method} ${url}`).toBe(200);
        expect(res.headers['content-type']).toContain('text/html');
        expect(res.headers['content-security-policy']).toBe(SPA_CSP("'self'"));
        if (method === 'GET') expect(res.body).toBe(HTML);
      }
    }
  });

  it('adds only the issuer origin to connect-src (keycloak)', async () => {
    const app = await start(keycloakEnv);
    const csp = (await app.inject({ url: '/admin/' })).headers[
      'content-security-policy'
    ] as string;
    expect(csp).toBe(SPA_CSP("'self' https://sso.example.invalid"));
    expect(csp).not.toMatch(/unsafe-|data:/);
  });

  it('keeps the other admin headers on SPA and non-SPA responses', async () => {
    const app = await start(demoEnv);
    for (const [url, headers] of [
      ['/admin', {}],
      ['/admin/assets/app.js', {}],
      ['/admin/assets/fehlt.js', {}],
      ['/admin/client-config.json', {}],
      ['/admin/api/v1/me', {}],
      ['/admin/api/v1/me', bearer],
    ] as const) {
      const res = await app.inject({ url, headers });
      expect(res.headers['x-frame-options'], url).toBe('DENY');
      expect(res.headers['x-robots-tag'], url).toBe('noindex, nofollow');
      expect(res.headers['cache-control'], url).toBe('no-store');
      expect(res.headers['referrer-policy'], url).toBe('no-referrer');
    }
    for (const [url, headers] of [
      ['/admin/assets/fehlt.js', {}],
      ['/admin/client-config.json', {}],
      ['/admin/api/v1/me', {}],
      ['/admin/api/v1/me', bearer],
      ['/admin/api/v1/unbekannt', bearer],
    ] as const)
      expect(
        (await app.inject({ url, headers })).headers['content-security-policy'],
        url,
      ).toBe(LEGACY_CSP);
  });

  it('serves files with their type, 404 for missing ones and the shell for other paths', async () => {
    const app = await start(demoEnv);
    const js = await app.inject({ url: '/admin/assets/app.js' });
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toMatch(/javascript/);
    expect(js.body).toBe('console.log(1);');
    expect(
      (await app.inject({ url: '/admin/assets/app.css' })).headers[
        'content-type'
      ],
    ).toMatch(/text\/css/);
    expect(
      (await app.inject({ url: '/admin/favicon.svg' })).headers['content-type'],
    ).toBe('image/svg+xml');
    const missing = await app.inject({ url: '/admin/assets/fehlt.js' });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).not.toContain('<');
    const deep = await app.inject({ url: '/admin/irgendwas/unter' });
    expect(deep.statusCode).toBe(200);
    expect(deep.body).toBe(HTML);
    expect(
      (await app.inject({ url: '/admin/auth/callback?code=x&state=y' })).body,
    ).toBe(HTML);
    expect((await app.inject({ url: '/admin/.env' })).statusCode).toBe(404);
  });

  it('answers 404 to other methods', async () => {
    const app = await start(demoEnv);
    for (const url of ['/admin/foo', '/admin', '/admin/'])
      expect((await app.inject({ method: 'POST', url })).statusCode).toBe(404);
  });

  it('never answers /admin/api with the SPA', async () => {
    const app = await start(demoEnv);
    for (const url of [
      '/admin/api/v1/unbekannt',
      '/admin/API/v1/unbekannt',
      '/admin/%61pi/v1/me',
    ]) {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
    }
    for (const url of [
      '/admin/api/v1/unbekannt',
      '/admin/API/v1/unbekannt',
      '/admin/api',
      '/admin/api/',
    ]) {
      const res = await app.inject({ url, headers: bearer });
      expect(res.statusCode, url).toBe(404);
      expect(res.body, url).not.toContain('<');
      expect(res.headers['content-type'], url).toContain('application/json');
    }
    expect(
      (await app.inject({ url: '/admin/api/v1/me', headers: bearer }))
        .statusCode,
    ).toBe(200);
  });

  it('never leaves the asset index', async () => {
    const app = await start(demoEnv);
    for (const url of [
      '/admin/..%2f..%2fpackage.json',
      '/admin/%2e%2e/package.json',
      '/admin/../secret.txt',
      '/admin/assets/..%5c..%5cx',
      '/admin/%252e%252e%252fsecret.txt',
      '/admin/%00',
      '/admin/%',
    ]) {
      const res = await app.inject({ url });
      expect([200, 400, 404], url).toContain(res.statusCode);
      expect(res.body, url).not.toContain(SECRET);
      if (res.statusCode === 200) expect(res.body, url).toBe(HTML);
    }
  });
});

describe('GET /admin/client-config.json', () => {
  const get = (app: Awaited<ReturnType<typeof start>>) =>
    app.inject({ url: '/admin/client-config.json' });

  it('returns exactly mode, locale and name in demo mode', async () => {
    const res = await get(
      await start(demoEnv, {
        extra: { CSP_LOCALE: 'de-Du', CSP_NAME: 'Beispiel GmbH' },
      }),
    );
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.headers['content-security-policy']).toBe(LEGACY_CSP);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json()).toEqual({
      mode: 'demo',
      locale: 'de-Du',
      name: 'Beispiel GmbH',
    });
  });

  it('returns issuer, client id and scope for keycloak', async () => {
    const body = (
      await get(
        await start(keycloakEnv, {
          extra: { CSP_LOCALE: 'en', CSP_NAME: 'Example' },
        }),
      )
    ).json();
    expect(body).toEqual({
      mode: 'oidc',
      issuer: KEYCLOAK,
      clientId: 'test-client',
      scope: 'openid profile',
      locale: 'en',
      name: 'Example',
    });
    const withScope = await get(
      await start({ ...keycloakEnv, CSP_ADMIN_OIDC_SCOPE: 'admin.access' }),
    );
    expect(withScope.json().scope).toBe('openid profile admin.access');
  });

  it('computes the entra scope with offline_access and the API scope', async () => {
    const env = {
      CSP_ADMIN_OIDC_PRESET: 'entra',
      CSP_ADMIN_OIDC_TENANT_ID: TENANT,
      CSP_ADMIN_OIDC_CLIENT_ID: 'test-client',
      CSP_ADMIN_ROLE_MAP: '{"portal-admin":"operator"}',
    };
    const body = (await get(await start(env))).json();
    expect(Object.keys(body).sort()).toEqual([
      'clientId',
      'issuer',
      'locale',
      'mode',
      'name',
      'scope',
    ]);
    expect(body.issuer).toBe(
      `https://login.microsoftonline.com/${TENANT}/v2.0`,
    );
    expect(body.scope).toBe(
      'openid profile offline_access test-client/Admin.Access',
    );
    const custom = (
      await get(
        await start({
          ...env,
          CSP_ADMIN_OIDC_AUDIENCE: 'api://portal',
          CSP_ADMIN_OIDC_SCOPE: 'Portal.Use',
        }),
      )
    ).json();
    expect(custom.scope).toBe(
      'openid profile offline_access api://portal/Portal.Use',
    );
  });

  it('exposes no authorization rules', async () => {
    const res = await get(
      await start({
        ...keycloakEnv,
        CSP_ADMIN_ROLE_MAP:
          '{"subject-one":"viewer","portal-admin":"operator"}',
      }),
    );
    expect(res.body).not.toContain('portal-admin');
    expect(res.body).not.toContain('subject-');
  });

  it('shares the rate limit counter with /admin/api', async () => {
    const app = await start({
      ...demoEnv,
      CSP_ADMIN_RATE_LIMIT_PER_MINUTE: '2',
    });
    expect((await get(app)).statusCode).toBe(200);
    expect(
      (await app.inject({ url: '/admin/api/v1/me', headers: bearer }))
        .statusCode,
    ).toBe(200);
    const limited = await get(app);
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(limited.headers['x-frame-options']).toBe('DENY');
    expect(limited.json().error).toBeTruthy();
    expect(
      (await app.inject({ url: '/admin/api/v1/me', headers: bearer }))
        .statusCode,
    ).toBe(429);
  });

  it('is not shadowed by a file of the same name', async () => {
    const res = await get(await start(demoEnv));
    expect(res.json()).not.toHaveProperty('shadowed');
    expect(res.json().mode).toBe('demo');
  });
});

describe('edge cases', () => {
  it('does not exist without the admin plugin', async () => {
    const app = await start(demoEnv, { plugin: false });
    for (const url of [
      '/admin',
      '/admin/',
      '/admin/client-config.json',
      '/admin/api/v1/me',
    ]) {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(404);
      expect(res.headers['x-frame-options'], url).toBeUndefined();
    }
    expect((await app.inject({ url: '/health' })).statusCode).toBe(200);
  });

  it('starts without a built SPA, warns once and keeps the API', async () => {
    const warn = vi.fn();
    const plugin = createAdminPlugin({ assetsDir: join(base, 'missing') });
    const app = await createServer({
      config: publicConfig(baseEnv),
      env: demoEnv,
      plugins: [
        {
          ...plugin,
          setup: (ctx) =>
            plugin.setup(
              Object.assign(Object.create(ctx), {
                app: Object.assign(Object.create(ctx.app), {
                  log: { ...ctx.app.log, warn },
                }),
              }),
            ),
        },
      ],
    });
    apps.push(app);
    for (const url of ['/admin', '/admin/', '/admin/foo/bar'])
      expect((await app.inject({ url })).statusCode, url).toBe(404);
    expect(
      (await app.inject({ url: '/admin/api/v1/me', headers: bearer }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: '/admin/client-config.json' })).statusCode,
    ).toBe(200);
    // The demo-login warning is separate; exactly one is about the build.
    const messages = warn.mock.calls.map((c) => String(c[0]));
    expect(messages.filter((m) => m.includes('pnpm build'))).toHaveLength(1);
  });

  it('serves an empty directory like a missing one', async () => {
    const empty = join(base, 'empty');
    await mkdir(empty, { recursive: true });
    const app = await start(demoEnv, { dir: empty });
    expect((await app.inject({ url: '/admin/' })).statusCode).toBe(404);
  });
});

it('shares the demo token between server and browser bundle', () => {
  expect(SHARED_DEMO_TOKEN).toBe(ADMIN_DEMO_TOKEN);
});

describe('SPA configuration parser', () => {
  const oidc = {
    mode: 'oidc',
    locale: 'en',
    name: 'Example',
    issuer: KEYCLOAK,
    clientId: 'test-client',
    scope: 'openid profile',
  };
  it('accepts the two documented shapes', () => {
    expect(
      parseClientConfig({ mode: 'demo', locale: 'de-Du', name: 'Beispiel' }),
    ).toEqual({ mode: 'demo', locale: 'de-Du', name: 'Beispiel' });
    expect(parseClientConfig(oidc)).toEqual(oidc);
  });
  it('rejects anything else, so no login is offered', () => {
    const bad: unknown[] = [
      undefined,
      null,
      'demo',
      [],
      {},
      { mode: 'other', locale: 'en', name: 'x' },
      { mode: 'demo', locale: 'fr', name: 'x' },
      { mode: 'demo', locale: 'en' },
      { mode: 'oidc', locale: 'en', name: 'x' },
      { ...oidc, issuer: undefined },
      { ...oidc, clientId: '' },
      { ...oidc, scope: undefined },
      { ...oidc, issuer: 'http://sso.example.invalid' },
      { ...oidc, issuer: 'not a url' },
      { ...oidc, issuer: 'https://user:pw@sso.example.invalid' },
    ];
    for (const input of bad)
      expect(parseClientConfig(input), JSON.stringify(input)).toBeUndefined();
  });
  it('picks a locale for the error screen', () => {
    expect(localeOf({ locale: 'en' }, 'de-Sie')).toBe('en');
    expect(localeOf({ locale: 'xx' }, 'de-Sie')).toBe('de-Sie');
    expect(localeOf(null, 'de-Du')).toBe('de-Du');
  });
});

describe('SPA status mapping', () => {
  it('maps API results to screens', () => {
    expect(stateForStatus(403)).toBe('forbidden');
    expect(stateForStatus(503)).toBe('idp-unavailable');
    expect(stateForStatus(401)).toBe('expired');
    expect(stateForStatus(429)).toBe('rate-limited');
    expect(stateForStatus(500)).toBe('error');
    expect(stateForStatus('network')).toBe('error');
  });
  it('classifies failures of the identity provider by step', () => {
    const network = new TypeError('Failed to fetch');
    const rejected = Object.assign(new Error('invalid_grant'), {
      name: 'ErrorResponse',
    });
    for (const step of ['start', 'callback', 'refresh'] as const)
      expect(classifyAuthError(network, step)).toBe('idp-unavailable');
    expect(classifyAuthError(new Error('Bad Gateway (502)'), 'refresh')).toBe(
      'idp-unavailable',
    );
    expect(classifyAuthError(rejected, 'callback')).toBe('signin-failed');
    expect(classifyAuthError(rejected, 'refresh')).toBe('expired');
    expect(classifyAuthError(rejected, 'start')).toBe('error');
  });
});

/** Minimal Storage; records what is written to it. */
class MemoryStorage {
  private items = new Map<string, string>();
  get length() {
    return this.items.size;
  }
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => void this.items.set(key, value);
  removeItem = (key: string) => void this.items.delete(key);
  key = (index: number) => [...this.items.keys()][index] ?? null;
  clear = () => this.items.clear();
}

describe('SPA OIDC client settings', () => {
  const config = parseClientConfig({
    mode: 'oidc',
    locale: 'en',
    name: 'Example',
    issuer: KEYCLOAK,
    clientId: 'test-client',
    scope: 'openid profile',
  });
  if (config?.mode !== 'oidc') throw new Error('invalid fixture');
  const make = () => {
    const storage = new MemoryStorage();
    return {
      storage,
      settings: userManagerSettings(
        config,
        'https://portal.example.invalid',
        storage as unknown as Storage,
      ),
    };
  };
  it('uses the code flow with the documented redirect URIs and silent renewal', () => {
    expect(make().settings).toMatchObject({
      authority: KEYCLOAK,
      client_id: 'test-client',
      scope: 'openid profile',
      response_type: 'code',
      redirect_uri: 'https://portal.example.invalid/admin/auth/callback',
      post_logout_redirect_uri: 'https://portal.example.invalid/admin/',
      automaticSilentRenew: true,
      loadUserInfo: false,
    });
  });
  it('puts user and sign-in state into the given session storage', async () => {
    const { settings, storage } = make();
    await settings.userStore!.set('user', 'token');
    await settings.stateStore!.set('state', 'verifier');
    expect(storage.length).toBe(2);
  });
});

describe('SPA session discard', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('forgets the demo session', async () => {
    const client = createAuthClient({
      mode: 'demo',
      locale: 'en',
      name: 'Example',
    });
    await client.signIn();
    expect(await client.accessToken()).toBe(ADMIN_DEMO_TOKEN);
    await client.discard();
    await expect(client.accessToken()).rejects.toMatchObject({
      state: 'expired',
    });
  });
  it('removes the stored OIDC user so a reload does not restore it', async () => {
    const storage = new MemoryStorage();
    vi.stubGlobal('sessionStorage', storage);
    vi.stubGlobal('location', { origin: 'https://portal.example.invalid' });
    const config = parseClientConfig({
      mode: 'oidc',
      locale: 'en',
      name: 'Example',
      issuer: KEYCLOAK,
      clientId: 'test-client',
      scope: 'openid profile',
    });
    if (config?.mode !== 'oidc') throw new Error('invalid fixture');
    storage.setItem(
      `oidc.user:${KEYCLOAK}:test-client`,
      JSON.stringify({
        access_token: 'rejected-by-the-api',
        token_type: 'Bearer',
        scope: 'openid profile',
        profile: { sub: 'u1' },
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      }),
    );
    const client = createAuthClient(config);
    expect(await client.restore()).toBe(true);
    await client.discard();
    expect(storage.length).toBe(0);
    expect(await client.restore()).toBe(false);
  });
});

describe('module API client', () => {
  const ORIGIN = 'http://127.0.0.1:3021';
  const call = vi.fn();
  afterEach(() => {
    vi.unstubAllGlobals();
    call.mockReset();
  });
  const client = (
    token: () => Promise<string> = async () => 'tok-1',
    onUnauthorized = vi.fn(),
  ) => {
    vi.stubGlobal('fetch', call);
    return {
      onUnauthorized,
      api: createModuleApi({ token, onUnauthorized, origin: ORIGIN }),
    };
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status });

  it('resolves paths below /admin/api/v1/ and nothing else', () => {
    expect(resolveApiPath('/mod/items?x=1', ORIGIN)?.href).toBe(
      `${ORIGIN}/admin/api/v1/mod/items?x=1`,
    );
    for (const path of [
      '',
      'mod/items',
      '//evil.example/x',
      '/mod//items',
      '/mod\\items',
      '/../me',
      '/mod/../../x',
      '/%2e%2e/%2e%2e/x',
      '/mod/%2E%2E/%2e%2e/x',
      '/.%2e/x',
      'https://evil.example/x',
      'http://127.0.0.1:3021/admin/api/v1/x',
      '@evil.example/x',
      '/..',
    ])
      expect(resolveApiPath(path, ORIGIN), path).toBeUndefined();
    expect(resolveApiPath(undefined, ORIGIN)).toBeUndefined();
  });

  it('rejects an invalid path without a network call', async () => {
    const { api } = client();
    await expect(api('/../me')).rejects.toThrow('Invalid admin API path');
    await expect(api('https://evil.example/x')).rejects.toThrow();
    await expect(
      api('/mod/items', { method: 'DELETE' as never }),
    ).rejects.toThrow('Invalid admin API method');
    expect(call).not.toHaveBeenCalled();
  });

  it('sends the bearer token, JSON body and strict fetch options', async () => {
    call.mockResolvedValue(json({ items: ['a'] }));
    const controller = new AbortController();
    const { api } = client();
    const result = await api<{ items: string[] }>('/mod/items', {
      method: 'POST',
      body: { name: 'x' },
      signal: controller.signal,
    });
    expect(result).toEqual({ items: ['a'] });
    const [url, init] = call.mock.calls[0];
    expect(String(url)).toBe(`${ORIGIN}/admin/api/v1/mod/items`);
    expect(init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      body: '{"name":"x"}',
      signal: controller.signal,
    });
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer tok-1',
      'Content-Type': 'application/json',
    });
    // The module gets the data, never the token.
    expect(JSON.stringify(result)).not.toContain('tok-1');
  });

  it('defaults to GET without a body and fetches the token anew for every call', async () => {
    call.mockImplementation(async () => json({}));
    let n = 0;
    const { api } = client(async () => `tok-${++n}`);
    await api('/mod/a');
    await api('/mod/b');
    expect(
      call.mock.calls.map(([, init]) => init.headers.Authorization),
    ).toEqual(['Bearer tok-1', 'Bearer tok-2']);
    expect(call.mock.calls[0][1].method).toBe('GET');
    expect(call.mock.calls[0][1].body).toBeUndefined();
    expect(call.mock.calls[0][1].headers['Content-Type']).toBeUndefined();
  });

  it('throws AdminApiError with the status for an error status', async () => {
    call.mockResolvedValue(json({ error: 'nope' }, 503));
    const { api, onUnauthorized } = client();
    const error = await api('/mod/items').catch((e: unknown) => e);
    expect(isAdminApiError(error)).toBe(true);
    expect((error as AdminApiError).status).toBe(503);
    expect(onUnauthorized).not.toHaveBeenCalled();
    // Checked by `code`, not by `instanceof` (a package can bundle its own SDK).
    expect(isAdminApiError({ code: 'admin_api_error', status: 400 })).toBe(
      true,
    );
    expect(isAdminApiError(new Error('x'))).toBe(false);
    expect(isAdminApiError(null)).toBe(false);
  });

  it('ends the session on 401 and when no token is available', async () => {
    call.mockResolvedValue(json({}, 401));
    const first = client();
    await expect(first.api('/mod/items')).rejects.toMatchObject({
      status: 401,
    });
    expect(first.onUnauthorized).toHaveBeenCalledOnce();

    call.mockClear();
    const second = client(async () => {
      throw new AuthError('expired');
    });
    await expect(second.api('/mod/items')).rejects.toMatchObject({
      status: 401,
    });
    expect(second.onUnauthorized).toHaveBeenCalledOnce();
    expect(call).not.toHaveBeenCalled();
  });
});

describe('module validation', () => {
  const component = () => null;
  const section = (id: string, order = 0) => ({
    id,
    label: id,
    order,
    component,
  });
  const ok = (value: unknown): PromiseSettledResult<{ default: unknown }> => ({
    status: 'fulfilled',
    value: { default: value },
  });
  const failed: PromiseSettledResult<{ default: unknown }> = {
    status: 'rejected',
    reason: new Error('import failed'),
  };
  const warn = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
  afterEach(() => vi.restoreAllMocks());

  it('sorts by order, then id, and keeps the server module id', () => {
    const { sections, failed: names } = collectModules(
      ['a', 'b'],
      [
        ok({
          id: 'a',
          module: 'srv',
          sections: [
            section('zeta', 1),
            section('beta', 1),
            section('late', 9),
          ],
        }),
        ok({ id: 'b', sections: [section('first', -1)] }),
      ],
    );
    expect(sections.map((x) => x.id)).toEqual([
      'first',
      'beta',
      'zeta',
      'late',
    ]);
    expect(sections.find((x) => x.id === 'beta')?.module).toBe('srv');
    expect(sections.find((x) => x.id === 'first')).not.toHaveProperty('module');
    expect(names).toEqual([]);
  });

  it('skips duplicates (first wins), reserved ids and malformed sections', () => {
    const spy = warn();
    const { sections } = collectModules(
      ['a', 'b'],
      [
        ok({
          id: 'a',
          sections: [
            section('one'),
            section('auth'),
            section('assets'),
            section('api'),
            section('ws'),
            section('Bad_Id'),
            section('1x'),
            { ...section('no-component'), component: undefined },
            { ...section('no-label'), label: 3 },
            { ...section('no-order'), order: Number.NaN },
            null,
            'text',
          ],
        }),
        ok({
          id: 'b',
          sections: [{ ...section('one'), label: 'dup' }, section('two')],
        }),
      ],
    );
    expect(sections.map((x) => x.id)).toEqual(['one', 'two']);
    expect(sections[0].label).toBe('one');
    expect(spy).toHaveBeenCalled();
  });

  it('reports modules that fail to load or are malformed by name', () => {
    warn();
    const { sections, failed: names } = collectModules(
      [
        'rejected',
        'no-default',
        'bad-id',
        'bad-sections',
        'bad-module',
        'good',
      ],
      [
        failed,
        ok(undefined),
        ok({ id: 'Bad Id', sections: [] }),
        ok({ id: 'x', sections: 'nope' }),
        ok({ id: 'y', module: 3, sections: [section('never')] }),
        ok({ id: 'good', sections: [section('fine')] }),
      ],
    );
    expect(names).toEqual([
      'rejected',
      'no-default',
      'bad-id',
      'bad-sections',
      'bad-module',
    ]);
    expect(sections.map((x) => x.id)).toEqual(['fine']);
  });

  it('collects the message catalogs of valid modules', () => {
    const messages = { 'de-Sie': { 'a.k': 'v' }, 'de-Du': {}, en: {} };
    expect(
      collectModules(['a'], [ok({ id: 'a', messages, sections: [] })]).messages,
    ).toEqual([messages]);
    expect(
      collectModules(['a'], [ok({ id: 'a', messages: 'x', sections: [] })])
        .messages,
    ).toEqual([]);
  });

  it('maps paths to home, a section or not-found', () => {
    const { sections } = collectModules(
      ['a'],
      [ok({ id: 'a', sections: [section('files')] })],
    );
    for (const path of ['/admin', '/admin/', '/admin/index.html'])
      expect(routeOf(path, sections)).toEqual({ kind: 'home' });
    expect(routeOf('/admin/files', sections)).toMatchObject({
      kind: 'section',
      section: { id: 'files' },
    });
    expect(routeOf('/admin/files/', sections).kind).toBe('section');
    for (const path of ['/admin/other', '/admin/files/x', '/elsewhere'])
      expect(routeOf(path, sections)).toEqual({ kind: 'not-found' });
    expect(routeOf('/admin/files', [])).toEqual({ kind: 'not-found' });
  });
});
