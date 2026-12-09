import { emitAnalytics } from '@kieksme/csp-sdk/browser';
import { useEffect, useState } from 'react';
import { useLive, DataState, DutyHero, Avatar } from '@kieksme/csp-sdk/browser';
import {
  activeShifts,
  intlLocale,
  safeTimezone,
  type Translate,
  type BrowserContext,
  type BrowserPlugin,
} from '@kieksme/csp-sdk';
import { cspPlugin } from '../package.json';
import {
  type CasePage,
  type DatadogMonitor,
  type DatadogSlo,
  type DatadogSchedule,
} from './model.js';
import { demoData, demoSources } from './demo.js';
import { datadogTools } from './tools.js';
import { datadogMessages } from './messages.js';
const card =
  'bg-card border border-line rounded-card p-6 min-w-0 [overflow-wrap:anywhere]';
const grid =
  'grid grid-cols-[repeat(3,minmax(0,1fr))] gap-4 compact:grid-cols-[1fr]';
const button =
  'border border-line rounded-card px-4 py-2 bg-card text-ink text-[0.8125rem] disabled:opacity-50';
function ProviderLink({
  t,
  href,
  event,
}: {
  t: Translate;
  href?: string;
  event?: 'STATUS_CLICK' | 'TICKET_CLICK';
}) {
  return href ? (
    <a
      className="inline-block mt-4 text-[0.75rem]"
      onClick={() => {
        if (event) emitAnalytics(event);
      }}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      {t('datadog.provider.open')}
    </a>
  ) : (
    <p className="text-muted text-[0.75rem] mt-4">
      {t('datadog.provider.demo')}
    </p>
  );
}
function Cases(ctx: BrowserContext) {
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const live = useLive<CasePage>(
    ctx,
    '/datadog/cases?page=' + page + (status ? '&status=' + status : ''),
  );
  // The hook retains previous values while a new query loads. Never label them as the new page.
  const current = !live.loading && live.data?.page === page;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <label htmlFor="datadog-case-status">
          {ctx.t('datadog.cases.statusLabel')}
        </label>
        <select
          id="datadog-case-status"
          className={button}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(0);
          }}
        >
          <option value="">{ctx.t('datadog.cases.all')}</option>
          {(['OPEN', 'IN_PROGRESS', 'CLOSED'] as const).map((value) => (
            <option key={value} value={value}>
              {ctx.t('datadog.case.status.' + value)}
            </option>
          ))}
        </select>
        <span className="text-muted text-[0.75rem]">
          {ctx.t('datadog.cases.page', { page: page + 1 })}
        </span>
      </div>
      <div className={grid}>
        {current &&
          live.data?.items.map((c) => (
            <article key={c.id} className={card}>
              <p className="font-mono text-muted text-[0.6875rem]">
                {c.key} · {c.priority}
              </p>
              <h3 className="font-bold text-[1rem] mt-3 mb-3">{c.title}</h3>
              <p className="text-[0.8125rem]">
                {ctx.t('datadog.case.status.' + c.status) ===
                'datadog.case.status.' + c.status
                  ? c.status
                  : ctx.t('datadog.case.status.' + c.status)}
              </p>
              <p className="text-muted text-[0.75rem] mt-2">
                {ctx.t('datadog.cases.assignee', {
                  name: c.assignee ?? ctx.t('datadog.cases.unassigned'),
                })}
              </p>
              <ProviderLink t={ctx.t} event="TICKET_CLICK" href={c.href} />
            </article>
          ))}
      </div>
      {current && live.data?.items.length === 0 && (
        <p>{ctx.t('datadog.cases.empty')}</p>
      )}
      <DataState ctx={ctx} {...live} />
      <div className="flex gap-3 mt-5">
        <button
          className={button}
          disabled={page === 0}
          onClick={() => setPage((p) => p - 1)}
        >
          {ctx.t('datadog.cases.previous')}
        </button>
        <button
          className={button}
          disabled={!current || !live.data?.hasMore || live.stale}
          onClick={() => setPage((p) => p + 1)}
        >
          {ctx.t('datadog.cases.more')}
        </button>
      </div>
    </>
  );
}
const percent = (ctx: BrowserContext, n: number | undefined) =>
  n === undefined
    ? ctx.t('datadog.health.unavailable')
    : n.toLocaleString(intlLocale(ctx.locale), { maximumFractionDigits: 3 }) +
      ' %';
