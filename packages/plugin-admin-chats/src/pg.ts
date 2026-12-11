import type {
  AdminDatabase,
  AdminMigration,
  ChatFinishedEvent,
} from '@kieksme/csp-sdk';
import {
  CLASSIFICATION_MESSAGES,
  CLASSIFICATION_MESSAGE_CHARS,
  DETAIL_LIMIT,
  MAX_ANSWER_CHARS,
  PREVIEW_CHARS,
  WINDOW_MS,
  assembleStats,
  clean,
  iso,
  retentionCutoff,
  type ChatListItem,
  type ChatResult,
  type ChatStore,
  type ChatSource,
  type ClassificationPage,
  type ClassificationQuery,
  type ListQuery,
  type StatsWindow,
} from './store.js';

/** Tables carry no IP address, user agent, header or identity column on purpose. */
export const migrations: AdminMigration[] = [
  {
    version: 1,
    name: 'create chat tables',
    sql: `
CREATE TABLE admin_chats_conversations (
  id uuid PRIMARY KEY,
  source text NOT NULL,
  status text NOT NULL,
  started_at timestamptz NOT NULL,
  last_activity_at timestamptz NOT NULL
);
CREATE TABLE admin_chats_messages (
  id bigserial PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES admin_chats_conversations (id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  role text NOT NULL,
  content text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE admin_chats_events (
  request_id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES admin_chats_conversations (id) ON DELETE CASCADE,
  at timestamptz NOT NULL,
  result text NOT NULL,
  duration_ms integer NOT NULL,
  provider text NOT NULL,
  responder_role text NULL,
  source_ids text[] NOT NULL
);
CREATE INDEX admin_chats_conversations_activity_idx ON admin_chats_conversations (last_activity_at DESC, id DESC);
CREATE INDEX admin_chats_events_at_idx ON admin_chats_events (at);
CREATE INDEX admin_chats_events_conversation_idx ON admin_chats_events (conversation_id);
CREATE INDEX admin_chats_messages_conversation_idx ON admin_chats_messages (conversation_id, created_at);
`,
  },
];

type Time = Date | string;
const ms = (value: Time) => new Date(value).getTime();
const MAX_INT = 2_147_483_647;

/** `%`, `_` and `\` lose their meaning in an `ILIKE` pattern. */
export const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

