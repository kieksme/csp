export * from './analytics.js';
export * from './account.js';
import { useEffect, useState } from 'react';
import { intlLocale, type BrowserContext, type LiveData } from './index.js';
export function useLive<T>(ctx: BrowserContext, path: string) {
  const [live, setLive] = useState<LiveData<T> & { path: string }>({
    path,
    data: null,
    updatedAt: null,
    stale: false,
  });
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let mounted = true;
    let pending = false;
    const controller = new AbortController();
    async function load() {
      if (pending) return;
      pending = true;
      try {
        const result = await ctx.api<LiveData<T>>(path, {
          signal: controller.signal,
        });
        if (mounted) setLive({ ...result, path });
      } catch {
        if (mounted)
          setLive((previous) => ({
            ...(previous.path === path
              ? previous
              : { data: null, updatedAt: null }),
            path,
            stale: true,
            error: ctx.t('sdk.dataState.connectionLost'),
          }));
      } finally {
        pending = false;
        if (mounted) setLoading(false);
      }
    }
    void load();
    const interval = setInterval(() => void load(), ctx.config.pollMs);
    return () => {
      mounted = false;
      controller.abort();
      clearInterval(interval);
    };
  }, [path, ctx.api, ctx.config.pollMs]);
  return live.path === path
    ? { ...live, loading }
    : { data: null, updatedAt: null, stale: false, loading: true };
}
export function DataState({
  ctx,
  loading,
  stale,
  updatedAt,
  error,
}: {
  ctx: Pick<BrowserContext, 'locale' | 't'>;
  loading?: boolean;
  stale: boolean;
  updatedAt: string | null;
  error?: string;
}) {
  return (
    <p
      className={`data-state font-mono text-[0.625rem] text-muted m-[calc(var(--spacing)_*_3)_0_0] [&.warning]:text-warning ${stale ? 'warning' : ''}`}
      role="status"
    >
      {loading
        ? ctx.t('sdk.dataState.loading')
        : stale
          ? `${error ?? ctx.t('sdk.dataState.staleDefault')}${updatedAt ? ' · ' + ctx.t('sdk.dataState.lastUpdate', { date: new Date(updatedAt).toLocaleString(intlLocale(ctx.locale)) }) : ''}`
          : updatedAt
            ? ctx.t('sdk.dataState.updated', {
                time: new Date(updatedAt).toLocaleTimeString(
                  intlLocale(ctx.locale),
                  { hour: '2-digit', minute: '2-digit' },
                ),
              })
            : ctx.t('sdk.dataState.noData')}
    </p>
  );
}

export { DutyHero } from './duty-hero.js';
export { Avatar, avatarUrl, initials } from './avatar.js';
