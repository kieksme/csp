import type { Monitor } from '@kieksme/csp-sdk';

/** Synthetic monitors of the demo mode (public plugin and admin simulation). */
export const DEMO_MONITORS: Monitor[] = [
  { id: '1', name: 'Kundenportal', status: 'up', uptime: 0.9998 },
  { id: '2', name: 'Cloud-Infrastruktur', status: 'up', uptime: 1 },
  { id: '3', name: 'Support & Tickets', status: 'up', uptime: 1 },
];
