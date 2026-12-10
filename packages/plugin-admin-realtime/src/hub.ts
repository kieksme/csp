import { z } from 'zod';
import { isAdminTopic } from '@kieksme/csp-sdk';
import type {
  AdminContext,
  AdminIdentity,
  AdminAuthResult,
  ServerContext,
} from '@kieksme/csp-sdk';
import type { WebSocket } from '@fastify/websocket';
import type { RealtimeSettings } from './config.js';

/** Binding close codes; documented in docs/admin.md. */
export const CLOSE = {
  shutdown: 1001,
  tooBig: 1009,
  slowConsumer: 1013,
  tokenExpired: 4001,
  unauthorized: 4401,
  forbidden: 4403,
  idle: 4408,
  limit: 4429,
  unavailable: 4503,
} as const;
const FAILURES = {
  unauthorized: CLOSE.unauthorized,
  forbidden: CLOSE.forbidden,
  rateLimited: CLOSE.limit,
  unavailable: CLOSE.unavailable,
} as const satisfies Record<
  Extract<AdminAuthResult, { ok: false }>['reason'],
  number
>;
const OPEN = 1;
const CLOSED = 3;
const MAX_EVENT_BYTES = 256 * 1024;
const SNAPSHOT_TIMEOUT_MS = 5000;
/** `setTimeout` takes a signed 32-bit delay. */
const MAX_TIMER_MS = 2 ** 31 - 1;
const SHUTDOWN_GRACE_MS = 1000;
/** Pending subscribe and unsubscribe messages per connection, as a multiple of the subscription limit. */
const QUEUE_FACTOR = 4;

const topic = z.string().refine(isAdminTopic);
const authMessage = z
  .object({ type: z.literal('auth'), token: z.string().min(1) })
  .strict();
const clientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('subscribe'), topic }).strict(),
  z.object({ type: z.literal('unsubscribe'), topic }).strict(),
]);

interface Entry {
  conn: Connection;
  /** Set while a snapshot is being prepared; events wait here until `subscribed` is sent. */
  buffer?: { seq: number; text: string }[];
}
interface Connection {
  socket: WebSocket;
  ip: string;
  state: 'unauthenticated' | 'authenticating' | 'authenticated';
  identity?: AdminIdentity;
  /** Key of the per-identity counter; set once counted. */
  identityKey?: string;
  alive: boolean;
  /** A close was initiated; nothing is sent any more. */
  closing: boolean;
  released: boolean;
  subscriptions: Map<string, Entry>;
  /** Subscribe and unsubscribe run one after the other, in arrival order. */
  queue: Promise<void>;
  queued: number;
  authTimer?: NodeJS.Timeout;
  expiryTimer?: NodeJS.Timeout;
  idleTimer?: NodeJS.Timeout;
}

/** Timers never keep the process alive. */
function timer(fn: () => void, ms: number) {
  return setTimeout(fn, ms).unref();
}

