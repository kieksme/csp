import { DAY_MS, USAGE_RETENTION_DAYS } from './limits.js';
import type { TrendRow } from './trend.js';

export interface TopicRef {
  key: string;
  label: string;
}
/** A classified conversation; `topic: null` means unclassified (and is not retried). */
export interface Assignment {
  conversationId: string;
  topic: TopicRef | null;
  /** Epoch ms. */
  startedAt: number;
  lastActivityAt: number;
}

/** Storage of topics, assignments and token usage; memory and PostgreSQL behave the same. */
export interface TopicStore {
  topics(): Promise<TopicRef[]>;
  /** The ids of `ids` that already have an assignment, unclassified ones included. */
  assigned(ids: string[]): Promise<Set<string>>;
  /**
   * Writes one batch atomically. Creates missing topics (an existing key keeps
   * its label); a conversation that already has an assignment stays unchanged.
   */
  save(assignments: Assignment[], classifiedAt: number): Promise<void>;
  /** Conversations with `from < startedAt <= to`; `label` is `null` when unclassified. */
  rows(from: number, to: number): Promise<TrendRow[]>;
  /** Tokens used on a UTC day (`YYYY-MM-DD`). */
  usage(day: string): Promise<number>;
  addUsage(day: string, tokens: number): Promise<void>;
  /** Deletes assignments older than `now - retentionDays`, then unused topics and old usage. */
  purge(now: number, retentionDays: number): Promise<void>;
}

export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const usageCutoffDay = (now: number) =>
  utcDay(now - USAGE_RETENTION_DAYS * DAY_MS);
export const iso = (value: Date | string | number) =>
  new Date(value).toISOString();
