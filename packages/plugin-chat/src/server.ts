import { cspPlugin } from '../package.json';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type {
  ChatObserver,
  ChatObserverEvent,
  ChatResponder,
  ServerPlugin,
  Source,
} from '@kieksme/csp-sdk';
import { createProvider, type Message } from './providers.js';
import { McpHub } from './mcp-client.js';
import { mcpLimitsSchema, mcpServersEnvSchema } from './mcp-config.js';
import { runChat } from './tool-loop.js';
import { createUiTokens } from './ui-token.js';
import { chatContext, servicePrompt } from './context.js';
import { setupTranscription } from './transcription.js';
import { createProviderTransport, proxyUrlSchema } from './transport.js';
import { chatMessages } from './messages.js';
export const configSchema = z
  .object({
    CSP_DEMO: z.string().optional(),
    CSP_CHAT_DEMO: z.enum(['true', 'false']).optional(),
    CSP_CHAT_PROVIDER: z.enum(['openai', 'azure', 'ollama']).default('ollama'),
    CSP_CHAT_MODEL: z.string().optional(),
    CSP_CHAT_TRANSCRIPTION_ENABLED: z.enum(['true', 'false']).default('true'),
    CSP_CHAT_TRANSCRIPTION_MODEL: z
      .string()
      .min(1)
      .max(100)
      .default('gpt-4o-mini-transcribe'),
    CSP_CHAT_OPENAI_API_KEY: z.string().optional(),
    CSP_CHAT_OPENAI_URL: z.string().url().optional(),
    CSP_CHAT_AZURE_API_KEY: z.string().optional(),
    CSP_CHAT_AZURE_ENDPOINT: z.string().url().optional(),
    CSP_CHAT_OLLAMA_URL: z.string().url().optional(),
    CSP_CHAT_PROXY_URL: proxyUrlSchema.optional(),
    /** Written by `loadProfile` from `chat.mcpServers`; JSON, no secrets. */
    CSP_CHAT_MCP_SERVERS: mcpServersEnvSchema.optional(),
    /** Signs the UI/tool proxy tokens; required for more than one API replica. */
    CSP_CHAT_MCP_SECRET: z.string().min(32).optional(),
    CSP_CHAT_MCP_APP_RATE_LIMIT: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(60),
    ...mcpLimitsSchema,
    CSP_CHAT_RATE_LIMIT: z.coerce.number().int().min(1).max(1000).default(10),
    CSP_CHAT_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(2),
    CSP_CHAT_MAX_TOKENS: z.coerce
      .number()
      .int()
      .min(128)
      .max(16384)
      .default(1024),
    CSP_CHAT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(300000)
      .default(60000),
    CSP_CHAT_CONTEXT_CHARS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(100000)
      .default(16000),
  })
  .superRefine((c, ctx) => {
    if (
      c.CSP_CHAT_DEMO === 'true' ||
      (c.CSP_CHAT_DEMO !== 'false' && c.CSP_DEMO === 'true')
    )
      return;
    if (!c.CSP_CHAT_MODEL)
      ctx.addIssue({
        code: 'custom',
        path: ['CSP_CHAT_MODEL'],
        message: 'Required model/deployment',
      });
    const required =
      c.CSP_CHAT_PROVIDER === 'openai'
        ? ['CSP_CHAT_OPENAI_API_KEY']
        : c.CSP_CHAT_PROVIDER === 'azure'
          ? ['CSP_CHAT_AZURE_API_KEY', 'CSP_CHAT_AZURE_ENDPOINT']
          : [];
    for (const key of required)
      if (!c[key as keyof typeof c])
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Required provider configuration',
        });
  });
const requestSchema = z
  .object({
    messages: z
      .array(
        z
          .object({
            role: z.enum(['user', 'assistant']),
            content: z.string().min(1).max(4000),
          })
          .strict(),
      )
      .min(1)
      .max(20),
    /** Client-generated grouping key for observers; no effect on the answer. */
    conversationId: z.string().uuid().optional(),
  })
  .strict()
  .refine(
    (b) =>
      b.messages.at(-1)?.role === 'user' &&
      b.messages.reduce((n, m) => n + m.content.length, 0) <= 16000,
    'Invalid conversation',
  );
