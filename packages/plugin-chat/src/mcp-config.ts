import { z } from 'zod';
import { mcpServersSchema } from '@kieksme/csp-sdk';

export {
  mcpServerSchema,
  mcpServersSchema,
  type McpServerConfig,
} from '@kieksme/csp-sdk';

/** Runtime env `CSP_CHAT_MCP_SERVERS` carries the profile block as JSON. */
export const mcpServersEnvSchema = z
  .string()
  .transform((value, ctx) => {
    try {
      return JSON.parse(value) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Expected JSON' });
      return z.NEVER;
    }
  })
  .pipe(mcpServersSchema);

export const mcpLimitsSchema = {
  CSP_CHAT_MCP_MAX_ROUNDS: z.coerce.number().int().min(1).max(8).default(4),
  CSP_CHAT_MCP_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(500)
    .max(60000)
    .default(10000),
  CSP_CHAT_MCP_MAX_RESULT_CHARS: z.coerce
    .number()
    .int()
    .min(500)
    .max(100000)
    .default(8000),
  CSP_CHAT_MCP_MAX_UI_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(5_000_000)
    .default(512_000),
};
