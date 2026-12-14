import type {
  MonitorDay,
  MonitorDayStatus,
  MonitorHour,
  MonitorHourStatus,
} from '@kieksme/csp-sdk';

/** Number of UTC days of the history band. */
export const HISTORY_DAYS = 90;

/** Counts the days per status, for the band's text alternative. */
export function summarizeDays(
  days: MonitorDay[],
): Record<MonitorDayStatus, number> {
  const counts = { ok: 0, partial: 0, outage: 0, nodata: 0 };
  for (const day of days) counts[day.status]++;
  return counts;
}

/** Number of UTC hours of the hour strip. */
export const HISTORY_HOURS = 24;

/** Counts the hours per status, for the strip's text alternative. */
export function summarizeHours(
  hours: MonitorHour[],
): Record<MonitorHourStatus, number> {
  const counts = { up: 0, down: 0, maintenance: 0, unknown: 0 };
  for (const hour of hours) counts[hour.status]++;
  return counts;
}
