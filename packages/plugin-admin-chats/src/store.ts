import type { AdminChatsReaderV1, ChatFinishedEvent } from '@kieksme/csp-sdk';

export type ChatResult = 'ok' | 'error' | 'aborted';
export type ChatSource = 'ai';
export type StatsWindow = '24h' | '7d' | '30d';

export const HOUR_MS = 3_600_000;
export const WINDOW_MS: Record<StatsWindow, number> = {
  '24h': 24 * HOUR_MS,
  '7d': 7 * 24 * HOUR_MS,
  '30d': 30 * 24 * HOUR_MS,
};
export const MAX_ANSWER_CHARS = 16000;
export const PREVIEW_CHARS = 120;
export const DETAIL_LIMIT = 500;
/** Limits of `listForClassification`: user messages per conversation and characters per message. */
export const CLASSIFICATION_MESSAGES = 5;
export const CLASSIFICATION_MESSAGE_CHARS = 1000;

export type ClassificationQuery = Parameters<
  AdminChatsReaderV1['listForClassification']
>[0];
export type ClassificationPage = Awaited<
  ReturnType<AdminChatsReaderV1['listForClassification']>
>;

export interface ListQuery {
  status?: ChatResult;
  source?: ChatSource;
  /** Epoch ms, inclusive; filters `last_activity_at`. */
  from?: number;
  to?: number;
  q?: string;
  limit: number;
  /** Position after which the next page starts. */
  after?: { at: number; id: string };
}
export interface ChatListItem {
  id: string;
  source: ChatSource;
  status: ChatResult;
  startedAt: string;
  lastActivityAt: string;
  requestCount: number;
  errorCount: number;
  preview: string | null;
}
export interface ChatListPage {
  items: ChatListItem[];
  /** Last item of a full page; the route turns it into the opaque cursor. */
  next: { at: number; id: string } | null;
}
export interface ChatDetail {
  id: string;
  source: ChatSource;
  status: ChatResult;
  startedAt: string;
  lastActivityAt: string;
  contentStored: boolean;
  messages: {
    id: number;
    requestId: string;
    role: 'user' | 'assistant';
    content: string;
    createdAt: string;
  }[];
  events: {
    requestId: string;
    at: string;
    result: ChatResult;
    durationMs: number;
    provider: string;
    responderRole: string | null;
    sourceIds: string[];
  }[];
}
export interface ChatStats {
  window: StatsWindow;
  from: string;
  to: string;
  conversations: number;
  requests: number;
  errors: number;
  aborted: number;
  errorRate: number | null;
  series: { hour: string; requests: number; errors: number }[];
}

/** Storage of recorded AI chats; the memory and the PostgreSQL store behave the same. */
export interface ChatStore {
  /** Idempotent per `requestId`: a repeated event changes nothing. */
  record(event: ChatFinishedEvent): Promise<void>;
  list(query: ListQuery): Promise<ChatListPage>;
  detail(id: string): Promise<ChatDetail | null>;
  stats(window: StatsWindow, now: number): Promise<ChatStats>;
  /** Backs the `chats` service; empty when no content is stored. */
  listForClassification(
    query: ClassificationQuery,
  ): Promise<ClassificationPage>;
  /** Deletes everything older than `now - retentionDays`. */
  purge(now: number): Promise<void>;
}

/** Characters that PostgreSQL text cannot hold. */
export const clean = (text: string) => text.replaceAll('\u0000', '');
export const iso = (value: Date | string | number) =>
  new Date(value).toISOString();
export const retentionCutoff = (now: number, retentionDays: number) =>
  now - retentionDays * 24 * HOUR_MS;

export interface StatsTotals {
  conversations: number;
  requests: number;
  errors: number;
  aborted: number;
}
/** Requests and errors of one UTC hour; `hour` counts hours since the epoch. */
export interface HourCount {
  hour: number;
  requests: number;
  errors: number;
}

/**
 * Builds the response from the totals and the non-empty hours of the window
 * `[now - window, now]`. The series has one entry per UTC hour the window
 * touches (the first and the last hour are partial), zeros included.
 */
export function assembleStats(
  window: StatsWindow,
  now: number,
  totals: StatsTotals,
  hours: HourCount[],
): ChatStats {
  const from = now - WINDOW_MS[window];
  const counted = new Map(hours.map((h) => [h.hour, h]));
  const series: ChatStats['series'] = [];
  for (let h = Math.floor(from / HOUR_MS); h <= Math.floor(now / HOUR_MS); h++)
    series.push({
      hour: iso(h * HOUR_MS),
      requests: counted.get(h)?.requests ?? 0,
      errors: counted.get(h)?.errors ?? 0,
    });
  return {
    window,
    from: iso(from),
    to: iso(now),
    ...totals,
    errorRate: totals.requests === 0 ? null : totals.errors / totals.requests,
    series,
  };
}
