import { z } from 'zod';

/**
 * Shared by the customer profile (`chat.mcpServers`) and the chat plugin, so
 * both validate the exact same shape.
 */

/** Server id; also used as prefix of the function name shown to the model. */
const serverId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,29}$/);
/** Function-name safe: OpenAI allows `[a-zA-Z0-9_-]{1,64}` only. */
const toolName = z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/);

const isLoopback = (host: string) =>
  host === 'localhost' || host === '127.0.0.1' || host === '[::1]';

/**
 * MCP server endpoints must use HTTPS and carry no credentials, query or
 * fragment. Plain HTTP is allowed for loopback only (local development).
 */
const serverUrl = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    (url.protocol === 'https:' ||
      (url.protocol === 'http:' && isLoopback(url.hostname))) &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash
  );
}, 'MCP server URL must be HTTPS (HTTP only for loopback) without credentials, query or fragment');

export const mcpServerSchema = z
  .object({
    id: serverId,
    label: z.string().min(1).max(80).optional(),
    url: serverUrl,
    /** Least privilege: only listed tools are offered to the model or the app. */
    allowedTools: z.array(toolName).min(1).max(32),
    /** Name of the runtime env var holding the bearer token; never the token. */
    tokenEnv: z
      .string()
      .regex(/^CSP_CHAT_MCP_TOKEN_[A-Z0-9_]{1,40}$/)
      .optional(),
  })
  .strict();

export const mcpServersSchema = z
  .array(mcpServerSchema)
  .max(5)
  .refine(
    (servers) => new Set(servers.map((s) => s.id)).size === servers.length,
    'Duplicate MCP server id',
  );

export type McpServerConfig = z.infer<typeof mcpServerSchema>;
