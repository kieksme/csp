import type { AdminModule, Translate } from '@kieksme/csp-sdk';
import { isActive, type Runner } from './classify.js';
import { DAY_MS, MIN_COUNT } from './limits.js';
import { parseStatus, parseTrending } from './query.js';
import { iso, type TopicStore } from './store.js';
import { computeTrend } from './trend.js';

/**
 * Read-only routes of the `topics` module (GET only). `parts` may throw
 * `StorageNotConfiguredError`, which the admin plugin answers with 503; it is
 * called first so that this wins over a validation error.
 */
export function topicRoutes(options: {
  t: Translate;
  parts: () => { store: TopicStore; runner: Runner };
  now: () => number;
}) {
  const { t } = options;
  const invalid = () => ({ error: t('admin-topics.error.invalidQuery') });
  return (scope: Parameters<AdminModule['routes']>[0]) => {
    scope.get('/trending', async (request, reply) => {
      const { store, runner } = options.parts();
      const query = parseTrending(request.query);
      if (!query) return reply.code(400).send(invalid());
      const { state, reason } = runner.info();
      // Never numbers when the function is off: "no data" must not read as "0".
      if (!isActive(state))
        return reply
          .code(503)
          .send({ error: t(`admin-topics.error.${reason}`), state, reason });
      const now = options.now();
      const trend = computeTrend(
        await store.rows(now - 2 * DAY_MS, now),
        now,
        query.limit,
      );
      return {
        window: query.window,
        from: iso(trend.from),
        to: iso(trend.to),
        generatedAt: iso(now),
        minCount: MIN_COUNT,
        state,
        unclassified: trend.unclassified,
        items: trend.items,
      };
    });
    scope.get('/status', async (request, reply) => {
      const { runner } = options.parts();
      if (!parseStatus(request.query)) return reply.code(400).send(invalid());
      return runner.status();
    });
  };
}
