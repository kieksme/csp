import type { TicketEvent, TicketProvider, Translate } from '@kieksme/csp-sdk';
import { HOUR_MS } from './store.js';

export const DEMO_SOURCE = 'demo-tickets';
// Synthetic demo tickets: age, severity, status key, link (only some have one).
const PLAN: {
  ago: number;
  severity: number;
  status?: 'open' | 'progress';
  href?: string;
}[] = [
  {
    ago: 0.5 * HOUR_MS,
    severity: 2,
    status: 'open',
    href: 'https://tickets.example.invalid/DEMO-1001',
  },
  { ago: 2 * HOUR_MS, severity: 1, status: 'progress' },
  { ago: 5 * HOUR_MS, severity: 2 },
  {
    ago: 9 * HOUR_MS,
    severity: 3,
    status: 'open',
    href: 'https://tickets.example.invalid/DEMO-1004',
  },
  { ago: 14 * HOUR_MS, severity: 1, status: 'progress' },
  { ago: 20 * HOUR_MS, severity: 2 },
  { ago: 30 * HOUR_MS, severity: 1, status: 'open' },
  { ago: 44 * HOUR_MS, severity: 3 },
];

/** Built-in provider of the demo: fixed tickets, created once relative to `now`. */
export function demoProvider(t: Translate, now: number): TicketProvider {
  const events: TicketEvent[] = PLAN.map((p, i) => ({
    externalId: `demo-${i + 1}`,
    source: DEMO_SOURCE,
    createdAt: now - p.ago,
    title: t(`admin-tickets.demo.title${i + 1}`),
    severity: p.severity,
    ...(p.status ? { status: t(`admin-tickets.demo.status.${p.status}`) } : {}),
    ...(p.href ? { href: p.href } : {}),
  }));
  return {
    id: DEMO_SOURCE,
    name: t('admin-tickets.demo.source'),
    async fetchSince(since) {
      return events.filter((e) => e.createdAt >= since);
    },
  };
}
