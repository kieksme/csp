import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/build.js';
import {
  SDK_VERSION,
  type AdminContext,
  type ServerPlugin,
} from '../packages/sdk/src/index.js';
import admin, {
  ADMIN_DEMO_TOKEN,
} from '../packages/plugin-admin/src/server.js';
import kuma from '../packages/plugin-kuma/src/server.js';
import kumaAdmin from '../packages/plugin-kuma/src/admin.js';
import { overallOf } from '../packages/plugin-kuma/src/admin-server.js';
import manifest from '../packages/plugin-kuma/package.json' with { type: 'json' };

const config = publicConfig({ CSP_DEMO: 'true', CSP_CONTACT_PHONE: '+49000' });
const KUMA = {
  CSP_KUMA_URL: 'https://kuma.example.invalid',
  CSP_KUMA_SLUG: 'main',
};
const AUTH = { authorization: `Bearer ${ADMIN_DEMO_TOKEN}` };
const TIMERS: {
  toFake: ('setInterval' | 'clearInterval' | 'setTimeout' | 'clearTimeout')[];
} = {
  toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
};

/** Mutable synthetic Kuma: one fetch per endpoint, counted. */
function mockKuma() {
  const mock = {
    monitors: [
      { id: 1, name: 'Portal', beat: 1, uptime: 0.999 },
      { id: 2, name: 'Cloud', beat: 1, uptime: 1 },
    ],
    incident: null as string | null,
    mode: 'ok' as 'ok' | 'network' | 'http500' | 'badjson',
    calls: [] as string[],
    inflight: 0,
    maxInflight: 0,
    fetch: (async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      mock.calls.push(url);
      mock.inflight++;
      mock.maxInflight = Math.max(mock.maxInflight, mock.inflight);
      try {
        if (mock.mode === 'network') throw new Error('network down');
        if (mock.mode === 'http500')
          return new Response('boom', { status: 500 });
        if (mock.mode === 'badjson')
          return new Response('not json', { status: 200 });
        if (url.includes('/heartbeat/'))
          return Response.json({
            heartbeatList: Object.fromEntries(
              mock.monitors.map((m) => [
                m.id,
                [{ status: m.beat, time: '2026-01-01 00:00:00' }],
              ]),
            ),
            uptimeList: Object.fromEntries(
              mock.monitors.map((m) => [m.id + '_24', m.uptime]),
            ),
          });
        return Response.json({
          publicGroupList: [
            {
              monitorList: mock.monitors.map((m) => ({
                id: m.id,
                name: m.name,
              })),
            },
          ],
          incident: mock.incident ? { title: mock.incident } : null,
        });
      } finally {
        mock.inflight--;
      }
    }) as typeof fetch,
  };
  return mock;
}

/** Runs kuma in the real (non-demo) path although the admin plugin is in demo mode. */
function realKuma(env: Record<string, string> = KUMA): ServerPlugin {
  return {
    ...kuma,
    async setup(ctx) {
      await kuma.setup({ ...ctx, demo: false, env: { ...ctx.env, ...env } });
    },
  };
}

