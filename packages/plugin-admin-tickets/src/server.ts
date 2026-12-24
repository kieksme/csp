import { cspPlugin } from '../package.json';
import type { ServerContext, ServerPlugin } from '@kieksme/csp-sdk';
import { adminTicketsMessages } from './messages.js';
import { configSchema, ticketsSettings } from './config.js';
import { createMemoryStore } from './memory.js';
import { createPgStore, migrations } from './pg.js';
import {
  FETCH_TIMEOUT_MS,
  POLL_INTERVAL_MS,
  createPoller,
  type Poller,
} from './poller.js';
import { demoProvider } from './seed.js';
import { ticketRoutes } from './routes.js';
import type { TicketStore } from './store.js';

export { configSchema } from './config.js';
export { safeTicketHref } from './href.js';

const MODULE_ID = 'tickets';
const PURGE_INTERVAL_MS = 3_600_000;

export interface AdminTicketsOptions {
  /** Clock for the poller, statistics and the purge; tests inject their own. */
  now?: () => number;
  /** Timeout of one provider call; tests shorten it. */
  timeoutMs?: number;
}

export function createAdminTicketsPlugin(
  options: AdminTicketsOptions = {},
): ServerPlugin & { poll(): Promise<void> } {
  const now = options.now ?? Date.now;
  let poller: Poller | undefined;
  return {
    id: 'admin-tickets',
    sdkVersion: cspPlugin.sdkVersion,
    requires: ['admin'],
    messages: adminTicketsMessages,
    configSchema,
    /** Runs one polling cycle now; without a store it does nothing. */
    poll: () => poller?.run() ?? Promise.resolve(),
    async setup(ctx: ServerContext) {
      const settings = ticketsSettings(ctx.env);
      const { admin } = ctx;
      const log = ctx.app.log;
      if (!admin) {
        log.warn(
          'admin-tickets is inactive: the admin plugin is not installed. No tickets are counted.',
        );
        return;
      }

      let store: TicketStore | undefined;
      if (admin.demo) store = createMemoryStore(settings);
      else if (admin.db) {
        await admin.db.migrate('admin-tickets', migrations);
        store = createPgStore(admin.db, settings);
      }

      // Without a store (no database, not demo) every route answers 503 and nothing is polled.
      const needStore = (): TicketStore => {
        if (store) return store;
        admin.requireDb(MODULE_ID);
        throw new Error('Ticket store unavailable');
      };
      const active = store;
      const current = active
        ? createPoller({
            store: () => active,
            now,
            retentionDays: settings.retentionDays,
            timeoutMs: options.timeoutMs ?? FETCH_TIMEOUT_MS,
            warn: (message) => log.warn(message),
            // Read `admin.publish` at call time: a realtime plugin may replace it later.
            onIngested: (count, at) => {
              try {
                void Promise.resolve(
                  admin.publish(MODULE_ID, { type: 'ingested', count, at }),
                ).catch(() => {});
              } catch {
                // Publishing never affects counting.
              }
            },
          })
        : undefined;
      poller = current;
      if (current) {
        ctx.capabilities.provide('ticket-registry', current.registry);
        if (admin.demo)
          current.registry.registerProvider(demoProvider(ctx.t, now()));
      }
      await admin.registerModule({
        id: MODULE_ID,
        routes: ticketRoutes({
          t: ctx.t,
          store: needStore,
          sources: () => current?.status() ?? [],
          now,
        }),
      });
      if (!active || !current) return;
      // The hub drops unregistered topics; no `authorize`: every admin may subscribe.
      admin.registerTopic(MODULE_ID);

      const purge = async () => {
        try {
          await active.purge(now());
        } catch {
          // Retried at the next run.
          log.warn('admin-tickets purge failed');
        }
      };
      let timers: NodeJS.Timeout[] = [];
      // Not awaited: a slow provider or database must not delay the start.
      ctx.app.addHook('onReady', async () => {
        current.markStarted();
        void current.run();
        void purge();
        timers = [
          setInterval(() => void current.run(), POLL_INTERVAL_MS),
          setInterval(() => void purge(), PURGE_INTERVAL_MS),
        ];
        for (const timer of timers) timer.unref();
      });
      ctx.app.addHook('onClose', async () => {
        for (const timer of timers) clearInterval(timer);
      });
    },
  };
}

export default createAdminTicketsPlugin();