/** All values reach PostgreSQL as parameters, never as part of the SQL text. */
export function createPgStore(
  db: AdminDatabase,
  options: { storeContent: boolean; retentionDays: number },
): ChatStore {
  return {
    async record(event: ChatFinishedEvent) {
      await db.transaction(async (tx) => {
        const id = event.conversationId.toLowerCase();
        await tx.query(
          `INSERT INTO admin_chats_conversations (id, source, status, started_at, last_activity_at)
           VALUES ($1, 'ai', $2, $3::timestamptz, $4::timestamptz)
           ON CONFLICT (id) DO UPDATE SET
             status = CASE WHEN EXCLUDED.last_activity_at >= admin_chats_conversations.last_activity_at
                           THEN EXCLUDED.status ELSE admin_chats_conversations.status END,
             started_at = LEAST(admin_chats_conversations.started_at, EXCLUDED.started_at),
             last_activity_at = GREATEST(admin_chats_conversations.last_activity_at, EXCLUDED.last_activity_at)`,
          [id, event.result, iso(event.startedAt), iso(event.at)],
        );
        const inserted = await tx.query(
          `INSERT INTO admin_chats_events (request_id, conversation_id, at, result, duration_ms, provider, responder_role, source_ids)
           VALUES ($1, $2, $3::timestamptz, $4, $5, $6, $7, $8)
           ON CONFLICT (request_id) DO NOTHING`,
          [
            event.requestId,
            id,
            iso(event.at),
            event.result,
            Math.min(Math.max(Math.round(event.durationMs), 0), MAX_INT),
            event.provider,
            event.responderRole,
            event.sourceIds.map(clean),
          ],
        );
        // A repeated event neither counts twice nor stores its messages twice.
        if (!inserted.rowCount || !options.storeContent) return;
        await tx.query(
          `INSERT INTO admin_chats_messages (conversation_id, request_id, role, content, created_at)
           VALUES ($1, $2, 'user', $3, $4::timestamptz)`,
          [id, event.requestId, clean(event.message), iso(event.startedAt)],
        );
        if (event.result === 'ok' && event.answer)
          await tx.query(
            `INSERT INTO admin_chats_messages (conversation_id, request_id, role, content, created_at)
             VALUES ($1, $2, 'assistant', $3, $4::timestamptz)`,
            [
              id,
              event.requestId,
              clean(event.answer.slice(0, MAX_ANSWER_CHARS)),
              iso(event.at),
            ],
          );
      });
    },

    async list(query: ListQuery) {
      // Content is not stored, so there is nothing to search.
      if (query.q !== undefined && !options.storeContent)
        return { items: [], next: null };
      const params: unknown[] = [];
      const bind = (value: unknown) => `$${params.push(value)}`;
      const where: string[] = [];
      if (query.status) where.push(`c.status = ${bind(query.status)}`);
      if (query.source) where.push(`c.source = ${bind(query.source)}`);
      if (query.from !== undefined)
        where.push(
          `c.last_activity_at >= ${bind(iso(query.from))}::timestamptz`,
        );
      if (query.to !== undefined)
        where.push(`c.last_activity_at <= ${bind(iso(query.to))}::timestamptz`);
      if (query.q !== undefined)
        where.push(
          `EXISTS (SELECT 1 FROM admin_chats_messages m WHERE m.conversation_id = c.id AND m.content ILIKE ${bind(`%${escapeLike(query.q)}%`)})`,
        );
      if (query.after)
        where.push(
          `(c.last_activity_at, c.id) < (${bind(iso(query.after.at))}::timestamptz, ${bind(query.after.id)}::uuid)`,
        );
      const { rows } = await db.query<{
        id: string;
        source: ChatSource;
        status: ChatResult;
        started_at: Time;
        last_activity_at: Time;
        request_count: number;
        error_count: number;
        preview: string | null;
      }>(
        `SELECT c.id, c.source, c.status, c.started_at, c.last_activity_at,
           (SELECT count(*)::int FROM admin_chats_events e WHERE e.conversation_id = c.id) AS request_count,
           (SELECT count(*)::int FROM admin_chats_events e WHERE e.conversation_id = c.id AND e.result = 'error') AS error_count,
           (SELECT left(m.content, ${PREVIEW_CHARS}) FROM admin_chats_messages m
              WHERE m.conversation_id = c.id AND m.role = 'user'
              ORDER BY m.created_at, m.id LIMIT 1) AS preview
         FROM admin_chats_conversations c
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY c.last_activity_at DESC, c.id DESC
         LIMIT ${bind(query.limit)}`,
        params,
      );
      const items: ChatListItem[] = rows.map((r) => ({
        id: r.id,
        source: r.source,
        status: r.status,
        startedAt: iso(r.started_at),
        lastActivityAt: iso(r.last_activity_at),
        requestCount: r.request_count,
        errorCount: r.error_count,
        preview: r.preview,
      }));
      const last = rows.at(-1);
      return {
        items,
        next:
          last && rows.length === query.limit
            ? { at: ms(last.last_activity_at), id: last.id }
            : null,
      };
    },

    async detail(id) {
      const conversation = await db.query<{
        id: string;
        source: ChatSource;
        status: ChatResult;
        started_at: Time;
        last_activity_at: Time;
      }>(
        'SELECT id, source, status, started_at, last_activity_at FROM admin_chats_conversations WHERE id = $1',
        [id.toLowerCase()],
      );
      const c = conversation.rows[0];
      if (!c) return null;
      const messages = await db.query<{
        id: string;
        request_id: string;
        role: 'user' | 'assistant';
        content: string;
        created_at: Time;
      }>(
        `SELECT id, request_id, role, content, created_at FROM admin_chats_messages
         WHERE conversation_id = $1 ORDER BY created_at, id LIMIT ${DETAIL_LIMIT}`,
        [c.id],
      );
      const events = await db.query<{
        request_id: string;
        at: Time;
        result: ChatResult;
        duration_ms: number;
        provider: string;
        responder_role: string | null;
        source_ids: string[];
      }>(
        `SELECT request_id, at, result, duration_ms, provider, responder_role, source_ids
         FROM admin_chats_events WHERE conversation_id = $1 ORDER BY at, request_id LIMIT ${DETAIL_LIMIT}`,
        [c.id],
      );
      return {
        id: c.id,
        source: c.source,
        status: c.status,
        startedAt: iso(c.started_at),
        lastActivityAt: iso(c.last_activity_at),
        contentStored: options.storeContent,
        messages: messages.rows.map((m) => ({
          id: Number(m.id),
          requestId: m.request_id,
          role: m.role,
          content: m.content,
          createdAt: iso(m.created_at),
        })),
        events: events.rows.map((e) => ({
          requestId: e.request_id,
          at: iso(e.at),
          result: e.result,
          durationMs: e.duration_ms,
          provider: e.provider,
          responderRole: e.responder_role,
          sourceIds: e.source_ids,
        })),
      };
    },

    async stats(window: StatsWindow, now: number) {
      const range = [iso(now - WINDOW_MS[window]), iso(now)];
      const totals = await db.query<{
        conversations: number;
        requests: number;
        errors: number;
        aborted: number;
      }>(
        `SELECT count(DISTINCT conversation_id)::int AS conversations,
                count(*)::int AS requests,
                (count(*) FILTER (WHERE result = 'error'))::int AS errors,
                (count(*) FILTER (WHERE result = 'aborted'))::int AS aborted
         FROM admin_chats_events WHERE at >= $1::timestamptz AND at <= $2::timestamptz`,
        range,
      );
      const hours = await db.query<{
        hour: string;
        requests: number;
        errors: number;
      }>(
        `SELECT floor(extract(epoch FROM at) / 3600)::bigint AS hour,
                count(*)::int AS requests,
                (count(*) FILTER (WHERE result = 'error'))::int AS errors
         FROM admin_chats_events WHERE at >= $1::timestamptz AND at <= $2::timestamptz
         GROUP BY 1`,
        range,
      );
      return assembleStats(
        window,
        now,
        totals.rows[0],
        hours.rows.map((h) => ({ ...h, hour: Number(h.hour) })),
      );
    },

    async listForClassification(
      query: ClassificationQuery,
    ): Promise<ClassificationPage> {
      if (!options.storeContent) return { items: [], next: null };
      const params: unknown[] = [
        iso(query.lastActivityFrom),
        iso(query.lastActivityTo),
      ];
      const bind = (value: unknown) => `$${params.push(value)}`;
      const after = query.after
        ? `AND (c.last_activity_at, c.id) > (${bind(iso(query.after.at))}::timestamptz, ${bind(query.after.id)}::uuid)`
        : '';
      const page = await db.query<{
        id: string;
        started_at: Time;
        last_activity_at: Time;
      }>(
        `SELECT c.id, c.started_at, c.last_activity_at FROM admin_chats_conversations c
         WHERE c.last_activity_at >= $1::timestamptz AND c.last_activity_at <= $2::timestamptz ${after}
           AND EXISTS (SELECT 1 FROM admin_chats_messages m WHERE m.conversation_id = c.id AND m.role = 'user')
         ORDER BY c.last_activity_at, c.id
         LIMIT ${bind(query.limit)}`,
        params,
      );
      if (!page.rows.length) return { items: [], next: null };
      const messages = await db.query<{
        conversation_id: string;
        content: string;
      }>(
        `SELECT conversation_id, content FROM (
           SELECT m.conversation_id, left(m.content, ${CLASSIFICATION_MESSAGE_CHARS}) AS content, m.created_at, m.id,
             row_number() OVER (PARTITION BY m.conversation_id ORDER BY m.created_at, m.id) AS n
           FROM admin_chats_messages m
           WHERE m.conversation_id = ANY($1::uuid[]) AND m.role = 'user'
         ) x WHERE n <= ${CLASSIFICATION_MESSAGES} ORDER BY conversation_id, n`,
        [page.rows.map((r) => r.id)],
      );
      const byConversation = new Map<string, string[]>();
      for (const m of messages.rows)
        byConversation.set(m.conversation_id, [
          ...(byConversation.get(m.conversation_id) ?? []),
          m.content,
        ]);
      const items = page.rows.map((r) => ({
        id: r.id,
        startedAt: ms(r.started_at),
        lastActivityAt: ms(r.last_activity_at),
        userMessages: byConversation.get(r.id) ?? [],
      }));
      const last = items.at(-1);
      return {
        items: items.filter((i) => i.userMessages.length > 0),
        next:
          last && items.length === query.limit
            ? { at: last.lastActivityAt, id: last.id }
            : null,
      };
    },

    async purge(now) {
      const cutoff = iso(retentionCutoff(now, options.retentionDays));
      await db.transaction(async (tx) => {
        await tx.query(
          'DELETE FROM admin_chats_messages WHERE created_at < $1::timestamptz',
          [cutoff],
        );
        await tx.query(
          'DELETE FROM admin_chats_events WHERE at < $1::timestamptz',
          [cutoff],
        );
        await tx.query(
          'DELETE FROM admin_chats_conversations WHERE last_activity_at < $1::timestamptz',
          [cutoff],
        );
      });
    },
  };
}
