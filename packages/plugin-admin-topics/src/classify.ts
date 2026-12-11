import type {
  AdminChatsReaderV1,
  ChatCompletionInput,
  Locale,
} from '@kieksme/csp-sdk';
import {
  BATCH_SIZE,
  BREAKER_FAILURES,
  BREAKER_OPEN_MS,
  CALL_TIMEOUT_MS,
  CHARS_PER_TOKEN,
  DAY_MS,
  LOOKBACK_MS,
  MAX_CONCURRENT_CALLS,
  MAX_CONVERSATIONS_PER_RUN,
  MAX_NEW_TOPICS_PER_RUN,
  MAX_OUTPUT_TOKENS,
  MAX_TOPICS,
  PAGE_SIZE,
  SETTLE_MS,
} from './limits.js';
import { prepareMessages } from './mask.js';
import { buildPrompt, parseOutput } from './prompt.js';
import {
  iso,
  utcDay,
  type Assignment,
  type TopicRef,
  type TopicStore,
} from './store.js';
import { NEW_TOPIC, cleanLabel, topicKey } from './topics.js';

export type State =
  | 'idle'
  | 'running'
  | 'budget_exhausted'
  | 'provider_unavailable'
  | 'not_configured'
  | 'not_installed'
  | 'not_available';
export type Reason =
  | 'no_provider'
  | 'no_budget'
  | 'chats_missing'
  | 'chats_unavailable'
  | 'content_not_stored';
export type RunResult =
  'ok' | 'budget_exhausted' | 'provider_unavailable' | 'error';

/** Where conversations and the model come from; resolved anew for every run and request. */
export type Source =
  | {
      ok: true;
      reader: AdminChatsReaderV1;
      complete: (input: ChatCompletionInput) => Promise<string>;
      /** Demo: synthetic source and fake model, no budget, no usage. */
      demo: boolean;
    }
  | {
      ok: false;
      state: 'not_configured' | 'not_installed' | 'not_available';
      reason: Reason;
    };

export interface RunnerOptions {
  store: TopicStore;
  now: () => number;
  locale: Locale;
  model?: string;
  dailyTokenBudget?: number;
  resolve: () => Source;
  /** Called with a payload without any conversation content. */
  publish: (payload: Record<string, unknown>) => void;
  /** Messages carry no content, keys or provider text. */
  warn: (message: string) => void;
}

export interface Status {
  state: State;
  reason: Reason | null;
  demo: boolean;
  budget: { dailyTokens: number; usedToday: number; resetsAt: string } | null;
  circuit: { open: boolean; until: string | null };
  lastRun: {
    at: string;
    durationMs: number;
    classified: number;
    unclassified: number;
    result: RunResult;
  } | null;
  topicCount: number;
}
export const isActive = (state: State) =>
  state !== 'not_configured' &&
  state !== 'not_installed' &&
  state !== 'not_available';

/** Rough, deliberately conservative token estimate. */
const estimate = (chars: number) => Math.ceil(chars / CHARS_PER_TOKEN);

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('aborted'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, { once: true });
    promise
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', abort));
  });
}

interface Candidate {
  id: string;
  startedAt: number;
  lastActivityAt: number;
  messages: string[];
}

