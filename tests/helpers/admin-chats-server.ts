// Isolated synthetic host: no provider and no production test controls.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from '../../packages/core/src/server.js';
import { publicConfig } from '../../packages/core/src/build.js';
import { createAdminPlugin } from '../../packages/plugin-admin/src/server.js';
import { createAdminRealtimePlugin } from '../../packages/plugin-admin-realtime/src/server.js';
import { chatRoutes } from '../../packages/plugin-admin-chats/src/routes.js';
import { createMemoryStore } from '../../packages/plugin-admin-chats/src/memory.js';
import { demoSeed } from '../../packages/plugin-admin-chats/src/seed.js';
import { buildAdminSpaFrom, generateAdminModules } from '../../packages/cli/src/admin.js';
import type { AdminContext, ChatFinishedEvent, ServerPlugin } from '../../packages/sdk/src/index.js';

const work = await mkdtemp(join(tmpdir(), 'csp-admin-chats-'));
const modules = join(work, 'admin-modules.ts');
await writeFile(modules, generateAdminModules([{ name: 'admin-chats', specifier: new URL('../../packages/plugin-admin-chats/src/browser.tsx', import.meta.url).pathname }]));
await buildAdminSpaFrom(new URL('../../apps/demo/', import.meta.url).pathname, modules, join(work, 'spa'));
let store = createMemoryStore({ storeContent: true, retentionDays: 30 });
let admin: AdminContext;
let mode = 'ok';
let count = 0;
const fixture: ServerPlugin = {
  id: 'admin-chats', sdkVersion: '^1.0.0', optionalRequires: ['admin'],
  setup: async ctx => {
    admin = ctx.admin!;
    await admin.registerModule({ id: 'chats', routes: scope => {
      scope.addHook('preHandler', async (_req, reply) => {
        if (mode === '503') return reply.code(503).send({ error: 'synthetic unavailable' });
      });
      chatRoutes({ t: ctx.t, store: () => store, now: Date.now })(scope);
    }});
    admin.registerTopic('chats');
  },
};
const env = { CSP_DEMO: 'true', CSP_CONTACT_PHONE: '+49000', CSP_LOCALE: process.env.CSP_LOCALE ?? 'de-Sie' };
const app = await createServer({ config: publicConfig(env), env, plugins: [createAdminPlugin({ assetsDir: join(work, 'spa') }), ...(process.env.CHATS_NO_LIVE ? [] : [createAdminRealtimePlugin()]), fixture] });
app.post('/__chats/reset', async request => {
  const body = request.body as { seed?: boolean; count?: number; metadata?: boolean };
  mode = 'ok'; count = 0;
  store = createMemoryStore({ storeContent: !body.metadata, retentionDays: 30 });
  if (body.seed) store.seed(demoSeed(Date.now()));
  for (let n = 0; n < (body.count ?? 0); n++) await record({ message: `Synthetic conversation ${n}`, at: Date.now() - n * 60000 });
  return { ok: true };
});
async function record(body: Partial<ChatFinishedEvent>) {
  const at = body.at ?? Date.now() + ++count;
  const event: ChatFinishedEvent = { type: 'finished', requestId: randomUUID(), conversationId: randomUUID(), startedAt: at - 200, at, durationMs: 200, result: 'ok', provider: 'synthetic', responderRole: 'digital-test', sourceIds: ['synthetic-source'], message: 'Synthetic live conversation', answer: 'Synthetic answer', ...body };
  await store.record(event);
  await admin.publish('chats', { type: 'finished', conversationId: event.conversationId });
  return { id: event.conversationId };
}
app.post('/__chats/record', async request => record(request.body as Partial<ChatFinishedEvent>));
app.post('/__chats/mode', async request => { mode = (request.body as { mode: string }).mode; return { mode }; });
await app.listen({ port: Number(process.env.CSP_PORT ?? 5230), host: '127.0.0.1' });
for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => { void app.close().then(() => rm(work, { recursive: true, force: true })).then(() => process.exit(0)); });
