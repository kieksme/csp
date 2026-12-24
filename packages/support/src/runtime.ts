import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  createTranslator,
  type Capabilities,
  type ServerContext,
  type ChatEvent,
} from '@kieksme/csp-sdk';
import { supportMessages } from './messages.js';
import type { Store } from './store.js';
import {
  action,
  resolveConversation,
  requestSupport,
  append,
  conversation,
  delivery,
  emit,
  interrupt,
  status,
  owned,
  supportReply,
  ChatError,
  type Identity,
  type Conversation,
  type Message,
  type Delivery,
} from './conversations.js';
export interface SupportBridge {
  send(job: Delivery, conversation: Conversation): Promise<void>;
  close(): Promise<void>;
}
const messageSchema = z
  .object({
    id: z.string().uuid(),
    content: z.string().trim().min(1).max(4000),
  })
  .strict();
const idSchema = z.object({ id: z.string().uuid() });
function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ChatError(400, 'support.error.badRequest');
  return parsed.data;
}
function view(c: Conversation) {
  return {
    id: c.id,
    status: c.status,
    support: c.support,
    resolution: c.resolution,
    supportRequest: c.supportRequest,
    messages: c.messages,
    seq: c.events.at(-1)?.seq ?? 0,
    updatedAt: c.updatedAt,
  };
}
export async function setupConversations(
  ctx: ServerContext,
  store: Store,
  authenticate: (authorization?: string) => Promise<Identity>,
  demo: boolean,
  createBridge: (onTake: (id: string) => void) => Promise<SupportBridge>,
) {
  if (!ctx.chat) throw new Error('Support requires the chat engine');
  const { t } = createTranslator(ctx.locale, [supportMessages]);
  ctx.capabilities.provide('chat-auth', authenticate);
  await store.init();
  const retentionDays = z.coerce
    .number()
    .int()
    .min(1)
    .max(365)
    .default(30)
    .parse(ctx.env.CSP_CHAT_RETENTION_DAYS);
  await store.purge(retentionDays);
  // Single runtime recovers unfinished model output after a crash. Never silently resume a bot in support mode.
  for (const c of await store.list())
    if (c.generation)
      await store.change(c.id, (current, queue) => interrupt(current, queue));
  const controllers = new Map<string, AbortController>();
  const connections = new Map<string, number>();
  const streams = new Set<() => void>();
  let closing = false;
  let activeGenerations = 0;
  async function generate(id: string, messageId: string) {
    const controller = new AbortController();
    controllers.set(id, controller);
    const timer = setTimeout(
      () => controller.abort(),
      Number(ctx.env.CSP_CHAT_TIMEOUT_MS ?? 60000),
    );
    try {
      const c = await store.get(id);
      if (!c || c.generation !== messageId || c.status !== 'bot') return;
      let history = c.messages
        .filter((m) => m.kind !== 'system' && m.id !== messageId && m.complete)
        .slice(-19)
        .map((m) => ({
          role: m.kind === 'user' ? ('user' as const) : ('assistant' as const),
          content: m.content,
        }));
      while (
        history.reduce((n, m) => n + m.content.length, 0) > 16000 &&
        history.length > 1
      )
        history = history.slice(1);
      const persist = (event: ChatEvent) =>
        store.change(id, (current, queue) => {
          if (current.status !== 'bot' || current.generation !== messageId)
            return false;
          const message = current.messages.find((m) => m.id === messageId)!;
          if (event.type === 'delta') {
            const text = (event.data as { text: string }).text;
            if (message.content.length + text.length > 32000)
              throw new Error('Answer too long');
            message.content += text;
          } else if (event.type === 'responder')
            message.responder = event.data as Message['responder'];
          else if (event.type === 'sources')
            message.sources = event.data as Message['sources'];
          else {
            message.complete = true;
            delete current.generation;
            queue.push(delivery(current, 'message', message));
          }
          emit(current, 'message', message);
          return true;
        });
      let buffered = '',
        lastFlush = Date.now();
      for await (const event of ctx.chat!.stream(history, controller.signal)) {
        if (event.type === 'delta') {
          buffered += (event.data as { text: string }).text;
          if (buffered.length < 128 && Date.now() - lastFlush < 250) continue;
        }
        if (buffered) {
          const accepted = await persist({
            type: 'delta',
            data: { text: buffered },
          });
          buffered = '';
          lastFlush = Date.now();
          if (!accepted) {
            controller.abort();
            break;
          }
        }
        if (event.type !== 'delta' && !(await persist(event))) {
          controller.abort();
          break;
        }
      }
    } catch {
      await store
        .change(id, (c, queue) => {
          if (c.generation === messageId) interrupt(c, queue);
        })
        .catch(() => {});
    } finally {
      clearTimeout(timer);
      controllers.delete(id);
      activeGenerations--;
    }
  }
  const auth = (headers: { authorization?: string }) =>
    authenticate(headers.authorization);
  ctx.app.get('/api/v1/conversations/identity', async (req, reply) => {
    const owner = await auth(req.headers);
    return reply
      .header('Cache-Control', 'no-store, private')
      .send({ name: owner.name });
  });
  ctx.app.get('/api/v1/conversations', async (req) => {
    const owner = await auth(req.headers);
    return (await store.list(owner))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(view);
  });
  ctx.app.post('/api/v1/conversations', async (req, reply) => {
    const owner = await auth(req.headers);
    if (
      (await store.list(owner)).filter((c) => c.status !== 'closed').length >=
      10
    )
      throw new ChatError(429, 'support.error.closeFirst');
    const c = conversation(owner);
    await store.create(c);
    return reply.code(201).send(view(c));
  });
  ctx.app.get('/api/v1/conversations/:id', async (req) => {
    const { id } = validate(idSchema, req.params);
    return view(owned(await store.get(id), await auth(req.headers)));
  });
  const windows = new Map<string, { count: number; until: number }>();
  ctx.app.post('/api/v1/conversations/:id/messages', async (req, reply) => {
    const { id } = validate(idSchema, req.params),
      body = validate(messageSchema, req.body),
      owner = await auth(req.headers);
    const key = `${owner.tenantId}:${owner.userId}`,
      now = Date.now();
    for (const [k, w] of windows) if (w.until <= now) windows.delete(k);
    const window = windows.get(key) ?? { count: 0, until: now + 60000 };
    if (
      window.count >= Number(ctx.env.CSP_CHAT_RATE_LIMIT ?? 10) ||
      (windows.size >= 10000 && !windows.has(key))
    )
      throw new ChatError(429, 'support.error.waitMinute');
    let reserved = false;
    const generation = await store
      .change(id, (c, queue) => {
        owned(c, owner);
        if (c.messages.some((m) => m.id === body.id)) return undefined;
        if (c.status === 'closed')
          throw new ChatError(409, 'support.error.closedStartNew');
        if (c.generation)
          throw new ChatError(409, 'support.error.waitForAnswer');
        if (
          c.messages.length >= 500 ||
          c.messages.reduce((n, m) => n + m.content.length, 0) > 200000
        )
          throw new ChatError(409, 'support.error.startNew');
        if (
          c.status === 'bot' &&
          activeGenerations >= Number(ctx.env.CSP_CHAT_CONCURRENCY ?? 2)
        )
          throw new ChatError(429, 'support.error.retryShortly');
        const message: Message = {
          id: body.id,
          kind: 'user',
          content: body.content,
          complete: true,
        };
        append(c, message);
        queue.push(delivery(c, 'message', message));
        if (c.status !== 'bot') return undefined;
        const bot: Message = {
          id: randomUUID(),
          kind: 'bot',
          content: '',
          complete: false,
        };
        activeGenerations++;
        reserved = true;
        c.generation = bot.id;
        append(c, bot);
        return bot.id;
      })
      .catch((error) => {
        if (reserved) activeGenerations--;
        throw error;
      });
    window.count++;
    windows.set(key, window);
    if (generation) {
      if (!closing) void generate(id, generation);
      else activeGenerations--;
    }
    return reply.code(202).send({ accepted: true });
  });
  const dutyMap = parseDutyMap(ctx.env.CSP_SUPPORT_DUTY_USER_MAP);
  const fallback = (ctx.env.CSP_SUPPORT_FALLBACK_USER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (
    fallback.length > 20 ||
    fallback.some((id) => !/^[a-zA-Z0-9_-]{1,100}$/.test(id))
  )
    throw new Error('Invalid support fallback accounts');
  ctx.app.post('/api/v1/conversations/:id/request-support', async (req) => {
    const { id } = validate(idSchema, req.params),
      owner = await auth(req.headers);
    validate(z.object({}).strict(), req.body ?? {});
    const existing = owned(await store.get(id), owner);
    if (existing.status === 'bot') {
      await store.change(id, (c, queue) => {
        owned(c, owner);
        requestSupport(c, [], queue, t);
      });
    } else if (existing.status === 'closed')
      throw new ChatError(409, 'support.error.closed');
    controllers.get(id)?.abort();
    return view(owned(await store.get(id), owner));
  });
  ctx.app.post('/api/v1/conversations/:id/resolve', async (req) => {
    const { id } = validate(idSchema, req.params),
      owner = await auth(req.headers);
    validate(z.object({}).strict(), req.body ?? {});
    const result = await store.change(id, (c, queue) => {
      owned(c, owner);
      resolveConversation(c, { by: 'visitor', name: owner.name }, queue, t);
      return view(c);
    });
    controllers.get(id)?.abort();
    return result;
  });
  ctx.app.get('/api/v1/conversations/:id/events', async (req, reply) => {
    const { id } = validate(idSchema, req.params);
    const owner = await auth(req.headers);
    const query = validate(
      z.object({ after: z.coerce.number().int().min(0).default(0) }),
      req.query,
    );
    owned(await store.get(id), owner);
    const key = `${owner.tenantId}:${owner.userId}`;
    if ((connections.get(key) ?? 0) >= 3 || connections.size >= 1000)
      throw new ChatError(429, 'support.error.tooManyStreams');
    connections.set(key, (connections.get(key) ?? 0) + 1);
    let after = query.after ?? 0;
    reply.hijack();
    reply.raw.writeHead(200, {
      ...(reply.getHeaders() as Record<string, string>),
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    let ended = false,
      busy = false;
    const end = () => {
      if (ended) return;
      const count = (connections.get(key) ?? 1) - 1;
      if (count) connections.set(key, count);
      else connections.delete(key);
      ended = true;
      streams.delete(end);
      clearInterval(interval);
      clearTimeout(timeout);
      reply.raw.end();
    };
    const tick = async () => {
      if (ended || busy) return;
      busy = true;
      try {
        const c = owned(await store.get(id), owner);
        if (
          after < (c.events[0]?.seq ?? 1) - 1 ||
          after > (c.events.at(-1)?.seq ?? 0)
        ) {
          after = c.events.at(-1)?.seq ?? 0;
          reply.raw.write(
            `id: ${after}\nevent: snapshot\ndata: ${JSON.stringify(view(c))}\n\n`,
          );
        }
        for (const event of c.events)
          if (event.seq > after) {
            reply.raw.write(
              `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`,
            );
            after = event.seq;
          }
        reply.raw.write(': heartbeat\n\n');
      } catch {
        end();
      } finally {
        busy = false;
      }
    };
    const interval = setInterval(() => void tick(), 1000),
      timeout = setTimeout(end, 240000);
    streams.add(end);
    reply.raw.on('close', end);
    void tick();
  });
  if (demo) {
    ctx.app.post('/api/v1/conversations/:id/demo', async (req) => {
      const { id } = validate(idSchema, req.params),
        owner = await auth(req.headers);
      const body = z
        .object({
          action: z.enum(['take', 'release', 'close', 'resolve', 'reply']),
          content: z.string().max(4000).optional(),
        })
        .parse(req.body);
      await store.change(id, (c, queue) => {
        owned(c, owner);
        const person = { id: 'demo-lena', name: 'Lena Demo' };
        if (body.action === 'reply')
          supportReply(
            c,
            person,
            randomUUID(),
            body.content ?? t('support.demoReply'),
            queue,
          );
        else action(c, body.action, person, queue, t);
      });
      if (body.action === 'take' || body.action === 'resolve')
        controllers.get(id)?.abort();
      return { ok: true };
    });
  }
  const bridge = demo
    ? undefined
    : await createBridge((id) => controllers.get(id)?.abort());
  async function notification(job: Delivery, state: 'sent' | 'failed') {
    await store.change(job.conversationId, (c) => {
      if (
        c.supportRequest?.id !== job.id ||
        c.supportRequest.notification === state
      )
        return;
      c.supportRequest.notification = state;
      status(c);
    });
  }
  let working = false;
  const worker = async () => {
    if (working || closing) return;
    working = true;
    try {
      await store.drain(async (job, c) => {
        try {
          if (bridge)
            await bridge.send(
              job.kind === 'request'
                ? {
                    ...job,
                    targets: await dutyTargets(
                      ctx.capabilities.get('duty'),
                      dutyMap,
                      fallback,
                    ),
                  }
                : job,
              c,
            );
          else if (job.kind === 'create')
            await store.change(c.id, (current) => {
              current.thread = { conversationId: 'demo', rootId: c.id };
            });
          if (job.kind === 'request') await notification(job, 'sent');
        } catch (error) {
          if (job.kind === 'request') await notification(job, 'failed');
          else if (c.supportRequest?.notification === 'pending')
            await notification({ ...job, id: c.supportRequest.id }, 'failed');
          throw error;
        }
      });
    } catch {
      /* Retried next tick. No message contents or credentials in logs. */
    } finally {
      working = false;
    }
  };
  const interval = setInterval(() => void worker(), 2000),
    retention = setInterval(
      () => void store.purge(retentionDays).catch(() => {}),
      3600000,
    );
  void worker();
  ctx.app.addHook('preClose', async () => {
    closing = true;
    for (const end of streams) end();
    for (const controller of controllers.values()) controller.abort();
  });
  ctx.app.addHook('onClose', async () => {
    closing = true;
    clearInterval(interval);
    clearInterval(retention);
    for (const controller of controllers.values()) controller.abort();
    while (controllers.size || working)
      await new Promise((resolve) => setTimeout(resolve, 20));
    await bridge?.close();
    await store.close();
  });
}

export function parseDutyMap(raw?: string): Record<string, string> {
  if (!raw) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Invalid CSP_SUPPORT_DUTY_USER_MAP JSON');
  }
  return z
    .record(
      z.string().min(1).max(100),
      z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),
    )
    .refine((v) => Object.keys(v).length <= 100)
    .parse(value);
}
export async function dutyTargets(
  resolver: Capabilities['duty'] | undefined,
  map: Record<string, string>,
  fallback: string[],
) {
  const ids = resolver ? await resolver().catch(() => []) : [];
  const targets = [
    ...new Set(
      ids
        .map((id) => (Object.hasOwn(map, id) ? map[id] : undefined))
        .filter((id): id is string => Boolean(id)),
    ),
  ].slice(0, 20);
  return targets.length ? targets : [...new Set(fallback)];
}