const apps: Awaited<ReturnType<typeof createServer>>[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

/** Test module that exposes the admin context and records published events. */
function probe() {
  const handle: { admin?: AdminContext; events: [string, any][] } = {
    events: [],
  };
  const plugin: ServerPlugin = {
    id: 'kuma-probe',
    sdkVersion: `^${SDK_VERSION}`,
    optionalRequires: ['admin', 'kuma'],
    configSchema: { parse: () => {} } as never,
    setup(ctx) {
      handle.admin = ctx.admin;
      if (ctx.admin)
        ctx.admin.publish = (topic, payload) => {
          handle.events.push([topic, payload]);
        };
    },
  };
  return { handle, plugin };
}

async function start(
  options: {
    env?: Record<string, string>;
    kumaEnv?: Record<string, string>;
    mock?: ReturnType<typeof mockKuma>;
    withAdmin?: boolean;
    demo?: boolean;
    /** No Kuma address in the environment. */
    noKuma?: boolean;
    plugins?: ServerPlugin[];
  } = {},
) {
  const mock = options.mock ?? mockKuma();
  const p = probe();
  const env = {
    CSP_DEMO: 'true',
    ...(options.demo || options.noKuma ? {} : KUMA),
    ...options.env,
  };
  const kumaPlugin = options.demo
    ? kuma
    : realKuma(options.kumaEnv ?? (options.noKuma ? {} : KUMA));
  const app = await createServer({
    config,
    env,
    fetch: mock.fetch,
    plugins: options.plugins ?? [
      // `kuma` before `admin` in the list: the load order still puts admin first.
      kumaPlugin,
      ...(options.withAdmin === false ? [] : [admin]),
      p.plugin,
    ],
  });
  apps.push(app);
  return { app, mock, ...p };
}

const get = (app: Awaited<ReturnType<typeof start>>['app'], url: string) =>
  app.inject({ url, headers: AUTH });
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('package metadata', () => {
  it('declares the admin part in manifest and exports', () => {
    expect(manifest.cspPlugin.admin).toBe('./admin');
    expect(manifest.cspPlugin.optionalRequires).toEqual(['admin', 'mcp']);
    expect(manifest.exports['./admin']).toEqual({
      types: './dist/admin.d.ts',
      import: './dist/admin.js',
    });
    expect(kuma.optionalRequires).toEqual(manifest.cspPlugin.optionalRequires);
    expect(kumaAdmin.optionalRequires).toEqual(['admin']);
    expect(kumaAdmin).toMatchObject({ id: 'kuma', module: 'kuma' });
    expect(kumaAdmin.sections.map((s) => s.id)).toEqual(['status']);
  });
  it('has the admin catalog complete in all locales', () => {
    const catalogs = kumaAdmin.messages!;
    const keys = Object.keys(catalogs.en).sort();
    expect(keys.every((k) => k.startsWith('kuma.admin.'))).toBe(true);
    expect(Object.keys(catalogs['de-Sie']).sort()).toEqual(keys);
    expect(Object.keys(catalogs['de-Du']).sort()).toEqual(keys);
  });
  it('ranks the overall state down, maintenance, unknown, up', () => {
    const m = (status: string) => ({ id: status, name: status, status }) as any;
    expect(overallOf([])).toBe('unknown');
    expect(overallOf([m('up')])).toBe('up');
    expect(overallOf([m('up'), m('unknown')])).toBe('unknown');
    expect(overallOf([m('unknown'), m('maintenance'), m('up')])).toBe(
      'maintenance',
    );
    expect(overallOf([m('maintenance'), m('down'), m('up')])).toBe('down');
  });
});

describe('without the admin plugin', () => {
  it('keeps the public behaviour and ignores the interval variable', async () => {
    vi.useFakeTimers(TIMERS);
    const { app, mock } = await start({
      withAdmin: false,
      env: { CSP_ADMIN_STATUS_INTERVAL_SECONDS: 'abc' },
    });
    const response = await app.inject({ url: '/api/v1/status' });
    expect(response.statusCode).toBe(200);
    expect(response.json().data).toEqual({
      url: 'https://kuma.example.invalid/status/main',
      monitors: [
        {
          id: '1',
          name: 'Portal',
          status: 'up',
          uptime: 0.999,
          days: expect.any(Array),
        },
        {
          id: '2',
          name: 'Cloud',
          status: 'up',
          uptime: 1,
          days: expect.any(Array),
        },
      ],
    });
    // Two endpoints, once; the cache serves the next request.
    expect(mock.calls).toEqual([
      'https://kuma.example.invalid/api/status-page/main',
      'https://kuma.example.invalid/api/status-page/heartbeat/main',
    ]);
    await app.inject({ url: '/api/v1/status' });
    await tick(300_000);
    expect(mock.calls).toHaveLength(2);
    expect(
      (await app.inject({ url: '/admin/api/v1/kuma/status', headers: AUTH }))
        .statusCode,
    ).toBe(404);
  });
});

describe('with the admin plugin', () => {
  it('guards the route, lists the module and registers the topic', async () => {
    vi.useFakeTimers(TIMERS);
    const { app, handle } = await start();
    expect(
      (await app.inject({ url: '/admin/api/v1/kuma/status' })).statusCode,
    ).toBe(401);
    const response = await get(app, '/admin/api/v1/kuma/status');
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toEqual({
      configured: true,
      overall: 'up',
      monitors: [
        {
          id: '1',
          name: 'Portal',
          status: 'up',
          uptime: 0.999,
          days: expect.any(Array),
        },
        {
          id: '2',
          name: 'Cloud',
          status: 'up',
          uptime: 1,
          days: expect.any(Array),
        },
      ],
      url: 'https://kuma.example.invalid/status/main',
      stale: false,
      updatedAt: expect.any(String),
      intervalSeconds: 30,
    });
    expect(body.incident).toBeUndefined();
    expect((await get(app, '/admin/api/v1/modules')).json().modules).toContain(
      'kuma',
    );
    const topic = handle.admin!.topic('kuma.status')!;
    expect(topic).toBeDefined();
    expect(topic.authorize).toBeUndefined();
    expect(
      await topic.snapshot!({
        id: 'x',
        name: 'x',
        provider: 'demo',
        role: 'operator',
      }),
    ).toEqual(body);
  });

  it('polls once per interval regardless of the number of clients', async () => {
    vi.useFakeTimers(TIMERS);
    const { app, mock, handle } = await start({
      env: { CSP_ADMIN_STATUS_INTERVAL_SECONDS: '10' },
    });
    await tick(0);
    expect(mock.calls).toHaveLength(2);
    const topic = handle.admin!.topic('kuma.status')!;
    for (let k = 1; k <= 3; k++) {
      await Promise.all([
        get(app, '/admin/api/v1/kuma/status'),
        get(app, '/admin/api/v1/kuma/status'),
        get(app, '/admin/api/v1/kuma/status'),
        topic.snapshot!({
          id: 'a',
          name: 'a',
          provider: 'demo',
          role: 'operator',
        }),
        topic.snapshot!({
          id: 'b',
          name: 'b',
          provider: 'demo',
          role: 'operator',
        }),
      ]);
      await tick(10_000);
      expect(mock.calls).toHaveLength(2 + 2 * k);
    }
    expect(mock.maxInflight).toBeLessThanOrEqual(2);
    expect(mock.calls.filter((c) => !c.includes('/heartbeat/'))).toHaveLength(
      4,
    );
    // Nothing happens after the server is closed.
    await app.close();
    await tick(100_000);
    expect(mock.calls).toHaveLength(8);
  });

  it('does not overlap polls', async () => {
    vi.useFakeTimers(TIMERS);
    const mock = mockKuma();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = mock.fetch;
    mock.fetch = (async (...args: Parameters<typeof fetch>) => {
      await gate;
      return slow(...args);
    }) as typeof fetch;
    const calls: string[] = [];
    const counting = (async (...args: Parameters<typeof fetch>) => {
      calls.push(String(args[0]));
      return mock.fetch(...args);
    }) as typeof fetch;
    const { app } = await start({
      mock: { ...mock, fetch: counting } as never,
    });
    await tick(5 * 30_000);
    // The first poll hangs: the ticks do not start another one.
    expect(calls).toHaveLength(2);
    release();
    await tick(30_000);
    expect(calls).toHaveLength(4);
    await app.close();
  });

  it('publishes only changes, with the full state', async () => {
    vi.useFakeTimers(TIMERS);
    const { mock, handle } = await start({
      env: { CSP_ADMIN_STATUS_INTERVAL_SECONDS: '10' },
    });
    await tick(0);
    // The first poll turns the empty initial state into the first real one.
    const baseline = handle.events.length;
    expect(baseline).toBeLessThanOrEqual(1);
    const published = () => handle.events.length - baseline;

    // No change, also with a different uptime.
    await tick(10_000);
    mock.monitors[0].uptime = 0.5;
    await tick(10_000);
    expect(published()).toBe(0);

    // Monitor goes down.
    mock.monitors[0].beat = 0;
    await tick(10_000);
    expect(published()).toBe(1);
    const [topic, payload] = handle.events.at(-1)!;
    expect(topic).toBe('kuma.status');
    expect(payload).toMatchObject({
      overall: 'down',
      stale: false,
      monitors: [
        { id: '1', status: 'down' },
        { id: '2', status: 'up' },
      ],
    });
    await tick(10_000);
    expect(published()).toBe(1);

    // Incident starts and ends.
    mock.incident = 'Synthetic incident';
    await tick(10_000);
    expect(published()).toBe(2);
    expect(handle.events.at(-1)![1].incident).toBe('Synthetic incident');
    mock.incident = null;
    await tick(10_000);
    expect(published()).toBe(3);
    expect(handle.events.at(-1)![1].incident).toBeUndefined();

    // Outage of Kuma and recovery: one event each.
    mock.mode = 'network';
    await tick(10_000);
    expect(published()).toBe(4);
    expect(handle.events.at(-1)![1].stale).toBe(true);
    await tick(10_000);
    expect(published()).toBe(4);
    mock.mode = 'ok';
    await tick(10_000);
    expect(published()).toBe(5);
    expect(handle.events.at(-1)![1].stale).toBe(false);
  });

  it.each(['network', 'http500', 'badjson'] as const)(
    'keeps the last state and marks it stale on %s',
    async (mode) => {
      vi.useFakeTimers(TIMERS);
      const mock = mockKuma();
      const { app, handle } = await start({
        mock,
        env: { CSP_ADMIN_STATUS_INTERVAL_SECONDS: '5' },
      });
      await tick(0);
      const good = (await get(app, '/admin/api/v1/kuma/status')).json();
      mock.mode = mode;
      await tick(5000);
      const bad = (await get(app, '/admin/api/v1/kuma/status')).json();
      expect(bad).toEqual({ ...good, stale: true });
      expect(bad.updatedAt).toBe(good.updatedAt);
      expect(
        await handle.admin!.topic('kuma.status')!.snapshot!({
          id: 'x',
          name: 'x',
          provider: 'demo',
          role: 'operator',
        }),
      ).toEqual(bad);
    },
  );

  it('invents nothing before the first success', async () => {
    vi.useFakeTimers(TIMERS);
    const mock = mockKuma();
    mock.mode = 'http500';
    const { app, handle } = await start({ mock });
    const body = (await get(app, '/admin/api/v1/kuma/status')).json();
    expect(body).toMatchObject({
      configured: true,
      overall: 'unknown',
      monitors: [],
      updatedAt: null,
      stale: true,
    });
    expect(handle.events).toEqual([]);
    mock.mode = 'ok';
    await tick(30_000);
    const next = (await get(app, '/admin/api/v1/kuma/status')).json();
    expect(next.stale).toBe(false);
    expect(next.monitors).toHaveLength(2);
  });

  it('does not poll when the source is not configured', async () => {
    vi.useFakeTimers(TIMERS);
    // `CSP_DEMO=true` passes the schema, the overridden context is not demo.
    const { app, mock } = await start({ noKuma: true });
    await tick(60_000);
    expect(mock.calls).toEqual([]);
    const body = (await get(app, '/admin/api/v1/kuma/status')).json();
    expect(body).toMatchObject({
      configured: false,
      monitors: [],
      updatedAt: null,
    });
  });

  it('does not leak the Kuma address beyond the public status page', async () => {
    vi.useFakeTimers(TIMERS);
    const mock = mockKuma();
    mock.mode = 'http500';
    const { app } = await start({
      mock,
      env: { CSP_KUMA_URL: 'https://secret-host.example.invalid' },
      kumaEnv: { ...KUMA, CSP_KUMA_URL: 'https://secret-host.example.invalid' },
    });
    const text = (await get(app, '/admin/api/v1/kuma/status')).body;
    expect(text).not.toContain('Provider HTTP');
    expect(text).not.toContain('boom');
  });
});

describe('CSP_ADMIN_STATUS_INTERVAL_SECONDS', () => {
  it.each(['4', '301', 'abc', '1.5', '-5', '0x10', ' 30'])(
    'rejects %j with admin, naming the variable but not the value',
    async (value) => {
      vi.useFakeTimers(TIMERS);
      const error = await start({
        env: { CSP_ADMIN_STATUS_INTERVAL_SECONDS: value },
      }).then(
        () => undefined,
        (e: Error) => e,
      );
      // Fixed text: the variable and the rule, never the value.
      expect(error?.message).toBe(
        'CSP_ADMIN_STATUS_INTERVAL_SECONDS must be a whole number from 5 to 300',
      );
    },
  );

  it.each([
    ['5', 5],
    ['300', 300],
    ['', 30],
    [undefined, 30],
  ])('accepts %j as %i seconds', async (value, seconds) => {
    vi.useFakeTimers(TIMERS);
    const { app } = await start({
      env:
        value === undefined ? {} : { CSP_ADMIN_STATUS_INTERVAL_SECONDS: value },
    });
    expect(
      (await get(app, '/admin/api/v1/kuma/status')).json().intervalSeconds,
    ).toBe(seconds);
  });
});

describe('demo mode', () => {
  it('walks through a synthetic outage and the recovery without Kuma', async () => {
    vi.useFakeTimers(TIMERS);
    const { app, mock, handle } = await start({
      demo: true,
      env: { CSP_ADMIN_STATUS_INTERVAL_SECONDS: '5' },
    });
    await tick(0);
    const state = async () =>
      (await get(app, '/admin/api/v1/kuma/status')).json();
    expect((await state()).overall).toBe('up');
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      await tick(5000);
      const s = await state();
      seen.push(s.overall + (s.incident ? '+incident' : ''));
    }
    expect(seen).toContain('down+incident');
    expect(seen.at(-1)).toBe('up');
    const overall = handle.events.map(([, p]) => p.overall);
    expect(overall).toContain('down');
    expect(overall.at(-1)).toBe('up');
    expect(handle.events.every(([t]) => t === 'kuma.status')).toBe(true);
    expect(mock.calls).toEqual([]);
    expect(JSON.stringify(handle.events)).not.toContain('kuma.example');
  });
});
