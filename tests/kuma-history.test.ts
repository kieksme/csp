import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createServer } from '../packages/core/src/server.js';
import { publicConfig } from '../packages/core/src/config.js';
import {
  LiveCache,
  createCapabilityRegistry,
  createPortalTranslator,
  sdkMessages,
  type MonitorDay,
  type ServerContext,
} from '../packages/sdk/src/index.js';
import kuma, {
  deriveDays,
  normalizeStatus,
} from '../packages/plugin-kuma/src/server.js';
import {
  DEMO_MONITORS,
  demoMonitors,
} from '../packages/plugin-kuma/src/demo.js';
import {
  summarizeDays,
  summarizeHours,
} from '../packages/plugin-kuma/src/history.js';
import { kumaMessages } from '../packages/plugin-kuma/src/messages.js';

const NOW = new Date('2026-10-06T12:00:00Z');
const page = {
  publicGroupList: [{ monitorList: [{ id: 1, name: 'Portal' }] }],
};
const beat = (status: number, time: string) => ({ status, time });
const daysOf = (beats: { status: number; time: string }[]) =>
  normalizeStatus(
    page,
    { heartbeatList: { 1: beats } },
    'https://status.example.invalid',
    NOW,
  ).monitors[0].days!;
const today = (beats: { status: number; time: string }[]) =>
  daysOf(beats).at(-1)!.status;
const at = (...codes: number[]) =>
  codes.map((c, i) => beat(c, `2026-10-06 0${i}:00:00`));

describe('Kuma day history', () => {
  it('always yields 90 ascending UTC days ending today', () => {
    const days = normalizeStatus(
      page,
      { heartbeatList: {} },
      'https://status.example.invalid',
      NOW,
    ).monitors[0].days!;
    expect(days).toHaveLength(90);
    expect(days[0].date).toBe('2026-07-09');
    expect(days[89].date).toBe('2026-10-06');
    expect(days.map((d) => d.date)).toEqual(
      [...days.map((d) => d.date)].sort(),
    );
    expect(days.every((d) => d.status === 'nodata')).toBe(true);
    expect(deriveDays([], NOW)).toEqual(days);
  });
  it('marks only today when only today has heartbeats', () => {
    const days = daysOf(at(1));
    expect(days.at(-1)!.status).toBe('ok');
    expect(days.slice(0, 89).every((d) => d.status === 'nodata')).toBe(true);
  });
  it('applies the day rule: partial below 50 % down, outage from 50 %', () => {
    expect(today(at(1, 1, 1, 0))).toBe('partial');
    expect(today(at(1, 0))).toBe('outage');
    expect(today(at(0))).toBe('outage');
    expect(today(at(3, 1))).toBe('ok');
    expect(today(at(2))).toBe('nodata');
    expect(today(at(2, 1))).toBe('ok');
    expect(today(at(9))).toBe('nodata');
  });
  it('splits days at 00:00 UTC and ignores unusable heartbeats', () => {
    const days = daysOf([
      beat(0, '2026-10-06 00:00:00'),
      beat(1, '2026-10-05 23:59:59'),
      beat(0, 'garbage'),
      beat(0, '2026-07-08 23:59:59'),
      beat(0, '2026-10-07 00:00:00'),
    ]);
    expect(days.at(-1)!.status).toBe('outage');
    expect(days.at(-2)!.status).toBe('ok');
    expect(days.filter((d) => d.status !== 'nodata')).toHaveLength(2);
    expect(days[0]).toEqual({ date: '2026-07-09', status: 'nodata' });
  });
  it('handles gaps and unsorted heartbeats', () => {
    const days = daysOf([
      beat(1, '2026-10-06 08:00:00'),
      beat(0, '2026-10-03 08:00:00'),
      beat(1, '2026-10-01 08:00:00'),
      beat(1, '2026-10-03 09:00:00'),
    ]);
    const status = Object.fromEntries(days.map((d) => [d.date, d.status]));
    expect(status['2026-10-06']).toBe('ok');
    expect(status['2026-10-05']).toBe('nodata');
    expect(status['2026-10-03']).toBe('outage');
    expect(status['2026-10-01']).toBe('ok');
  });
});

