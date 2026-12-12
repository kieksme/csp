import {
  isAdminApiError,
  type AdminApiClient,
  type AdminBrowserContext,
  type AdminRealtimeState,
} from '@kieksme/csp-sdk';
import type { ChatDetail, ChatListItem } from './store.js';

import {
  DEFAULT_POLL_SECONDS,
  MAX_POLL_SECONDS,
  MIN_POLL_SECONDS,
} from './poll.js';

export const DEFAULT_POLL_MS = DEFAULT_POLL_SECONDS * 1000;
export interface Filters {
  status: string;
  from: string;
  to: string;
  q: string;
}
export function filterQuery(filters: Filters): string | undefined {
  const q = filters.q.trim();
  if (q && (q.length < 2 || q.length > 100)) return;
  const params = new URLSearchParams();
  for (const key of ['from', 'to'] as const) {
    if (!filters[key]) continue;
    const date = new Date(filters[key]);
    if (!Number.isFinite(date.getTime())) return;
    params.set(key, date.toISOString());
  }
  if (
    filters.from &&
    filters.to &&
    new Date(filters.from) > new Date(filters.to)
  )
    return;
  if (filters.status) params.set('status', filters.status);
  if (q) params.set('q', q);
  return params.toString();
}
export interface ChatsState {
  items: ChatListItem[];
  pending: ChatListItem[];
  cursor: string | null;
  loading: boolean;
  loaded: boolean;
  /** Polling interval without a live connection; the default until the server answered. */
  pollSeconds: number;
  error?: string;
  selected?: string;
  detail?: ChatDetail;
  detailError?: string;
}
const failure = (error: unknown) =>
  isAdminApiError(error) ? String(error.status) : 'network';