export function selectSources(
  sources: Source[],
  query: string,
  maxChars: number,
) {
  const words = query
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);
  const ranked = sources
    .map((s) => ({
      s,
      rank:
        (s.id.startsWith('ticket:') ? 10000 : 0) +
        words.reduce(
          (n, w) =>
            n + Number((s.title + ' ' + s.text).toLowerCase().includes(w)),
          0,
        ),
    }))
    .sort((a, b) => b.rank - a.rank);
  const selected: Source[] = [];
  let remaining = maxChars;
  for (const { s } of ranked) {
    const overhead = s.id.length + s.title.length + 150;
    if (remaining <= overhead) break;
    const text = s.text.slice(0, Math.min(remaining - overhead, 4000));
    selected.push({ ...s, text });
    remaining -= overhead + text.length;
  }
  return selected;
}
export function withAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(new Error('Request aborted'));
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', abort);
        reject(error);
      },
    );
  });
}
/** Stored answers for observers never exceed this length. */
const OBSERVED_ANSWER_CHARS = 16000;
export default {
  id: 'chat',
  sdkVersion: cspPlugin.sdkVersion,
  messages: chatMessages,
  configSchema,
  setup(ctx) {
    const { t } = ctx;
    const c = configSchema.parse(ctx.env);
    const demo =
      c.CSP_CHAT_DEMO === 'true' || (c.CSP_CHAT_DEMO !== 'false' && ctx.demo);
    const transport = createProviderTransport(
      demo ? undefined : c.CSP_CHAT_PROXY_URL,
      ctx.fetch,
    );
    ctx.app.addHook('onClose', transport.close);
    setupTranscription(ctx, c, demo, transport.fetch);
    const providerEnv = {
      ...ctx.env,
      ...Object.fromEntries(
        Object.entries(c).map(([k, v]) => [
          k,
          v === undefined ? undefined : String(v),
        ]),
      ),
    };
    const provider = demo
      ? undefined
      : createProvider(providerEnv, transport.fetch);
    // One provider per model override for `complete`.
    const completionProviders = new Map<
      string,
      ReturnType<typeof createProvider>
    >();
    const completionProvider = (model: string) => {
      let p = completionProviders.get(model);
      if (!p) {
        p = createProvider(
          { ...providerEnv, CSP_CHAT_MODEL: model },
          transport.fetch,
        );
        completionProviders.set(model, p);
      }
      return p;
    };
    const observers = new Set<ChatObserver>();
    // Observers never affect the chat: not awaited, every failure swallowed.
    const emit = (event: ChatObserverEvent) => {
      if (!observers.size) return;
      for (const observer of observers)
        try {
          void Promise.resolve(observer(event)).catch(() => {});
        } catch {
          // ignored on purpose
        }
    };
    ctx.chat = {
      // One-shot text completion without tools; not part of the chat rate limit,
      // concurrency or observer events. Not available in the chat demo.
      ...(provider
        ? {
            async complete({ messages, model, maxTokens, signal }) {
              try {
                let text = '';
                for await (const part of completionProvider(
                  model ?? c.CSP_CHAT_MODEL!,
                ).stream({ messages, maxTokens, signal }))
                  text += part;
                return text;
              } catch {
                // Never forward provider error text, URLs or keys.
                throw new Error('AI completion failed');
              }
            },
          }
        : {}),
      observe(observer) {
        observers.add(observer);
        return () => {
          observers.delete(observer);
        };
      },
      async *stream(history, signal) {
        const results = await withAbort(
          Promise.allSettled([...ctx.knowledge.values()].map((load) => load())),
          signal,
        );
        const available = results.flatMap((r, i) =>
          r.status === 'fulfilled'
            ? r.value
            : [
                {
                  id: 'unavailable:' + i,
                  title: t('chat.server.sourceUnavailable.title'),
                  text: t('chat.server.sourceUnavailable.text'),
                  stale: true,
                },
              ],
        );
        const query = history.at(-1)?.content ?? '';
        const context = chatContext(available, Date.now(), query, ctx);
        const sources = selectSources(
          available,
          query,
          c.CSP_CHAT_CONTEXT_CHARS,
        );
        yield { type: 'responder', data: context.responder };
        yield {
          type: 'sources',
          data: sources.map(({ text: _text, ...source }) => source),
        };
        if (demo)
          yield {
            type: 'delta',
            data: {
              text: t('chat.server.demoStream'),
            },
          };
        else {
          for await (const text of provider!.stream({
            messages: [
              {
                role: 'system',
                content: servicePrompt(
                  ctx.config.name,
                  ctx.config.phone,
                  context,
                  sources,
                  ctx,
                ),
              },
              {
                role: 'user',
                content:
                  t('chat.server.refData') +
                  '\n' +
                  JSON.stringify({ context, sources }),
              },
              ...history,
            ],
            maxTokens: c.CSP_CHAT_MAX_TOKENS,
            signal,
          })) {
            if (signal.aborted) break;
            yield { type: 'delta', data: { text } };
          }
        }
        if (signal.aborted) throw new Error('Aborted');
        yield { type: 'done', data: {} };
      },
    };
    const servers = demo ? [] : (c.CSP_CHAT_MCP_SERVERS ?? []);
    for (const server of servers)
      if (server.tokenEnv && !ctx.env[server.tokenEnv])
        throw new Error(
          `MCP server "${server.id}": ${server.tokenEnv} is not set`,
        );
    const hub = new McpHub(servers, ctx.env, transport.fetch, {
      timeoutMs: c.CSP_CHAT_MCP_TIMEOUT_MS,
      maxResultChars: c.CSP_CHAT_MCP_MAX_RESULT_CHARS,
      maxUiBytes: c.CSP_CHAT_MCP_MAX_UI_BYTES,
    });
    const tokens = createUiTokens(c.CSP_CHAT_MCP_SECRET);
    const windows = new Map<string, { count: number; reset: number }>();
    const appWindows = new Map<string, { count: number; reset: number }>();
    let active = 0;
    // MCP Apps: the iframe never talks to MCP servers itself. The host page
    // calls these two routes with a signed, short-lived token that was issued
    // only after the model ran the tool that owns the UI.
    const appLimited = (ip: string) => {
      const now = Date.now();
      for (const [key, w] of appWindows)
        if (w.reset <= now) appWindows.delete(key);
      const w = appWindows.get(ip) ?? { count: 0, reset: now + 60000 };
      if (
        w.count >= c.CSP_CHAT_MCP_APP_RATE_LIMIT ||
        (appWindows.size >= 10000 && !appWindows.has(ip))
      )
        return true;
      w.count++;
      appWindows.set(ip, w);
      return false;
    };
    const uiRequest = z.object({ token: z.string().max(2000) }).strict();
    const toolRequest = z
      .object({
        token: z.string().max(2000),
        name: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
        arguments: z
          .record(z.unknown())
          .refine((a) => JSON.stringify(a).length <= 16000)
          .default({}),
      })
      .strict();
    if (hub.enabled && !ctx.config.chatSupport) {
      ctx.app.post('/api/v1/chat/ui', async (request, reply) => {
        const parsed = uiRequest.safeParse(request.body);
        const claims = parsed.success && tokens.verify(parsed.data.token);
        if (!claims)
          return reply.code(403).send({ error: t('chat.server.invalidToken') });
        if (appLimited(request.ip))
          return reply
            .code(429)
            .header('Retry-After', '60')
            .send({ error: t('chat.server.rateLimit') });
        try {
          const html = await hub.readUi(
            claims.s,
            claims.u,
            AbortSignal.timeout(c.CSP_CHAT_MCP_TIMEOUT_MS),
          );
          return reply.header('Cache-Control', 'no-store').send({ html });
        } catch {
          return reply.code(502).send({ error: t('chat.server.toolFailed') });
        }
      });
      ctx.app.post('/api/v1/chat/tool', async (request, reply) => {
        const parsed = toolRequest.safeParse(request.body);
        const claims = parsed.success && tokens.verify(parsed.data.token);
        if (!parsed.success || !claims)
          return reply.code(403).send({ error: t('chat.server.invalidToken') });
        if (appLimited(request.ip))
          return reply
            .code(429)
            .header('Retry-After', '60')
            .send({ error: t('chat.server.rateLimit') });
        try {
          // `app` visibility: the model-only tools stay out of reach of the iframe.
          const result = await hub.callTool(
            claims.s,
            parsed.data.name,
            parsed.data.arguments,
            'app',
            AbortSignal.timeout(c.CSP_CHAT_MCP_TIMEOUT_MS),
          );
          return reply.header('Cache-Control', 'no-store').send({
            content: [{ type: 'text', text: result.text }],
            ...(result.structuredContent !== undefined
              ? { structuredContent: result.structuredContent }
              : {}),
            isError: result.isError,
          });
        } catch {
          return reply.code(502).send({ error: t('chat.server.toolFailed') });
        }
      });
    }
    ctx.app.post('/api/v1/chat', async (request, reply) => {
      if (ctx.config.chatSupport)
        return reply
          .code(409)
          .send({ error: t('chat.server.useConversationApi') });
      const parsed = requestSchema.safeParse(request.body);
      if (!parsed.success)
        return reply.code(400).send({ error: t('chat.server.invalidHistory') });
      const now = Date.now();
      for (const [key, w] of windows) if (w.reset <= now) windows.delete(key);
      const window = windows.get(request.ip) ?? {
        count: 0,
        reset: now + 60000,
      };
      if (
        window.count >= c.CSP_CHAT_RATE_LIMIT ||
        active >= c.CSP_CHAT_CONCURRENCY ||
        (windows.size >= 10000 && !windows.has(request.ip))
      )
        return reply
          .code(429)
          .header('Retry-After', '60')
          .send({ error: t('chat.server.rateLimit') });
      window.count++;
      windows.set(request.ip, window);
      active++;
      const requestId = randomUUID();
      const conversationId = parsed.data.conversationId ?? randomUUID();
      const message = parsed.data.messages.at(-1)!.content;
      const startedAt = Date.now();
      const providerName = demo ? 'demo' : c.CSP_CHAT_PROVIDER;
      let disconnected = false;
      let responderRole: ChatResponder['role'] | null = null;
      let sourceIds: string[] = [];
      let answer = '';
      let finished = false;
      // Exactly one `finished` event per request; the guard makes a second impossible.
      const finish = (result: 'ok' | 'error' | 'aborted') => {
        if (finished) return;
        finished = true;
        const at = Date.now();
        emit({
          type: 'finished',
          requestId,
          conversationId,
          startedAt,
          at,
          durationMs: at - startedAt,
          result,
          provider: providerName,
          responderRole,
          sourceIds,
          message,
          ...(result === 'ok' ? { answer } : {}),
        });
      };
      emit({
        type: 'request',
        requestId,
        conversationId,
        at: startedAt,
        message,
      });
      const controller = new AbortController();
      const timeout = setTimeout(
        () => controller.abort(),
        c.CSP_CHAT_TIMEOUT_MS,
      );
      const cancel = () => {
        disconnected = true;
        controller.abort();
      };
      reply.raw.on('close', cancel);
      try {
        const results = await withAbort(
          Promise.allSettled([...ctx.knowledge.values()].map((load) => load())),
          controller.signal,
        );
        const available = results.flatMap((r, i) =>
          r.status === 'fulfilled'
            ? r.value
            : [
                {
                  id: 'unavailable:' + i,
                  title: t('chat.server.sourceUnavailable.title'),
                  text: t('chat.server.sourceUnavailable.text'),
                  stale: true,
                },
              ],
        );
        const context = chatContext(
          available,
          Date.now(),
          parsed.data.messages.at(-1)!.content,
          ctx,
        );
        const sources = selectSources(
          available,
          parsed.data.messages.at(-1)!.content,
          c.CSP_CHAT_CONTEXT_CHARS,
        );
        // These facts are also supplied in full through context; keep their citation metadata.
        for (const id of ['schedule', 'status']) {
          const source = available.find((s) => s.id === id || s.kind === id);
          if (source && !sources.some((s) => s.id === source.id))
            sources.push({ ...source, text: '' });
        }
        responderRole = context.responder.role;
        sourceIds = sources.map((s) => s.id);
        if (controller.signal.aborted) {
          finish(disconnected ? 'aborted' : 'error');
          return reply.code(504).send({ error: t('chat.server.timeout') });
        }
        reply.hijack();
        reply.raw.writeHead(200, {
          ...(reply.getHeaders() as import('node:http').OutgoingHttpHeaders),
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Accel-Buffering': 'no',
        });
        const send = (type: string, data: unknown) => {
          if (!reply.raw.destroyed)
            reply.raw.write(
              `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`,
            );
        };
        send('responder', context.responder);
        send(
          'sources',
          sources.map(({ text: _text, ...source }) => source),
        );
        if (demo) {
          const text = t('chat.server.demoApi');
          if (observers.size) answer = text.slice(0, OBSERVED_ANSWER_CHARS);
          send('delta', { text });
        } else {
          const system =
            servicePrompt(
              ctx.config.name,
              ctx.config.phone,
              context,
              sources,
              ctx,
            ) +
            (hub.enabled && provider!.turn
              ? '\n\n' + t('chat.prompt.tools')
              : '');
          const messages: Message[] = [
            { role: 'system', content: system },
            {
              role: 'user',
              content:
                t('chat.server.refData') +
                '\n' +
                JSON.stringify({
                  context,
                  sources: sources
                    .filter(
                      (s) =>
                        s.id.startsWith('ticket:') ||
                        ['status', 'schedule'].includes(s.id) ||
                        s.kind === 'status' ||
                        s.kind === 'schedule' ||
                        parsed.data.messages
                          .at(-1)!
                          .content.toLowerCase()
                          .split(/\W+/)
                          .filter((w) => w.length > 2)
                          .some((w) =>
                            (s.title + ' ' + s.text).toLowerCase().includes(w),
                          ),
                    )
                    .map((s) =>
                      ['schedule', 'status'].includes(s.id) ||
                      s.kind === 'status' ||
                      s.kind === 'schedule'
                        ? { ...s, text: '' }
                        : s,
                    ),
                }),
            },
            ...parsed.data.messages,
          ];
          for await (const event of runChat({
            provider: provider!,
            hub,
            tokens,
            messages,
            maxTokens: c.CSP_CHAT_MAX_TOKENS,
            maxRounds: c.CSP_CHAT_MCP_MAX_ROUNDS,
            signal: controller.signal,
            untrustedNote: t('chat.server.toolUntrusted'),
            failureText: t('chat.server.toolFailed'),
          })) {
            if (controller.signal.aborted) break;
            if (event.type === 'delta') {
              if (observers.size && answer.length < OBSERVED_ANSWER_CHARS)
                answer = (answer + event.text).slice(0, OBSERVED_ANSWER_CHARS);
              send('delta', { text: event.text });
            } else {
              const { type, ...data } = event;
              send(type, data);
            }
          }
          if (controller.signal.aborted) throw new Error('Aborted');
        }
        send('done', {});
        // Before `end()`: the `close` handler must not see a finished request as aborted.
        finish(disconnected ? 'aborted' : 'ok');
        reply.raw.end();
      } catch {
        finish(disconnected ? 'aborted' : 'error');
        if (reply.raw.headersSent) {
          if (!reply.raw.destroyed) {
            reply.raw.write(
              'event: error\ndata: ' +
                JSON.stringify({ message: t('chat.server.streamFailed') }) +
                '\n\n',
            );
            reply.raw.end();
          }
        } else
          return reply.code(503).send({ error: t('chat.server.unavailable') });
      } finally {
        finish(disconnected ? 'aborted' : 'error');
        clearTimeout(timeout);
        reply.raw.removeListener('close', cancel);
        active--;
      }
    });
  },
} satisfies ServerPlugin;
