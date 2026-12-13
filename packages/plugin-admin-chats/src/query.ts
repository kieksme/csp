import { z } from 'zod';
import type { ListQuery, StatsWindow } from './store.js';

const DEFAULT_LIMIT = 25;
const ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const isoDateTime = z
  .string()
  .max(40)
  .refine((v) => ISO_DATE_TIME.test(v) && Number.isFinite(Date.parse(v)))
  .transform((v) => Date.parse(v));
const integer = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number)
    .refine((n) => n >= min && n <= max);

export const encodeCursor = (after: { at: number; id: string }) =>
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
          i: z.string().uuid(),
        })
        .strict()
        .parse(JSON.parse(Buffer.from(v, 'base64url').toString('utf8')));
      const after = { at: parsed.a, id: parsed.i.toLowerCase() };
      if (encodeCursor(after) === v) return after;
    } catch {
      // handled below
    }
    ctx.addIssue({ code: 'custom', message: 'Invalid cursor' });
    return z.NEVER;
  });

const listSchema = z
  .object({
    status: z.enum(['ok', 'error', 'aborted']).optional(),
    source: z.literal('ai').optional(),
    from: isoDateTime.optional(),
    to: isoDateTime.optional(),
    q: z
      .string()
      .transform((v) => v.trim())
      .refine((v) => v.length >= 2 && v.length <= 100)
      .optional(),
    limit: integer(1, 100).optional(),
    cursor: cursor.optional(),
  })
  .strict()
  .refine((v) => v.from === undefined || v.to === undefined || v.from <= v.to);
const statsSchema = z
  .object({ window: z.enum(['24h', '7d', '30d']).default('24h') })
  .strict();
// `/settings` takes no parameters; unknown ones are invalid like everywhere else.
const noQuerySchema = z.object({}).strict();
const idSchema = z.string().uuid();

export function parseList(query: unknown): ListQuery | undefined {
  const r = listSchema.safeParse(query);
  if (!r.success) return undefined;
  const { cursor: after, limit, ...rest } = r.data;
  return {
    ...rest,
    limit: limit ?? DEFAULT_LIMIT,
    ...(after ? { after } : {}),
  };
}
export function parseStats(query: unknown): StatsWindow | undefined {
  const r = statsSchema.safeParse(query);
  return r.success ? r.data.window : undefined;
}
export const parseNoQuery = (query: unknown) =>
  noQuerySchema.safeParse(query).success;
export const parseId = (id: unknown) => {
  const r = idSchema.safeParse(id);
  return r.success ? r.data : undefined;
};
