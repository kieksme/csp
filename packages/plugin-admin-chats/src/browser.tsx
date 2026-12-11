import { useEffect, useRef, useState } from 'react';
import {
  intlLocale,
  type AdminBrowserContext,
  type AdminBrowserPlugin,
  type AdminRealtimeState,
} from '@kieksme/csp-sdk';
import { cspPlugin } from '../package.json';
import { chatsBrowserMessages } from './browser-messages.js';
import {
  ChatsReader,
  filterQuery,
  POLL_MS,
  type ChatsState,
  type Filters,
} from './browser-model.js';

const emptyFilters: Filters = { status: '', from: '', to: '', q: '' };
function ChatsView({ api, subscribe, t, locale }: AdminBrowserContext) {
  const [filters, setFilters] = useState(emptyFilters);
  const [query, setQuery] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [state, setState] = useState<ChatsState>({
    items: [],
    pending: [],
    cursor: null,
    loading: true,
    loaded: false,
  });
  const [connection, setConnection] =
    useState<AdminRealtimeState>('connecting');
  const reader = useRef<ChatsReader>(undefined);
  const list = useRef<HTMLUListElement>(null);
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const m = (key: string, args?: Record<string, string | number>) =>
    t('admin-chats.' + key, args);
  const time = (value: string) =>
    new Date(value).toLocaleString(intlLocale(locale));
  useEffect(() => {
    const current = new ChatsReader(api, query, setState);
    reader.current = current;
    setState(current.state);
    let stopped = false;
    let live = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      clearTimeout(timer);
      await current.refresh();
      if (stopped || live) return;
      clearTimeout(timer);
      timer = setTimeout(() => void run(), POLL_MS);
    };
    void run();
    const unsubscribe = subscribe<{ type?: string }>('chats', {
      onState: () => void run(),
      onEvent: (event) => {
        if (event?.type === 'finished') void run();
      },
      onConnection: (next) => {
        setConnection(next);
        live = next === 'live';
        clearTimeout(timer);
        if (!live) void run();
      },
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
      current.dispose();
    };
  }, [api, subscribe, query]);
  // Opening a conversation moves the focus to its heading; closing returns it.
  useEffect(() => {
    if (state.selected) detailHeading.current?.focus();
  }, [state.selected]);
  const close = () => {
    reader.current?.select();
    trigger.current?.focus();
  };
  const error = (code: string) =>
    m(
      code === '503'
        ? 'storage'
        : code === '404'
          ? 'notFound'
          : code === 'network'
            ? 'network'
            : 'error',
    );
  return (
    <section className="chats-view">
      <h2>{m('heading')}</h2>
      <p>{m('connection.' + connection)}</p>
      <form
        className="chats-filters"
        onSubmit={(event) => {
          event.preventDefault();
          const next = filterQuery(filters);
          setInvalid(next === undefined);
          if (next !== undefined) {
            setQuery(next);
            if (next === query) void reader.current?.refresh();
          }
        }}
      >
        <label>
          {m('status')}
          <select
            value={filters.status}
            onChange={(event) =>
              setFilters({ ...filters, status: event.target.value })
            }
          >
            <option value="">{m('all')}</option>
            {['ok', 'error', 'aborted'].map((status) => (
              <option key={status} value={status}>
                {m('result.' + status)}
              </option>
            ))}
          </select>
        </label>
        {(['from', 'to', 'q'] as const).map((key) => (
          <label key={key}>
            {m(key)}
            <input
              type={key === 'q' ? 'search' : 'datetime-local'}
              value={filters[key]}
              onChange={(event) =>
                setFilters({ ...filters, [key]: event.target.value })
              }
            />
          </label>
        ))}
        <button type="submit">{m('apply')}</button>
        {invalid && <p role="alert">{m('invalid')}</p>}
      </form>
      {state.error && (
        <div role="status" className="status-error">
          <p>
            {error(state.error)} {state.loaded && m('stale')}
          </p>
          <button onClick={() => void reader.current?.refresh()}>
            {m('retry')}
          </button>
        </div>
      )}
      {state.loading && !state.loaded && <p role="status">{m('loading')}</p>}
      {/* The slot has a fixed height, so the banner never shifts the list. */}
      <div className="chats-new">
        {state.pending.length > 0 && (
          <button onClick={() => reader.current?.accept()}>
            {m('new', { count: state.pending.length })}
          </button>
        )}
      </div>
      {state.loaded && !state.items.length && (
        <p>{m(query ? 'noMatch' : 'empty')}</p>
      )}
      <ul
        className="chats-list"
        aria-label={m('heading')}
        ref={list}
        onScroll={() => {
          if (reader.current)
            reader.current.atTop = (list.current?.scrollTop ?? 0) < 8;
        }}
      >
        {state.items.map((item) => (
          <li key={item.id} data-chat-id={item.id}>
            <button
              aria-expanded={state.selected === item.id}
              onClick={(event) => {
                trigger.current = event.currentTarget;
                reader.current?.select(item.id);
              }}
            >
              <time dateTime={item.lastActivityAt}>
                {time(item.lastActivityAt)}
              </time>{' '}
              · {m('ai')} · {m('result.' + item.status)}
              <span className="chats-preview">
                {item.preview ?? m('noPreview')}
              </span>
              <span>{m('requests', { count: item.requestCount })}</span>
            </button>
          </li>
        ))}
      </ul>
      {state.cursor && (
        <button disabled={state.loading} onClick={() => reader.current?.more()}>
          {m('more')}
        </button>
      )}
      {state.selected && (
        <div className="chats-detail">
          <h3 id="chat-detail-title" ref={detailHeading} tabIndex={-1}>
            {m('detail')}
          </h3>
          <button onClick={close}>{m('close')}</button>
          {state.detailError && (
            <p role="status">
              {error(state.detailError)} {state.detail && m('stale')}{' '}
              <button onClick={() => void reader.current?.refresh()}>
                {m('retry')}
              </button>
            </p>
          )}
          {!state.detail && !state.detailError && <p>{m('loading')}</p>}
          {state.detail && (
            <div
              className="chats-detail-scroll"
              role="region"
              aria-labelledby="chat-detail-title"
              tabIndex={0}
            >
              {!state.detail.contentStored && (
                <p className="demo-notice">{m('metadata')}</p>
              )}
              <p>{m('limits')}</p>
              <h4>{m('messages')}</h4>
              {!state.detail.messages.length && <p>{m('noMessages')}</p>}
              <ol>
                {state.detail.messages.map((message) => (
                  <li key={message.id}>
                    <strong>{m('role.' + message.role)}</strong> ·{' '}
                    <time dateTime={message.createdAt}>
                      {time(message.createdAt)}
                    </time>
                    <p className="chats-text">{message.content}</p>
                  </li>
                ))}
              </ol>
              <h4>{m('events')}</h4>
              {!state.detail.events.length && <p>{m('noEvents')}</p>}
              <ol>
                {state.detail.events.map((event) => (
                  <li key={event.requestId}>
                    <time dateTime={event.at}>{time(event.at)}</time> ·{' '}
                    {m('result.' + event.result)}
                    <dl>
                      <dt>{m('duration')}</dt>
                      <dd>{event.durationMs} ms</dd>
                      <dt>{m('provider')}</dt>
                      <dd>{event.provider}</dd>
                      {event.responderRole && (
                        <>
                          <dt>{m('responder')}</dt>
                          <dd>{event.responderRole}</dd>
                        </>
                      )}
                      <dt>{m('sources')}</dt>
                      <dd>
                        {event.sourceIds.length
                          ? event.sourceIds.join(', ')
                          : m('none')}
                      </dd>
                    </dl>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
      <div className="sr-only" aria-live="polite">
        {state.pending.length ? m('new', { count: state.pending.length }) : ''}
      </div>
    </section>
  );
}
export default {
  id: 'admin-chats',
  sdkVersion: cspPlugin.sdkVersion,
  module: 'chats',
  messages: chatsBrowserMessages,
  sections: [
    {
      id: 'chats',
      label: 'admin-chats.heading',
      order: 20,
      component: ChatsView,
    },
  ],
} satisfies AdminBrowserPlugin;
