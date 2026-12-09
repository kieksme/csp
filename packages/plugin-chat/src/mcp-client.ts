import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Env } from '@kieksme/csp-sdk';
import type { McpServerConfig } from './mcp-config.js';

export const MCP_APP_MIME = 'text/html;profile=mcp-app';
const CATALOG_TTL_MS = 5 * 60_000;
const FAILURE_TTL_MS = 30_000;

export interface McpLimits {
  timeoutMs: number;
  maxResultChars: number;
  maxUiBytes: number;
}
export interface McpToolInfo {
  server: string;
  name: string;
  /** Function name shown to the model: `<server>__<tool>`. */
  qualified: string;
  description: string;
  inputSchema: Record<string, unknown>;
  /** `ui://` resource that renders this tool's result (MCP Apps). */
  uiResourceUri?: string;
  /** Who may call the tool: the model, the rendered app, or both. */
  visibility: ('model' | 'app')[];
}
export interface McpCallResult {
  /** Text handed back to the model; clipped and marked as untrusted data. */
  text: string;
  structuredContent?: unknown;
  isError: boolean;
  truncated: boolean;
}

/** Reads `_meta.ui.*` (SEP-1865) and the earlier flat `ui/resourceUri` key. */
export function readUiMeta(meta: unknown): {
  uiResourceUri?: string;
  visibility: ('model' | 'app')[];
} {
  const m = (meta ?? {}) as Record<string, unknown>;
  const ui = (m.ui ?? {}) as Record<string, unknown>;
  const uri =
    typeof ui.resourceUri === 'string' ? ui.resourceUri : m['ui/resourceUri'];
  const visibility = Array.isArray(ui.visibility)
    ? (ui.visibility.filter((v) => v === 'model' || v === 'app') as (
        'model' | 'app'
      )[])
    : [];
  return {
    uiResourceUri:
      typeof uri === 'string' && /^ui:\/\/[^\s]+$/.test(uri) ? uri : undefined,
    visibility: visibility.length ? visibility : ['model', 'app'],
  };
}

function clip(text: string, max: number) {
  return text.length > max
    ? { text: text.slice(0, max), truncated: true }
    : { text, truncated: false };
}

export class McpHub {
  private catalog = new Map<
    string,
    { at: number; ok: boolean; tools: McpToolInfo[] }
  >();
  constructor(
    readonly servers: McpServerConfig[],
    private env: Env,
    private fetcher: typeof fetch,
    private limits: McpLimits,
  ) {}

  get enabled() {
    return this.servers.length > 0;
  }