/** A serialized REST reader. Refresh walks fresh cursors over the entire loaded range. */
export class ChatsReader {
  state: ChatsState = {
    items: [],
    pending: [],
    cursor: null,
    loading: false,
    loaded: false,
    pollSeconds: DEFAULT_POLL_SECONDS,
  };
  atTop = true;
  private settings: 'open' | 'pending' | 'done' = 'open';
  private controller = new AbortController();
  /** The running refresh loop; later calls queue one more pass and share it. */
  private running?: Promise<void>;
  private queued = false;
  private pages = 1;
  private active = true;
  constructor(
    private api: AdminApiClient,
    private query: string,
    private changed: (state: ChatsState) => void,
  ) {}
  private emit(patch: Partial<ChatsState>) {
    if (!this.active) return;
    this.state = { ...this.state, ...patch };
    this.changed(this.state);
  }
  select(id?: string) {
    this.emit({ selected: id, detail: undefined, detailError: undefined });
    if (id) void this.refresh();
  }
  more() {
    if (this.running || !this.state.cursor) return;
    this.pages++;
    void this.refresh();
  }
  accept() {
    const merged = new Map(
      [...this.state.items, ...this.state.pending].map((item) => [
        item.id,
        item,
      ]),
    );
    this.emit({
      items: [...merged.values()].sort(
        (a, b) =>
          b.lastActivityAt.localeCompare(a.lastActivityAt) ||
          b.id.localeCompare(a.id),
      ),
      pending: [],
    });
  }
  refresh(): Promise<void> {
    if (!this.active) return Promise.resolve();
    if (this.running) {
      this.queued = true;
      return this.running;
    }
    this.running = this.drain();
    return this.running;
  }
  private async drain() {
    this.emit({ loading: true });
    try {
      do {
        this.queued = false;
        await this.pass();
      } while (this.queued && this.active);
    } finally {
      this.running = undefined;
      this.emit({ loading: false });
    }
  }
  private async pass() {
    try {
      const items = new Map<string, ChatListItem>();
      let cursor: string | null = null;
      const tail = this.state.items.at(-1);
      for (let page = 0; ; page++) {
        const params = new URLSearchParams(this.query);
        if (cursor) params.set('cursor', cursor);
        const next = await this.api<{
          items: ChatListItem[];
          nextCursor: string | null;
        }>(`/chats?${params}`, { signal: this.controller.signal });
        for (const item of next.items) items.set(item.id, item);
        cursor = next.nextCursor;
        const last = next.items.at(-1);
        const coversTail =
          !tail ||
          !last ||
          last.lastActivityAt < tail.lastActivityAt ||
          (last.lastActivityAt === tail.lastActivityAt && last.id <= tail.id);
        if (!cursor || (page + 1 >= this.pages && coversTail)) break;
      }
      if (!this.active) return;
      const all = [...items.values()];
      if (this.atTop || !this.state.loaded)
        this.emit({
          items: all,
          pending: [],
          cursor,
          loaded: true,
          error: undefined,
        });
      else {
        const known = new Set(this.state.items.map((item) => item.id));
        const boundary = this.state.items[0];
        const isNew = (item: ChatListItem) =>
          !known.has(item.id) &&
          boundary &&
          (item.lastActivityAt > boundary.lastActivityAt ||
            (item.lastActivityAt === boundary.lastActivityAt &&
              item.id > boundary.id));
        const pending = all.filter(isNew);
        // Keep the existing visual order while reading. Include newly fetched older rows.
        const kept = this.state.items.flatMap((item) =>
          items.has(item.id) ? [items.get(item.id)!] : [],
        );
        this.emit({
          items: [
            ...kept,
            ...all.filter((item) => !known.has(item.id) && !isNew(item)),
          ],
          pending,
          cursor,
          loaded: true,
          error: undefined,
        });
      }
    } catch (error) {
      if (!this.controller.signal.aborted) this.emit({ error: failure(error) });
    }
    const selected = this.state.selected;
    if (selected && this.active) {
      try {
        const detail = await this.api<ChatDetail>(
          `/chats/${encodeURIComponent(selected)}`,
          { signal: this.controller.signal },
        );
        if (this.state.selected === selected)
          this.emit({ detail, detailError: undefined });
      } catch (error) {
        if (!this.controller.signal.aborted && this.state.selected === selected)
          this.emit({ detailError: failure(error) });
      }
    }
  }
  /** Reads the polling interval once. A failure keeps the default and is retried on the next call. */
  async loadSettings() {
    if (!this.active || this.settings !== 'open') return;
    this.settings = 'pending';
    try {
      const { pollIntervalSeconds } = await this.api<{
        pollIntervalSeconds?: unknown;
      }>('/chats/settings', { signal: this.controller.signal });
      if (
        Number.isInteger(pollIntervalSeconds) &&
        (pollIntervalSeconds as number) >= MIN_POLL_SECONDS &&
        (pollIntervalSeconds as number) <= MAX_POLL_SECONDS
      )
        this.emit({ pollSeconds: pollIntervalSeconds as number });
      this.settings = 'done';
    } catch (error) {
      // A server without the route keeps the default; other failures retry.
      this.settings =
        isAdminApiError(error) && error.status === 404 ? 'done' : 'open';
    }
  }
  dispose() {
    this.active = false;
    this.queued = false;
    this.controller.abort();
  }
}

/**
 * Keeps the reader current: REST on start, after every (re)subscription and on
 * `finished` events; polling (interval from the server, default 15 s) after
 * each completed fetch while the live connection is not up. Returns the stop
 * function that ends subscription, timer and requests.
 */
export function keepCurrent(
  reader: ChatsReader,
  subscribe: AdminBrowserContext['subscribe'],
  onConnection: (state: AdminRealtimeState) => void,
): () => void {
  let stopped = false;
  let live = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    clearTimeout(timer);
    await Promise.all([reader.loadSettings(), reader.refresh()]);
    if (stopped || live) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(), reader.state.pollSeconds * 1000);
  };
  void run();
  const unsubscribe = subscribe<{ type?: string }>('chats', {
    onState: () => void run(),
    onEvent: (event) => {
      if (event?.type === 'finished') void run();
    },
    onConnection: (next) => {
      onConnection(next);
      live = next === 'live';
      clearTimeout(timer);
      if (!live) void run();
    },
  });
  return () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
    reader.dispose();
  };
}
