import type { MonitorDay, MonitorDayStatus } from '@kieksme/csp-sdk';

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
