export type TicketWindow = '24h' | '7d' | '30d';
export type TicketBucket = '1h' | '1d';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
export const WINDOW_MS: Record<TicketWindow, number> = {
  '24h': DAY_MS,
  '7d': 7 * DAY_MS,
  '30d': 30 * DAY_MS,
};
export const BUCKET_MS: Record<TicketBucket, number> = {
  '1h': HOUR_MS,
  '1d': DAY_MS,
};

/** A validated ticket as the poller hands it to the store. */
export interface TicketRecord {
  source: string;
  externalId: string;
  /** Epoch ms of the creation in the source. */
  createdAt: number;
  title: string;
  severity?: number;
  status?: string;
  href?: string;
}
export interface TicketRow {
  id: number;
  source: string;
  createdAt: number;
  title: string;
  severity?: number;
  status?: string;
  href?: string;
}
export interface ListQuery {
  /** Only rows of these sources are read; rows of unregistered sources stay hidden. */
  sources: string[];
  limit: number;
  /** Position after which the next page starts. */
  after?: { at: number; id: number };
}
export interface TicketPage {
  items: TicketRow[];
  /** Last item of a full page; the route turns it into the opaque cursor. */
  next: { at: number; id: number } | null;
}

/** Storage of counted tickets; the memory and the PostgreSQL store behave the same. */
export interface TicketStore {
  /**
   * Counts each (`source`, `externalId`) once: a known ticket keeps `createdAt`
   * and the first sighting and only updates title, status, severity and link.
   * Returns the number of tickets that were new.
   */
  upsert(events: TicketRecord[], now: number): Promise<number>;
  /** Tickets per source with `from <= createdAt < to`; sources without tickets are absent. */
  count(
    sources: string[],
    from: number,
    to: number,
  ): Promise<Map<string, number>>;
  /** Tickets with `from <= createdAt < to` per UTC bucket; the key is the bucket start (epoch ms). */
  buckets(
    sources: string[],
    from: number,
    to: number,
    bucketMs: number,
  ): Promise<Map<number, number>>;
  list(query: ListQuery): Promise<TicketPage>;
  /** Deletes everything created before `now - retentionDays`, whatever the source. */
  purge(now: number): Promise<void>;
}

export const iso = (value: Date | string | number) =>
  new Date(value).toISOString();
export const retentionCutoff = (now: number, retentionDays: number) =>
  now - retentionDays * DAY_MS;

/** Characters that PostgreSQL text cannot hold. */
export const clean = (text: string) => text.replaceAll('\u0000', '');

/** One record per (`source`, `externalId`); the last one wins, so a batch never hits one row twice. */
export function dedupe(events: TicketRecord[]): TicketRecord[] {
  const byKey = new Map<string, TicketRecord>();
  for (const e of events) byKey.set(`${e.source}\u0000${e.externalId}`, e);
  return [...byKey.values()];
}

/** One entry per UTC bucket the range `[from, to)` touches, zeros included. */
export function assembleBuckets(
  from: number,
  to: number,
  bucketMs: number,
  counted: Map<number, number>,
): { start: number; count: number }[] {
  const buckets: { start: number; count: number }[] = [];
  for (
    let start = Math.floor(from / bucketMs) * bucketMs;
    start < to;
    start += bucketMs
  )
    buckets.push({ start, count: counted.get(start) ?? 0 });
  return buckets;
}
