import type {
  AdminRealtimeHandlers,
  AdminRealtimeState,
} from '@kieksme/csp-sdk';

// Client of `/admin/ws`; the protocol is described in docs/admin.md.
const FIRST_DELAY_MS = 1000;
const MAX_DELAY_MS = 30000;
/** Close codes after which the token is renewed and the connection reopened at once. */
const TOKEN_CODES = new Set([4001, 4401]);
/** The server refuses this identity; asking again would not help. */
const FORBIDDEN = 4403;
/** A second refusal of the token in a row ends the attempts. */
const MAX_TOKEN_REFUSALS = 2;

export interface RealtimeOptions {
  /** Fetches the token anew for every connection; it never leaves this module. */
  token: () => Promise<string>;
  /** Defaults to `/admin/ws` on the own origin (`ws:` or `wss:`). */
  url?: string;
  /** For tests. */
  WebSocket?: typeof WebSocket;
}

export interface Realtime {
  subscribe<T>(topic: string, handlers: AdminRealtimeHandlers<T>): () => void;
}

interface Subscriber {
  handlers: AdminRealtimeHandlers<never>;
  /** Last state this subscriber was told. */
  told?: AdminRealtimeState;
}
interface Topic {
  subscribers: Set<Subscriber>;
  /** Sequence number of the last state or event; older and equal events are dropped. */
  seq?: number;
  subscribed: boolean;
  rejected: boolean;
}

const wsUrl = () =>
  `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/admin/ws`;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * One shared WebSocket for all subscribers: opened with the first
 * subscription, closed with the last. A refused connection or a missing
 * endpoint (no `admin-realtime`) ends in `offline`, never in an error.
 */
export function createRealtime(options: RealtimeOptions): Realtime {
  const topics = new Map<string, Topic>();
  let socket: WebSocket | undefined;
  /** Counts connection attempts; an answer for an older one is ignored. */
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let connecting = false;
  let ready = false;
  /** A connection broke or could not be made since the last live state. */
  let failed = false;
  let failures = 0;
  let tokenRefusals = 0;
  /** No new attempt until the next first subscription. */
  let blocked = false;

  const stateOf = (topic: Topic): AdminRealtimeState => {
    if (blocked || topic.rejected) return 'offline';
    if (topic.subscribed) return 'live';
    return failed ? 'offline' : 'connecting';
  };
  /** Tells subscribers whose state changed. */
  function notify(only?: Topic) {
    for (const topic of only ? [only] : topics.values()) {
      const state = stateOf(topic);
      for (const subscriber of [...topic.subscribers]) {
        if (subscriber.told === state) continue;
        subscriber.told = state;
        subscriber.handlers.onConnection(state);
      }
    }
  }
  const send = (message: object) => {
    if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  };
  function reset() {
    for (const topic of topics.values()) {
      topic.subscribed = false;
      topic.rejected = false;
    }
    ready = false;
  }

  /** Ends the socket of this attempt without a reconnect. */
  function drop() {
    attempt++;
    connecting = false;
    clearTimeout(timer);
    timer = undefined;
    const old = socket;
    socket = undefined;
    ready = false;
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close(1000);
      } catch {
        // Already closed.
      }
    }
  }

  function retry(delay: number) {
    reset();
    notify();
    if (blocked || topics.size === 0) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void connect();
    }, delay);
  }
  function backoff() {
    failed = true;
    retry(Math.min(FIRST_DELAY_MS * 2 ** failures++, MAX_DELAY_MS));
  }

  async function connect() {
    if (socket || connecting || timer || blocked || topics.size === 0) return;
    const mine = ++attempt;
    connecting = true;
    let token: string;
    try {
      token = await options.token();
    } catch {
      if (mine === attempt) {
        connecting = false;
        backoff();
      }
      return;
    }
    if (mine !== attempt) return;
    connecting = false;
    let ws: WebSocket;
    try {
      ws = new (options.WebSocket ?? WebSocket)(options.url ?? wsUrl());
    } catch {
      return backoff();
    }
    socket = ws;
    ws.onopen = () => {
      // The token travels in the first message only, never in the URL.
      if (mine === attempt) send({ type: 'auth', token });
    };
    ws.onmessage = (event) => {
      if (mine === attempt) onMessage(event.data);
    };
    ws.onclose = (event) => {
      if (mine !== attempt) return;
      socket = undefined;
      onClose(event.code);
    };
  }

  function onClose(code: number) {
    if (code === FORBIDDEN) {
      blocked = true;
      return retry(0);
    }
    if (TOKEN_CODES.has(code)) {
      // A renewed token is fetched by `connect`; a repeated refusal is final.
      if (++tokenRefusals >= MAX_TOKEN_REFUSALS) {
        blocked = true;
        return retry(0);
      }
      failed = false;
      reset();
      notify();
      return void connect();
    }
    backoff();
  }

  function onMessage(data: unknown) {
    let message: unknown;
    try {
      message = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!record(message) || typeof message.type !== 'string') return;
    if (message.type === 'ready') {
      ready = true;
      failures = 0;
      tokenRefusals = 0;
      for (const name of topics.keys())
        send({ type: 'subscribe', topic: name });
      return;
    }
    const topic =
      typeof message.topic === 'string' ? topics.get(message.topic) : undefined;
    if (!topic) return;
    if (message.type === 'subscribed' && typeof message.seq === 'number') {
      // Replaces the state and the sequence base.
      topic.seq = message.seq;
      topic.subscribed = true;
      topic.rejected = false;
      failed = false;
      notify(topic);
      for (const subscriber of [...topic.subscribers])
        subscriber.handlers.onState(message.snapshot as never);
    } else if (message.type === 'event' && typeof message.seq === 'number') {
      if (!topic.subscribed || message.seq <= (topic.seq ?? 0)) return;
      topic.seq = message.seq;
      for (const subscriber of [...topic.subscribers])
        subscriber.handlers.onEvent(message.payload as never);
    } else if (message.type === 'rejected') {
      topic.subscribed = false;
      topic.rejected = true;
      notify(topic);
    }
  }

  return {
    subscribe<T>(name: string, handlers: AdminRealtimeHandlers<T>) {
      const subscriber: Subscriber = {
        handlers: handlers as AdminRealtimeHandlers<never>,
      };
      let topic = topics.get(name);
      if (!topic) {
        topic = { subscribers: new Set(), subscribed: false, rejected: false };
        topics.set(name, topic);
      }
      topic.subscribers.add(subscriber);
      subscriber.told = stateOf(topic);
      handlers.onConnection(subscriber.told);
      if (socket && ready) send({ type: 'subscribe', topic: name });
      else void connect();

      const joined = topic;
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        joined.subscribers.delete(subscriber);
        if (joined.subscribers.size > 0) return;
        topics.delete(name);
        if (topics.size > 0) return send({ type: 'unsubscribe', topic: name });
        // The last one: close the socket and forget everything.
        drop();
        blocked = false;
        failed = false;
        failures = 0;
        tokenRefusals = 0;
      };
    },
  };
}
