import type { ChatFinishedEvent } from '@kieksme/csp-sdk';
import {
  CLASSIFICATION_MESSAGES,
  CLASSIFICATION_MESSAGE_CHARS,
  DETAIL_LIMIT,
  HOUR_MS,
  MAX_ANSWER_CHARS,
  PREVIEW_CHARS,
  WINDOW_MS,
  assembleStats,
  clean,
  iso,
  retentionCutoff,
  type ChatDetail,
  type ChatListItem,
  type ChatResult,
  type ChatStore,
  type ClassificationPage,
  type ClassificationQuery,
  type HourCount,
  type ListQuery,
  type StatsWindow,
} from './store.js';

export const MAX_CONVERSATIONS = 1000;
export const MAX_MESSAGES = 200;

interface Message {
  id: number;
  requestId: string;
  role: 'user' | 'assistant';
  content: string;
  at: number;
}
interface Entry {
  requestId: string;
  at: number;
  result: ChatResult;
  durationMs: number;
  provider: string;
  responderRole: string | null;
  sourceIds: string[];
}
interface Conversation {
  id: string;
  status: ChatResult;
  startedAt: number;
  lastActivityAt: number;
  contentStored: boolean;
  messages: Message[];
  events: Entry[];
}
/** A conversation that already exists, with its messages (the demo seed). */
export interface SeedConversation {
  id: string;
  status: ChatResult;
  startedAt: number;
  lastActivityAt: number;
  messages: Omit<Message, 'id'>[];
  events: Entry[];
}

/**
 * Bounded in-memory store for the demo: at most `MAX_CONVERSATIONS`
 * conversations and `MAX_MESSAGES` messages (and events) per conversation,
 * the oldest are evicted first.
 */
