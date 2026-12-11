import type { AdminDatabase, AdminMigration } from '@kieksme/csp-sdk';
import { DAY_MS } from './limits.js';
import {
  iso,
  usageCutoffDay,
  type Assignment,
  type TopicRef,
  type TopicStore,
} from './store.js';
import type { TrendRow } from './trend.js';

/** Tables hold no message text, IP address, user agent, header or identity column on purpose. */
export const migrations: AdminMigration[] = [
  {
    version: 1,
    name: 'create topic tables',
    sql: `
CREATE TABLE admin_topics_topics (
  id bigserial PRIMARY KEY,
  key text NOT NULL UNIQUE,
  label text NOT NULL,
  created_at timestamptz NOT NULL
);
CREATE TABLE admin_topics_assignments (
  conversation_id uuid PRIMARY KEY,
  topic_id bigint NULL REFERENCES admin_topics_topics (id),
  started_at timestamptz NOT NULL,
  last_activity_at timestamptz NOT NULL,
  classified_at timestamptz NOT NULL
);
CREATE INDEX admin_topics_assignments_started_idx ON admin_topics_assignments (started_at);
CREATE INDEX admin_topics_assignments_topic_idx ON admin_topics_assignments (topic_id);
CREATE TABLE admin_topics_usage (
  day date PRIMARY KEY,
  tokens bigint NOT NULL
);
`,
  },
];

/** All values reach PostgreSQL as parameters, never as part of the SQL text. */
export function createPgStore(db: AdminDatabase): TopicStore {
  return {
    async topics(): Promise<TopicRef[]> {
      const { rows } = await db.query<TopicRef>(
        'SELECT key, label FROM admin_topics_topics ORDER BY id',
      );
      return rows;
    },
    async assigned(ids) {
      if (!ids.length) return new Set();
      const { rows } = await db.query<{ conversation_id: string }>(
        'SELECT conversation_id FROM admin_topics_assignments WHERE conversation_id = ANY($1::uuid[])',
        [ids],
      );
      return new Set(rows.map((r) => r.conversation_id));
    },
    async save(batch: Assignment[], classifiedAt) {
      await db.transaction(async (tx) => {
        for (const a of batch) {
          if (a.topic)
            await tx.query(
              `INSERT INTO admin_topics_topics (key, label, created_at)
               VALUES ($1, $2, $3::timestamptz) ON CONFLICT (key) DO NOTHING`,
              [a.topic.key, a.topic.label, iso(classifiedAt)],
            );
          await tx.query(
            `INSERT INTO admin_topics_assignments (conversation_id, topic_id, started_at, last_activity_at, classified_at)
             VALUES ($1, (SELECT id FROM admin_topics_topics WHERE key = $2::text), $3::timestamptz, $4::timestamptz, $5::timestamptz)
             ON CONFLICT (conversation_id) DO NOTHING`,
            [
              a.conversationId,
              a.topic?.key ?? null,
              iso(a.startedAt),
              iso(a.lastActivityAt),
              iso(classifiedAt),
            ],
          );
        }
      });
    },
    async rows(from, to): Promise<TrendRow[]> {
      const { rows } = await db.query<{
        label: string | null;
        started_at: Date | string;
      }>(
        `SELECT t.label, a.started_at FROM admin_topics_assignments a
         LEFT JOIN admin_topics_topics t ON t.id = a.topic_id
         WHERE a.started_at > $1::timestamptz AND a.started_at <= $2::timestamptz`,
        [iso(from), iso(to)],
      );
      return rows.map((r) => ({
        label: r.label,
        startedAt: new Date(r.started_at).getTime(),
      }));
    },
    async usage(day) {
      const { rows } = await db.query<{ tokens: string }>(
        'SELECT tokens FROM admin_topics_usage WHERE day = $1::date',
        [day],
      );
      return Number(rows[0]?.tokens ?? 0);
    },
    async addUsage(day, tokens) {
      await db.query(
        `INSERT INTO admin_topics_usage (day, tokens) VALUES ($1::date, $2)
         ON CONFLICT (day) DO UPDATE SET tokens = admin_topics_usage.tokens + EXCLUDED.tokens`,
        [day, tokens],
      );
    },
    async purge(now, retentionDays) {
      await db.transaction(async (tx) => {
        await tx.query(
          'DELETE FROM admin_topics_assignments WHERE last_activity_at < $1::timestamptz',
          [iso(now - retentionDays * DAY_MS)],
        );
        await tx.query(
          `DELETE FROM admin_topics_topics t
           WHERE NOT EXISTS (SELECT 1 FROM admin_topics_assignments a WHERE a.topic_id = t.id)`,
        );
        await tx.query('DELETE FROM admin_topics_usage WHERE day < $1::date', [
          usageCutoffDay(now),
        ]);
      });
    },
  };
}