  /** Short-lived client per operation: stateless, nothing to leak between users. */
  private async withClient<T>(
    server: McpServerConfig,
    signal: AbortSignal | undefined,
    run: (client: Client, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    const combined = AbortSignal.any([
      AbortSignal.timeout(this.limits.timeoutMs),
      ...(signal ? [signal] : []),
    ]);
    const token = server.tokenEnv ? this.env[server.tokenEnv] : undefined;
    if (server.tokenEnv && !token)
      throw new Error(`MCP token ${server.tokenEnv} is not configured`);
    const fetcher = this.fetcher;
    const client = new Client({ name: 'csp-chat', version: '1.0.0' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(server.url), {
        requestInit: token
          ? { headers: { Authorization: `Bearer ${token}` } }
          : undefined,
        // Never follow redirects: the host and its allowlist come from config only.
        fetch: (url, init) =>
          fetcher(url, { ...init, redirect: 'error', signal: combined }),
      }),
    );
    try {
      return await run(client, combined);
    } finally {
      await client.close().catch(() => undefined);
    }
  }

  async tools(signal?: AbortSignal, refresh = false): Promise<McpToolInfo[]> {
    const now = Date.now();
    const lists = await Promise.all(
      this.servers.map(async (server) => {
        const cached = this.catalog.get(server.id);
        if (
          !refresh &&
          cached &&
          now - cached.at < (cached.ok ? CATALOG_TTL_MS : FAILURE_TTL_MS)
        )
          return cached.tools;
        try {
          const tools = await this.withClient(
            server,
            signal,
            async (client, s) => {
              const { tools } = await client.listTools(undefined, {
                signal: s,
              });
              return tools
                .filter((tool) => server.allowedTools.includes(tool.name))
                .map((tool): McpToolInfo => {
                  const { uiResourceUri, visibility } = readUiMeta(tool._meta);
                  return {
                    server: server.id,
                    name: tool.name,
                    qualified: `${server.id}__${tool.name}`,
                    description: (tool.description ?? '').slice(0, 1000),
                    inputSchema: tool.inputSchema as Record<string, unknown>,
                    uiResourceUri,
                    visibility,
                  };
                });
            },
          );
          this.catalog.set(server.id, { at: now, ok: true, tools });
          return tools;
        } catch {
          // A failing server must not take the chat down, and must not make
          // every message wait for its timeout: remember the failure briefly.
          if (signal?.aborted) throw new Error('Request aborted');
          this.catalog.set(server.id, { at: now, ok: false, tools: [] });
          return [];
        }
      }),
    );
    return lists.flat();
  }

  private async find(
    serverId: string,
    name: string,
    signal?: AbortSignal,
  ): Promise<{ server: McpServerConfig; tool: McpToolInfo }> {
    const server = this.servers.find((s) => s.id === serverId);
    if (!server || !server.allowedTools.includes(name))
      throw new Error('Tool not allowed');
    const tool = (await this.tools(signal)).find(
      (t) => t.server === serverId && t.name === name,
    );
    if (!tool) throw new Error('Tool not available');
    return { server, tool };
  }

  /** `caller` decides which visibility the tool needs. */
  async callTool(
    serverId: string,
    name: string,
    args: Record<string, unknown>,
    caller: 'model' | 'app',
    signal?: AbortSignal,
  ): Promise<McpCallResult & { tool: McpToolInfo }> {
    const { server, tool } = await this.find(serverId, name, signal);
    if (!tool.visibility.includes(caller)) throw new Error('Tool not allowed');
    const result = await this.withClient(server, signal, (client, s) =>
      client.callTool({ name, arguments: args }, undefined, { signal: s }),
    );
    const text = (
      (result.content as { type: string; text?: string }[] | undefined) ?? []
    )
      .filter((part) => part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('\n');
    const clipped = clip(text, this.limits.maxResultChars);
    const structured =
      result.structuredContent !== undefined &&
      JSON.stringify(result.structuredContent).length <=
        this.limits.maxResultChars
        ? result.structuredContent
        : undefined;
    return {
      tool,
      text: clipped.text,
      structuredContent: structured,
      isError: result.isError === true,
      truncated:
        clipped.truncated ||
        (result.structuredContent !== undefined && structured === undefined),
    };
  }

  /** Only `ui://` resources that an allowed tool points to can be fetched. */
  async readUi(serverId: string, uri: string, signal?: AbortSignal) {
    const server = this.servers.find((s) => s.id === serverId);
    if (!server || !/^ui:\/\/[^\s]+$/.test(uri))
      throw new Error('Resource not allowed');
    const tools = await this.tools(signal);
    if (!tools.some((t) => t.server === serverId && t.uiResourceUri === uri))
      throw new Error('Resource not allowed');
    const read = await this.withClient(server, signal, (client, s) =>
      client.readResource({ uri }, { signal: s }),
    );
    const content = read.contents.find(
      (c) =>
        c.uri === uri && typeof (c as { text?: unknown }).text === 'string',
    ) as { text: string; mimeType?: string } | undefined;
    if (!content || content.mimeType?.replace(/\s/g, '') !== MCP_APP_MIME)
      throw new Error('Not an MCP App resource');
    if (Buffer.byteLength(content.text) > this.limits.maxUiBytes)
      throw new Error('MCP App resource too large');
    return content.text;
  }
}
