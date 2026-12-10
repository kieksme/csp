import { z } from 'zod';
import type { Env } from '@kieksme/csp-sdk';

// Empty strings count as unset.
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());
const integer = (min: number, max: number) => {
  const message = `Must be an integer from ${min} to ${max}`;
  return z
    .string()
    .regex(/^\d+$/, message)
    .refine((v) => Number(v) >= min && Number(v) <= max, message);
};

export const DEFAULT_INTERVAL_MINUTES = 15;
export const configSchema = z.object({
  CSP_ADMIN_TOPICS_INTERVAL_MINUTES: optional(integer(1, 1440)),
  CSP_ADMIN_TOPICS_MODEL: optional(z.string().min(1).max(100)),
  CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET: optional(integer(1000, 100_000_000)),
});

export function topicsSettings(env: Env) {
  const e = configSchema.parse(env);
  return {
    intervalMinutes: e.CSP_ADMIN_TOPICS_INTERVAL_MINUTES
      ? Number(e.CSP_ADMIN_TOPICS_INTERVAL_MINUTES)
      : DEFAULT_INTERVAL_MINUTES,
    model: e.CSP_ADMIN_TOPICS_MODEL,
    dailyTokenBudget: e.CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET
      ? Number(e.CSP_ADMIN_TOPICS_DAILY_TOKEN_BUDGET)
      : undefined,
  };
}
