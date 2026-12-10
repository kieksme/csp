const MAX_TRACKED_CLIENTS = 10000;
const WINDOW_MS = 60 * 1000;

/**
 * Fixed window per client IP, bounded in memory. Returns the seconds to wait
 * once the limit is exceeded, otherwise 0.
 */
export function createRateLimiter(limitPerMinute: number) {
  const windows = new Map<string, { count: number; resetAt: number }>();
  return (ip: string) => {
    const now = Date.now();
    let entry = windows.get(ip);
    if (!entry || entry.resetAt <= now) {
      windows.delete(ip);
      if (windows.size >= MAX_TRACKED_CLIENTS) {
        for (const [key, value] of windows)
          if (value.resetAt <= now) windows.delete(key);
        while (windows.size >= MAX_TRACKED_CLIENTS)
          windows.delete(windows.keys().next().value!);
      }
      entry = { count: 0, resetAt: now + WINDOW_MS };
      windows.set(ip, entry);
    }
    entry.count++;
    return entry.count > limitPerMinute
      ? Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
      : 0;
  };
}
