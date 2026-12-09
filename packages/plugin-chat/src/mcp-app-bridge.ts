import { safeUrl } from '@kieksme/csp-sdk';

/**
 * Host side of the MCP Apps JSON-RPC bridge (SEP-1865). The app is untrusted:
 * everything it sends is validated here, and it can only reach the MCP server
 * through `callTool`, which the host maps to the authenticated proxy route.
 *
 * Assumption (untested against third-party MCP App SDKs): protocol version
 * string and capability names follow the published draft of the extension.
 */
export const MCP_APPS_PROTOCOL = '2026-01-26';
export const MIN_HEIGHT = 80;
export const MAX_HEIGHT = 560;

export interface ToolResultPayload {
  content: { type: 'text'; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}
export interface HostContext {
  theme: 'light' | 'dark';
  styles?: { variables?: Record<string, string> };
  displayMode: 'inline';
  availableDisplayModes: ['inline'];
  locale?: string;
  platform: 'web';
}
export interface BridgeDeps {
  /** Sends a JSON-RPC message to the app. */
  send(message: unknown): void;
  callTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<ToolResultPayload>;
  openLink(url: string): void;
  resize(height: number): void;
  context: () => HostContext;
  toolInput: Record<string, unknown>;
  toolResult: ToolResultPayload;
}

const toolName = /^[a-zA-Z0-9_-]{1,40}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export function createBridge(deps: BridgeDeps) {
  let initialized = false;
  let delivered = false;
  const reply = (id: unknown, result: unknown) =>
    deps.send({ jsonrpc: '2.0', id, result });
  const fail = (id: unknown, code: number, message: string) =>
    deps.send({ jsonrpc: '2.0', id, error: { code, message } });
  return {
    async handle(message: unknown): Promise<void> {
      if (!isRecord(message) || message.jsonrpc !== '2.0') return;
      const { method, id } = message;
      if (typeof method !== 'string') return; // responses from the app are not used
      const params = isRecord(message.params) ? message.params : {};
      const isRequest = id !== undefined && id !== null;
      if (!isRequest) {
        if (
          method === 'ui/notifications/initialized' &&
          initialized &&
          !delivered
        ) {
          delivered = true;
          deps.send({
            jsonrpc: '2.0',
            method: 'ui/notifications/tool-input',
            params: { arguments: deps.toolInput },
          });
          deps.send({
            jsonrpc: '2.0',
            method: 'ui/notifications/tool-result',
            params: deps.toolResult,
          });
        } else if (
          method === 'ui/notifications/size-changed' &&
          typeof params.height === 'number' &&
          Number.isFinite(params.height)
        )
          deps.resize(
            Math.min(
              MAX_HEIGHT,
              Math.max(MIN_HEIGHT, Math.ceil(params.height)),
            ),
          );
        return; // unknown notifications are ignored
      }
      switch (method) {
        case 'ping':
          return reply(id, {});
        case 'ui/initialize':
          initialized = true;
          return reply(id, {
            protocolVersion: MCP_APPS_PROTOCOL,
            hostInfo: { name: 'csp-chat', version: '1' },
            hostCapabilities: { serverTools: {}, openLinks: {} },
            hostContext: deps.context(),
          });
        case 'tools/call': {
          if (!initialized) return fail(id, -32002, 'Not initialized');
          const args = params.arguments ?? {};
          if (
            typeof params.name !== 'string' ||
            !toolName.test(params.name) ||
            !isRecord(args)
          )
            return fail(id, -32602, 'Invalid params');
          try {
            return reply(id, await deps.callTool(params.name, args));
          } catch {
            return fail(id, -32000, 'Tool call failed');
          }
        }
        case 'ui/open-link': {
          if (!initialized) return fail(id, -32002, 'Not initialized');
          try {
            if (typeof params.url !== 'string' || params.url.startsWith('/'))
              throw new Error('invalid');
            deps.openLink(safeUrl(params.url));
            return reply(id, {});
          } catch {
            return fail(id, -32602, 'Invalid link');
          }
        }
        default:
          return fail(id, -32601, 'Method not found');
      }
    },
  };
}
