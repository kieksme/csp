import { z } from 'zod';
import type { Env } from '@kieksme/csp-sdk';

// Empty strings count as unset.
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());
const RETENTION_MESSAGE = 'Must be an integer from 1 to 365';

export const DEFAULT_RETENTION_DAYS = 30;
export const configSchema = z.object({
  CSP_ADMIN_CHATS_RETENTION_DAYS: optional(
    z
      .string()
      .regex(/^\d+$/, RETENTION_MESSAGE)
      .refine((v) => Number(v) >= 1 && Number(v) <= 365, RETENTION_MESSAGE),
  ),
  CSP_ADMIN_CHATS_STORE_CONTENT: optional(z.enum(['true', 'false'])),
});

export function chatsSettings(env: Env) {
  const e = configSchema.parse(env);
  return {
    retentionDays: e.CSP_ADMIN_CHATS_RETENTION_DAYS
      ? Number(e.CSP_ADMIN_CHATS_RETENTION_DAYS)
      : DEFAULT_RETENTION_DAYS,
    storeContent: e.CSP_ADMIN_CHATS_STORE_CONTENT !== 'false',
  };
}