function Health(ctx: BrowserContext) {
  const monitors = useLive<DatadogMonitor[]>(ctx, '/datadog/monitors');
  const slos = useLive<DatadogSlo[]>(ctx, '/datadog/slos');
  return (
    <>
      <h3 className="font-bold text-[1.1875rem] mb-4">
        {ctx.t('datadog.health.monitors')}
      </h3>
      <div className={grid}>
        {monitors.data?.map((m) => (
          <article key={m.id} className={card}>
            <h4 className="font-bold">{m.name}</h4>
            <p className="text-[0.875rem] mt-3">
              {monitors.stale ? ctx.t('datadog.health.lastKnownState') : ''}
              {ctx.t('datadog.monitor.' + m.status)}
            </p>
            <ProviderLink t={ctx.t} event="STATUS_CLICK" href={m.href} />
          </article>
        ))}
      </div>
      {monitors.data?.length === 0 && (
        <p>{ctx.t('datadog.health.noMonitors')}</p>
      )}
      <DataState ctx={ctx} {...monitors} />
      <h3 className="font-bold text-[1.1875rem] mt-8 mb-4">
        {ctx.t('datadog.health.slos')}
      </h3>
      <div className={grid}>
        {slos.data?.map((s) => (
          <article key={s.id} className={card}>
            <h4 className="font-bold">{s.name}</h4>
            <p className="text-[0.875rem] mt-3">
              {slos.stale ? ctx.t('datadog.health.lastKnownSlo') : ''}
              {s.unavailable
                ? ctx.t('datadog.health.unavailable')
                : s.sli !== undefined && s.target !== undefined
                  ? s.sli >= s.target
                    ? ctx.t('datadog.health.targetMet')
                    : ctx.t('datadog.health.targetMissed')
                  : ctx.t('datadog.health.unavailable')}
            </p>
            <dl className="text-[0.8125rem] grid grid-cols-2 gap-2 mt-4">
              <dt>{ctx.t('datadog.health.target')}</dt>
              <dd>{percent(ctx, s.target)}</dd>
              <dt>{ctx.t('datadog.health.measured')}</dt>
              <dd>{percent(ctx, s.sli)}</dd>
              <dt>{ctx.t('datadog.health.errorBudget')}</dt>
              <dd>{percent(ctx, s.errorBudget)}</dd>
            </dl>
            <ProviderLink t={ctx.t} event="STATUS_CLICK" href={s.href} />
          </article>
        ))}
      </div>
      {slos.data?.length === 0 && <p>{ctx.t('datadog.health.noSlos')}</p>}
      <DataState ctx={ctx} {...slos} />
    </>
  );
}
function Schedule(ctx: BrowserContext) {
  const live = useLive<DatadogSchedule>(ctx, '/datadog/schedule');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const current = activeShifts(live.data?.shifts ?? [], now);
  const time = (value: string, timezone: string) =>
    new Date(value).toLocaleString(intlLocale(ctx.locale), {
      timeZone: safeTimezone(timezone),
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  return (
    <>
      <p className="font-bold mb-5">
        {live.stale
          ? ctx.t('datadog.schedule.unconfirmed')
          : live.loading
            ? ctx.t('datadog.schedule.loading')
            : !live.data
              ? ctx.t('datadog.schedule.unavailable')
              : current.length
                ? ctx.t('datadog.schedule.onDuty', {
                    names: [...new Set(current.map((s) => s.name))].join(', '),
                  })
                : ctx.t('datadog.schedule.noShift')}
      </p>
      <div className="grid gap-3">
        {live.data?.shifts
          .filter(
            (s) =>
              Date.parse(s.end) > now &&
              Date.parse(s.start) < now + 7 * 86400000,
          )
          .map((s) => (
            <article
              key={s.scheduleId + s.userId + s.start}
              className={card + ' flex flex-wrap items-center gap-4'}
            >
              <Avatar config={ctx.config} id={s.userId} name={s.name} />
              <div className="flex-1 min-w-0">
                <h3 className="font-bold">{s.name}</h3>
                <p className="text-muted text-[0.75rem] mt-2">
                  {s.scheduleName} · {s.timezone}
                </p>
                <p className="text-[0.8125rem] mt-2">
                  {time(s.start, s.timezone)} – {time(s.end, s.timezone)}
                </p>
              </div>
              <span className="text-[0.75rem]">
                {!live.stale && activeShifts([s], now).length
                  ? ctx.t('datadog.schedule.now')
                  : ctx.t('datadog.schedule.planned')}
              </span>
              <ProviderLink t={ctx.t} href={s.href} />
            </article>
          ))}
      </div>
      {live.data?.shifts.length === 0 && (
        <p>{ctx.t('datadog.schedule.empty')}</p>
      )}
      <DataState ctx={ctx} {...live} />
    </>
  );
}
function DatadogHero(ctx: BrowserContext) {
  return (
    <DutyHero
      {...ctx}
      schedulePath="/datadog/schedule"
      teamPath="/datadog/team"
    />
  );
}
export default {
  id: 'datadog',
  sdkVersion: cspPlugin.sdkVersion,
  tools: datadogTools,
  messages: datadogMessages,
  hero: DatadogHero,
  demoData,
  demoSources,
  sections: [
    {
      id: 'datadog-schedule',
      label: 'datadog.section.schedule.label',
      title: 'datadog.section.schedule.title',
      order: 5,
      component: Schedule,
    },
    {
      id: 'datadog-health',
      label: 'datadog.section.health.label',
      title: 'datadog.section.health.title',
      order: 10,
      component: Health,
    },
    {
      id: 'datadog-cases',
      label: 'datadog.section.cases.label',
      title: 'datadog.section.cases.title',
      order: 20,
      component: Cases,
    },
  ],
} satisfies BrowserPlugin;
