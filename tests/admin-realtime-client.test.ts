import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRealtime } from '../packages/plugin-admin/spa/src/realtime.js';
import type {
  AdminRealtimeHandlers,
  AdminRealtimeState,
} from '../packages/sdk/src/index.js';

// Fake WebSocket: the test plays the server.
class FakeSocket {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: Record<string, unknown>[] = [];
  closedWith: number | undefined;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1000) {
    this.closedWith = code;
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  /** The server ends the connection. */
  serverClose(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const URL = 'ws://admin.example.invalid/admin/ws';
const flush = () => vi.advanceTimersByTimeAsync(0);
const last = () => FakeSocket.all[FakeSocket.all.length - 1]!;

function setup(token = vi.fn(async () => 'token-' + tokens++)) {
  const realtime = createRealtime({
    token,
    url: URL,
    WebSocket: FakeSocket as unknown as typeof WebSocket,
  });
  const log = {
    states: [] as unknown[],
    events: [] as unknown[],
    connection: [] as AdminRealtimeState[],
  };
  const handlers: AdminRealtimeHandlers<unknown> = {
    onState: (payload) => log.states.push(payload),
    onEvent: (payload) => log.events.push(payload),
    onConnection: (state) => log.connection.push(state),
  };
  return { realtime, token, log, handlers };
}
let tokens = 0;

/** Connects, authenticates and subscribes; returns the live socket. */
async function goLive(ctx: ReturnType<typeof setup>, seq = 3) {
  const unsubscribe = ctx.realtime.subscribe('kuma.status', ctx.handlers);
  await flush();
  const socket = last();
  socket.open();
  socket.receive({ type: 'ready' });
  socket.receive({
    type: 'subscribed',
    topic: 'kuma.status',
    seq,
    ts: 'x',
    snapshot: { value: 'snapshot' },
  });
  return { socket, unsubscribe };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  tokens = 0;
});
afterEach(() => vi.useRealTimers());

describe('realtime client of the admin SPA', () => {
  it('opens only with the first subscription and sends auth first, never the token in the URL', async () => {
    const ctx = setup();
    expect(FakeSocket.all).toHaveLength(0);
    ctx.realtime.subscribe('kuma.status', ctx.handlers);
    await flush();
    expect(FakeSocket.all).toHaveLength(1);
    const socket = last();
    expect(socket.url).toBe(URL);
    expect(socket.url).not.toContain('token');
    expect(socket.sent).toEqual([]);
    socket.open();
    expect(socket.sent).toEqual([{ type: 'auth', token: 'token-0' }]);
    // Subscribing only follows `ready`.
    socket.receive({ type: 'ready' });
    expect(socket.sent[1]).toEqual({ type: 'subscribe', topic: 'kuma.status' });
    expect(ctx.log.connection).toEqual(['connecting']);
  });

  it('shares one socket and replaces state and sequence base with subscribed', async () => {
    const ctx = setup();
    const { socket } = await goLive(ctx, 5);
    expect(ctx.log.states).toEqual([{ value: 'snapshot' }]);
    expect(ctx.log.connection).toEqual(['connecting', 'live']);

    const second = setup().handlers;
    const other = vi.fn();
    ctx.realtime.subscribe('kuma.status', { ...second, onState: other });
    expect(FakeSocket.all).toHaveLength(1);

    // Older and equal sequence numbers are ignored, newer ones delivered.
    for (const seq of [4, 5, 6])
      socket.receive({
        type: 'event',
        topic: 'kuma.status',
        seq,
        ts: 'x',
        payload: { seq },
      });
    expect(ctx.log.events).toEqual([{ seq: 6 }]);

    // A new snapshot moves the base, even backwards (the server restarted).
    socket.receive({
      type: 'subscribed',
      topic: 'kuma.status',
      seq: 1,
      ts: 'x',
      snapshot: { value: 'again' },
    });
    expect(ctx.log.states).toEqual([{ value: 'snapshot' }, { value: 'again' }]);
    socket.receive({
      type: 'event',
      topic: 'kuma.status',
      seq: 2,
      ts: 'x',
      payload: { seq: 2 },
    });
    expect(ctx.log.events).toEqual([{ seq: 6 }, { seq: 2 }]);
  });

  it('reconnects with backoff after 1013 and subscribes again', async () => {
    const ctx = setup();
    const { socket } = await goLive(ctx);
    socket.serverClose(1013);
    expect(ctx.log.connection.at(-1)).toBe('offline');
    await vi.advanceTimersByTimeAsync(999);
    expect(FakeSocket.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeSocket.all).toHaveLength(2);
    const next = last();
    next.open();
    // A fresh token for every connection.
    expect(next.sent).toEqual([{ type: 'auth', token: 'token-1' }]);
    next.receive({ type: 'ready' });
    expect(next.sent[1]).toEqual({ type: 'subscribe', topic: 'kuma.status' });
    next.receive({
      type: 'subscribed',
      topic: 'kuma.status',
      seq: 9,
      ts: 'x',
      snapshot: { value: 'after' },
    });
    expect(ctx.log.states.at(-1)).toEqual({ value: 'after' });
    expect(ctx.log.connection.at(-1)).toBe('live');
  });

  it('doubles the delay up to 30 seconds while the connection keeps failing', async () => {
    const ctx = setup();
    ctx.realtime.subscribe('kuma.status', ctx.handlers);
    await flush();
    const delays: number[] = [];
    for (let i = 0; i < 7; i++) {
      const count = FakeSocket.all.length;
      last().serverClose(1006);
      let waited = 0;
      while (FakeSocket.all.length === count) {
        await vi.advanceTimersByTimeAsync(500);
        waited += 500;
      }
      delays.push(waited);
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    expect(ctx.log.connection.at(-1)).toBe('offline');
  });

  it('goes offline for good after 4403', async () => {
    const ctx = setup();
    const { socket } = await goLive(ctx);
    socket.serverClose(4403);
    expect(ctx.log.connection.at(-1)).toBe('offline');
    await vi.advanceTimersByTimeAsync(120000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it('goes offline when the subscription is rejected', async () => {
    const ctx = setup();
    const unsubscribe = ctx.realtime.subscribe('kuma.status', ctx.handlers);
    await flush();
    const socket = last();
    socket.open();
    socket.receive({ type: 'ready' });
    socket.receive({
      type: 'rejected',
      topic: 'kuma.status',
      reason: 'forbidden',
    });
    expect(ctx.log.connection.at(-1)).toBe('offline');
    expect(ctx.log.states).toEqual([]);
    unsubscribe();
  });

  it('renews the token and reconnects once after 4401, then gives up without a loop', async () => {
    const ctx = setup();
    ctx.realtime.subscribe('kuma.status', ctx.handlers);
    await flush();
    const first = last();
    first.open();
    first.serverClose(4401);
    await flush();
    // One immediate second attempt with a new token.
    expect(FakeSocket.all).toHaveLength(2);
    const second = last();
    second.open();
    expect(second.sent).toEqual([{ type: 'auth', token: 'token-1' }]);
    second.serverClose(4401);
    await vi.advanceTimersByTimeAsync(120000);
    expect(FakeSocket.all).toHaveLength(2);
    expect(ctx.token).toHaveBeenCalledTimes(2);
    expect(ctx.log.connection.at(-1)).toBe('offline');
  });

  it('goes offline with backoff when the endpoint does not exist', async () => {
    const ctx = setup();
    ctx.realtime.subscribe('kuma.status', ctx.handlers);
    await flush();
    last().serverClose(1006);
    expect(ctx.log.connection).toEqual(['connecting', 'offline']);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('goes offline with backoff when no token can be fetched', async () => {
    const token = vi.fn(async () => {
      throw new Error('no session');
    });
    const ctx = setup(token);
    ctx.realtime.subscribe('kuma.status', ctx.handlers);
    await flush();
    expect(FakeSocket.all).toHaveLength(0);
    expect(ctx.log.connection.at(-1)).toBe('offline');
    await vi.advanceTimersByTimeAsync(1000);
    expect(token).toHaveBeenCalledTimes(2);
  });

  it('closes the socket with the last unsubscribe and opens a new one later', async () => {
    const ctx = setup();
    const { socket, unsubscribe } = await goLive(ctx);
    const second = ctx.realtime.subscribe('kuma.status', ctx.handlers);
    unsubscribe();
    expect(socket.closedWith).toBeUndefined();
    second();
    expect(socket.closedWith).toBe(1000);
    // No reconnect without subscribers.
    await vi.advanceTimersByTimeAsync(120000);
    expect(FakeSocket.all).toHaveLength(1);
    // Ending twice does no harm.
    second();
    ctx.realtime.subscribe('kuma.status', ctx.handlers);
    await flush();
    expect(FakeSocket.all).toHaveLength(2);
  });
});
