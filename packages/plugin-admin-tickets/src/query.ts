import { z } from 'zod';
import type { TicketBucket, TicketWindow } from './store.js';

const DEFAULT_LIMIT = 25;
const integer = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number)
    .refine((n) => n >= min && n <= max);

export const encodeCursor = (after: { at: number; id: number }) =>
  Buffer.from(JSON.stringify({ a: after.at, i: after.id })).toString(
    'base64url',
  );
/** Strict: only what `encodeCursor` produces is accepted. */
const cursor = z
  .string()
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/)
  .transform((v, ctx) => {
    try {
      const parsed = z
        .object({
          a: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
          i: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
        })
        .strict()
        .parse(JSON.parse(Buffer.from(v, 'base64url').toString('utf8')));
      const after = { at: parsed.a, id: parsed.i };
      if (encodeCursor(after) === v) return after;
    } catch {
      // handled below
    }
    ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
    return z.NEVER;
  });

const window = z.enum(['24h', '7d', '30d']);
const summarySchema = z.object({ window: window.default('24h') }).strict();
const seriesSchema = z
  .object({
    window: window.default('24h'),
    bucket: z.enum(['1h', '1d']).default('1h'),
  })
  .strict();
const listSchema = z
  .object({ limit: integer(1, 100).optional(), cursor: cursor.optional() })
  .strict();

export function parseSummary(query: unknown): TicketWindow | undefined {
  const r = summarySchema.safeParse(query);
  return r.success ? r.data.window : undefined;
}
export function parseSeries(
  query: unknown,
): { window: TicketWindow; bucket: TicketBucket } | undefined {
  const r = seriesSchema.safeParse(query);
  return r.success ? r.data : undefined;
}
export function parseList(query: unknown) {
  const r = listSchema.safeParse(query);
  if (!r.success) return undefined;
  return {
    limit: r.data.limit ?? DEFAULT_LIMIT,
    ...(r.data.cursor ? { after: r.data.cursor } : {}),
  };
}
