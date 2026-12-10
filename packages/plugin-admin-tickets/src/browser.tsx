import { cspPlugin } from '../package.json';
import { useEffect, useState } from 'react';
import {
  intlLocale,
  type AdminBrowserContext,
  type AdminBrowserPlugin,
} from '@kieksme/csp-sdk';
import { safeTicketHref } from './href.js';
import { adminTicketsUiMessages } from './ui-messages.js';

const POLL_MS = 30_000;
const LIST_LIMIT = 25;

export interface TicketsSummary {
  window: string;
  from: string;
  to: string;
  configured: boolean;
  partial: boolean;
  total: number;
  previousTotal: number;
  sources: {
    id: string;
    name: string;
    count: number;
    previousCount: number;
    state: 'ok' | 'failed' | 'pending';
    lastSuccessAt: string | null;
  }[];
}
export interface TicketItem {
  id: number;
  source: string;
  sourceName: string;
  createdAt: string;
  title: string;
  severity?: number;
  status?: string;
  href?: string;
}

/**
 * Which state the summary puts the section in: no source (`unconfigured`),
 * at least one source that is not `ok` (`partial`), sources without a ticket
 * (`empty`) or the normal case (`ready`).
 */
export type TicketsView = 'unconfigured' | 'partial' | 'empty' | 'ready';
export function ticketsView(summary: TicketsSummary): TicketsView {
  if (!summary.configured || summary.sources.length === 0)
    return 'unconfigured';
  if (summary.partial || summary.sources.some((s) => s.state !== 'ok'))
    return 'partial';
  return summary.total === 0 ? 'empty' : 'ready';
}

function Summary({
  summary,
  t,
}: Pick<AdminBrowserContext, 't'> & { summary: TicketsSummary }) {
  const view = ticketsView(summary);
  if (view === 'unconfigured') return <p>{t('admin-tickets.unconfigured')}</p>;
  const affected = summary.sources
    .filter((s) => s.state !== 'ok')
    .map((s) => s.name)
    .join(', ');
  return (
    <>
      <p>
        <strong>{t('admin-tickets.summary.total')}:</strong> {summary.total}
        {' · '}
        {t('admin-tickets.summary.previous', {
          previous: summary.previousTotal,
        })}
      </p>
      {view === 'partial' ? (
        <p className="notice-info">
          {t('admin-tickets.partial', { sources: affected })}
        </p>
      ) : null}
      <h2>{t('admin-tickets.sources.heading')}</h2>
      <ul>
        {summary.sources.map((s) => (
          <li key={s.id}>
            <strong>{s.name}:</strong>{' '}
            {s.state === 'ok'
              ? s.count === 0
                ? t('admin-tickets.source.empty')
                : t('admin-tickets.source.count', {
                    count: s.count,
                    previous: s.previousCount,
                  })
              : `${t(`admin-tickets.source.${s.state}`)} (${t('admin-tickets.source.stored', { count: s.count })})`}
          </li>
        ))}
      </ul>
    </>
  );
}

function Tickets({ api, t, locale }: AdminBrowserContext) {
  const [data, setData] = useState<{
    summary: TicketsSummary;
    items: TicketItem[];
  }>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      try {
        const [summary, list] = await Promise.all([
          api<TicketsSummary>('/tickets/summary?window=24h', { signal }),
          api<{ items: TicketItem[] }>(`/tickets?limit=${LIST_LIMIT}`, {
            signal,
          }),
        ]);
        if (signal.aborted) return;
        setData({ summary, items: list.items });
        setFailed(false);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    };
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [api]);
  const format = new Intl.DateTimeFormat(intlLocale(locale), {
    dateStyle: 'short',
    timeStyle: 'short',
  });
  return (
    <div>
      {failed ? (
        <p className="module-alert" role="alert">
          {t('admin-tickets.loadError')}
        </p>
      ) : null}
      {!data ? (
        failed ? null : (
          <p className="loading" role="status">
            {t('admin-tickets.loading')}
          </p>
        )
      ) : (
        <>
          <h2>{t('admin-tickets.summary.heading')}</h2>
          <Summary summary={data.summary} t={t} />
          {data.summary.configured ? (
            <>
              <h2>{t('admin-tickets.list.heading')}</h2>
              {data.items.length === 0 ? (
                <p>{t('admin-tickets.list.empty')}</p>
              ) : (
                <ul>
                  {data.items.map((item) => {
                    const href = safeTicketHref(item.href);
                    return (
                      <li key={item.id}>
                        {/* The paragraph margin separates wrapped titles. */}
                        <p>
                          {item.sourceName} ·{' '}
                          <time dateTime={item.createdAt}>
                            {format.format(new Date(item.createdAt))}
                          </time>
                          {' · '}
                          {item.title}
                          {href ? (
                            <>
                              {' · '}
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {t('admin-tickets.list.open')}
                              </a>
                            </>
                          ) : null}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : null}
        </>
      )}
    </div>
  );
}

export default {
  id: 'admin-tickets',
  sdkVersion: cspPlugin.sdkVersion,
  module: 'tickets',
  messages: adminTicketsUiMessages,
  sections: [
    {
      id: 'tickets',
      label: 'admin-tickets.nav',
      // The shell lists the start page first, then the sections by `order`.
      order: 10,
      component: Tickets,
    },
  ],
} satisfies AdminBrowserPlugin;
