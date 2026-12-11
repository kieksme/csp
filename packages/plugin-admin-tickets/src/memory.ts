import {
  dedupe,
  retentionCutoff,
  type ListQuery,
  type TicketRecord,
  type TicketRow,
  type TicketStore,
} from './store.js';

export const MAX_TICKETS = 10_000;

interface Entry extends TicketRecord {
  id: number;
  firstSeenAt: number;
}

/**
 * Bounded in-memory store for the demo: at most `MAX_TICKETS` tickets, the
 * oldest by creation time are evicted first.
 */
export function createMemoryStore(options: {
  retentionDays: number;
}): TicketStore {
  const entries = new Map<string, Entry>();
  let nextId = 1;
  const key = (e: Pick<TicketRecord, 'source' | 'externalId'>) =>
    `${e.source}\u0000${e.externalId}`;
  const visible = (sources: string[]) => {
    const allowed = new Set(sources);
    return [...entries.values()].filter((e) => allowed.has(e.source));
  };
  const evict = () => {
    while (entries.size > MAX_TICKETS) {
      let oldest: Entry | undefined;
      for (const e of entries.values())
        if (!oldest || e.createdAt < oldest.createdAt) oldest = e;
      entries.delete(key(oldest!));
    }
  };
  const row = (e: Entry): TicketRow => ({
    id: e.id,
    source: e.source,
    createdAt: e.createdAt,
    title: e.title,
    ...(e.severity !== undefined ? { severity: e.severity } : {}),
    ...(e.status !== undefined ? { status: e.status } : {}),
    ...(e.href !== undefined ? { href: e.href } : {}),
  });
  return {
    async upsert(events, now) {
      let added = 0;
      for (const event of dedupe(events)) {
        const known = entries.get(key(event));
        if (known) {
          // The first sighting stays: only what can change later is updated.
          known.title = event.title;
          known.severity = event.severity;
          known.status = event.status;
          known.href = event.href;
          continue;
        }
        entries.set(key(event), { ...event, id: nextId++, firstSeenAt: now });
        added++;
      }
      evict();
      return added;
    },
    async count(sources, from, to) {
      const counts = new Map<string, number>();
      for (const e of visible(sources))
        if (e.createdAt >= from && e.createdAt < to)
          counts.set(e.source, (counts.get(e.source) ?? 0) + 1);
      return counts;
    },
    async buckets(sources, from, to, bucketMs) {
      const counts = new Map<number, number>();
      for (const e of visible(sources))
        if (e.createdAt >= from && e.createdAt < to) {
          const start = Math.floor(e.createdAt / bucketMs) * bucketMs;
          counts.set(start, (counts.get(start) ?? 0) + 1);
        }
      return counts;
    },
    async list(query: ListQuery) {
      const items = visible(query.sources)
        .sort((a, b) => b.createdAt - a.createdAt || b.id - a.id)
        .filter(
          (e) =>
            !query.after ||
            e.createdAt < query.after.at ||
            (e.createdAt === query.after.at && e.id < query.after.id),
        )
        .slice(0, query.limit);
      const last = items.at(-1);
      return {
        items: items.map(row),
        next:
          last && items.length === query.limit
            ? { at: last.createdAt, id: last.id }
            : null,
      };
    },
    async purge(now) {
      const cutoff = retentionCutoff(now, options.retentionDays);
      for (const [k, e] of [...entries])
        if (e.createdAt < cutoff) entries.delete(k);
    },
  };
}
