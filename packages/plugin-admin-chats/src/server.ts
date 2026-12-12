import { cspPlugin } from '../package.json';
import type {
  AdminChatsReaderV1,
  ChatFinishedEvent,
  ServerContext,
  ServerPlugin,
} from '@kieksme/csp-sdk';
import { adminChatsMessages } from './messages.js';
import { chatsSettings, configSchema } from './config.js';
import { createMemoryStore } from './memory.js';
import { createPgStore, migrations } from './pg.js';
import { demoSeed } from './seed.js';
import { chatRoutes } from './routes.js';
import type { ChatStore } from './store.js';

export { configSchema } from './config.js';

const MODULE_ID = 'chats';
const MAX_PENDING_WRITES = 200;
const PURGE_INTERVAL_MS = 3_600_000;
const SHUTDOWN_WAIT_MS = 5000;

export interface AdminChatsOptions {
  /** Clock for the seed, statistics and the purge; tests inject their own. */
  now?: () => number;
}

export function createAdminChatsPlugin(
  options: AdminChatsOptions = {},
): ServerPlugin {
  const now = options.now ?? Date.now;
  return {
    id: 'admin-chats',
    sdkVersion: cspPlugin.sdkVersion,
    requires: ['chat'],
    optionalRequires: ['admin'],
    messages: adminChatsMessages,
    configSchema,
    async setup(ctx: ServerContext) {
      const settings = chatsSettings(ctx.env);
      const { admin, chat } = ctx;
      const log = ctx.app.log;
      if (!admin) {
        log.warn(
          'admin-chats is inactive: the admin plugin is not installed. Nothing is recorded.',
        );
        return;
      }
      if (!chat?.observe) {
        log.warn(
          'admin-chats is inactive: the chat engine cannot be observed. Nothing is recorded.',
        );
        return;
      }

      let store: ChatStore | undefined;
      if (admin.demo) {
        // The demo token is public: live content is never kept, only the seed is shown.
        const memory = createMemoryStore({
          storeContent: false,
          retentionDays: settings.retentionDays,
        });
        memory.seed(demoSeed(now()));
        store = memory;
      } else if (admin.db) {
        await admin.db.migrate('admin-chats', migrations);
        store = createPgStore(admin.db, settings);
      }

      // Narrow read interface for classification plugins (admin-topics); no table access.
      const current = store;
      if (current) {
        const reader: AdminChatsReaderV1 = {
          version: 1,
          contentStored: !admin.demo && settings.storeContent,
          retentionDays: settings.retentionDays,
          listForClassification: (query) =>
            current.listForClassification(query),
        };
        admin.provideService('chats', reader);
      }

      // Without a store (no database, not demo) every route answers 503 and nothing is observed.
      const needStore = (): ChatStore => {
        if (store) return store;
        admin.requireDb(MODULE_ID);
        throw new Error('Chat store unavailable');
      };
      await admin.registerModule({
        id: MODULE_ID,
        routes: chatRoutes({
          t: ctx.t,
          store: needStore,
          now,
          pollSeconds: settings.pollSeconds,
        }),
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
          // Publishing never affects recording.
        }
      };

      // Writes never block or fail the chat: bounded queue, one write at a time.
      const queue: ChatFinishedEvent[] = [];
      let draining: Promise<void> | undefined;
      const drain = async () => {
        for (let event = queue.shift(); event; event = queue.shift()) {
          try {
            await active.record(event);
          } catch {
            // No content, connection details or SQL parameters in the log.
            log.warn('admin-chats could not record a chat request');
            continue;
          }
          publish({
            type: 'finished',
            conversationId: event.conversationId,
            requestId: event.requestId,
            at: event.at,
            result: event.result,
            durationMs: event.durationMs,
            provider: event.provider,
          });
        }
        draining = undefined;
      };
      const unsubscribe = chat.observe((event) => {
        if (event.type === 'request')
          return publish({
            type: 'request',
            conversationId: event.conversationId,
            requestId: event.requestId,
            at: event.at,
          });
        if (queue.length >= MAX_PENDING_WRITES)
          return log.warn(
            'admin-chats write queue is full, a request was not recorded',
          );
        queue.push(event);
        draining ??= drain();
      });

      const purge = async () => {
        try {
          await active.purge(now());
        } catch {
          // Retried at the next run.
          log.warn('admin-chats purge failed');
        }
      };
      // Not awaited: a slow database must not delay the start.
      void purge();
      const timer = setInterval(() => void purge(), PURGE_INTERVAL_MS);
      timer.unref();
      ctx.app.addHook('onClose', async () => {
        clearInterval(timer);
        unsubscribe();
        // Give pending writes a moment, but never block the shutdown.
        await Promise.race([
          draining,
          new Promise((resolve) =>
            setTimeout(resolve, SHUTDOWN_WAIT_MS).unref(),
          ),
        ]);
      });
    },
  };
}

export default createAdminChatsPlugin();
