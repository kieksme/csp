import type {
  AdminContext,
  Monitor,
  ServerContext,
  Status,
} from '@kieksme/csp-sdk';
import { DEMO_MONITORS } from './demo.js';
import { ADMIN_STATUS_TOPIC, type AdminKumaStatus } from './admin-types.js';

const INTERVAL_VARIABLE = 'CSP_ADMIN_STATUS_INTERVAL_SECONDS';
const DEFAULT_INTERVAL_SECONDS = 30;
/** The hub rejects a snapshot after 5 s; answer with the known state shortly before. */
const READY_TIMEOUT_MS = 4500;
const RANK: Monitor['status'][] = ['up', 'unknown', 'maintenance', 'down'];
/** Synthetic sequence of the demo mode: one outage and the recovery, then again. */
const DEMO_STEPS: Pick<Status, 'monitors' | 'incident'>[] = [
  { monitors: DEMO_MONITORS },
  { monitors: DEMO_MONITORS },
  {
    monitors: DEMO_MONITORS.map((m) =>
      m.id === '1' ? { ...m, status: 'down', uptime: 0.9991 } : m,
    ),
    incident: 'Störung im Kundenportal (synthetisch)',
  },
  {
    monitors: DEMO_MONITORS.map((m) =>
      m.id === '1' ? { ...m, status: 'down', uptime: 0.9991 } : m,
    ),
    incident: 'Störung im Kundenportal (synthetisch)',
  },
];

/**
 * Whole seconds from 5 to 300; empty counts as unset. The error names the
 * variable and the rule, never the value.
 */
export function intervalSeconds(env: ServerContext['env']): number {
  const raw = env[INTERVAL_VARIABLE];
  if (raw === undefined || raw === '') return DEFAULT_INTERVAL_SECONDS;
  const seconds = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(seconds >= 5 && seconds <= 300))
    throw new Error(
      `${INTERVAL_VARIABLE} must be a whole number from 5 to 300`,
    );
  return seconds;
}

export const overallOf = (monitors: Monitor[]): Monitor['status'] =>
  monitors.reduce<Monitor['status']>(
    (worst, m) =>
      RANK.indexOf(m.status) > RANK.indexOf(worst) ? m.status : worst,
    monitors.length > 0 ? 'up' : 'unknown',
  );

/** What counts as a change worth an event; uptime, time and interval do not. */
const fingerprint = (s: AdminKumaStatus) =>
  JSON.stringify([
    s.configured,
    s.stale,
    s.incident ?? null,
    s.monitors.map((m) => [m.id, m.name, m.status]),
  ]);

export interface StatusMonitorOptions {
  /** The one source of the public plugin; never called when not `configured`. */
  load: () => Promise<Status>;
  configured: boolean;
  demo: boolean;
  url: string;
  intervalSeconds: number;
  publish: (state: AdminKumaStatus) => void;
  onFailure?: () => void;
}

/**
 * One poller per process. It keeps the latest state, publishes only changes
 * and never lets a failed poll escape.
 */
export function createStatusMonitor(options: StatusMonitorOptions) {
  const { load, configured, demo, url, intervalSeconds } = options;
  let state: AdminKumaStatus = {
    configured,
    overall: 'unknown',
    monitors: [],
    url: configured ? url : '',
    stale: true,
    updatedAt: null,
    intervalSeconds,
  };
  let published = fingerprint(state);
  let running = false;
  let step = 0;
  let timer: NodeJS.Timeout | undefined;
  let first: Promise<void> = Promise.resolve();

  const succeed = (status: Status) => {
    state = {
      configured,
      overall: overallOf(status.monitors),
      monitors: status.monitors,
      ...(status.incident ? { incident: status.incident } : {}),
      url: status.url,
      stale: false,
      updatedAt: new Date().toISOString(),
      intervalSeconds,
    };
  };
  const fail = () => {
    if (!state.stale) options.onFailure?.();
    // The last monitors, incident and time stay.
    state = { ...state, stale: true };
  };

  async function poll() {
    if (running || !configured) return;
    running = true;
    try {
      try {
        if (demo) succeed({ url, ...DEMO_STEPS[step++ % DEMO_STEPS.length] });
        else succeed(await load());
      } catch {
        fail();
      }
      const key = fingerprint(state);
      if (key !== published) {
        published = key;
        try {
          options.publish(state);
        } catch {
          // The transport is not our concern.
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    /** First poll in the background, then one per interval. */
    start() {
      first = poll();
      timer = setInterval(() => void poll(), intervalSeconds * 1000);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
    },
    /** The stored state; waits for the first poll, but not beyond the hub's timeout. */
    async current(): Promise<AdminKumaStatus> {
      let wait: NodeJS.Timeout | undefined;
      await Promise.race([
        first,
        new Promise<void>((resolve) => {
          wait = setTimeout(resolve, READY_TIMEOUT_MS);
          wait.unref();
        }),
      ]);
      clearTimeout(wait);
      return state;
    },
  };
}

/** Registers module, topic and poller; the caller has checked that `ctx.admin` exists. */
export async function setupAdmin(
  ctx: ServerContext,
  admin: AdminContext,
  source: { load: () => Promise<Status>; url: string; configured: boolean },
) {
  // Validated here, not in the schema: without `admin` the value has no effect.
  const seconds = intervalSeconds(ctx.env);
  const monitor = createStatusMonitor({
    ...source,
    demo: ctx.demo,
    intervalSeconds: seconds,
    // Read on every call: a realtime plugin may replace `publish`.
    publish: (state) => {
      void Promise.resolve(admin.publish(ADMIN_STATUS_TOPIC, state)).catch(
        () => {},
      );
    },
    onFailure: () => ctx.app.log.warn('Kuma status poll failed'),
  });
  await admin.registerModule({
    id: 'kuma',
    routes: (scope) => {
      scope.get('/status', () => monitor.current());
    },
  });
  admin.registerTopic(ADMIN_STATUS_TOPIC, {
    snapshot: () => monitor.current(),
  });
  ctx.app.addHook('onClose', async () => monitor.stop());
  monitor.start();
}
