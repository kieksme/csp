import { cspPlugin } from '../package.json';
import type {
  AdminChatsReaderV1,
  ServerContext,
  ServerPlugin,
} from '@kieksme/csp-sdk';
import { createRunner, type Runner, type Source } from './classify.js';
import { configSchema, topicsSettings } from './config.js';
import { createFakeModel, demoSource } from './demo.js';
import {
  DEFAULT_RETENTION_DAYS,
  FIRST_RUN_DELAY_MS,
  PURGE_INTERVAL_MS,
  SHUTDOWN_WAIT_MS,
} from './limits.js';
import { createMemoryStore } from './memory.js';
import { adminTopicsMessages } from './messages.js';
import { createPgStore, migrations } from './pg.js';
import { topicRoutes } from './routes.js';
import type { TopicStore } from './store.js';

export { configSchema } from './config.js';

const MODULE_ID = 'topics';

export interface AdminTopicsOptions {
  /** Clock for runs, trend, budget day and purge; tests inject their own. */
  now?: () => number;
  /** Storage override for tests; without it: memory in demo mode, else the admin database. */
  store?: TopicStore;
  /** `false`: no timers, nothing runs on its own (tests call `controls.run`). Default `true`. */
  autoRun?: boolean;
  /** Filled during `setup` with a handle that runs one classification pass. */
  controls?: { run?: () => Promise<void> };
}

export function createAdminTopicsPlugin(
  options: AdminTopicsOptions = {},
): ServerPlugin {
  const now = options.now ?? Date.now;
  return {
    id: 'admin-topics',
    sdkVersion: cspPlugin.sdkVersion,
    optionalRequires: ['admin', 'admin-chats', 'chat'],
    messages: adminTopicsMessages,
    configSchema,
    async setup(ctx: ServerContext) {
      const settings = topicsSettings(ctx.env);
      const { admin } = ctx;
      const log = ctx.app.log;
      if (!admin) {
        log.warn(
          'admin-topics is inactive: the admin plugin is not installed. Nothing is classified.',
        );
        return;
      }

      let store = options.store;
      if (!store && admin.demo) store = createMemoryStore();
      else if (!store && admin.db) {
        await admin.db.migrate('admin-topics', migrations);
        store = createPgStore(admin.db);
      }

      const demoReader = admin.demo ? demoSource(now(), ctx.locale) : undefined;
      // Everything is looked up when needed: admin-chats and the chat engine may differ per request.
      const resolve = (): Source => {
        if (demoReader)
          return {
            ok: true,
            reader: demoReader,
            complete: createFakeModel(ctx.locale),
            demo: true,
          };
        const complete = ctx.chat?.complete?.bind(ctx.chat);
        if (!complete)
          return { ok: false, state: 'not_configured', reason: 'no_provider' };
        if (settings.dailyTokenBudget === undefined)
          return { ok: false, state: 'not_configured', reason: 'no_budget' };
        if (!admin.modules.has('chats'))
          return { ok: false, state: 'not_installed', reason: 'chats_missing' };
        const reader = admin.service<AdminChatsReaderV1>('chats');
        if (!reader)
          return {
            ok: false,
            state: 'not_available',
            reason: 'chats_unavailable',
          };
        if (!reader.contentStored)
          return {
            ok: false,
            state: 'not_available',
            reason: 'content_not_stored',
          };
        return { ok: true, reader, complete, demo: false };
      };

      let runner: Runner | undefined;
      // Without a store (no database, not demo) every route answers 503 and nothing runs.
      const parts = () => {
        if (store && runner) return { store, runner };
        admin.requireDb(MODULE_ID);
        throw new Error('Topic store unavailable');
      };
      await admin.registerModule({
        id: MODULE_ID,
        routes: topicRoutes({ t: ctx.t, parts, now }),
      });
      if (!store) return;
      const active = store;
      // The hub drops unregistered topics; no `authorize`: every admin may subscribe.
      admin.registerTopic(MODULE_ID);

      // Read `admin.publish` at call time: a realtime plugin may replace it later.
      const publish = (payload: Record<string, unknown>) => {
        try {
          void Promise.resolve(admin.publish(MODULE_ID, payload)).catch(
            () => {},
          );
        } catch {
          // Publishing never affects the run.
        }
      };
      const current = createRunner({
        store: active,
        now,
        locale: ctx.locale,
        model: settings.model,
        dailyTokenBudget: settings.dailyTokenBudget,
        resolve,
        publish,
        warn: (message) => log.warn(message),
      });
      runner = current;
      if (options.controls) options.controls.run = () => current.run();

      const purge = async () => {
        try {
          const retentionDays =
            admin.service<AdminChatsReaderV1>('chats')?.retentionDays ??
            DEFAULT_RETENTION_DAYS;
          await active.purge(now(), retentionDays);
        } catch {
          // Retried at the next run.
          log.warn('admin-topics purge failed');
        }
      };
      // Not awaited: a slow database must not delay the start.
      void purge();
      const timers: NodeJS.Timeout[] = [
        setInterval(() => void purge(), PURGE_INTERVAL_MS),
      ];
      if (options.autoRun !== false) {
        // The demo pipeline is in memory and offline: it finishes before the first request.
        if (admin.demo) await current.run();
        else {
          timers.push(setTimeout(() => void current.run(), FIRST_RUN_DELAY_MS));
          timers.push(
            setInterval(
              () => void current.run(),
              settings.intervalMinutes * 60_000,
            ),
          );
        }
      }
      for (const timer of timers) timer.unref();
      ctx.app.addHook('onClose', async () => {
        for (const timer of timers) clearTimeout(timer);
        await current.stop(SHUTDOWN_WAIT_MS);
      });
    },
  };
}

export default createAdminTopicsPlugin();
