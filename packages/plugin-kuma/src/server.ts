import { cspPlugin } from '../package.json';
import { kumaMessages } from './messages.js';
import { mcpTools } from './mcp.js';
import { setupAdmin } from './admin-server.js';
import { demoMonitors } from './demo.js';
import { HISTORY_DAYS } from './history.js';
import { z } from 'zod';
import {
  jsonRequest,
  type Monitor,
  type MonitorDay,
  type ServerContext,
  type Status,
  type ServerPlugin,
} from '@kieksme/csp-sdk';
export const configSchema = z
  .object({
    CSP_DEMO: z.string().optional(),
    CSP_KUMA_URL: z.string().url().optional(),
    CSP_KUMA_SLUG: z
      .string()
      .regex(/^[\w-]+$/)
      .optional(),
  })
  .superRefine((e, ctx) => {
    if (e.CSP_DEMO !== 'true')
      for (const key of ['CSP_KUMA_URL', 'CSP_KUMA_SLUG'] as const)
        if (!e[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'Required outside demo mode',
          });
  });
const DAY_MS = 86400000;
const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/**
 * Derives the 90 UTC days up to `now` from Kuma heartbeats (`time` in UTC).
 * Down, up and maintenance beats count; pending and unknown codes are ignored.
 */
export function deriveDays(
  beats: { status: number; time: string }[],
  now: Date = new Date(),
): MonitorDay[] {
  const today = Date.parse(dayKey(now.getTime()));
  const counts = new Map<string, { total: number; down: number }>();
  for (const beat of beats) {
    if (![0, 1, 3].includes(beat.status)) continue;
    const ms = Date.parse(beat.time.replace(' ', 'T') + 'Z');
    if (Number.isNaN(ms) || ms >= today + DAY_MS) continue;
    const key = dayKey(ms);
    const day = counts.get(key) ?? { total: 0, down: 0 };
    day.total++;
    if (beat.status === 0) day.down++;
    counts.set(key, day);
  }
  return Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const date = dayKey(today - (HISTORY_DAYS - 1 - i) * DAY_MS);
    const day = counts.get(date);
    return {
      date,
      status: !day
        ? 'nodata'
        : !day.down
          ? 'ok'
          : day.down * 2 < day.total
            ? 'partial'
            : 'outage',
    };
  });
}
export function normalizeStatus(
  page: unknown,
  beats: unknown,
  url: string,
  now: Date = new Date(),
): Status {
  const p = z
    .object({
      publicGroupList: z.array(
        z.object({
          monitorList: z.array(z.object({ id: z.number(), name: z.string() })),
        }),
      ),
      incident: z.object({ title: z.string() }).nullable().optional(),
    })
    .parse(page);
  const b = z
    .object({
      heartbeatList: z.record(
        z.array(z.object({ status: z.number(), time: z.string() })),
      ),
      uptimeList: z.record(z.number()).optional(),
    })
    .parse(beats);
  return {
    url,
    incident: p.incident?.title,
    monitors: p.publicGroupList.flatMap((g) =>
      g.monitorList.map((m) => {
        const list = b.heartbeatList[m.id] ?? [];
        const latest = [...list]
          .sort((a, b) => a.time.localeCompare(b.time))
          .at(-1);
        return {
          id: String(m.id),
          name: m.name,
          status:
            (
              { 0: 'down', 1: 'up', 3: 'maintenance' } as Record<
                number,
                Monitor['status']
              >
            )[latest?.status ?? 2] ?? 'unknown',
          uptime: b.uptimeList?.[m.id + '_24'],
          days: deriveDays(list, now),
        };
      }),
    ),
  };
}
/** The one Kuma access: the public route and the admin poller both load through it. */
function statusSource(ctx: ServerContext, c: z.infer<typeof configSchema>) {
  const base = c.CSP_KUMA_URL?.replace(/\/$/, '');
  const url = ctx.demo
    ? 'https://status.example.invalid'
    : base + '/status/' + c.CSP_KUMA_SLUG;
  const load = async (): Promise<Status> => {
    if (ctx.demo)
      return {
        url,
        monitors: demoMonitors(),
      };
    const [page, beats] = await Promise.all([
      jsonRequest(ctx.fetch, base + '/api/status-page/' + c.CSP_KUMA_SLUG),
      jsonRequest(
        ctx.fetch,
        base + '/api/status-page/heartbeat/' + c.CSP_KUMA_SLUG,
      ),
    ]);
    return normalizeStatus(page, beats, url);
  };
  return { url, load };
}
export default {
  id: 'kuma',
  sdkVersion: cspPlugin.sdkVersion,
  optionalRequires: ['admin', 'mcp'],
  messages: kumaMessages,
  configSchema,
  async setup(ctx) {
    for (const tool of mcpTools(ctx))
      ctx.capabilities.get('mcp-tools')?.register(tool);
    const c = configSchema.parse(ctx.env);
    const source = statusSource(ctx, c);
    const load = () => ctx.cache.get<Status>('kuma', source.load);
    ctx.app.get('/api/v1/status', load);
    ctx.knowledge.set('kuma', async () => {
      const live = await load();
      return [
        {
          id: 'status',
          title: ctx.t('kuma.knowledge.title'),
          // The day and hour histories would only cost tokens.
          text: JSON.stringify(
            live.data && {
              ...live.data,
              monitors: live.data.monitors.map(
                ({ days: _days, hours: _hours, ...monitor }) => monitor,
              ),
            },
          ),
          href: source.url,
          updatedAt: live.updatedAt ?? undefined,
          stale: live.stale,
        },
      ];
    });
    if (ctx.admin)
      await setupAdmin(ctx, ctx.admin, {
        ...source,
        configured: ctx.demo || !!(c.CSP_KUMA_URL && c.CSP_KUMA_SLUG),
      });
  },
} satisfies ServerPlugin;
