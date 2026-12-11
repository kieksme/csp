import { describe, it, expect, vi } from 'vitest';
import { ChatsReader, filterQuery } from '../packages/plugin-admin-chats/src/browser-model.js';
import { chatsBrowserMessages } from '../packages/plugin-admin-chats/src/browser-messages.js';
import type { AdminApiClient } from '../packages/sdk/src/index.js';
import type { ChatListItem } from '../packages/plugin-admin-chats/src/store.js';
const row = (id: string, at = id): ChatListItem => ({ id, lastActivityAt: at, startedAt: at, source: 'ai', status: 'ok', requestCount: 1, errorCount: 0, preview: id });
const filters = { status: '', from: '', to: '', q: '' };
describe('chats browser reader', () => {
  it('validates trimmed search boundaries and date order locally', () => {
    expect(filterQuery(filters)).toBe('');
    for (const q of ['x', 'x'.repeat(101)]) expect(filterQuery({ ...filters, q })).toBeUndefined();
    for (const q of ['xx', 'x'.repeat(100)]) expect(filterQuery({ ...filters, q })).toContain('q=');
    expect(filterQuery({ ...filters, from: 'invalid' })).toBeUndefined();
    expect(filterQuery({ ...filters, from: '2026-01-02', to: '2026-01-01' })).toBeUndefined();
  });
  it('refetches loaded pages with fresh cursors, deduplicates and collects new IDs', async () => {
    let changed = false;
    const api = vi.fn(async (path: string) => path.includes('cursor=') ? { items: [row('2'), row('1')], nextCursor: null } : { items: changed ? [row('4'), row('3')] : [row('3'),row('2')], nextCursor: 'opaque' }) as unknown as AdminApiClient;
    const reader = new ChatsReader(api, 'status=ok', () => {});
    await reader.refresh(); reader.more();
    await vi.waitFor(() => expect(reader.state.items).toHaveLength(3));
    reader.atTop = false; changed = true;
    await reader.refresh(); await reader.refresh();
    expect(reader.state.pending.map(item => item.id)).toEqual(['4']);
    expect(reader.state.items.map(item => item.id)).toEqual(['3','2','1']);
    reader.accept(); expect(reader.state.items.map(item => item.id)).toEqual(['4','3','2','1']);
    reader.dispose();
  });
  it('coalesces requests and ignores responses after disposal/filter replacement', async () => {
    let resolve!: (value: unknown) => void;
    const api = vi.fn(() => new Promise(done => { resolve = done; })) as unknown as AdminApiClient;
    const emit = vi.fn(); const reader = new ChatsReader(api, '', emit);
    const loading = reader.refresh(); void reader.refresh(); void reader.refresh();
    expect(api).toHaveBeenCalledTimes(1);
    reader.dispose(); const before = emit.mock.calls.length;
    resolve({ items: [row('old')], nextCursor: null }); await loading;
    expect(emit).toHaveBeenCalledTimes(before); expect(api).toHaveBeenCalledTimes(1);
  });
  it('has complete catalogs with no untranslated keys', () => {
    const de = Object.keys(chatsBrowserMessages['de-Sie']).sort();
    for (const locale of ['de-Du', 'en'] as const) expect(Object.keys(chatsBrowserMessages[locale]).sort()).toEqual(de);
  });
});
