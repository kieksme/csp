import { useCallback, useEffect, useRef, useState } from 'react';
import {
  intlLocale,
  type AdminBrowserContext,
  type AdminBrowserPlugin,
  type AdminRealtimeState,
  type Monitor,
} from '@kieksme/csp-sdk';
import { cspPlugin } from '../package.json';
import { kumaAdminMessages } from './admin-messages.js';
import { ADMIN_STATUS_TOPIC, type AdminKumaStatus } from './admin-types.js';

type State = Monitor['status'];
const STATES: State[] = ['up', 'down', 'maintenance', 'unknown'];
// Not only colour: every state has its own symbol and its text.
const ICONS: Record<State, string> = {
  up: '✓',
  down: '✕',
  maintenance: '◐',
  unknown: '?',
};
const FALLBACK_FIRST_SECONDS = 15;
const MIN_POLL_SECONDS = 5;

/** Checks what arrives over the wire; anything else is ignored. */
const isState = (value: unknown): value is State =>
  STATES.includes(value as State);
function isStatus(value: unknown): value is AdminKumaStatus {
  const s = value as Partial<AdminKumaStatus> | null;
  return (
    typeof s === 'object' &&
    s !== null &&
    typeof s.configured === 'boolean' &&
    isState(s.overall) &&
    typeof s.stale === 'boolean' &&
    typeof s.intervalSeconds === 'number' &&
    (s.updatedAt === null || typeof s.updatedAt === 'string') &&
    (s.incident === undefined || typeof s.incident === 'string') &&
    Array.isArray(s.monitors) &&
    s.monitors.every(
      (m) =>
        typeof m === 'object' &&
        m !== null &&
        typeof m.id === 'string' &&
        typeof m.name === 'string' &&
        isState(m.status) &&
        (m.uptime === undefined || typeof m.uptime === 'number'),
    )
  );
}

function StatusView({ t, locale, api, subscribe }: AdminBrowserContext) {
  const [status, setStatus] = useState<AdminKumaStatus>();
  const [connection, setConnection] =
    useState<AdminRealtimeState>('connecting');
  const [failed, setFailed] = useState(false);
  /** Monitors that turned `down` with the last update. */
  const [changed, setChanged] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const latest = useRef<AdminKumaStatus>(undefined);

  const apply = useCallback(
    (next: unknown) => {
      if (!isStatus(next)) return;
      const before = latest.current;
      latest.current = next;
      // The first render announces nothing; only a change to `down` does.
      const turned = before
        ? next.monitors.filter(
            (m) =>
              m.status === 'down' &&
              before.monitors.find((old) => old.id === m.id)?.status !== 'down',
          )
        : [];
      setChanged(turned.map((m) => m.id));
      setAnnouncement(
        turned
          .map((m) =>
            t('kuma.admin.announce', {
              name: m.name,
              state: t('kuma.admin.status.down'),
            }),
          )
          .join('. '),
      );
      setStatus(next);
    },
    [t],
  );

  useEffect(
    () =>
      subscribe<AdminKumaStatus>(ADMIN_STATUS_TOPIC, {
        onState: apply,
        onEvent: apply,
        onConnection: setConnection,
      }),
    [subscribe, apply],
  );

  // Without a live connection the REST route is polled.
  useEffect(() => {
    if (connection !== 'offline') return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      try {
        apply(
          await api<AdminKumaStatus>('/kuma/status', {
            signal: controller.signal,
          }),
        );
        setFailed(false);
      } catch {
        // A 401 is handled by the shell; anything else keeps the last state.
        if (controller.signal.aborted) return;
        setFailed(true);
      }
      const seconds = latest.current
        ? Math.max(latest.current.intervalSeconds, MIN_POLL_SECONDS)
        : FALLBACK_FIRST_SECONDS;
      timer = setTimeout(() => void run(), seconds * 1000);
    };
    void run();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [connection, api, apply]);

  const seconds = Math.max(
    status?.intervalSeconds ?? FALLBACK_FIRST_SECONDS,
    MIN_POLL_SECONDS,
  );
  const stateText = (state: State) => t('kuma.admin.status.' + state);

  return (
    <div className="status-view">
      <h2>{t('kuma.admin.heading')}</h2>
      <p className="status-connection">
        {t(
          connection === 'offline'
            ? 'kuma.admin.connection.offline'
            : 'kuma.admin.connection.' + connection,
          { seconds },
        )}
      </p>
      {failed && (
        <p className="status-error" role={status ? 'status' : 'alert'}>
          {t(status ? 'kuma.admin.error' : 'kuma.admin.errorEmpty')}
        </p>
      )}
      {!status ? (
        !failed && (
          <p className="status-loading" role="status">
            {t('kuma.admin.loading')}
          </p>
        )
      ) : !status.configured ? (
        <section className="status-empty">
          <p>
            <strong>{t('kuma.admin.notConfigured')}</strong>
          </p>
          <p>{t('kuma.admin.notConfiguredText')}</p>
        </section>
      ) : (
        <>
          <p className={`status-overall status-${status.overall}`}>
            <span aria-hidden="true">{ICONS[status.overall]}</span>{' '}
            {t('kuma.admin.overall', { state: stateText(status.overall) })}
          </p>
          {status.incident && (
            <p className="status-incident">
              <strong>{t('kuma.admin.incident')}:</strong> {status.incident}
            </p>
          )}
          <p className="status-meta">
            {status.updatedAt
              ? t('kuma.admin.updatedAt', {
                  time: new Date(status.updatedAt).toLocaleString(
                    intlLocale(locale),
                  ),
                })
              : t('kuma.admin.noData')}
          </p>
          {status.stale && (
            <p className="status-stale">{t('kuma.admin.stale')}</p>
          )}
          {status.monitors.length > 0 && (
            <ul className="status-list" aria-label={t('kuma.admin.monitors')}>
              {status.monitors.map((m) => (
                <li
                  key={m.id}
                  className={`status-item status-${m.status}${
                    changed.includes(m.id) ? ' status-changed' : ''
                  }`}
                >
                  <span className="status-name">{m.name}</span>
                  <span className="status-state">
                    <span aria-hidden="true">{ICONS[m.status]}</span>{' '}
                    {stateText(m.status)}
                  </span>
                  {m.uptime !== undefined && (
                    <span className="status-uptime">
                      {t('kuma.admin.uptime', {
                        percent: (m.uptime * 100).toFixed(2),
                      })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>
    </div>
  );
}

export default {
  id: 'kuma',
  sdkVersion: cspPlugin.sdkVersion,
  optionalRequires: ['admin'],
  module: 'kuma',
  messages: kumaAdminMessages,
  sections: [
    {
      id: 'status',
      label: 'kuma.admin.nav',
      order: 10,
      component: StatusView,
    },
  ],
} satisfies AdminBrowserPlugin;