export function createMemoryStore(options: {
  storeContent: boolean;
  retentionDays: number;
}): ChatStore & { seed(conversations: SeedConversation[]): void } {
  const conversations = new Map<string, Conversation>();
  const requests = new Set<string>();
  let nextMessageId = 1;
  const drop = (c: Conversation) => {
    conversations.delete(c.id);
    for (const e of c.events) requests.delete(e.requestId);
  };
  const pushBounded = <T>(list: T[], item: T, onDrop?: (old: T) => void) => {
    list.push(item);
    while (list.length > MAX_MESSAGES) {
      const old = list.shift()!;
      onDrop?.(old);
    }
  };
  const evict = () => {
    while (conversations.size > MAX_CONVERSATIONS) {
      let oldest: Conversation | undefined;
      for (const c of conversations.values())
        if (!oldest || c.lastActivityAt < oldest.lastActivityAt) oldest = c;
      drop(oldest!);
    }
  };
  const get = (id: string, at: number, contentStored: boolean) => {
    let c = conversations.get(id);
    if (!c) {
      c = {
        id,
        status: 'ok',
        startedAt: at,
        lastActivityAt: at,
        contentStored,
        messages: [],
        events: [],
      };
      conversations.set(id, c);
    }
    return c;
  };
  return {
    seed(list) {
      for (const s of list) {
        conversations.set(s.id, {
          ...s,
          contentStored: true,
          messages: s.messages.map((m) => ({ ...m, id: nextMessageId++ })),
        });
        for (const e of s.events) requests.add(e.requestId);
      }
      evict();
    },
    async record(event: ChatFinishedEvent) {
      if (requests.has(event.requestId)) return;
      const c = get(
        event.conversationId.toLowerCase(),
        event.startedAt,
        options.storeContent,
      );
      requests.add(event.requestId);
      if (event.at >= c.lastActivityAt) c.status = event.result;
      c.startedAt = Math.min(c.startedAt, event.startedAt);
      c.lastActivityAt = Math.max(c.lastActivityAt, event.at);
      pushBounded(
        c.events,
        {
          requestId: event.requestId,
          at: event.at,
          result: event.result,
          durationMs: event.durationMs,
          provider: event.provider,
          responderRole: event.responderRole,
          sourceIds: [...event.sourceIds],
        },
        (old) => requests.delete(old.requestId),
      );
      if (options.storeContent) {
        pushBounded(c.messages, {
          id: nextMessageId++,
          requestId: event.requestId,
          role: 'user',
          content: clean(event.message),
          at: event.startedAt,
        });
        if (event.result === 'ok' && event.answer)
          pushBounded(c.messages, {
            id: nextMessageId++,
            requestId: event.requestId,
            role: 'assistant',
            content: clean(event.answer.slice(0, MAX_ANSWER_CHARS)),
            at: event.at,
          });
      }
      evict();
    },
    async list(query: ListQuery) {
      const needle = query.q?.toLowerCase();
      const items = [...conversations.values()]
        .filter(
          (c) =>
            (!query.status || c.status === query.status) &&
            // `source` is always `ai` for now.
            (query.from === undefined || c.lastActivityAt >= query.from) &&
            (query.to === undefined || c.lastActivityAt <= query.to) &&
            (!needle ||
              c.messages.some((m) => m.content.toLowerCase().includes(needle))),
        )
        .sort(
          (a, b) =>
            b.lastActivityAt - a.lastActivityAt || (a.id < b.id ? 1 : -1),
        )
        .filter(
          (c) =>
            !query.after ||
            c.lastActivityAt < query.after.at ||
            (c.lastActivityAt === query.after.at && c.id < query.after.id),
        )
        .slice(0, query.limit);
      const page: ChatListItem[] = items.map((c) => ({
        id: c.id,
        source: 'ai',
        status: c.status,
        startedAt: iso(c.startedAt),
        lastActivityAt: iso(c.lastActivityAt),
        requestCount: c.events.length,
        errorCount: c.events.filter((e) => e.result === 'error').length,
        preview:
          c.messages
            .find((m) => m.role === 'user')
            ?.content.slice(0, PREVIEW_CHARS) ?? null,
      }));
      const last = items.at(-1);
      return {
        items: page,
        next:
          last && items.length === query.limit
            ? { at: last.lastActivityAt, id: last.id }
            : null,
      };
    },
    async detail(id): Promise<ChatDetail | null> {
      const c = conversations.get(id.toLowerCase());
      if (!c) return null;
      return {
        id: c.id,
        source: 'ai',
        status: c.status,
        startedAt: iso(c.startedAt),
        lastActivityAt: iso(c.lastActivityAt),
        contentStored: c.contentStored,
        messages: c.messages
          .slice()
          .sort((a, b) => a.at - b.at || a.id - b.id)
          .slice(0, DETAIL_LIMIT)
          .map((m) => ({
            id: m.id,
            requestId: m.requestId,
            role: m.role,
            content: m.content,
            createdAt: iso(m.at),
          })),
        events: c.events
          .slice()
          .sort((a, b) => a.at - b.at)
          .slice(0, DETAIL_LIMIT)
          .map((e) => ({
            requestId: e.requestId,
            at: iso(e.at),
            result: e.result,
            durationMs: e.durationMs,
            provider: e.provider,
            responderRole: e.responderRole,
            sourceIds: [...e.sourceIds],
          })),
      };
    },
    async stats(window: StatsWindow, now: number) {
      const from = now - WINDOW_MS[window];
      const hours = new Map<number, HourCount>();
      const inWindow = new Set<string>();
      const totals = { conversations: 0, requests: 0, errors: 0, aborted: 0 };
      for (const c of conversations.values())
        for (const e of c.events) {
          if (e.at < from || e.at > now) continue;
          inWindow.add(c.id);
          totals.requests++;
          const hour = Math.floor(e.at / HOUR_MS);
          const h = hours.get(hour) ?? { hour, requests: 0, errors: 0 };
          h.requests++;
          if (e.result === 'error') {
            totals.errors++;
            h.errors++;
          } else if (e.result === 'aborted') totals.aborted++;
          hours.set(hour, h);
        }
      totals.conversations = inWindow.size;
      return assembleStats(window, now, totals, [...hours.values()]);
    },
    async listForClassification(
      query: ClassificationQuery,
    ): Promise<ClassificationPage> {
      if (!options.storeContent) return { items: [], next: null };
      const items = [...conversations.values()]
        .filter(
          (c) =>
            c.lastActivityAt >= query.lastActivityFrom &&
            c.lastActivityAt <= query.lastActivityTo &&
            (!query.after ||
              c.lastActivityAt > query.after.at ||
              (c.lastActivityAt === query.after.at && c.id > query.after.id)),
        )
        .sort(
          (a, b) =>
            a.lastActivityAt - b.lastActivityAt || (a.id < b.id ? -1 : 1),
        )
        .map((c) => ({
          id: c.id,
          startedAt: c.startedAt,
          lastActivityAt: c.lastActivityAt,
          userMessages: c.messages
            .filter((m) => m.role === 'user')
            .sort((a, b) => a.at - b.at || a.id - b.id)
            .slice(0, CLASSIFICATION_MESSAGES)
            .map((m) => m.content.slice(0, CLASSIFICATION_MESSAGE_CHARS)),
        }))
        .filter((c) => c.userMessages.length > 0)
        .slice(0, query.limit);
      const last = items.at(-1);
      return {
        items,
        next:
          last && items.length === query.limit
            ? { at: last.lastActivityAt, id: last.id }
            : null,
      };
    },
    async purge(now) {
      const cutoff = retentionCutoff(now, options.retentionDays);
      for (const c of [...conversations.values()]) {
        if (c.lastActivityAt < cutoff) {
          drop(c);
          continue;
        }
        c.messages = c.messages.filter((m) => m.at >= cutoff);
        c.events = c.events.filter((e) => {
          if (e.at >= cutoff) return true;
          requests.delete(e.requestId);
          return false;
        });
      }
    },
  };
}
