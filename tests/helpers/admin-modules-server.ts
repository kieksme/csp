// Host for tests/browser/admin-modules.spec.ts (started by playwright.config.ts
// on 127.0.0.1:3021): the real admin plugin in demo mode with an admin SPA that
// contains the four test modules of tests/fixtures/admin-modules. The SPA is
// built into a temp directory before the server starts.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../../packages/core/src/server.js';
import { publicConfig } from '../../packages/core/src/build.js';
import { createAdminPlugin } from '../../packages/plugin-admin/src/server.js';
import {
  buildAdminSpaFrom,
  generateAdminModules,
} from '../../packages/cli/src/admin.js';
import {
  SDK_VERSION,
  type ServerPlugin,
} from '../../packages/sdk/src/index.js';

const fixtures = new URL('../fixtures/admin-modules/', import.meta.url);
const entry = (name: string, file: string) => ({
  name,
  specifier: new URL(file, fixtures).pathname,
});
const work = await mkdtemp(join(tmpdir(), 'csp-admin-modules-'));
const modulesFile = join(work, 'admin-modules.ts');
await writeFile(
  modulesFile,
  generateAdminModules([
    entry('fixture-part', 'admin-part.tsx'),
    entry('fixture-browser', 'browser-module.tsx'),
    entry('fixture-unconfigured', 'unconfigured.tsx'),
    entry('fixture-broken', 'broken.ts'),
  ]),
);
// `apps/demo` depends on the admin plugin, which is where the SPA sources are found.
await buildAdminSpaFrom(
  new URL('../../apps/demo/', import.meta.url).pathname,
  modulesFile,
  join(work, 'spa'),
);

/** Server module with one synthetic GET route below `/admin/api/v1/<id>`. */
const serverModule = (id: string, items: string[]): ServerPlugin => ({
  id,
  sdkVersion: `^${SDK_VERSION}`,
  requires: ['admin'],
  configSchema: { parse: () => {} } as never,
  async setup(ctx) {
    await ctx.admin!.registerModule({
      id,
      routes: (scope) => {
        scope.get('/items', async () => ({ items }));
      },
    });
  },
});

const app = await createServer({
  config: publicConfig({
    CSP_NAME: 'Example Portal',
    CSP_DEMO: 'true',
    CSP_CONTACT_PHONE: '+49000',
  }),
  env: { CSP_DEMO: 'true' },
  plugins: [
    createAdminPlugin({ assetsDir: join(work, 'spa') }),
    serverModule('fixture-part', [
      'Synthetic part entry A',
      'Synthetic part entry B',
    ]),
    serverModule('fixture-browser', ['Synthetic browser entry A']),
  ],
});
await app.listen({
  port: Number(process.env.CSP_PORT ?? 3021),
  host: '127.0.0.1',
});
for (const signal of ['SIGTERM', 'SIGINT'])
  process.once(signal, () => {
    void app
      .close()
      .then(() => rm(work, { recursive: true, force: true }))
      .then(() => process.exit(0));
  });
