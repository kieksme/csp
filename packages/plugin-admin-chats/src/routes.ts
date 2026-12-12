import type { AdminModule, Translate } from '@kieksme/csp-sdk';
import {
  encodeCursor,
  parseId,
  parseList,
  parseNoQuery,
  parseStats,
} from './query.js';
import type { ChatStore } from './store.js';

/**
 * Read-only routes of the `chats` module (GET only). `store` may throw
 * `StorageNotConfiguredError`, which the admin plugin answers with 503; it is
 * called first so that this wins over a validation error.
 */
export function chatRoutes(options: {
  t: Translate;
  store: () => ChatStore;
  now: () => number;
  /** Polling interval of the browser view without a live connection. */
  pollSeconds: number;
}) {
  const { t } = options;
  const invalid = () => ({ error: t('admin-chats.error.invalidQuery') });
  return (scope: Parameters<AdminModule['routes']>[0]) => {
    scope.get('/', async (request, reply) => {
      const store = options.store();
      const query = parseList(request.query);
      if (!query) return reply.code(400).send(invalid());
      const { items, next } = await store.list(query);
      return { items, nextCursor: next ? encodeCursor(next) : null };
    });
    // Configuration for the view; no store access, so it also answers without a database.
    scope.get('/settings', async (request, reply) => {
      if (!parseNoQuery(request.query)) return reply.code(400).send(invalid());
      return { pollIntervalSeconds: options.pollSeconds };
    });
    scope.get('/stats', async (request, reply) => {
      const store = options.store();
      const window = parseStats(request.query);
      if (!window) return reply.code(400).send(invalid());
      return store.stats(window, options.now());
    });
    scope.get('/:id', async (request, reply) => {
      const store = options.store();
      const id = parseId((request.params as { id: string }).id);
      if (!id) return reply.code(400).send(invalid());
      const detail = await store.detail(id);
      if (!detail)
        return reply.code(404).send({ error: t('admin-chats.error.notFound') });
      return detail;
    });
  };
}
