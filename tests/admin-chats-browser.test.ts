import { describe, it, expect, vi } from 'vitest';
import {
  ChatsReader,
  filterQuery,
  keepCurrent,
  DEFAULT_POLL_MS,
} from '../packages/plugin-admin-chats/src/browser-model.js';
import { chatsBrowserMessages } from '../packages/plugin-admin-chats/src/browser-messages.js';
import {
  AdminApiError,
  type AdminApiClient,
  type AdminRealtimeHandlers,
} from '../packages/sdk/src/index.js';
import type { ChatListItem } from '../packages/plugin-admin-chats/src/store.js';
const row = (id: string, at = id): ChatListItem => ({
  id,
  lastActivityAt: at,
  startedAt: at,
  source: 'ai',
  status: 'ok',
  requestCount: 1,
  errorCount: 0,
  preview: id,
});
const filters = { status: '', from: '', to: '', q: '' };
describe('chats browser reader', () => {
  it('validates trimmed search boundaries and date order locally', () => {
    expect(filterQuery(filters)).toBe('');
    for (const q of ['x', 'x'.repeat(101)])
      expect(filterQuery({ ...filters, q })).toBeUndefined();
    for (const q of ['xx', 'x'.repeat(100)])
      expect(filterQuery({ ...filters, q })).toContain('q=');
    expect(filterQuery({ ...filters, from: 'invalid' })).toBeUndefined();
    expect(
      filterQuery({ ...filters, from: '2026-01-02', to: '2026-01-01' }),
    ).toBeUndefined();
  });
  it('refetches loaded pages with fresh cursors, deduplicates and collects new IDs', async () => {
    let changed = false;
    const api = vi.fn(async (path: string) =>
      path.includes('cursor=')
        ? { items: [row('2'), row('1')], nextCursor: null }
        : {
            items: changed ? [row('4'), row('3')] : [row('3'), row('2')],
            nextCursor: 'opaque',
          },
    ) as unknown as AdminApiClient;
    const reader = new ChatsReader(api, 'status=ok', () => {});
    await reader.refresh();
    reader.more();
    await vi.waitFor(() => expect(reader.state.items).toHaveLength(3));
    reader.atTop = false;
    changed = true;
    await reader.refresh();
    await reader.refresh();
    expect(reader.state.pending.map((item) => item.id)).toEqual(['4']);
    expect(reader.state.items.map((item) => item.id)).toEqual(['3', '2', '1']);
    reader.accept();
    expect(reader.state.items.map((item) => item.id)).toEqual([
      '4',
      '3',
      '2',
      '1',
    ]);
    reader.dispose();
  });
  it('coalesces requests and ignores responses after disposal/filter replacement', async () => {
    let resolve!: (value: unknown) => void;
    const api = vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    ) as unknown as AdminApiClient;
    const emit = vi.fn();
    const reader = new ChatsReader(api, '', emit);
    const loading = reader.refresh();
    void reader.refresh();
    void reader.refresh();
    expect(api).toHaveBeenCalledTimes(1);
    reader.dispose();
    const before = emit.mock.calls.length;
    resolve({ items: [row('old')], nextCursor: null });
    await loading;
    expect(emit).toHaveBeenCalledTimes(before);
    expect(api).toHaveBeenCalledTimes(1);
  });
  it('keeps loaded rows on a failure, marks the error and recovers', async () => {
    let fail: unknown;
    const api = vi.fn(async () => {
      if (fail) throw fail;
      return { items: [row('2'), row('1')], nextCursor: null };
    }) as unknown as AdminApiClient;
    const reader = new ChatsReader(api, '', () => {});
    await reader.refresh();
    expect(reader.state.items).toHaveLength(2);
    fail = new AdminApiError(503);
    await reader.refresh();
    expect(reader.state).toMatchObject({ error: '503', loaded: true });
    expect(reader.state.items).toHaveLength(2);
    fail = new TypeError('Failed to fetch');
    await reader.refresh();
    expect(reader.state.error).toBe('network');
    fail = undefined;
    await reader.refresh();
    expect(reader.state.error).toBeUndefined();
    reader.dispose();
  });
  it('drops rows that left the filter and never duplicates or leaves gaps', async () => {
    let rows = [row('4'), row('3'), row('2'), row('1')];
    const api = vi.fn(async (path: string) => {
      const cursor = new URLSearchParams(path.split('?')[1]).get('cursor');
      const start = cursor ? Number(cursor) : 0;
      const items = rows.slice(start, start + 2);
      return {
        items,
        nextCursor: start + 2 < rows.length ? String(start + 2) : null,
      };
    }) as unknown as AdminApiClient;
    const reader = new ChatsReader(api, '', () => {});
    await reader.refresh();
    reader.more();
    await vi.waitFor(() => expect(reader.state.items).toHaveLength(4));
    reader.atTop = false;
    // `3` leaves the filter; a stale cursor would now skip `1`.
    rows = rows.filter((item) => item.id !== '3');
    await reader.refresh();
    expect(reader.state.items.map((item) => item.id)).toEqual(['4', '2', '1']);
    expect(reader.state.pending).toEqual([]);
    expect(reader.state.cursor).toBeNull();
    reader.dispose();
  });
  it('shows only the detail of the current selection and never overlaps requests', async () => {
    let running = 0;
    let peak = 0;
    const answers: Record<string, () => void> = {};
    const api = vi.fn(async (path: string) => {
      running++;
      peak = Math.max(peak, running);
      try {
        if (path.startsWith('/chats/'))
          await new Promise<void>((done) => (answers[path] = done));
        else await Promise.resolve();
        return path.startsWith('/chats/')
          ? { id: path, messages: [], events: [], contentStored: true }
          : { items: [row('1')], nextCursor: null };
      } finally {
        running--;
      }
    }) as unknown as AdminApiClient;
    const reader = new ChatsReader(api, '', () => {});
    await Promise.resolve();
    reader.select('a');
    void reader.refresh();
    await vi.waitFor(() => expect(answers['/chats/a']).toBeDefined());
    reader.select('b');
    answers['/chats/a']();
    await vi.waitFor(() => expect(answers['/chats/b']).toBeDefined());
    answers['/chats/b']();
    await vi.waitFor(() => expect(reader.state.loading).toBe(false));
    expect(reader.state.selected).toBe('b');
    expect(reader.state.detail).toMatchObject({ id: '/chats/b' });
    expect(peak).toBe(1);
    reader.dispose();
  });
  it('has singular and plural counter texts in every locale', () => {
    for (const locale of ['de-Sie', 'de-Du', 'en'] as const)
      for (const key of ['requests', 'new'])
        expect(chatsBrowserMessages[locale][`admin-chats.${key}.one`]).not.toBe(
          chatsBrowserMessages[locale][`admin-chats.${key}.other`],
        );
  });
  it('has complete catalogs with no untranslated keys', () => {
    const de = Object.keys(chatsBrowserMessages['de-Sie']).sort();
    for (const locale of ['de-Du', 'en'] as const)
      expect(Object.keys(chatsBrowserMessages[locale]).sort()).toEqual(de);
  });
});
describe('chats live refresh', () => {
  type Subscribe = Parameters<typeof keepCurrent>[1];
  type Handlers = AdminRealtimeHandlers<{ type?: string }>;
  const setup = (
    delay = 0,
    settings: unknown = { pollIntervalSeconds: 15 },
  ) => {
    let running = 0;
    let peak = 0;
    const lists = vi.fn();
    const fetch = vi.fn(async (path: string) => {
      if (path === '/chats/settings') {
        if (settings instanceof Error) throw settings;
        return settings;
      }
      lists();
      running++;
      peak = Math.max(peak, running);
      if (delay) await new Promise((done) => setTimeout(done, delay));
      running--;
      return { items: [row('1')], nextCursor: null };
    });
    const reader = new ChatsReader(
      fetch as unknown as AdminApiClient,
      '',
      () => {},
    );
    const handlers: Handlers[] = [];
    const topics: string[] = [];
    const unsubscribe = vi.fn();
    const subscribe = ((topic: string, next: Handlers) => {
      topics.push(topic);
      handlers.push(next);
      return unsubscribe;
    }) as unknown as Subscribe;
    const stop = keepCurrent(reader, subscribe, () => {});
    return {
      reader,
      fetch: lists,
      all: fetch,
      handlers,
      topics,
      unsubscribe,
      stop,
      peak: () => peak,
    };
  };
  it('polls every interval while not live and stops polling when live', async () => {
    vi.useFakeTimers();
    try {
      const { fetch, handlers, topics, stop } = setup();
      expect(topics).toEqual(['chats']);
      await vi.advanceTimersByTimeAsync(0);
      const first = fetch.mock.calls.length;
      expect(first).toBeGreaterThan(0);
      await vi.advanceTimersByTimeAsync(DEFAULT_POLL_MS);
      expect(fetch.mock.calls.length).toBe(first + 1);
      handlers[0].onConnection('live');
      await vi.advanceTimersByTimeAsync(DEFAULT_POLL_MS * 3);
      expect(fetch.mock.calls.length).toBe(first + 1);
      // An invalidating event reloads; `request` alone does not.
      handlers[0].onEvent({ type: 'request' });
      await vi.advanceTimersByTimeAsync(0);
      expect(fetch.mock.calls.length).toBe(first + 1);
      handlers[0].onEvent({ type: 'finished' });
      await vi.advanceTimersByTimeAsync(0);
      expect(fetch.mock.calls.length).toBe(first + 2);
      // Losing the connection reloads at once and resumes polling.
      handlers[0].onConnection('offline');
      await vi.advanceTimersByTimeAsync(0);
      expect(fetch.mock.calls.length).toBe(first + 3);
      await vi.advanceTimersByTimeAsync(DEFAULT_POLL_MS);
      expect(fetch.mock.calls.length).toBe(first + 4);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
  it('reloads after every subscription even without a snapshot', async () => {
    vi.useFakeTimers();
    try {
      const { fetch, handlers, stop } = setup();
      await vi.advanceTimersByTimeAsync(0);
      const before = fetch.mock.calls.length;
      handlers[0].onState(undefined);
      await vi.advanceTimersByTimeAsync(0);
      expect(fetch.mock.calls.length).toBe(before + 1);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
  it('ends subscription, timer and requests on stop and never overlaps refreshes', async () => {
    vi.useFakeTimers();
    try {
      const { fetch, handlers, unsubscribe, stop, peak } = setup(100);
      // Several triggers at once share one running pass.
      handlers[0].onState(undefined);
      handlers[0].onEvent({ type: 'finished' });
      handlers[0].onConnection('offline');
      await vi.advanceTimersByTimeAsync(1000);
      expect(peak()).toBe(1);
      stop();
      expect(unsubscribe).toHaveBeenCalledTimes(1);
      const calls = fetch.mock.calls.length;
      await vi.advanceTimersByTimeAsync(DEFAULT_POLL_MS * 4);
      expect(fetch.mock.calls.length).toBe(calls);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it('polls with the interval the server configures', async () => {
    vi.useFakeTimers();
    try {
      const { reader, fetch, stop } = setup(0, { pollIntervalSeconds: 30 });
      await vi.advanceTimersByTimeAsync(0);
      expect(reader.state.pollSeconds).toBe(30);
      const first = fetch.mock.calls.length;
      await vi.advanceTimersByTimeAsync(29_999);
      expect(fetch.mock.calls.length).toBe(first);
      await vi.advanceTimersByTimeAsync(1);
      expect(fetch.mock.calls.length).toBe(first + 1);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
  for (const value of [
    { pollIntervalSeconds: 4 },
    { pollIntervalSeconds: 301 },
    { pollIntervalSeconds: 7.5 },
    { pollIntervalSeconds: '30' },
    { pollIntervalSeconds: null },
    {},
  ])
    it(`keeps 15 seconds for the out-of-range answer ${JSON.stringify(value)}`, async () => {
      vi.useFakeTimers();
      try {
        const { reader, stop } = setup(0, value);
        await vi.advanceTimersByTimeAsync(0);
        expect(reader.state.pollSeconds).toBe(15);
        stop();
      } finally {
        vi.useRealTimers();
      }
    });
  it('keeps the default and asks again after a failure, but not after a missing route', async () => {
    vi.useFakeTimers();
    try {
      const failing = setup(0, new AdminApiError(503));
      await vi.advanceTimersByTimeAsync(DEFAULT_POLL_MS * 2);
      expect(failing.reader.state.pollSeconds).toBe(15);
      const asked = (all: typeof failing.all) =>
        all.mock.calls.filter(([path]) => path === '/chats/settings').length;
      expect(asked(failing.all)).toBeGreaterThan(1);
      failing.stop();
      const missing = setup(0, new AdminApiError(404));
      await vi.advanceTimersByTimeAsync(DEFAULT_POLL_MS * 2);
      expect(missing.reader.state.pollSeconds).toBe(15);
      expect(asked(missing.all)).toBe(1);
      missing.stop();
    } finally {
      vi.useRealTimers();
    }
  });
  it('has the interval placeholder in every connection text', () => {
    for (const locale of ['de-Sie', 'de-Du', 'en'] as const)
      for (const key of ['connecting', 'offline'])
        expect(
          chatsBrowserMessages[locale][`admin-chats.connection.${key}`],
        ).toContain('{seconds}');
  });
});
