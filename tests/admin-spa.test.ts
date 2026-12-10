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
import { userManagerSettings } from '../packages/plugin-admin/spa/auth.js';
import {
  localeOf,
  parseClientConfig,
} from '../packages/plugin-admin/spa/client-config.js';
import {
  classifyAuthError,
  stateForStatus,
} from '../packages/plugin-admin/spa/status.js';

const TENANT = '11111111-2222-4333-8444-555555555555';
const KEYCLOAK = 'https://sso.example.invalid/realms/test';
const HTML = '<!doctype html><title>fixture</title><div id="root"></div>';
const SECRET = 'outside-the-asset-directory';
const demoEnv = { CSP_DEMO: 'true' };
const keycloakEnv = {
  CSP_ADMIN_OIDC_PRESET: 'keycloak',
  CSP_ADMIN_OIDC_ISSUER: KEYCLOAK,
  CSP_ADMIN_OIDC_CLIENT_ID: 'test-client',
  CSP_ADMIN_REQUIRED_ROLE: 'portal-admin',
};
const config = publicConfig({ CSP_DEMO: 'true', CSP_CONTACT_PHONE: '+49000' });

let base: string;
let assetsDir: string;
beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), 'csp-admin-spa-'));
  assetsDir = join(base, 'spa');
  await mkdir(join(assetsDir, 'assets'), { recursive: true });
  await writeFile(join(assetsDir, 'index.html'), HTML);
  await writeFile(join(assetsDir, 'assets', 'app.js'), 'console.log(1);');
  await writeFile(join(base, 'secret.txt'), SECRET);
});
afterAll(() => rm(base, { recursive: true, force: true }));

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
async function start(
  env: Record<string, string>,
  options: { dir?: string; plugin?: boolean; locale?: string } = {},
) {
  const app = await createServer({
    config: options.locale
      ? publicConfig({
          CSP_DEMO: 'true',
          CSP_CONTACT_PHONE: '+49000',
          CSP_LOCALE: options.locale,
        })
      : config,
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
const LEGACY_CSP =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

describe('admin SPA delivery', () => {
  it('serves index.html for /admin, /admin/ and deep paths', async () => {
    const app = await start(demoEnv);
    for (const url of ['/admin', '/admin/', '/admin/irgendwas/tief']) {
      for (const method of ['GET', 'HEAD'] as const) {
        const res = await app.inject({ method, url });
        expect(res.statusCode, `${method} ${url}`).toBe(200);
        expect(res.headers['content-type']).toContain('text/html');
        if (method === 'GET') expect(res.body).toBe(HTML);
      }
    }
  });

  it('serves static files and answers 404 for missing ones', async () => {
    const app = await start(demoEnv);
    const js = await app.inject({ url: '/admin/assets/app.js' });
    expect(js.statusCode).toBe(200);
    expect(js.headers['content-type']).toMatch(/javascript/);
    expect(js.body).toBe('console.log(1);');
    const missing = await app.inject({ url: '/admin/assets/fehlt.js' });
    expect(missing.statusCode).toBe(404);
    expect(missing.body).not.toContain('<');
    expect(missing.headers['content-security-policy']).toBe(LEGACY_CSP);
    expect((await app.inject({ url: '/admin/.env' })).statusCode).toBe(404);
  });

  it('answers 404 to other methods on non-API paths', async () => {
    const app = await start(demoEnv);
    for (const url of ['/admin/foo', '/admin', '/admin/'])
      expect((await app.inject({ method: 'POST', url })).statusCode).toBe(404);
  });

  it('sets the SPA CSP and the admin headers', async () => {
    for (const [env, connect] of [
      [demoEnv, "connect-src 'self';"],
      [keycloakEnv, "connect-src 'self' https://sso.example.invalid;"],
    ] as const) {
      const app = await start(env);
      for (const url of [
        '/admin',
        '/admin/irgendwas',
        '/admin/assets/app.js',
      ]) {
        const csp = (await app.inject({ url })).headers[
          'content-security-policy'
        ] as string;
        expect(csp, url).toContain("script-src 'self';");
        expect(csp, url).toContain(connect);
        expect(csp, url).not.toMatch(/unsafe-/);
        expect(csp, url).toContain("frame-ancestors 'none'");
        expect(csp, url).toContain("base-uri 'none'");
        expect(csp, url).toContain("form-action 'none'");
      }
      await app.close();
      apps.pop();
    }
  });

  it('keeps the admin headers on every /admin response and spares /administrator', async () => {
    const app = await start(demoEnv);
    for (const [url, headers] of [
      ['/admin', {}],
      ['/admin/assets/fehlt.js', {}],
      ['/admin/config.json', {}],
      ['/admin/api/v1/me', {}],
      ['/admin/api/v1/me', bearer],
    ] as const) {
      const res = await app.inject({ url, headers });
      expect(res.headers['x-frame-options'], url).toBe('DENY');
      expect(res.headers['x-robots-tag'], url).toBe('noindex, nofollow');
      expect(res.headers['cache-control'], url).toBe('no-store');
      expect(res.headers['referrer-policy'], url).toBe('no-referrer');
    }
    for (const url of ['/admin/config.json', '/admin/api/v1/me'])
      expect(
        (await app.inject({ url })).headers['content-security-policy'],
      ).toBe(LEGACY_CSP);
    const other = await app.inject({ url: '/administrator' });
    expect(other.statusCode).toBe(404);
    expect(other.headers['x-frame-options']).toBeUndefined();
    expect(other.headers['referrer-policy']).toBeUndefined();
  });

  it('leaves the API guard untouched', async () => {
    const app = await start(demoEnv);
    const denied = await app.inject({ url: '/admin/api/v1/me' });
    expect(denied.statusCode).toBe(401);
    expect(denied.headers['www-authenticate']).toBe('Bearer');
    expect(
      (await app.inject({ url: '/admin/api/v1/me', headers: bearer }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ url: '/admin/api/gibt-es-nicht' })).statusCode,
    ).toBe(401);
    for (const url of [
      '/admin/api/gibt-es-nicht',
      '/admin/api',
      '/admin/api/',
      '/admin/%61pi/gibt-es-nicht',
    ]) {
      const res = await app.inject({ url, headers: bearer });
      expect(res.statusCode, url).toBe(404);
      expect(res.body, url).not.toContain('<');
    }
  });

  it('never leaves the asset directory', async () => {
    const app = await start(demoEnv);
    for (const url of [
      '/admin/../secret.txt',
      '/admin/%2e%2e/secret.txt',
      '/admin/%2e%2e%2fsecret.txt',
      '/admin/..%5csecret.txt',
      '/admin/%252e%252e%252fsecret.txt',
      '/admin/assets/../../secret.txt',
    ]) {
      const res = await app.inject({ url });
      expect(res.statusCode, url).not.toBe(200);
      expect(res.body, url).not.toContain(SECRET);
    }
  });
});

describe('GET /admin/config.json', () => {
  const get = (app: Awaited<ReturnType<typeof start>>) =>
    app.inject({ url: '/admin/config.json' });

  it('returns exactly mode and locale in demo mode', async () => {
    const res = await get(await start(demoEnv, { locale: 'de-Du' }));
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.json()).toEqual({ mode: 'demo', locale: 'de-Du' });
  });

  it('returns issuer, client id and scope for keycloak', async () => {
    const res = await get(await start(keycloakEnv, { locale: 'en' }));
    expect(res.json()).toEqual({
      mode: 'oidc',
      locale: 'en',
      issuer: KEYCLOAK,
      clientId: 'test-client',
      scope: 'openid profile',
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
      CSP_ADMIN_REQUIRED_ROLE: 'portal-admin',
    };
    const body = (await get(await start(env))).json();
    expect(Object.keys(body).sort()).toEqual([
      'clientId',
      'issuer',
      'locale',
      'mode',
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

  it('exposes no authorization rules or tenant fields', async () => {
    const res = await get(await start(keycloakEnv));
    expect(Object.keys(res.json()).sort()).toEqual([
      'clientId',
      'issuer',
      'locale',
      'mode',
      'scope',
    ]);
    expect(res.body).not.toContain('portal-admin');
  });

  it('has its own rate limit that spares the API', async () => {
    const app = await start({
      ...demoEnv,
      CSP_ADMIN_RATE_LIMIT_PER_MINUTE: '2',
    });
    expect((await get(app)).statusCode).toBe(200);
    expect((await get(app)).statusCode).toBe(200);
    const limited = await get(app);
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(limited.headers['x-frame-options']).toBe('DENY');
    expect(
      (await app.inject({ url: '/admin/api/v1/me', headers: bearer }))
        .statusCode,
    ).toBe(200);
  });
});

describe('edge cases', () => {
  it('does not exist without the admin plugin', async () => {
    const app = await start(demoEnv, { plugin: false });
    for (const url of ['/admin', '/admin/config.json']) {
      const res = await app.inject({ url });
      expect(res.statusCode, url).toBe(404);
      expect(res.headers['x-frame-options']).toBeUndefined();
    }
  });

  it('starts without a built SPA and keeps the API and config.json', async () => {
    const app = await start(demoEnv, { dir: join(base, 'missing') });
    expect((await app.inject({ url: '/admin' })).statusCode).toBe(404);
    expect((await app.inject({ url: '/admin/foo/bar' })).statusCode).toBe(404);
    expect(
      (await app.inject({ url: '/admin/api/v1/me', headers: bearer }))
        .statusCode,
    ).toBe(200);
    expect((await app.inject({ url: '/admin/config.json' })).statusCode).toBe(
      200,
    );
  });

  it('warns at startup when the SPA is missing', async () => {
    const warn = vi.fn();
    const plugin = createAdminPlugin({ assetsDir: join(base, 'missing') });
    const app = await createServer({
      config,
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
    await app.ready();
    expect(warn.mock.calls.map((c) => c[0]).join('\n')).toContain(
      'Admin UI not found',
    );
  });
});

it('shares the demo token between server and browser bundle', () => {
  expect(SHARED_DEMO_TOKEN).toBe(ADMIN_DEMO_TOKEN);
});

describe('SPA configuration parser', () => {
  const oidc = {
    mode: 'oidc',
    locale: 'en',
    issuer: KEYCLOAK,
    clientId: 'test-client',
    scope: 'openid profile',
  };
  it('accepts the two documented shapes', () => {
    expect(parseClientConfig({ mode: 'demo', locale: 'de-Du' })).toEqual({
      mode: 'demo',
      locale: 'de-Du',
    });
    expect(parseClientConfig(oidc)).toEqual(oidc);
  });
  it('rejects anything else, so no login is offered', () => {
    const bad: unknown[] = [
      undefined,
      null,
      'demo',
      [],
      {},
      { mode: 'other', locale: 'en' },
      { mode: 'demo', locale: 'fr' },
      { mode: 'demo' },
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
    expect(localeOf({ locale: 'en' })).toBe('en');
    expect(localeOf({ locale: 'xx' })).toBe('de-Sie');
    expect(localeOf(null)).toBe('de-Sie');
  });
});

describe('SPA status mapping', () => {
  it('maps API results to screens', () => {
    expect(stateForStatus(403)).toBe('forbidden');
    expect(stateForStatus(503)).toBe('idp-unavailable');
    expect(stateForStatus(401)).toBe('expired');
    expect(stateForStatus(429)).toBe('error');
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

/** Minimal Storage; counts what is written to it. */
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
  const settings = () => {
    const user = new MemoryStorage();
    const state = new MemoryStorage();
    const origin = 'https://portal.example.invalid';
    const config = parseClientConfig({
      mode: 'oidc',
      locale: 'en',
      issuer: KEYCLOAK,
      clientId: 'test-client',
      scope: 'openid profile',
    });
    if (config?.mode !== 'oidc') throw new Error('invalid fixture');
    return {
      user,
      state,
      settings: userManagerSettings(config, origin, {
        user: user as unknown as Storage,
        state: state as unknown as Storage,
      }),
    };
  };
  it('uses the code flow with fixed redirect URIs and no background renewal', () => {
    const { settings: s } = settings();
    expect(s).toMatchObject({
      authority: KEYCLOAK,
      client_id: 'test-client',
      scope: 'openid profile',
      response_type: 'code',
      redirect_uri: 'https://portal.example.invalid/admin/callback',
      post_logout_redirect_uri: 'https://portal.example.invalid/admin/',
      automaticSilentRenew: false,
      monitorSession: false,
      loadUserInfo: false,
    });
  });
  it('keeps tokens in the memory store and sign-in state in the state store', async () => {
    const { settings: s, user, state } = settings();
    await s.userStore!.set('user', 'token');
    expect(user.length).toBe(1);
    expect(state.length).toBe(0);
    await s.stateStore!.set('state', 'verifier');
    expect(state.length).toBe(1);
    expect(user.length).toBe(1);
  });
});
