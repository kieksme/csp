import type { TicketProvider, TicketRegistry } from '@kieksme/csp-sdk';
import { DAY_MS, type TicketStore } from './store.js';
import { validateEvent } from './validate.js';

export const POLL_INTERVAL_MS = 60_000;
export const FETCH_TIMEOUT_MS = 15_000;
export const OVERLAP_MS = 5 * 60_000;
export const MAX_EVENTS_PER_FETCH = 1000;
const PROVIDER_ID = /^[a-z][a-z0-9-]*$/;

/** `pending`: no run yet; `ok`: the last run succeeded; `failed`: it threw, timed out or returned no array. */
export type SourceState = 'pending' | 'ok' | 'failed';
export interface SourceStatus {
  id: string;
  name: string;
  state: SourceState;
  /** Epoch ms of the last successful run, `null` if there was none. */
  lastSuccessAt: number | null;
}

interface Tracked {
  provider: TicketProvider;
  state: SourceState;
  lastSuccessAt: number | null;
  /** Start of the last successful run; the next `since` derives from it. */
  lastRunStart: number | null;
}

export interface PollerOptions {
  store: () => TicketStore;
  now: () => number;
  retentionDays: number;
  timeoutMs: number;
  warn: (message: string) => void;
  /** Called after a run that stored at least one new ticket. */
  onIngested: (count: number, at: number) => void;
}

/** Registry of providers plus the polling of them; one failing source never affects another. */
export function createPoller(options: PollerOptions) {
  const tracked = new Map<string, Tracked>();
  let started = false;
  let running: Promise<void> | undefined;

  const registry: TicketRegistry = {
    registerProvider(provider) {
      if (started)
        throw new Error('Ticket providers can only be registered during setup');
      if (
        typeof provider !== 'object' ||
        provider === null ||
        typeof provider.id !== 'string' ||
        !PROVIDER_ID.test(provider.id) ||
        typeof provider.name !== 'string' ||
        provider.name.trim() === '' ||
        typeof provider.fetchSince !== 'function'
      )
        throw new Error('Invalid ticket provider');
      if (tracked.has(provider.id))
        throw new Error(`Duplicate ticket provider: ${provider.id}`);
      tracked.set(provider.id, {
        provider,
        state: 'pending',
        lastSuccessAt: null,
        lastRunStart: null,
      });
    },
  };

  async function fetchWithTimeout(provider: TicketProvider, since: number) {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('Provider timed out'));
      }, options.timeoutMs);
    });
    try {
      return await Promise.race([
        Promise.resolve().then(() =>
          provider.fetchSince(since, { signal: controller.signal }),
        ),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Returns the number of new tickets; never throws. */
  async function pollOne(entry: Tracked, startedAt: number): Promise<number> {
    const { provider } = entry;
    const since =
      entry.lastRunStart === null
        ? startedAt - options.retentionDays * DAY_MS
        : entry.lastRunStart - OVERLAP_MS;
    try {
      const result: unknown = await fetchWithTimeout(provider, since);
      if (!Array.isArray(result)) throw new Error('Provider returned no array');
      if (result.length > MAX_EVENTS_PER_FETCH)
        options.warn(
          `admin-tickets: provider ${provider.id} returned more than ${MAX_EVENTS_PER_FETCH} events, the rest was dropped`,
        );
      const valid = [];
      let dropped = 0;
      for (const event of result.slice(0, MAX_EVENTS_PER_FETCH)) {
        const checked = validateEvent(event, {
          source: provider.id,
          now: options.now(),
          retentionDays: options.retentionDays,
        });
        if (checked) valid.push(checked);
        else dropped++;
      }
      if (dropped > 0)
        options.warn(
          `admin-tickets: dropped ${dropped} invalid events of provider ${provider.id}`,
        );
      const added = await options.store().upsert(valid, options.now());
      entry.state = 'ok';
      entry.lastSuccessAt = options.now();
      entry.lastRunStart = startedAt;
      return added;
    } catch {
      // Neither the error text nor event content reaches the log.
      entry.state = 'failed';
      options.warn(`admin-tickets: provider ${provider.id} failed`);
      return 0;
    }
  }

  async function cycle() {
    const startedAt = options.now();
    const counts = await Promise.allSettled(
      [...tracked.values()].map((entry) => pollOne(entry, startedAt)),
    );
    const added = counts.reduce(
      (sum, r) => sum + (r.status === 'fulfilled' ? r.value : 0),
      0,
    );
    if (added > 0) options.onIngested(added, options.now());
  }

  return {
    registry,
    /** After this call `registerProvider` throws. */
    markStarted() {
      started = true;
    },
    /** One run over all providers; a call during a run returns that run. */
    run(): Promise<void> {
      running ??= cycle().finally(() => {
        running = undefined;
      });
      return running;
    },
    status(): SourceStatus[] {
      return [...tracked.values()].map((e) => ({
        id: e.provider.id,
        name: e.provider.name,
        state: e.state,
        lastSuccessAt: e.lastSuccessAt,
      }));
    },
  };
}
export type Poller = ReturnType<typeof createPoller>;
