import { describe, it, expect, vi } from 'vitest';
import {
  ChatsReader,
  filterQuery,
} from '../packages/plugin-admin-chats/src/browser-model.js';
import { chatsBrowserMessages } from '../packages/plugin-admin-chats/src/browser-messages.js';
import {
  AdminApiError,
  type AdminApiClient,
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
  it('has complete catalogs with no untranslated keys', () => {
    const de = Object.keys(chatsBrowserMessages['de-Sie']).sort();
    for (const locale of ['de-Du', 'en'] as const)
      expect(Object.keys(chatsBrowserMessages[locale]).sort()).toEqual(de);
  });
});
