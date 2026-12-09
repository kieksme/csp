import { useEffect, useMemo, useRef, useState } from 'react';
import { MCP_SANDBOX_FILE, type BrowserContext } from '@kieksme/csp-sdk';
import {
  createBridge,
  MAX_HEIGHT,
  MIN_HEIGHT,
  type HostContext,
  type ToolResultPayload,
} from './mcp-app-bridge.js';

/** A UI part the chat route announced with the `ui` SSE event. */
export interface McpAppPart {
  server: string;
  tool: string;
  uri: string;
  token: string;
  input: Record<string, unknown>;
  result: { text: string; structuredContent?: unknown; isError: boolean };
}

/** Maps portal tokens onto the variable names MCP Apps use for host styling. */
function hostContext(locale: string): HostContext {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const pick = (name: string) => css.getPropertyValue(name).trim();
  const variables: Record<string, string> = {};
  for (const [target, source] of [
    ['--color-background-primary', '--card'],
    ['--color-background-secondary', '--paper'],
    ['--color-text-primary', '--ink'],
    ['--color-text-secondary', '--muted'],
    ['--color-border-primary', '--line'],
    ['--color-accent', '--accent'],
  ] as const) {
    const value = pick(source);
    if (value) variables[target] = value;
  }
  return {
    theme: root.dataset.theme === 'dark' ? 'dark' : 'light',
    styles: { variables },
    displayMode: 'inline',
    availableDisplayModes: ['inline'],
    locale,
    platform: 'web',
  };
}

/**
 * Renders one MCP App in the double-iframe sandbox (see `mcpSandboxHtml`). The
 * app HTML is fetched from the proxy route with the signed token and handed to
 * the sandbox page by `postMessage`; the app never gets a network path of its
 * own, `tools/call` goes through the host.
 */
export function McpAppFrame({
  ctx,
  part,
}: {
  ctx: BrowserContext;
  part: McpAppPart;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [html, setHtml] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [height, setHeight] = useState(160);
  const request = ctx.request ?? fetch;
  const api = ctx.config.apiUrl;
  useEffect(() => {
    const controller = new AbortController();
    request(api + '/api/v1/chat/ui', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: part.token }),
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('unavailable');
        const body = (await response.json()) as { html?: unknown };
        if (typeof body.html !== 'string') throw new Error('invalid');
        setHtml(body.html);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [part.token, api]);
  const title = ctx.t('chat.app.title', { tool: part.tool });
  const toolResult: ToolResultPayload = useMemo(
    () => ({
      content: [{ type: 'text', text: part.result.text }],
      ...(part.result.structuredContent !== undefined
        ? { structuredContent: part.result.structuredContent }
        : {}),
      isError: false,
    }),
    [part],
  );
  useEffect(() => {
    if (html === undefined) return;
    const post = (message: unknown) =>
      frame.current?.contentWindow?.postMessage(
        { csp: 'host', kind: 'rpc', rpc: message },
        '*',
      );
    const bridge = createBridge({
      send: post,
      toolInput: part.input,
      toolResult,
      context: () => hostContext(ctx.locale),
      resize: setHeight,
      openLink: (url) => {
        // Never open anything the user did not see: confirm the exact target.
        if (window.confirm(ctx.t('chat.app.openLink', { url })))
          window.open(url, '_blank', 'noopener,noreferrer');
      },
      async callTool(name, args) {
        const response = await request(api + '/api/v1/chat/tool', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: part.token, name, arguments: args }),
        });
        if (!response.ok) throw new Error('tool call failed');
        return (await response.json()) as ToolResultPayload;
      },
    });
    const onMessage = (event: MessageEvent) => {
      // The sandbox has an opaque origin, so the source window is the identity.
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as { csp?: string; kind?: string; rpc?: unknown };
      if (!data || data.csp !== 'app') return;
      if (data.kind === 'ready')
        frame.current?.contentWindow?.postMessage(
          { csp: 'host', kind: 'load', html, title },
          '*',
        );
      else if (data.kind === 'rpc') void bridge.handle(data.rpc);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [html, part.token]);
  if (failed)
    return (
      <div className="mcp-app mcp-app-failed" role="status">
        {ctx.t('chat.app.unavailable')}
      </div>
    );
  return (
    <div
      className="mcp-app"
      data-state={html === undefined ? 'loading' : 'ready'}
    >
      {html === undefined ? (
        <span role="status">{ctx.t('chat.app.loading')}</span>
      ) : (
        <iframe
          ref={frame}
          title={title}
          // No allow-same-origin: the app gets an opaque origin of its own.
          sandbox="allow-scripts allow-forms"
          src={ctx.config.basePath + MCP_SANDBOX_FILE}
          referrerPolicy="no-referrer"
          loading="lazy"
          style={{
            height: Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height)),
          }}
        />
      )}
    </div>
  );
}
