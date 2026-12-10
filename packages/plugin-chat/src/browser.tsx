import { emitAnalytics } from '@kieksme/csp-sdk/browser';
import { cspPlugin } from '../package.json';
import { chatMessages } from './messages.js';
import { chatTools } from './tools.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  BrowserPlugin,
  BrowserContext,
  Source,
  ChatResponder,
} from '@kieksme/csp-sdk';
import { answerParts, sourceHref } from './answer.js';
import { SupportChat } from './support-chat.js';
import { sharedSupportSession } from './support-session.js';
import {
  ChatHeading,
  ChatWelcome,
  NewMessages,
  Shortcut,
  sendShortcut,
  useChatScroll,
} from './chat-controls.js';
import { VoiceInput } from './voice-input.js';
import { McpAppFrame, type McpAppPart } from './mcp-app-frame.js';
interface Message {
  role: 'user' | 'assistant';
  content: string;
  responder?: ChatResponder;
  sources?: Omit<Source, 'text'>[];
  complete?: boolean;
  /** Tool calls the model made for this answer (MCP). */
  tools?: {
    server: string;
    tool: string;
    status: 'running' | 'done' | 'error';
  }[];
  /** MCP Apps to render below the answer. */
  apps?: McpAppPart[];
}
function resizeInput(field: HTMLTextAreaElement | null) {
  if (!field) return;
  field.style.height = 'auto';
  field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
}
function Chat(ctx: BrowserContext) {
  return ctx.config.chatSupport ? (
    <SupportChat {...ctx} />
  ) : (
    <LegacyChat {...ctx} />
  );
}
// `crypto.randomUUID` exists only in secure contexts (HTTPS, localhost);
// `getRandomValues` also works on plain-HTTP intranet hosts.
function newConversationId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return [
    hex.slice(0, 4),
    hex.slice(4, 6),
    hex.slice(6, 8),
    hex.slice(8, 10),
    hex.slice(10),
  ]
    .map((part) => part.join(''))
    .join('-');
}
function LegacyChat(ctx: BrowserContext) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [resolved, setResolved] = useState(false);
  // Groups the requests of one chat for the admin; memory only, new per chat.
  const [conversationId, setConversationId] = useState(newConversationId);
  const inputField = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => resizeInput(inputField.current), [input]);
  useEffect(() => {
    const field = inputField.current;
    if (!field) return;
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      if (field.clientWidth !== width) {
        width = field.clientWidth;
        resizeInput(field);
      }
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, []);
  const [busy, setBusy] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const scroll = useChatScroll(messages);
  const sending = useRef(false);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || busy || voiceBusy || resolved || sending.current)
      return;
    sending.current = true;
    scroll.follow();
    const history = [
      ...messages.map(({ role, content }) => ({ role, content })),
      { role: 'user' as const, content: input.trim() },
    ].slice(-19);
    let bounded = [...history];
    while (
      bounded.reduce((n, m) => n + m.content.length, 0) > 16000 &&
      bounded.length > 1
    )
      bounded = bounded.slice(1);
    setMessages([
      ...messages,
      { role: 'user', content: input.trim() },
      { role: 'assistant', content: '', sources: [], complete: false },
    ]);
    setInput('');
    setBusy(true);
    setError('');
    const controller = new AbortController();
    abort.current = controller;
    try {
      const response = await (ctx.request ?? fetch)(
        ctx.config.apiUrl + '/api/v1/chat',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: bounded, conversationId }),
          signal: controller.signal,
        },
      );
      if (!response.ok || !response.body)
        throw new Error(
          response.status === 429
            ? ctx.t('chat.error.tooMany')
            : ctx.t('chat.error.unreachable'),
        );
      emitAnalytics('CHAT_MESSAGE_SENT', { chatMode: 'bot' });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let complete = false;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (controller.signal.aborted) break;
          buffer += decoder.decode(value, { stream: !done });
          let boundary: number;
          while ((boundary = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const type = block.match(/^event: (.+)$/m)?.[1];
            const payload = block.match(/^data: (.+)$/m)?.[1];
            if (!payload) continue;
            const event = JSON.parse(payload);
            if (type === 'delta')
              setMessages((previous) => {
                const next = [...previous];
                const last = next.at(-1)!;
                next[next.length - 1] = {
                  ...last,
                  content: last.content + event.text,
                };
                return next;
              });
            if (type === 'sources' || type === 'responder' || type === 'done')
              setMessages((previous) =>
                previous.map((message, index) =>
                  index === previous.length - 1
                    ? {
                        ...message,
                        ...(type === 'sources'
                          ? { sources: event }
                          : type === 'responder'
                            ? { responder: event }
                            : { complete: true }),
                      }
                    : message,
                ),
              );
            if (type === 'tool')
              setMessages((previous) =>
                previous.map((message, index) => {
                  if (index !== previous.length - 1) return message;
                  const tools = [...(message.tools ?? [])];
                  const at = tools.findIndex(
                    (t) => t.server === event.server && t.tool === event.tool,
                  );
                  const next = {
                    server: event.server,
                    tool: event.tool,
                    status: event.status,
                  };
                  if (at >= 0) tools[at] = next;
                  else tools.push(next);
                  return { ...message, tools };
                }),
              );
            if (type === 'ui')
              setMessages((previous) =>
                previous.map((message, index) =>
                  index === previous.length - 1
                    ? { ...message, apps: [...(message.apps ?? []), event] }
                    : message,
                ),
              );
            if (type === 'error') throw new Error(event.message);
            if (type === 'done' && !complete) {
              complete = true;
              emitAnalytics('CHAT_REPLY_RECEIVED', { chatMode: 'bot' });
            }
          }
          if (done) break;
        }
        if (!complete) throw new Error(ctx.t('chat.error.interrupted'));
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
    } catch (err) {
      if (!controller.signal.aborted)
        setError(
          err instanceof Error ? err.message : ctx.t('chat.error.unavailable'),
        );
    } finally {
      setBusy(false);
      sending.current = false;
      abort.current = null;
    }
  }
  return (
    <div
      className={
        ctx.surface === 'hero'
          ? 'chat-layout block'
          : 'chat-layout grid grid-cols-[1fr_1.7fr] gap-13.75 compact:grid-cols-[1fr] compact:gap-3.75'
      }
    >
      {ctx.surface !== 'hero' && (
        <div className="chat-intro [&_p]:text-[0.875rem] [&_p]:text-muted [&_p]:leading-[1.8] compact:max-w-[500px]">
          <h3>{ctx.t('chat.intro.title')}</h3>
          <p>{ctx.t('chat.intro.text')}</p>
          <p className="data-state font-mono text-[0.625rem] text-muted m-[calc(var(--spacing)_*_3)_0_0] [&.warning]:text-warning">
            {ctx.t('chat.intro.public')}
          </p>
        </div>
      )}
      <div className="chat-panel text-ink compact:p-4 bg-card border border-line p-6 rounded-card">
        <ChatHeading
          t={ctx.t}
          headingLevel={ctx.surface === 'hero' ? 2 : 3}
          state={resolved ? 'closed' : 'bot'}
          status={
            resolved ? ctx.t('chat.status.resolved') : ctx.t('chat.status.bot')
          }
          notice={ctx.t('chat.notice.auto')}
        />
        {!messages.length && <ChatWelcome t={ctx.t} />}
        <div
          ref={scroll.history}
          onScroll={scroll.onScroll}
          tabIndex={0}
          role="log"
          className="chat-history empty:hidden grid gap-3.75 max-h-[min(400px,45dvh)] overflow-auto overscroll-contain mb-4"
          aria-label={ctx.t('chat.history.label')}
          aria-live="polite"
          aria-busy={busy}
        >
          {messages.map((m, i) => (
            <div key={i} className={'message ' + m.role}>
              {m.role === 'user' ? (
                <span className="chat-author">{ctx.t('chat.author.you')}</span>
              ) : (
                <span className="chat-author">
                  {m.responder?.role === 'on-duty' && m.responder.name
                    ? ctx.t('chat.author.botOnDuty', { name: m.responder.name })
                    : ctx.t('chat.author.botTeam')}
                </span>
              )}
              {m.role === 'user'
                ? m.content
                : m.content
                  ? answerParts(
                      m.content,
                      m.sources ?? [],
                      !m.complete,
                      ctx.t,
                    ).map((part, index) =>
                      part.href ? (
                        <a key={index} href={part.href}>
                          {part.text}
                        </a>
                      ) : (
                        <span key={index}>{part.text}</span>
                      ),
                    )
                  : ctx.t('chat.msg.preparing')}
              {m.role === 'assistant' &&
                m.tools?.map((tool) => (
                  <div
                    key={tool.server + tool.tool}
                    className="tool-status text-[0.6875rem] text-muted mt-2"
                    role="status"
                  >
                    {ctx.t(
                      tool.status === 'running'
                        ? 'chat.tool.running'
                        : tool.status === 'done'
                          ? 'chat.tool.done'
                          : 'chat.tool.failed',
                      { tool: tool.tool },
                    )}
                  </div>
                ))}
              {m.role === 'assistant' &&
                m.apps?.map((part) => (
                  <McpAppFrame key={part.token} ctx={ctx} part={part} />
                ))}
              {m.role === 'assistant' && !!m.sources?.length && (
                <details className="sources text-[0.6875rem] text-muted mt-3 mb-1 [&_a]:mr-3">
                  <summary className="cursor-pointer">
                    {ctx.t('chat.sources.label', { count: m.sources.length })}
                  </summary>
                  {m.sources.map((source) =>
                    sourceHref(source.href) ? (
                      <a key={source.id} href={sourceHref(source.href)}>
                        {source.title}
                        {source.stale
                          ? ` (${ctx.t('chat.sources.stale')})`
                          : ''}
                      </a>
                    ) : (
                      <span key={source.id}>{source.title} </span>
                    ),
                  )}
                </details>
              )}
            </div>
          ))}
        </div>
        <NewMessages visible={scroll.unread} follow={scroll.follow} t={ctx.t} />
        <div className="chat-composer">
          <VoiceInput
            ctx={ctx}
            value={input}
            setValue={setInput}
            disabled={resolved}
            onBusy={setVoiceBusy}
          >
            {(controls, details) => (
              <>
                <form
                  className="chat-form flex gap-2.5 items-end"
                  onSubmit={submit}
                >
                  <label className="sr-only" htmlFor="chat-input">
                    {ctx.t('chat.field.question')}
                  </label>
                  <div className="chat-compose-field">
                    <textarea
                      id="chat-input"
                      ref={inputField}
                      rows={1}
                      autoFocus
                      className="search bg-card border border-line rounded-card pt-3.5 pb-7 px-4.5 text-ink w-full block max-h-[180px] overflow-auto"
                      value={input}
                      disabled={resolved}
                      maxLength={4000}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={(e) =>
                        sendShortcut(
                          e,
                          busy || voiceBusy || resolved || !input.trim(),
                        )
                      }
                      aria-keyshortcuts="Enter"
                      aria-describedby="chat-shortcut"
                      placeholder={ctx.t('chat.placeholder.legacy')}
                      required
                    />

                    <Shortcut id="chat-shortcut" t={ctx.t} />
                  </div>
                  <div className="chat-compose-toolbar">
                    <div className="chat-compose-actions">
                      {controls}
                      <button
                        type="submit"
                        disabled={
                          busy || voiceBusy || resolved || !input.trim()
                        }
                        className="chat-send"
                        aria-label={ctx.t('chat.send.aria')}
                      >
                        {ctx.t('chat.send')}
                      </button>
                    </div>
                  </div>
                </form>
                {details}
              </>
            )}
          </VoiceInput>
        </div>
        {messages.length > 0 && !resolved && (
          <button
            type="button"
            className="chat-action"
            onClick={() => {
              abort.current?.abort();
              setResolved(true);
              emitAnalytics('CONVERSATION_RESOLVED', { chatMode: 'bot' });
              setError('');
              setInput('');
              setMessages((previous) =>
                previous.map((m) =>
                  m.complete === false
                    ? {
                        ...m,
                        complete: true,
                        content:
                          m.content + '\n' + ctx.t('chat.msg.interrupted'),
                      }
                    : m,
                ),
              );
            }}
          >
            {ctx.t('chat.action.resolved')}
          </button>
        )}
        {resolved && (
          <div className="mt-3">
            <button
              type="button"
              className="underline mt-2"
              disabled={busy}
              onClick={() => {
                scroll.follow();
                setMessages([]);
                setConversationId(newConversationId());
                setResolved(false);
                setInput('');
                setError('');
              }}
            >
              {ctx.t('chat.action.newChat')}
            </button>
          </div>
        )}
        {error && (
          <p
            className="chat-error text-danger dark:text-warning text-[0.75rem]"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
/** Resolves the portal login early so the header can show the signed-in account. */
function AccountIntegration(ctx: BrowserContext) {
  const support = ctx.config.chatSupport;
  const authenticated =
    !!support && support.mode !== 'demo' && support.auth !== 'anonymous';
  useEffect(() => {
    if (!authenticated) return;
    void sharedSupportSession(ctx)
      // The cookie session loads its identity on first use; errors surface in the chat.
      .then((session) => session.token())
      .catch(() => {});
  }, [authenticated, ctx.config]);
  return null;
}
export default {
  id: 'chat',
  integration: AccountIntegration,
  sdkVersion: cspPlugin.sdkVersion,
  tools: chatTools,
  messages: chatMessages,
  sections: [
    {
      id: 'chat',
      placement: 'hero',
      label: 'chat.section.label',
      title: 'chat.section.title',
      order: 60,
      component: Chat,
    },
  ],
} satisfies BrowserPlugin;
