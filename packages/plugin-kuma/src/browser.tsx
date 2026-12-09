import { emitAnalytics } from '@kieksme/csp-sdk/browser';
import { cspPlugin } from '../package.json';
import { kumaTools } from './tools.js';
import { kumaMessages } from './messages.js';
import { useLive, DataState } from '@kieksme/csp-sdk/browser';
import type { BrowserContext, BrowserPlugin, Status } from '@kieksme/csp-sdk';
function StatusView(ctx: BrowserContext) {
  const live = useLive<Status>(ctx, '/status');
  return (
    <>
      {live.data?.incident && (
        <p className="empty-state p-6.5 [border:1px_dashed_var(--line)] text-muted text-[0.875rem]">
          {live.data.incident}
        </p>
      )}
      <div className="monitor-grid grid grid-cols-[repeat(3,_1fr)] gap-3 compact:grid-cols-[1fr]">
        {live.data?.monitors.map((m) => (
          <div
            className="monitor bg-card border border-line py-5.5 px-6 rounded-card flex items-center gap-3 [&_small]:block [&_small]:text-muted [&_small]:text-[0.6875rem] [&_small]:mt-1.25"
            key={m.id}
          >
            <span
              className={
                'dot inline-block w-[8px] h-[8px] rounded-full bg-neutral shrink-0 [&.up]:[background:var(--success,_#388264)] [&.down]:[background:var(--danger,_#da642b)] [&.maintenance]:bg-warning ' +
                (live.stale ? 'unknown' : m.status)
              }
            />
            <div className="monitor-name text-[0.875rem] font-bold">
              {m.name}
              <small>
                {live.stale ? ctx.t('kuma.lastKnown') : ''}
                {ctx.t('kuma.status.' + m.status)}
                {m.uptime !== undefined
                  ? ' · ' +
                    ctx.t('kuma.uptime', {
                      percent: (m.uptime * 100).toFixed(2),
                    })
                  : ''}
              </small>
            </div>
          </div>
        ))}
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
