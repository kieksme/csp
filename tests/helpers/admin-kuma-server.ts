// Host for tests/browser/kuma-admin.spec.ts (started by playwright.config.ts on
// 127.0.0.1:3022): the real admin plugin in demo mode (synthetic login), the
// realtime hub and `kuma` in the real path with a mocked Kuma. The state of the
// mock changes through POST /__kuma. The admin SPA with the Kuma admin part is
// built into a temp directory before the server starts.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../../packages/core/src/server.js';
import { publicConfig } from '../../packages/core/src/build.js';
import { createAdminPlugin } from '../../packages/plugin-admin/src/server.js';
import { createAdminRealtimePlugin } from '../../packages/plugin-admin-realtime/src/server.js';
import kuma from '../../packages/plugin-kuma/src/server.js';
import {
  buildAdminSpaFrom,
  generateAdminModules,
} from '../../packages/cli/src/admin.js';
import type { ServerPlugin } from '../../packages/sdk/src/index.js';

const work = await mkdtemp(join(tmpdir(), 'csp-admin-kuma-'));
const modulesFile = join(work, 'admin-modules.ts');
await writeFile(
  modulesFile,
  generateAdminModules([
    {
      name: 'kuma',
      specifier: new URL(
        '../../packages/plugin-kuma/src/admin.tsx',
        import.meta.url,
      ).pathname,
    },
  ]),
);
// `apps/demo` depends on the admin plugin, which is where the SPA sources are found.
await buildAdminSpaFrom(
  new URL('../../apps/demo/', import.meta.url).pathname,
  modulesFile,
  join(work, 'spa'),
);

// Synthetic Kuma, changeable by the test.
const mock = {
  mode: 'ok' as 'ok' | 'fail',
  portal: 1,
  incident: null as string | null,
};
const kumaFetch = (async (input: string | URL | Request) => {
  const url = String(input instanceof Request ? input.url : input);
  if (mock.mode === 'fail') throw new Error('Kuma unreachable');
  if (url.includes('/heartbeat/'))
    return Response.json({
      heartbeatList: {
        1: [{ status: mock.portal, time: '2026-01-01 00:00:00' }],
        2: [{ status: 1, time: '2026-01-01 00:00:00' }],
      },
      uptimeList: { '1_24': 0.9991, '2_24': 1 },
    });
  return Response.json({
    publicGroupList: [
      {
        monitorList: [
          { id: 1, name: 'Kundenportal (synthetisch)' },
          { id: 2, name: 'Cloud-Infrastruktur (synthetisch)' },
        ],
      },
    ],
    incident: mock.incident ? { title: mock.incident } : null,
  });
}) as typeof fetch;

/** `kuma` in the real path although the instance runs in demo mode for the login. */
const realKuma: ServerPlugin = {
  ...kuma,
  setup: (ctx) =>
    kuma.setup({
      ...ctx,
      demo: false,
      fetch: kumaFetch,
      env: {
        ...ctx.env,
        CSP_KUMA_URL: 'https://kuma.example.invalid',
        CSP_KUMA_SLUG: 'main',
        CSP_ADMIN_STATUS_INTERVAL_SECONDS: '5',
      },
    }),
};

const app = await createServer({
  config: publicConfig({
    CSP_NAME: 'Example Portal',
    CSP_DEMO: 'true',
    CSP_CONTACT_PHONE: '+49000',
  }),
  env: { CSP_DEMO: 'true' },
  plugins: [
    createAdminPlugin({ assetsDir: join(work, 'spa') }),
    createAdminRealtimePlugin(),
    realKuma,
  ],
});
app.post('/__kuma', async (request) => {
  Object.assign(mock, request.body as Partial<typeof mock>);
  return mock;
});
await app.listen({
  port: Number(process.env.CSP_PORT ?? 3022),
  host: '127.0.0.1',
});
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    void app
      .close()
      .then(() => rm(work, { recursive: true, force: true }))
      .then(() => process.exit(0));
  });
