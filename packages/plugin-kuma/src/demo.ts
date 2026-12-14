import type {
  Monitor,
  MonitorDay,
  MonitorDayStatus,
  MonitorHour,
  MonitorHourStatus,
} from '@kieksme/csp-sdk';
import { HISTORY_DAYS, HISTORY_HOURS } from './history.js';

/** Synthetic monitors of the demo mode (public plugin and admin simulation). */
export const DEMO_MONITORS: Monitor[] = [
  { id: '1', name: 'Kundenportal', status: 'up', uptime: 0.9998 },
  { id: '2', name: 'Cloud-Infrastruktur', status: 'up', uptime: 1 },
  { id: '3', name: 'Support & Tickets', status: 'up', uptime: 1 },
];

/** Days before today with a disturbance, per monitor id. */
const DEMO_DISTURBANCES: Record<
  string,
  Partial<Record<MonitorDayStatus, number[]>>
> = {
  '1': { partial: [4, 19, 52, 71], outage: [33] },
  '2': { partial: [11, 46] },
  '3': { partial: [27], outage: [63] },
};

/** Hours before the current one with a state other than `up`, per monitor id. */
const DEMO_HOUR_EVENTS: Record<
  string,
  Partial<Record<MonitorHourStatus, number[]>>
> = {
  '1': { down: [12] },
  '2': { maintenance: [7, 6, 5] },
};

/** `DEMO_MONITORS` with a deterministic, complete 90-day history and 24-hour strip up to `now` (UTC). */
export function demoMonitors(now: Date = new Date()): Monitor[] {
  const today = Date.parse(now.toISOString().slice(0, 10));
  const thisHour = Math.floor(now.getTime() / 3600000) * 3600000;
  return DEMO_MONITORS.map((monitor) => {
    const disturbances = DEMO_DISTURBANCES[monitor.id] ?? {};
    const days: MonitorDay[] = Array.from({ length: HISTORY_DAYS }, (_, i) => {
      const ago = HISTORY_DAYS - 1 - i;
      const status: MonitorDayStatus = disturbances.outage?.includes(ago)
        ? 'outage'
        : disturbances.partial?.includes(ago)
          ? 'partial'
          : 'ok';
      return {
        date: new Date(today - ago * 86400000).toISOString().slice(0, 10),
        status,
      };
    });
    const events = DEMO_HOUR_EVENTS[monitor.id] ?? {};
    const hours: MonitorHour[] = Array.from(
      { length: HISTORY_HOURS },
      (_, i) => {
        const ago = HISTORY_HOURS - 1 - i;
        const status =
          (Object.keys(events) as MonitorHourStatus[]).find((s) =>
            events[s]?.includes(ago),
          ) ?? 'up';
        return {
          hour: new Date(thisHour - ago * 3600000).toISOString(),
          status,
        };
      },
    );
    return { ...monitor, days, hours };
  });
}
