import { emitAnalytics } from '@kieksme/csp-sdk/browser';
import { cspPlugin } from '../package.json';
import { kumaTools } from './tools.js';
import { kumaMessages } from './messages.js';
import { useLive, DataState } from '@kieksme/csp-sdk/browser';
import {
  intlLocale,
  type BrowserContext,
  type BrowserPlugin,
  type Status,
} from '@kieksme/csp-sdk';
import { summarizeDays, summarizeHours } from './history.js';
function StatusView(ctx: BrowserContext) {
  const live = useLive<Status>(ctx, '/status');
  const date = new Intl.DateTimeFormat(intlLocale(ctx.locale), {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
  const hourFormat = new Intl.DateTimeFormat(intlLocale(ctx.locale), {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'UTC',
  });
  const uptimeText = (uptime: number) =>
    ctx.t('kuma.uptime', { percent: (uptime * 100).toFixed(2) });
  return (
    <>
      {live.data?.incident && (
        <p className="empty-state p-6.5 [border:1px_dashed_var(--line)] text-muted text-[0.875rem]">
          {live.data.incident}
        </p>
      )}
      <div className="monitor-grid grid grid-cols-[repeat(3,_1fr)] gap-3 compact:grid-cols-[1fr]">
        {live.data?.monitors.map((m) => {
          const days = m.days?.length ? m.days : undefined;
          const hours = m.hours?.length ? m.hours : undefined;
          return (
            <div
              className={
                'monitor bg-card border border-line py-5.5 px-6 rounded-card flex gap-3 [&_small]:block [&_small]:text-muted [&_small]:text-[0.6875rem] [&_small]:mt-1.25 ' +
                (days || hours ? 'items-start' : 'items-center')
              }
              key={m.id}
            >
              <span
                className={
                  'dot inline-block w-[8px] h-[8px] rounded-full bg-neutral shrink-0 [&.up]:[background:var(--success,_#388264)] [&.down]:[background:var(--danger,_#da642b)] [&.maintenance]:bg-warning ' +
                  // With the band the dot belongs to the name line.
                  (days || hours ? 'mt-[0.4rem] ' : '') +
                  (live.stale ? 'unknown' : m.status)
                }
              />
              <div className="monitor-name min-w-0 flex-1 text-[0.875rem] font-bold">
                {m.name}
                <small>
                  {live.stale ? ctx.t('kuma.lastKnown') : ''}
                  {ctx.t('kuma.status.' + m.status)}
                  {!days && !hours && m.uptime !== undefined
                    ? ' · ' + uptimeText(m.uptime)
                    : ''}
                </small>
                {days && (
                  <>
                    <div
                      className="monitor-history flex items-end h-6 gap-px mt-3"
                      role="img"
                      aria-label={ctx.t(
                        'kuma.history.label',
                        summarizeDays(days),
                      )}
                    >
                      {days.map((day) => (
                        <span
                          className="monitor-day h-6 min-w-0 flex-1 rounded-[1px] bg-neutral opacity-40 data-[status=ok]:opacity-100 data-[status=ok]:[background:var(--success,_#388264)] data-[status=partial]:opacity-100 data-[status=partial]:h-3 data-[status=partial]:bg-warning data-[status=outage]:opacity-100 data-[status=outage]:[background:var(--danger,_#da642b)]"
                          key={day.date}
                          aria-hidden="true"
                          data-status={day.status}
                          title={ctx.t('kuma.day.' + day.status, {
                            date: date.format(
                              new Date(day.date + 'T00:00:00Z'),
                            ),
                          })}
                        />
                      ))}
                    </div>
                    <div className="monitor-history-legend grid grid-cols-[1fr_auto_1fr] gap-1 mt-1.25 whitespace-nowrap text-muted text-[0.6875rem] font-normal">
                      <span>{ctx.t('kuma.history.start')}</span>
                      <span>
                        {m.uptime !== undefined ? uptimeText(m.uptime) : ''}
                      </span>
                      <span className="justify-self-end">
                        {ctx.t('kuma.history.end')}
                      </span>
                    </div>
                  </>
                )}
                {hours && (
                  <>
                    <div
                      className="monitor-hours flex items-end h-5 gap-px mt-3"
                      role="img"
                      aria-label={ctx.t(
                        'kuma.hours.label',
                        summarizeHours(hours),
                      )}
                    >
                      {hours.map((h) => (
                        <span
                          className="monitor-hour h-3 min-w-0 flex-1 rounded-[1px] bg-neutral opacity-40 data-[status=up]:opacity-100 data-[status=up]:[background:var(--success,_#388264)] data-[status=down]:opacity-100 data-[status=down]:h-5 data-[status=down]:[background:var(--danger,_#da642b)] data-[status=maintenance]:opacity-100 data-[status=maintenance]:h-1.5 data-[status=maintenance]:bg-warning"
                          key={h.hour}
                          aria-hidden="true"
                          data-status={h.status}
                          title={ctx.t('kuma.hours.' + h.status, {
                            hour: hourFormat.format(new Date(h.hour)),
                          })}
                        />
                      ))}
                    </div>
                    <div className="monitor-hours-legend flex justify-between gap-1 mt-1.25 whitespace-nowrap text-muted text-[0.6875rem] font-normal">
                      <span>{ctx.t('kuma.hours.start')}</span>
                      <span>{ctx.t('kuma.hours.end')}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <DataState ctx={ctx} {...live} />
      {live.data?.url && (
        <a
          className="status-link text-[0.75rem] inline-block mt-4"
          onClick={() => emitAnalytics('STATUS_CLICK')}
          href={live.data.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {ctx.t('kuma.openStatusPage')}
        </a>
      )}
    </>
  );
}
export default {
  id: 'kuma',
  sdkVersion: cspPlugin.sdkVersion,
  tools: kumaTools,
  messages: kumaMessages,
  sections: [
    {
      id: 'status',
      label: 'kuma.section.label',
      title: 'kuma.section.title',
      order: 10,
      component: StatusView,
    },
  ],
} satisfies BrowserPlugin;
