import { z } from 'zod';
import type { Env } from '@kieksme/csp-sdk';

// Empty strings count as unset.
const text = z.preprocess(
  (v) => (v === '' ? undefined : v),
  z.string().optional(),
);
const INTEGERS = [
  ['CSP_ADMIN_WS_MAX_CONNECTIONS', 1, 10000],
  ['CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY', 1, 100],
  ['CSP_ADMIN_WS_MAX_SUBSCRIPTIONS', 1, 500],
  ['CSP_ADMIN_WS_MAX_MESSAGE_BYTES', 1024, 65536],
  ['CSP_ADMIN_WS_MAX_BUFFERED_BYTES', 16384, 16777216],
  ['CSP_ADMIN_WS_HEARTBEAT_INTERVAL_SECONDS', 1, 300],
  ['CSP_ADMIN_WS_IDLE_TIMEOUT_SECONDS', 1, 3600],
  ['CSP_ADMIN_WS_AUTH_TIMEOUT_SECONDS', 1, 60],
] as const;
const DEFAULTS = {
  maxConnections: 100,
  maxConnectionsPerIdentity: 5,
  maxSubscriptions: 50,
  maxMessageBytes: 16384,
  maxBufferedBytes: 1048576,
  heartbeatIntervalSeconds: 30,
  idleTimeoutSeconds: 300,
  authTimeoutSeconds: 10,
};

export const configSchema = z
  .object({
    CSP_ADMIN_WS_ALLOWED_ORIGINS: text,
    CSP_ADMIN_WS_MAX_CONNECTIONS: text,
    CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY: text,
    CSP_ADMIN_WS_MAX_SUBSCRIPTIONS: text,
    CSP_ADMIN_WS_MAX_MESSAGE_BYTES: text,
    CSP_ADMIN_WS_MAX_BUFFERED_BYTES: text,
    CSP_ADMIN_WS_HEARTBEAT_INTERVAL_SECONDS: text,
    CSP_ADMIN_WS_IDLE_TIMEOUT_SECONDS: text,
    CSP_ADMIN_WS_AUTH_TIMEOUT_SECONDS: text,
  })
  .superRefine((e, ctx) => {
    // Messages name the variable and the rule, never the value.
    const issue = (path: keyof typeof e, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    for (const [key, min, max] of INTEGERS) {
      const value = e[key];
      if (
        value !== undefined &&
        (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
      )
        issue(key, `Must be an integer from ${min} to ${max}`);
    }
    const origins = e.CSP_ADMIN_WS_ALLOWED_ORIGINS;
    if (origins !== undefined && origins.split(',').some((o) => !origin(o)))
      issue(
        'CSP_ADMIN_WS_ALLOWED_ORIGINS',
        'Must be a comma-separated list of http(s) origins (scheme, host, optional port; no path, query or credentials)',
      );
    const total = e.CSP_ADMIN_WS_MAX_CONNECTIONS;
    const perIdentity = e.CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY;
    if (
      perIdentity !== undefined &&
      /^\d+$/.test(perIdentity) &&
      Number(perIdentity) > Number(total ?? DEFAULTS.maxConnections)
    )
      issue(
        'CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY',
        'Must not exceed CSP_ADMIN_WS_MAX_CONNECTIONS',
      );
  });

/** Normalized origin (`URL.origin`, so default ports vanish like in the browser's header), or `undefined`. */
function origin(value: string): string | undefined {
  const trimmed = value.trim();
  if (!/^https?:\/\/[^\s/?#@]+$/i.test(trimmed)) return undefined;
  try {
    return new URL(trimmed).origin;
  } catch {
    return undefined;
  }
}

export interface RealtimeSettings {
  allowedOrigins: Set<string>;
  maxConnections: number;
  maxConnectionsPerIdentity: number;
  maxSubscriptions: number;
  maxMessageBytes: number;
  maxBufferedBytes: number;
  heartbeatIntervalMs: number;
  idleTimeoutMs: number;
  authTimeoutMs: number;
}
export function realtimeSettings(env: Env): RealtimeSettings {
  const e = configSchema.parse(env);
  const number = (value: string | undefined, fallback: number) =>
    value === undefined ? fallback : Number(value);
  const maxConnections = number(
    e.CSP_ADMIN_WS_MAX_CONNECTIONS,
    DEFAULTS.maxConnections,
  );
  return {
    allowedOrigins: new Set(
      (e.CSP_ADMIN_WS_ALLOWED_ORIGINS ?? '')
        .split(',')
        .filter((o) => o.trim())
        .map((o) => origin(o)!),
    ),
    maxConnections,
    // The default never exceeds a lowered total.
    maxConnectionsPerIdentity: number(
      e.CSP_ADMIN_WS_MAX_CONNECTIONS_PER_IDENTITY,
      Math.min(DEFAULTS.maxConnectionsPerIdentity, maxConnections),
    ),
    maxSubscriptions: number(
      e.CSP_ADMIN_WS_MAX_SUBSCRIPTIONS,
      DEFAULTS.maxSubscriptions,
    ),
    maxMessageBytes: number(
      e.CSP_ADMIN_WS_MAX_MESSAGE_BYTES,
      DEFAULTS.maxMessageBytes,
    ),
    maxBufferedBytes: number(
      e.CSP_ADMIN_WS_MAX_BUFFERED_BYTES,
      DEFAULTS.maxBufferedBytes,
    ),
    heartbeatIntervalMs:
      1000 *
      number(
        e.CSP_ADMIN_WS_HEARTBEAT_INTERVAL_SECONDS,
        DEFAULTS.heartbeatIntervalSeconds,
      ),
    idleTimeoutMs:
      1000 *
      number(e.CSP_ADMIN_WS_IDLE_TIMEOUT_SECONDS, DEFAULTS.idleTimeoutSeconds),
    authTimeoutMs:
      1000 *
      number(e.CSP_ADMIN_WS_AUTH_TIMEOUT_SECONDS, DEFAULTS.authTimeoutSeconds),
  };
}
