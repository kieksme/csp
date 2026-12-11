import type { Monitor } from '@kieksme/csp-sdk';

/** State of the status monitor; REST answer, topic snapshot and event payload are the same JSON. */
export interface AdminKumaStatus {
  /** `false` without `CSP_KUMA_URL` or `CSP_KUMA_SLUG` outside demo mode. */
  configured: boolean;
  /** Worst state of all monitors: down, maintenance, unknown, up. */
  overall: Monitor['status'];
  monitors: Monitor[];
  incident?: string;
  /** Public status page. */
  url: string;
  /** The last poll failed or none has succeeded yet. */
  stale: boolean;
  /** ISO time of the last successful poll. */
  updatedAt: string | null;
  intervalSeconds: number;
}

export const ADMIN_STATUS_TOPIC = 'kuma.status';