/** In-process hub: connections, topics, sequence numbers and fan-out. */
export function createHub(
  app: ServerContext['app'],
  admin: AdminContext,
  settings: RealtimeSettings,
) {
  const connections = new Set<Connection>();
  const perIdentity = new Map<string, number>();
  const subscribers = new Map<string, Set<Entry>>();
  const sequences = new Map<string, number>();
  let accepting = true;
  let stopping: Promise<void> | undefined;

  const heartbeat = setInterval(() => {
    for (const conn of connections) {
      if (!conn.alive) {
        conn.socket.terminate();
        continue;
      }
      conn.alive = false;
      try {
        conn.socket.ping();
      } catch {
        conn.socket.terminate();
      }
    }
  }, settings.heartbeatIntervalMs).unref();

  /** Stops everything that acts for the connection; safe to call repeatedly. */
  function detach(conn: Connection) {
    clearTimeout(conn.authTimer);
    clearTimeout(conn.expiryTimer);
    clearTimeout(conn.idleTimer);
    for (const [name, entry] of conn.subscriptions) unsubscribe(name, entry);
  }
  function unsubscribe(name: string, entry: Entry) {
    entry.conn.subscriptions.delete(name);
    const set = subscribers.get(name);
    set?.delete(entry);
    if (set?.size === 0) subscribers.delete(name);
  }
  /** Frees the connection's slots exactly once, when the socket is gone. */
  function release(conn: Connection) {
    if (conn.released) return;
    conn.released = true;
    conn.closing = true;
    detach(conn);
    connections.delete(conn);
    if (conn.identityKey !== undefined) {
      const left = (perIdentity.get(conn.identityKey) ?? 1) - 1;
      if (left > 0) perIdentity.set(conn.identityKey, left);
      else perIdentity.delete(conn.identityKey);
    }
  }
  /** Rejections and closes carry a code and no reason text. */
  function close(conn: Connection, code: number) {
    if (conn.closing) return;
    conn.closing = true;
    detach(conn);
    try {
      conn.socket.close(code);
    } catch {
      conn.socket.terminate();
    }
  }
  function send(conn: Connection, text: string) {
    if (conn.closing || conn.socket.readyState !== OPEN) return false;
    if (conn.socket.bufferedAmount > settings.maxBufferedBytes) {
      close(conn, CLOSE.slowConsumer);
      return false;
    }
    try {
      conn.socket.send(text);
    } catch {
      conn.socket.terminate();
      return false;
    }
    return true;
  }

  function armExpiry(conn: Connection, expiresAt: number) {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) return close(conn, CLOSE.tokenExpired);
    conn.expiryTimer = timer(
      () => armExpiry(conn, expiresAt),
      Math.min(remaining, MAX_TIMER_MS),
    );
  }
  /** Idle means authenticated without any subscription. */
  function armIdle(conn: Connection) {
    clearTimeout(conn.idleTimer);
    if (conn.closing || conn.state !== 'authenticated') return;
    if (conn.subscriptions.size > 0) return;
    conn.idleTimer = timer(() => {
      if (conn.subscriptions.size === 0 && conn.queued === 0)
        close(conn, CLOSE.idle);
    }, settings.idleTimeoutMs);
  }

  async function authenticate(conn: Connection, token: string) {
    conn.state = 'authenticating';
    let result: AdminAuthResult;
    try {
      result = await admin.authenticate(token, { ip: conn.ip });
    } catch {
      // Fail closed; the error may carry token content, so it is not logged.
      result = { ok: false, reason: 'unavailable' };
    }
    if (conn.closing) return;
    if (!result.ok) return close(conn, FAILURES[result.reason]);
    if (result.expiresAt !== undefined && result.expiresAt <= Date.now())
      return close(conn, CLOSE.unauthorized);
    const key = `${result.identity.provider}\u0000${result.identity.id}`;
    const count = perIdentity.get(key) ?? 0;
    if (count >= settings.maxConnectionsPerIdentity)
      return close(conn, CLOSE.limit);
    perIdentity.set(key, count + 1);
    conn.identityKey = key;
    conn.identity = result.identity;
    conn.state = 'authenticated';
    clearTimeout(conn.authTimer);
    if (result.expiresAt !== undefined) armExpiry(conn, result.expiresAt);
    armIdle(conn);
    send(conn, '{"type":"ready"}');
  }

  async function subscribe(conn: Connection, name: string) {
    const reject = (reason: 'forbidden' | 'unavailable' | 'limit') =>
      send(conn, JSON.stringify({ type: 'rejected', topic: name, reason }));
    const options = admin.topic(name);
    const identity = conn.identity!;
    let permitted = options !== undefined;
    if (options?.authorize) {
      try {
        permitted = (await options.authorize(identity)) === true;
      } catch {
        permitted = false;
      }
    }
    if (conn.closing) return;
    let entry = conn.subscriptions.get(name);
    if (!permitted || !options) {
      // A denied resync also drops the existing subscription.
      if (entry) unsubscribe(name, entry);
      return reject('forbidden');
    }
    const existing = entry !== undefined;
    if (!entry && conn.subscriptions.size >= settings.maxSubscriptions)
      return reject('limit');
    // Read before the provider runs; events published meanwhile wait in the buffer.
    const seq = sequences.get(name) ?? 0;
    entry ??= { conn };
    entry.buffer = [];
    conn.subscriptions.set(name, entry);
    let set = subscribers.get(name);
    if (!set) subscribers.set(name, (set = new Set()));
    set.add(entry);
    let message: string;
    try {
      const snapshot = options.snapshot
        ? await withTimeout(async () => options.snapshot!(identity))
        : undefined;
      message = JSON.stringify({
        type: 'subscribed',
        topic: name,
        seq,
        ts: new Date().toISOString(),
        ...(options.snapshot ? { snapshot } : {}),
      });
    } catch {
      // Names the topic only: provider errors and snapshots can hold data.
      app.log.warn({ topic: name }, 'Admin realtime snapshot failed');
      const waiting = entry.buffer;
      entry.buffer = undefined;
      if (!existing) unsubscribe(name, entry);
      else if (!conn.closing) for (const e of waiting) send(conn, e.text);
      return reject('unavailable');
    }
    if (conn.closing) return;
    const waiting = entry.buffer;
    entry.buffer = undefined;
    if (!send(conn, message)) return;
    for (const event of waiting) if (event.seq > seq) send(conn, event.text);
  }

  function enqueue(
    conn: Connection,
    name: string,
    action: 'subscribe' | 'unsubscribe',
  ) {
    if (conn.queued >= settings.maxSubscriptions * QUEUE_FACTOR) {
      if (action === 'subscribe')
        send(
          conn,
          JSON.stringify({ type: 'rejected', topic: name, reason: 'limit' }),
        );
      return;
    }
    conn.queued++;
    conn.queue = conn.queue
      .then(async () => {
        if (conn.closing) return;
        if (action === 'subscribe') {
          await subscribe(conn, name);
          return;
        }
        const entry = conn.subscriptions.get(name);
        if (entry) unsubscribe(name, entry);
      })
      .catch(() => {
        // A failing task never blocks the next one.
        app.log.warn({ topic: name }, 'Admin realtime subscription failed');
      })
      .finally(() => {
        conn.queued--;
        armIdle(conn);
      });
  }

  function onMessage(conn: Connection, data: unknown, isBinary: boolean) {
    if (conn.closing) return;
    if (conn.state !== 'authenticated') {
      // Only a valid auth message is acceptable before authentication.
      if (conn.state === 'authenticating' || isBinary)
        return close(conn, CLOSE.unauthorized);
      const parsed = authMessage.safeParse(parseJson(data));
      if (!parsed.success) return close(conn, CLOSE.unauthorized);
      void authenticate(conn, parsed.data.token);
      return;
    }
    armIdle(conn);
    if (isBinary) return;
    // Invalid input is ignored without a reply or a log of its content.
    const parsed = clientMessage.safeParse(parseJson(data));
    if (parsed.success) enqueue(conn, parsed.data.topic, parsed.data.type);
  }

  return {
    accept(socket: WebSocket, ip: string) {
      if (!accepting) return void socket.close(CLOSE.shutdown);
      if (connections.size >= settings.maxConnections)
        return void socket.close(CLOSE.limit);
      const conn: Connection = {
        socket,
        ip,
        state: 'unauthenticated',
        alive: true,
        closing: false,
        released: false,
        subscriptions: new Map(),
        queue: Promise.resolve(),
        queued: 0,
      };
      connections.add(conn);
      conn.authTimer = timer(
        () => close(conn, CLOSE.unauthorized),
        settings.authTimeoutMs,
      );
      socket.on('message', (data, isBinary) => onMessage(conn, data, isBinary));
      socket.on('pong', () => {
        conn.alive = true;
      });
      socket.on('close', () => release(conn));
    },

    /** Socket errors: `ws` closes protocol violations (such as 1009) itself; anything else is cut. */
    onSocketError(error: Error, socket: WebSocket) {
      app.log.debug(
        { code: (error as { code?: string }).code },
        'Admin realtime socket error',
      );
      if (!(error as { code?: string }).code?.startsWith('WS_ERR_'))
        socket.terminate();
    },

    publish(name: string, payload: unknown) {
      const drop = (reason: string) =>
        app.log.warn(
          {
            topic: typeof name === 'string' ? name.slice(0, 64) : typeof name,
            reason,
          },
          'Admin realtime event dropped',
        );
      if (!isAdminTopic(name)) return drop('invalid topic');
      if (!admin.topic(name)) return drop('unregistered topic');
      let body: string | undefined;
      try {
        body = JSON.stringify(payload);
      } catch {
        return drop('payload not serializable');
      }
      if (body === undefined) return drop('payload not serializable');
      if (Buffer.byteLength(body) > MAX_EVENT_BYTES)
        return drop('event too large');
      const seq = (sequences.get(name) ?? 0) + 1;
      sequences.set(name, seq);
      // Serialized once for all subscribers.
      const text = `{"type":"event","topic":${JSON.stringify(name)},"seq":${seq},"ts":"${new Date().toISOString()}","payload":${body}}`;
      for (const entry of [...(subscribers.get(name) ?? [])]) {
        if (entry.buffer) entry.buffer.push({ seq, text });
        else send(entry.conn, text);
      }
    },

    /** Closes every socket with 1001, then clears timers and state. */
    shutdown: (): Promise<void> => (stopping ??= stop()),
  };

  async function stop() {
    accepting = false;
    clearInterval(heartbeat);
    const open = [...connections];
    const gone = Promise.all(
      open.map(
        (conn) =>
          new Promise<void>((resolve) => {
            if (conn.socket.readyState === CLOSED) return resolve();
            conn.socket.once('close', () => resolve());
          }),
      ),
    );
    for (const conn of open) close(conn, CLOSE.shutdown);
    let grace: NodeJS.Timeout | undefined;
    await Promise.race([
      gone,
      new Promise((resolve) => {
        grace = setTimeout(resolve, SHUTDOWN_GRACE_MS);
      }),
    ]);
    clearTimeout(grace);
    // A peer that ignores the close handshake is cut.
    for (const conn of open) {
      conn.socket.terminate();
      release(conn);
    }
  }
}
function parseJson(data: unknown): unknown {
  try {
    return JSON.parse(String(data));
  } catch {
    return undefined;
  }
}

/** Rejects after the snapshot timeout; the timer never outlives the call. */
async function withTimeout<T>(run: () => Promise<T>): Promise<T> {
  let handle: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      run(),
      new Promise<never>((_, reject) => {
        handle = timer(() => reject(new Error('timeout')), SNAPSHOT_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(handle);
  }
}
