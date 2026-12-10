import type { AdminModule, Translate } from '@kieksme/csp-sdk';
import { encodeCursor, parseList, parseSeries, parseSummary } from './query.js';
import type { SourceStatus } from './poller.js';
import {
  BUCKET_MS,
  WINDOW_MS,
  assembleBuckets,
  iso,
  type TicketStore,
} from './store.js';

/**
 * Read-only routes of the `tickets` module (GET only). `store` may throw
 * `StorageNotConfiguredError`, which the admin plugin answers with 503; it is
 * called first so that this wins over a validation error. `sources` is read
 * per request because providers register after the routes exist.
 */
export function ticketRoutes(options: {
  t: Translate;
  store: () => TicketStore;
  sources: () => SourceStatus[];
  now: () => number;
}) {
  const { t } = options;
  const invalid = () => ({ error: t('admin-tickets.error.invalidQuery') });
  return (scope: Parameters<AdminModule['routes']>[0]) => {
    scope.get('/summary', async (request, reply) => {
      const store = options.store();
      const window = parseSummary(request.query);
      if (!window) return reply.code(400).send(invalid());
      const sources = options.sources();
      const ids = sources.map((s) => s.id);
      const to = options.now();
      const from = to - WINDOW_MS[window];
      const [current, previous] = await Promise.all([
        store.count(ids, from, to + 1),
        store.count(ids, from - WINDOW_MS[window], from),
      ]);
      const perSource = sources.map((s) => ({
        id: s.id,
        name: s.name,
        count: current.get(s.id) ?? 0,
        previousCount: previous.get(s.id) ?? 0,
        state: s.state,
        lastSuccessAt: s.lastSuccessAt === null ? null : iso(s.lastSuccessAt),
      }));
      const sum = (key: 'count' | 'previousCount') =>
        perSource.reduce((total, s) => total + s[key], 0);
      return {
        window,
        from: iso(from),
        to: iso(to),
        configured: sources.length > 0,
        partial: sources.some((s) => s.state !== 'ok'),
        total: sum('count'),
        previousTotal: sum('previousCount'),
        sources: perSource,
      };
    });
    scope.get('/series', async (request, reply) => {
      const store = options.store();
      const query = parseSeries(request.query);
      if (!query) return reply.code(400).send(invalid());
      const sources = options.sources();
      const to = options.now();
      const from = to - WINDOW_MS[query.window];
      const bucketMs = BUCKET_MS[query.bucket];
      const counted = await store.buckets(
        sources.map((s) => s.id),
        from,
        to + 1,
        bucketMs,
      );
      return {
        window: query.window,
        bucket: query.bucket,
        from: iso(from),
        to: iso(to),
        partial: sources.some((s) => s.state !== 'ok'),
        buckets: assembleBuckets(from, to + 1, bucketMs, counted).map((b) => ({
          start: iso(b.start),
          count: b.count,
        })),
      };
    });
    scope.get('/', async (request, reply) => {
      const store = options.store();
      const query = parseList(request.query);
      if (!query) return reply.code(400).send(invalid());
      const sources = options.sources();
      const names = new Map(sources.map((s) => [s.id, s.name]));
      const { items, next } = await store.list({
        ...query,
        sources: sources.map((s) => s.id),
      });
      return {
        items: items.map((i) => ({
          id: i.id,
          source: i.source,
          sourceName: names.get(i.source) ?? i.source,
          createdAt: iso(i.createdAt),
          title: i.title,
          ...(i.severity !== undefined ? { severity: i.severity } : {}),
          ...(i.status !== undefined ? { status: i.status } : {}),
          ...(i.href !== undefined ? { href: i.href } : {}),
        })),
        nextCursor: next ? encodeCursor(next) : null,
      };
    });
  };
}
