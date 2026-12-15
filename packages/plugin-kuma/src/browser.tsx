import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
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
type TipState = { el: HTMLElement; name: string; text: string; status: string };
// Colour of the tooltip marker, matching the segment of the same status.
const markerClass =
  'inline-block w-[8px] h-[8px] rounded-full shrink-0 bg-neutral ' +
  '[&[data-status=ok]]:[background:var(--success,_#388264)] [&[data-status=up]]:[background:var(--success,_#388264)] ' +
  '[&[data-status=partial]]:bg-warning [&[data-status=maintenance]]:bg-warning ' +
  '[&[data-status=outage]]:[background:var(--danger,_#da642b)] [&[data-status=down]]:[background:var(--danger,_#da642b)]';
function SegmentTooltip({ tip, id }: { tip: TipState; id: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // Fixed position, clamped to the viewport so edge segments are not cut off.
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const place = () => {
      const margin = 8;
      // Measure at the origin so the previous position cannot wrap the text.
      // A transformed ancestor (section reveal) turns it into the containing
      // block of fixed elements, so its offset is subtracted below.
      node.style.left = '0px';
      node.style.top = '0px';
      const origin = node.getBoundingClientRect();
      const r = tip.el.getBoundingClientRect();
      const w = node.offsetWidth;
      const h = node.offsetHeight;
      const maxLeft = Math.max(margin, window.innerWidth - w - margin);
      const left = Math.min(
        Math.max(margin, r.left + r.width / 2 - w / 2),
        maxLeft,
      );
      const above = r.top - h - 6;
      node.style.left = left - origin.left + 'px';
      node.style.top =
        (above >= margin ? above : r.bottom + 6) - origin.top + 'px';
      node.style.visibility = 'visible';
    };
    place();
    // Follow the segment when the page scrolls or resizes.
    window.addEventListener('scroll', place, { capture: true, passive: true });
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, { capture: true });
      window.removeEventListener('resize', place);
    };
  }, [tip]);
  return (
    <div
      ref={ref}
      id={id}
      role="tooltip"
      style={{ visibility: 'hidden' }}
      className="monitor-tooltip fixed left-0 top-0 z-[20] w-max max-w-[calc(100vw-16px)] bg-card text-ink border border-line rounded-card shadow-lg px-3 py-2 text-[0.75rem] font-normal pointer-events-none"
    >
      <strong className="block font-bold">{tip.name}</strong>
      <span className="flex items-center gap-2 mt-1">
        <span className={markerClass} data-status={tip.status} />
        {tip.text}
      </span>
    </div>
  );
}
function StatusView(ctx: BrowserContext) {
  const tipId = useId();
  const [tip, setTip] = useState<TipState | null>(null);
  // Escape and tapping outside the data points close the tooltip.
  useEffect(() => {
    if (!tip) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTip(null);
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('[data-tip]')) setTip(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [tip]);
  const tipProps = (name: string, status: string, text: string) => ({
    tabIndex: 0,
    'data-tip': '',
    'data-status': status,
    'aria-describedby':
      tip?.text === text && tip.name === name ? tipId : undefined,
    onFocus: (e: React.FocusEvent<HTMLElement>) =>
      setTip({ el: e.currentTarget, name, text, status }),
    onBlur: () => setTip(null),
    onClick: (e: React.MouseEvent<HTMLElement>) =>
      setTip({ el: e.currentTarget, name, text, status }),
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse')
        setTip({ el: e.currentTarget, name, text, status });
    },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse') setTip(null);
    },
  });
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
                      role="group"
                      aria-label={ctx.t(
                        'kuma.history.label',
                        summarizeDays(days),
                      )}
                    >
                      {days.map((day) => {
                        const text = ctx.t('kuma.day.' + day.status, {
                          date: date.format(new Date(day.date + 'T00:00:00Z')),
                        });
                        return (
                          <span
                            className="monitor-day outline-none focus-visible:outline-2 focus-visible:outline-ink h-6 min-w-0 flex-1 rounded-[1px] bg-neutral opacity-40 data-[status=ok]:opacity-100 data-[status=ok]:[background:var(--success,_#388264)] data-[status=partial]:opacity-100 data-[status=partial]:h-3 data-[status=partial]:bg-warning data-[status=outage]:opacity-100 data-[status=outage]:[background:var(--danger,_#da642b)]"
                            key={day.date}
                            {...tipProps(m.name, day.status, text)}
                          />
                        );
                      })}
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
                      role="group"
                      aria-label={ctx.t(
                        'kuma.hours.label',
                        summarizeHours(hours),
                      )}
                    >
                      {hours.map((h) => {
                        const text = ctx.t('kuma.hours.' + h.status, {
                          hour: hourFormat.format(new Date(h.hour)),
                        });
                        return (
                          <span
                            className="monitor-hour outline-none focus-visible:outline-2 focus-visible:outline-ink h-3 min-w-0 flex-1 rounded-[1px] bg-neutral opacity-40 data-[status=up]:opacity-100 data-[status=up]:[background:var(--success,_#388264)] data-[status=down]:opacity-100 data-[status=down]:h-5 data-[status=down]:[background:var(--danger,_#da642b)] data-[status=maintenance]:opacity-100 data-[status=maintenance]:h-1.5 data-[status=maintenance]:bg-warning"
                            key={h.hour}
                            {...tipProps(m.name, h.status, text)}
                          />
                        );
                      })}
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
      {tip && <SegmentTooltip tip={tip} id={tipId} />}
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
