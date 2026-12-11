import { DAY_MS, MIN_COUNT } from './limits.js';

/** One classified (or unclassified, `label: null`) conversation. */
export interface TrendRow {
  label: string | null;
  /** Epoch ms. */
  startedAt: number;
}
export interface TrendItem {
  rank: number;
  topic: string;
  count: number;
  previousCount: number;
  change: number;
  changePercent: number | null;
  isNew: boolean;
}
export interface Trend {
  from: number;
  to: number;
  unclassified: number;
  items: TrendItem[];
}

/**
 * Compares the 24 hours before `now` with the 24 hours before that, by
 * conversation start. Current window `(now - 24 h, now]`, previous window
 * `(now - 48 h, now - 24 h]`; a topic is listed when one of the two counts
 * reaches `MIN_COUNT`. Declines stay visible down to 0; `limit` cuts after ranking.
 */
export function computeTrend(
  rows: TrendRow[],
  now: number,
  limit: number,
): Trend {
  const counts = new Map<string, { count: number; previous: number }>();
  let unclassified = 0;
  for (const { label, startedAt } of rows) {
    const current = startedAt > now - DAY_MS && startedAt <= now;
    const previous = startedAt > now - 2 * DAY_MS && startedAt <= now - DAY_MS;
    if (!current && !previous) continue;
    if (label === null) {
      if (current) unclassified++;
      continue;
    }
    const entry = counts.get(label) ?? { count: 0, previous: 0 };
    if (current) entry.count++;
    else entry.previous++;
    counts.set(label, entry);
  }
  const items = [...counts]
    .filter(([, c]) => Math.max(c.count, c.previous) >= MIN_COUNT)
    .map(([topic, c]) => ({
      topic,
      count: c.count,
      previousCount: c.previous,
      change: c.count - c.previous,
      changePercent:
        c.previous === 0
          ? null
          : Math.round(((c.count - c.previous) / c.previous) * 1000) / 10,
      isNew: c.previous === 0,
    }))
    .sort(
      (a, b) =>
        b.count - a.count ||
        b.change - a.change ||
        (a.topic < b.topic ? -1 : a.topic > b.topic ? 1 : 0),
    )
    .slice(0, limit)
    .map((item, i) => ({ rank: i + 1, ...item }));
  return { from: now - DAY_MS, to: now, unclassified, items };
}
