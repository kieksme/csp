// Host for tests/browser/admin-chats.spec.ts (started by playwright.config.ts on
// 127.0.0.1:3023, without the realtime hub on 3024 with CHATS_NO_LIVE): the real
// admin plugin in demo mode (synthetic login), the real chats routes on a
// controlled in-memory store and, unless CHATS_NO_LIVE is set, the real hub.
// No provider and no production test controls: the test steers this host only
// through POST /__chats/reset and /__chats/record, which store a synthetic
// conversation first and then publish on `chats`. The admin SPA with the chats
// part is built into a temp directory before the server starts.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from '../../packages/core/src/server.js';
import { publicConfig } from '../../packages/core/src/build.js';
import { createAdminPlugin } from '../../packages/plugin-admin/src/server.js';
import { createAdminRealtimePlugin } from '../../packages/plugin-admin-realtime/src/server.js';
import { chatRoutes } from '../../packages/plugin-admin-chats/src/routes.js';
import { chatsSettings } from '../../packages/plugin-admin-chats/src/config.js';
import { createMemoryStore } from '../../packages/plugin-admin-chats/src/memory.js';
import { demoSeed } from '../../packages/plugin-admin-chats/src/seed.js';
import {
  buildAdminSpaFrom,
  generateAdminModules,
} from '../../packages/cli/src/admin.js';
import {
  SDK_VERSION,
  type AdminContext,
  type ChatFinishedEvent,
  type ServerPlugin,
} from '../../packages/sdk/src/index.js';

const work = await mkdtemp(join(tmpdir(), 'csp-admin-chats-'));
const modules = join(work, 'admin-modules.ts');
await writeFile(
  modules,
  generateAdminModules([
    {
      name: 'admin-chats',
      specifier: new URL(
        '../../packages/plugin-admin-chats/src/browser.tsx',
        import.meta.url,
      ).pathname,
    },
  ]),
);
await buildAdminSpaFrom(
  new URL('../../apps/demo/', import.meta.url).pathname,
  modules,
  join(work, 'spa'),
);
let store = createMemoryStore({ storeContent: true, retentionDays: 30 });
let admin: AdminContext;
let count = 0;
const fixture: ServerPlugin = {
  id: 'admin-chats',
  sdkVersion: `^${SDK_VERSION}`,
  configSchema: { parse: () => {} } as never,
  optionalRequires: ['admin'],
  setup: async (ctx) => {
    admin = ctx.admin!;
    await admin.registerModule({
      id: 'chats',
      routes: (scope) => {
        chatRoutes({
          t: ctx.t,
          store: () => store,
          now: Date.now,
          pollSeconds: chatsSettings(ctx.env).pollSeconds,
        })(scope);
      },
    });
    admin.registerTopic('chats');
  },
};
const env = {
  CSP_DEMO: 'true',
  CSP_CONTACT_PHONE: '+49000',
  CSP_LOCALE: process.env.CSP_LOCALE ?? 'de-Sie',
  // The tests poll and reload a lot from one address; the shared limit would turn that into 429.
  CSP_ADMIN_RATE_LIMIT_PER_MINUTE: '10000',
  CSP_ADMIN_CHATS_POLL_SECONDS: process.env.CSP_ADMIN_CHATS_POLL_SECONDS ?? '',
};
const app = await createServer({
  config: publicConfig(env),
  env,
  plugins: [
    createAdminPlugin({ assetsDir: join(work, 'spa') }),
    ...(process.env.CHATS_NO_LIVE ? [] : [createAdminRealtimePlugin()]),
    fixture,
  ],
});
app.post('/__chats/reset', async (request) => {
  const body = request.body as {
    seed?: boolean;
    count?: number;
    metadata?: boolean;
  };
  count = 0;
  store = createMemoryStore({
    storeContent: !body.metadata,
    retentionDays: 30,
  });
  if (body.seed) store.seed(demoSeed(Date.now()));
  for (let n = 0; n < (body.count ?? 0); n++)
    await record({
      message: `Synthetic conversation ${n}`,
      at: Date.now() - n * 60000,
    });
  return { ok: true };
});
async function record(body: Partial<ChatFinishedEvent>) {
  const at = body.at ?? Date.now() + ++count;
  const event: ChatFinishedEvent = {
    type: 'finished',
    requestId: randomUUID(),
    conversationId: randomUUID(),
    startedAt: at - 200,
    at,
    durationMs: 200,
    result: 'ok',
    provider: 'demo',
    responderRole: 'service-team',
    sourceIds: ['synthetic-source'],
    message: 'Synthetic live conversation',
    answer: 'Synthetic answer',
    ...body,
  };
  await store.record(event);
  await admin.publish('chats', {
    type: 'finished',
    conversationId: event.conversationId,
  });
  return { id: event.conversationId };
}
app.post('/__chats/record', async (request) =>
  record(request.body as Partial<ChatFinishedEvent>),
);
await app.listen({
  port: Number(process.env.CSP_PORT ?? 3023),
  host: '127.0.0.1',
});
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, () => {
    void app
      .close()
      .then(() => rm(work, { recursive: true, force: true }))
      .then(() => process.exit(0));
  });
