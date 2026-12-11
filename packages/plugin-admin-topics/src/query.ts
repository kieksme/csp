import { z } from 'zod';

const DEFAULT_LIMIT = 10;
const trendingSchema = z
  .object({
    window: z.literal('24h').default('24h'),
    limit: z
      .string()
      .regex(/^\d{1,3}$/)
      .transform(Number)
      .refine((n) => n >= 1 && n <= 50)
      .optional(),
  })
  .strict();

export function parseTrending(query: unknown) {
  const r = trendingSchema.safeParse(query);
  return r.success
    ? { window: r.data.window, limit: r.data.limit ?? DEFAULT_LIMIT }
    : undefined;
}
/** `status` takes no parameters. */
export const parseStatus = (query: unknown) =>
  z.object({}).strict().safeParse(query).success;
