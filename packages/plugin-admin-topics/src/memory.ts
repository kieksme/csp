import { DAY_MS } from './limits.js';
import {
  usageCutoffDay,
  type Assignment,
  type TopicRef,
  type TopicStore,
} from './store.js';
import type { TrendRow } from './trend.js';

export const MAX_ASSIGNMENTS = 5000;

interface Entry {
  topicKey: string | null;
  startedAt: number;
  lastActivityAt: number;
}

/** Bounded in-memory store for the demo and tests: the oldest assignments are evicted first. */
export function createMemoryStore(): TopicStore {
  const topics = new Map<string, string>();
  const assignments = new Map<string, Entry>();
  const usage = new Map<string, number>();
  const evict = () => {
    while (assignments.size > MAX_ASSIGNMENTS) {
      let oldest: [string, Entry] | undefined;
      for (const e of assignments)
        if (!oldest || e[1].lastActivityAt < oldest[1].lastActivityAt)
          oldest = e;
      assignments.delete(oldest![0]);
    }
  };
  return {
    async topics(): Promise<TopicRef[]> {
      return [...topics].map(([key, label]) => ({ key, label }));
    },
    async assigned(ids) {
      return new Set(ids.filter((id) => assignments.has(id)));
    },
    async save(batch: Assignment[]) {
      for (const a of batch) {
        if (a.topic && !topics.has(a.topic.key))
          topics.set(a.topic.key, a.topic.label);
        if (assignments.has(a.conversationId)) continue;
        assignments.set(a.conversationId, {
          topicKey: a.topic?.key ?? null,
          startedAt: a.startedAt,
          lastActivityAt: a.lastActivityAt,
        });
      }
      evict();
    },
    async rows(from, to): Promise<TrendRow[]> {
      return [...assignments.values()]
        .filter((a) => a.startedAt > from && a.startedAt <= to)
        .map((a) => ({
          label: a.topicKey === null ? null : (topics.get(a.topicKey) ?? null),
          startedAt: a.startedAt,
        }));
    },
    async usage(day) {
      return usage.get(day) ?? 0;
    },
    async addUsage(day, tokens) {
      usage.set(day, (usage.get(day) ?? 0) + tokens);
    },
    async purge(now, retentionDays) {
      const cutoff = now - retentionDays * DAY_MS;
      for (const [id, a] of [...assignments])
        if (a.lastActivityAt < cutoff) assignments.delete(id);
      const used = new Set([...assignments.values()].map((a) => a.topicKey));
      for (const key of [...topics.keys()])
        if (!used.has(key)) topics.delete(key);
      const oldest = usageCutoffDay(now);
      for (const day of [...usage.keys()]) if (day < oldest) usage.delete(day);
    },
  };
}