export function createRunner(options: RunnerOptions) {
  const { store, now, locale } = options;
  const controller = new AbortController();
  let running: Promise<void> | undefined;
  let exhaustedDay: string | undefined;
  let lastRun: Status['lastRun'] = null;
  const breaker = { failures: 0, openUntil: 0 };
  const breakerOpen = () =>
    breaker.failures >= BREAKER_FAILURES && now() < breaker.openUntil;
  const probing = () =>
    breaker.failures >= BREAKER_FAILURES && now() >= breaker.openUntil;

  const info = (): { state: State; reason: Reason | null; source: Source } => {
    const source = options.resolve();
    if (!source.ok)
      return { state: source.state, reason: source.reason, source };
    const state: State = running
      ? 'running'
      : breakerOpen()
        ? 'provider_unavailable'
        : exhaustedDay === utcDay(now())
          ? 'budget_exhausted'
          : 'idle';
    return { state, reason: null, source };
  };
  let lastState: State | undefined = info().state;
  const emitState = () => {
    const { state } = info();
    if (state === lastState) return;
    lastState = state;
    options.publish({ type: 'state', state });
  };

  async function execute(source: Extract<Source, { ok: true }>) {
    const started = now();
    const budget = source.demo ? undefined : options.dailyTokenBudget;
    const used = new Map<string, number>();
    let inFlight = 0;
    let stopped: 'budget' | 'provider' | 'error' | 'aborted' | undefined;
    let failedBatches = 0;
    let classified = 0;
    let unclassified = 0;
    const usedOn = async (day: string) => {
      if (!used.has(day)) used.set(day, await store.usage(day));
      return used.get(day)!;
    };

    // Known topics and the allowance for new ones; updated before a batch is written.
    const known = new Map((await store.topics()).map((t) => [t.key, t.label]));
    let newTopics = 0;
    const decide = (topic: string | null): TopicRef | null => {
      if (topic === null) return null;
      const label = cleanLabel(topic);
      const key = topicKey(label);
      if (!key) return null;
      const existing = known.get(key);
      if (existing !== undefined) return { key, label: existing };
      if (
        !NEW_TOPIC.test(topic.trim()) ||
        newTopics >= MAX_NEW_TOPICS_PER_RUN ||
        known.size >= MAX_TOPICS
      )
        return null;
      known.set(key, label);
      newTopics++;
      return { key, label };
    };
    const write = async (assignments: Assignment[]) => {
      try {
        await store.save(assignments, now());
      } catch {
        options.warn('admin-topics could not store assignments');
        stopped ??= 'error';
        return;
      }
      for (const a of assignments) a.topic ? classified++ : unclassified++;
    };

    // Conversations that are finished, recent and not yet assigned, oldest first.
    const candidates: Candidate[] = [];
    try {
      const t = now();
      let after: { at: number; id: string } | undefined;
      while (candidates.length < MAX_CONVERSATIONS_PER_RUN) {
        const page = await source.reader.listForClassification({
          lastActivityFrom: t - LOOKBACK_MS,
          lastActivityTo: t - SETTLE_MS,
          limit: PAGE_SIZE,
          ...(after ? { after } : {}),
        });
        const done = await store.assigned(page.items.map((i) => i.id));
        for (const item of page.items)
          if (
            !done.has(item.id) &&
            item.startedAt >= t - LOOKBACK_MS &&
            candidates.length < MAX_CONVERSATIONS_PER_RUN
          )
            candidates.push({
              id: item.id,
              startedAt: item.startedAt,
              lastActivityAt: item.lastActivityAt,
              messages: prepareMessages(item.userMessages),
            });
        if (!page.next) break;
        after = page.next;
      }
    } catch {
      options.warn('admin-topics could not read conversations');
      stopped = 'error';
    }

    const toAssignment = (
      c: Candidate,
      topic: TopicRef | null,
    ): Assignment => ({
      conversationId: c.id,
      topic,
      startedAt: c.startedAt,
      lastActivityAt: c.lastActivityAt,
    });
    const send = candidates.filter((c) => c.messages.length > 0);
    // Nothing worth sending: unclassified without a model call.
    const empty = candidates.filter((c) => c.messages.length === 0);
    for (let i = 0; i < empty.length && !stopped; i += BATCH_SIZE)
      await write(
        empty.slice(i, i + BATCH_SIZE).map((c) => toAssignment(c, null)),
      );

    async function processBatch(batch: Candidate[]) {
      const messages = buildPrompt(locale, [...known.values()], batch);
      const input = estimate(
        messages.reduce((n, m) => n + m.content.length, 0),
      );
      const day = utcDay(now());
      let reserved = 0;
      if (budget !== undefined) {
        const current = await usedOn(day);
        reserved = input + MAX_OUTPUT_TOKENS;
        if (current + inFlight + reserved > budget) {
          stopped ??= 'budget';
          return;
        }
        inFlight += reserved;
      }
      const record = async (tokens: number) => {
        if (budget === undefined) return;
        inFlight -= reserved;
        used.set(day, used.get(day)! + tokens);
        try {
          await store.addUsage(day, tokens);
        } catch {
          options.warn('admin-topics could not record the token usage');
        }
      };
      let text: unknown;
      try {
        const signal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(CALL_TIMEOUT_MS),
        ]);
        text = await withAbort(
          source.complete({
            messages,
            ...(options.model ? { model: options.model } : {}),
            maxTokens: MAX_OUTPUT_TOKENS,
            signal,
          }),
          signal,
        );
      } catch {
        await record(input);
        if (controller.signal.aborted) {
          stopped ??= 'aborted';
          return;
        }
        failedBatches++;
        breaker.failures++;
        if (breaker.failures >= BREAKER_FAILURES) {
          breaker.openUntil = now() + BREAKER_OPEN_MS;
          stopped ??= 'provider';
        }
        options.warn('admin-topics model call failed');
        return;
      }
      breaker.failures = 0;
      breaker.openUntil = 0;
      const output = typeof text === 'string' ? text : '';
      await record(
        input + Math.min(MAX_OUTPUT_TOKENS, estimate(output.length)),
      );
      // An invalid output as a whole leaves the whole batch unclassified.
      const topics = parseOutput(output, batch.length);
      await write(
        batch.map((c, i) => toAssignment(c, topics ? decide(topics[i]) : null)),
      );
    }

    const queue: Candidate[][] = [];
    for (let i = 0; i < send.length; i += BATCH_SIZE)
      queue.push(send.slice(i, i + BATCH_SIZE));
    // After an open breaker one batch tries the provider alone.
    if (probing() && queue.length && !stopped)
      await processBatch(queue.shift()!);
    const worker = async () => {
      for (let batch = queue.shift(); batch && !stopped; batch = queue.shift())
        await processBatch(batch);
    };
    await Promise.all(
      Array.from(
        { length: Math.min(MAX_CONCURRENT_CALLS, queue.length) },
        worker,
      ),
    );

    if (stopped === 'aborted') return;
    if (stopped === 'budget') exhaustedDay = utcDay(now());
    lastRun = {
      at: iso(started),
      durationMs: Math.max(0, now() - started),
      classified,
      unclassified,
      result:
        stopped === 'budget'
          ? 'budget_exhausted'
          : stopped === 'provider'
            ? 'provider_unavailable'
            : stopped === 'error' || failedBatches > 0
              ? 'error'
              : 'ok',
    };
    if (classified + unclassified > 0)
      options.publish({ type: 'updated', at: now(), classified });
  }

  return {
    info: () => {
      const { state, reason } = info();
      return { state, reason };
    },
    /** Runs one classification pass; never more than one at a time, never throws. */
    run(): Promise<void> {
      if (running || controller.signal.aborted)
        return running ?? Promise.resolve();
      const { source } = info();
      if (!source.ok || breakerOpen() || exhaustedDay === utcDay(now())) {
        emitState();
        return Promise.resolve();
      }
      running = execute(source)
        .catch(() => {
          options.warn('admin-topics run failed');
          lastRun = {
            at: iso(now()),
            durationMs: 0,
            classified: 0,
            unclassified: 0,
            result: 'error',
          };
        })
        .finally(() => {
          running = undefined;
          emitState();
        });
      emitState();
      return running;
    },
    async status(): Promise<Status> {
      const { state, reason, source } = info();
      const demo = source.ok && source.demo;
      const today = now();
      const budget = options.dailyTokenBudget;
      return {
        state,
        reason,
        demo,
        budget:
          budget === undefined || demo
            ? null
            : {
                dailyTokens: budget,
                usedToday: await store.usage(utcDay(today)),
                resetsAt: iso(Math.floor(today / DAY_MS + 1) * DAY_MS),
              },
        circuit: {
          open: breakerOpen(),
          until: breakerOpen() ? iso(breaker.openUntil) : null,
        },
        lastRun,
        topicCount: (await store.topics()).length,
      };
    },
    /** Aborts running model calls and waits for the run to end. */
    async stop(waitMs: number) {
      controller.abort();
      await Promise.race([
        running,
        new Promise((resolve) => setTimeout(resolve, waitMs).unref()),
      ]);
    },
  };
}
export type Runner = ReturnType<typeof createRunner>;
