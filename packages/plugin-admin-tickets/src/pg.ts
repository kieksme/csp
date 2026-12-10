import type { AdminDatabase, AdminMigration } from '@kieksme/csp-sdk';
import {
  clean,
  dedupe,
  iso,
  retentionCutoff,
  type TicketRow,
  type TicketStore,
} from './store.js';

/** Only these fields are stored: no description, IP address or identity column on purpose. */
export const migrations: AdminMigration[] = [
  {
    version: 1,
    name: 'create ticket events table',
    sql: `
CREATE TABLE admin_tickets_events (
  id bigserial PRIMARY KEY,
  source text NOT NULL,
  external_id text NOT NULL,
  created_at timestamptz NOT NULL,
  first_seen_at timestamptz NOT NULL,
  title text NOT NULL,
  severity integer NULL,
  status text NULL,
  href text NULL,
  UNIQUE (source, external_id)
);
CREATE INDEX admin_tickets_events_created_idx ON admin_tickets_events (created_at DESC, id DESC);
`,
  },
];

type Time = Date | string;
const ms = (value: Time) => new Date(value).getTime();

/** All values reach PostgreSQL as parameters, never as part of the SQL text. */
export function createPgStore(
  db: AdminDatabase,
  options: { retentionDays: number },
): TicketStore {
  return {
    async upsert(events, now) {
      const batch = dedupe(events);
      if (batch.length === 0) return 0;
      // `xmax = 0` is true only for a row this statement inserted, not for an updated one.
      const { rows } = await db.query<{ inserted: boolean }>(
        `INSERT INTO admin_tickets_events (source, external_id, created_at, first_seen_at, title, severity, status, href)
         SELECT s, x, c::timestamptz, $1::timestamptz, t, v, a, h
         FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::integer[], $7::text[], $8::text[]) AS u(s, x, c, t, v, a, h)
         ON CONFLICT (source, external_id) DO UPDATE SET
           title = EXCLUDED.title, severity = EXCLUDED.severity,
           status = EXCLUDED.status, href = EXCLUDED.href
         RETURNING (xmax = 0) AS inserted`,
        [
          iso(now),
          batch.map((e) => e.source),
          batch.map((e) => clean(e.externalId)),
          batch.map((e) => iso(e.createdAt)),
          batch.map((e) => clean(e.title)),
          batch.map((e) => e.severity ?? null),
          batch.map((e) => (e.status === undefined ? null : clean(e.status))),
          batch.map((e) => e.href ?? null),
        ],
      );
      return rows.filter((r) => r.inserted).length;
    },

    async count(sources, from, to) {
      const counts = new Map<string, number>();
      if (sources.length === 0) return counts;
      const { rows } = await db.query<{ source: string; count: number }>(
        `SELECT source, count(*)::int AS count FROM admin_tickets_events
         WHERE source = ANY($1::text[]) AND created_at >= $2::timestamptz AND created_at < $3::timestamptz
         GROUP BY source`,
        [sources, iso(from), iso(to)],
      );
      for (const r of rows) counts.set(r.source, r.count);
      return counts;
    },

    async buckets(sources, from, to, bucketMs) {
      const counts = new Map<number, number>();
      if (sources.length === 0) return counts;
      const { rows } = await db.query<{ bucket: string; count: number }>(
        `SELECT floor(extract(epoch FROM created_at) / $4::numeric)::bigint AS bucket, count(*)::int AS count
         FROM admin_tickets_events
         WHERE source = ANY($1::text[]) AND created_at >= $2::timestamptz AND created_at < $3::timestamptz
         GROUP BY 1`,
        [sources, iso(from), iso(to), bucketMs / 1000],
      );
      for (const r of rows) counts.set(Number(r.bucket) * bucketMs, r.count);
      return counts;
    },

    async list(query) {
      if (query.sources.length === 0) return { items: [], next: null };
      const params: unknown[] = [];
      const bind = (value: unknown) => `$${params.push(value)}`;
      const where = [`source = ANY(${bind(query.sources)}::text[])`];
      if (query.after)
        where.push(
          `(created_at, id) < (${bind(iso(query.after.at))}::timestamptz, ${bind(query.after.id)}::bigint)`,
        );
      const { rows } = await db.query<{
        id: string;
        source: string;
        created_at: Time;
        title: string;
        severity: number | null;
        status: string | null;
        href: string | null;
      }>(
        `SELECT id, source, created_at, title, severity, status, href
         FROM admin_tickets_events WHERE ${where.join(' AND ')}
         ORDER BY created_at DESC, id DESC LIMIT ${bind(query.limit)}`,
        params,
      );
      const items: TicketRow[] = rows.map((r) => ({
        id: Number(r.id),
        source: r.source,
        createdAt: ms(r.created_at),
        title: r.title,
        ...(r.severity !== null ? { severity: r.severity } : {}),
        ...(r.status !== null ? { status: r.status } : {}),
        ...(r.href !== null ? { href: r.href } : {}),
      }));
      const last = items.at(-1);
      return {
        items,
        next:
          last && items.length === query.limit
            ? { at: last.createdAt, id: last.id }
            : null,
      };
    },

    async purge(now) {
      await db.query(
        'DELETE FROM admin_tickets_events WHERE created_at < $1::timestamptz',
        [iso(retentionCutoff(now, options.retentionDays))],
      );
    },
  };
}