describe('demo hours', () => {
  const monitors = demoMonitors(new Date('2026-10-06T12:30:00Z'));
  it('yields 24 ascending UTC hours ending with the current one', () => {
    for (const m of monitors) {
      expect(m.hours).toHaveLength(24);
      expect(m.hours![0].hour).toBe('2026-10-05T13:00:00.000Z');
      expect(m.hours![23].hour).toBe('2026-10-06T12:00:00.000Z');
      m.hours!.forEach((h, i) => {
        if (i > 0)
          expect(Date.parse(h.hour) - Date.parse(m.hours![i - 1].hour)).toBe(
            3600000,
          );
      });
      expect(m.hours!.at(-1)!.status).toBe('up');
    }
  });
  it('is deterministic within the same UTC hour', () => {
    expect(demoMonitors(new Date('2026-10-06T12:59:59Z'))).toEqual(monitors);
  });
  it('shows an outage, a maintenance window and a calm monitor', () => {
    const states = (i: number) => monitors[i].hours!.map((h) => h.status);
    expect(states(0).filter((s) => s === 'down')).toHaveLength(1);
    expect(states(0).indexOf('down')).toBe(11);
    const first = states(1).indexOf('maintenance');
    const count = states(1).filter((s) => s === 'maintenance').length;
    expect(count).toBeGreaterThanOrEqual(2);
    expect(count).toBeLessThanOrEqual(3);
    expect(
      states(1)
        .slice(first, first + count)
        .every((s) => s === 'maintenance'),
    ).toBe(true);
    expect(states(2).every((s) => s === 'up')).toBe(true);
  });
  it('keeps the base monitors free of hours and uptime unchanged', () => {
    expect(DEMO_MONITORS.some((m) => 'hours' in m)).toBe(false);
    expect(DEMO_MONITORS.map((m) => m.uptime)).toEqual([0.9998, 1, 1]);
  });
  it('counts hours per status', () => {
    expect(summarizeHours(monitors[0].hours!)).toEqual({
      up: 23,
      down: 1,
      maintenance: 0,
      unknown: 0,
    });
  });
  it('has the same message keys in all languages', () => {
    const keys = (l: string) =>
      Object.keys(kumaMessages[l as keyof typeof kumaMessages]).sort();
    expect(keys('de-Du')).toEqual(keys('de-Sie'));
    expect(keys('en')).toEqual(keys('de-Sie'));
    expect(keys('en')).toContain('kuma.hours.label');
  });
});

describe('demo history', () => {
  it('is complete, deterministic and shows disturbances', () => {
    const monitors = demoMonitors(NOW);
    expect(demoMonitors(NOW)).toEqual(monitors);
    const all = monitors.flatMap((m) => m.days!);
    expect(monitors.every((m) => m.days!.length === 90)).toBe(true);
    expect(all.some((d) => d.status === 'partial')).toBe(true);
    expect(all.some((d) => d.status === 'outage')).toBe(true);
    expect(all.some((d) => d.status === 'nodata')).toBe(false);
    expect(monitors.every((m) => m.days!.at(-1)!.status === 'ok')).toBe(true);
    expect(monitors[0].days!.at(-1)!.date).toBe('2026-10-06');
  });
  it('does not use randomness', () => {
    const source = readFileSync(
      new URL('../packages/plugin-kuma/src/demo.ts', import.meta.url),
      'utf8',
    );
    expect(source).not.toContain('Math.random');
  });
});

it('counts days per status', () => {
  const days: MonitorDay[] = [
    { date: '2026-10-04', status: 'ok' },
    { date: '2026-10-05', status: 'partial' },
    { date: '2026-10-06', status: 'ok' },
  ];
  expect(summarizeDays(days)).toEqual({
    ok: 2,
    partial: 1,
    outage: 0,
    nodata: 0,
  });
  expect(summarizeDays([])).toEqual({
    ok: 0,
    partial: 0,
    outage: 0,
    nodata: 0,
  });
});

describe('chat knowledge', () => {
  it.each([true, false])('omits the day history (demo: %s)', async (demo) => {
    const server = await createServer({
      env: { CSP_DEMO: 'true' },
      config: publicConfig({ CSP_DEMO: 'true' }),
      plugins: [],
    });
    const config = publicConfig({});
    const knowledge: ServerContext['knowledge'] = new Map();
    await kuma.setup({
      locale: config.locale,
      t: createPortalTranslator(config, [sdkMessages, kumaMessages]).t,
      app: server,
      env: demo
        ? { CSP_DEMO: 'true' }
        : { CSP_KUMA_URL: 'https://kuma.example.invalid', CSP_KUMA_SLUG: 'm' },
      config,
      capabilities: createCapabilityRegistry(),
      plugins: new Set(),
      origins: [],
      fetch: (async (input: string | URL | Request) =>
        String(input).includes('/heartbeat/')
          ? Response.json({
              heartbeatList: { 1: [beat(1, '2026-10-06 10:00:00')] },
              uptimeList: { '1_24': 1 },
            })
          : Response.json(page)) as typeof fetch,
      demo,
      cache: new LiveCache(),
      knowledge,
    });
    const route = await server.inject('/api/v1/status');
    expect(route.json().data.monitors[0].days).toHaveLength(90);
    if (demo) expect(route.json().data.monitors[0].hours).toHaveLength(24);
    const text = (await knowledge.get('kuma')!())[0].text;
    expect(text).toContain('"monitors"');
    expect(text).toContain('"uptime"');
    expect(text).not.toContain('days');
    expect(text).not.toContain('hours');
    await server.close();
  });
});
