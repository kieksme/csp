import { describe, expect, it, vi } from 'vitest';
import {
  createBridge,
  MAX_HEIGHT,
  MIN_HEIGHT,
  MCP_APPS_PROTOCOL,
} from '../packages/plugin-chat/src/mcp-app-bridge.js';
import {
  MCP_SANDBOX_CSP,
  MCP_SANDBOX_HEADER_CSP,
  MCP_SANDBOX_FILE,
  mcpSandboxHtml,
} from '../packages/sdk/src/mcp-sandbox.js';

const toolResult = {
  content: [{ type: 'text' as const, text: '{"temp":21}' }],
  structuredContent: { temp: 21 },
};
function setup() {
  const sent: any[] = [];
  const deps = {
    send: (m: unknown) => sent.push(m),
    callTool: vi.fn(async () => toolResult),
    openLink: vi.fn(),
    resize: vi.fn(),
    context: () => ({
      theme: 'dark' as const,
      displayMode: 'inline' as const,
      availableDisplayModes: ['inline'] as ['inline'],
      platform: 'web' as const,
    }),
    toolInput: { city: 'Teststadt' },
    toolResult,
  };
  return { bridge: createBridge(deps), sent, deps };
}
const request = (method: string, params?: unknown, id: unknown = 1) => ({
  jsonrpc: '2.0',
  id,
  method,
  params,
});
const notify = (method: string, params?: unknown) => ({
  jsonrpc: '2.0',
  method,
  params,
});

describe('MCP Apps host bridge', () => {
  it('answers ui/initialize and delivers tool input and result once after initialized', async () => {
    const { bridge, sent } = setup();
    await bridge.handle(request('ui/initialize', { protocolVersion: 'x' }, 7));
    expect(sent[0]).toMatchObject({
      id: 7,
      result: {
        protocolVersion: MCP_APPS_PROTOCOL,
        hostContext: { theme: 'dark', displayMode: 'inline' },
      },
    });
    await bridge.handle(notify('ui/notifications/initialized'));
    await bridge.handle(notify('ui/notifications/initialized'));
    expect(sent.slice(1)).toEqual([
      {
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-input',
        params: { arguments: { city: 'Teststadt' } },
      },
      {
        jsonrpc: '2.0',
        method: 'ui/notifications/tool-result',
        params: toolResult,
      },
    ]);
  });

  it('delivers nothing before ui/initialize', async () => {
    const { bridge, sent } = setup();
    await bridge.handle(notify('ui/notifications/initialized'));
    expect(sent).toEqual([]);
  });

  it('proxies tools/call after initialize and maps failures to a generic error', async () => {
    const { bridge, sent, deps } = setup();
    await bridge.handle(request('tools/call', { name: 'refresh' }, 2));
    expect(sent.at(-1)).toMatchObject({ id: 2, error: { code: -32002 } });
    expect(deps.callTool).not.toHaveBeenCalled();
    await bridge.handle(request('ui/initialize', {}, 3));
    await bridge.handle(
      request('tools/call', { name: 'refresh', arguments: { a: 1 } }, 4),
    );
    expect(deps.callTool).toHaveBeenCalledWith('refresh', { a: 1 });
    expect(sent.at(-1)).toMatchObject({ id: 4, result: toolResult });
    deps.callTool.mockRejectedValueOnce(new Error('secret upstream detail'));
    await bridge.handle(request('tools/call', { name: 'refresh' }, 5));
    expect(sent.at(-1)).toEqual({
      jsonrpc: '2.0',
      id: 5,
      error: { code: -32000, message: 'Tool call failed' },
    });
  });

  it('rejects malformed tools/call params without calling out', async () => {
    const { bridge, sent, deps } = setup();
    await bridge.handle(request('ui/initialize', {}, 1));
    for (const params of [
      {},
      { name: 'a.b' },
      { name: 'x'.repeat(41) },
      { name: 'ok', arguments: [] },
      { name: 'ok', arguments: 'str' },
    ])
      await bridge.handle(request('tools/call', params, 9));
    expect(deps.callTool).not.toHaveBeenCalled();
    expect(sent.slice(1).every((m) => m.error?.code === -32602)).toBe(true);
  });

  it('opens only confirmed http(s) links, never relative, javascript: or data: URLs', async () => {
    const { bridge, sent, deps } = setup();
    await bridge.handle(request('ui/initialize', {}, 1));
    await bridge.handle(
      request('ui/open-link', { url: 'https://example.org/x' }, 2),
    );
    expect(deps.openLink).toHaveBeenCalledWith('https://example.org/x');
    expect(sent.at(-1)).toMatchObject({ id: 2, result: {} });
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,x',
      '/internal',
      '//evil.example',
      'https://user:pw@example.org',
      42,
    ])
      await bridge.handle(request('ui/open-link', { url }, 3));
    expect(deps.openLink).toHaveBeenCalledTimes(1);
  });

  it('clamps iframe heights', async () => {
    const { bridge, deps } = setup();
    for (const height of [1, 300.2, 99999, Number.NaN, '300'])
      await bridge.handle(notify('ui/notifications/size-changed', { height }));
    expect(deps.resize.mock.calls.map((c) => c[0])).toEqual([
      MIN_HEIGHT,
      301,
      MAX_HEIGHT,
    ]);
  });

  it('answers ping, rejects unknown requests and ignores junk and responses', async () => {
    const { bridge, sent } = setup();
    await bridge.handle(request('ping', undefined, 1));
    await bridge.handle(request('resources/read', { uri: 'ui://x' }, 2));
    await bridge.handle(request('sampling/createMessage', {}, 3));
    for (const junk of [
      null,
      'x',
      5,
      [],
      {},
      { jsonrpc: '1.0', method: 'ping', id: 1 },
      { jsonrpc: '2.0', id: 1, result: {} },
      notify('unknown/notification'),
    ])
      await bridge.handle(junk);
    expect(sent).toEqual([
      { jsonrpc: '2.0', id: 1, result: {} },
      {
        jsonrpc: '2.0',
        id: 2,
        error: { code: -32601, message: 'Method not found' },
      },
      {
        jsonrpc: '2.0',
        id: 3,
        error: { code: -32601, message: 'Method not found' },
      },
    ]);
  });
});

describe('sandbox proxy page', () => {
  const html = mcpSandboxHtml();
  it('forbids network, navigation and nested content in its own CSP', () => {
    expect(MCP_SANDBOX_CSP).toContain("default-src 'none'");
    expect(MCP_SANDBOX_CSP).toContain("connect-src 'none'");
    expect(MCP_SANDBOX_CSP).toContain("form-action 'none'");
    expect(MCP_SANDBOX_CSP).not.toMatch(/https?:|\*/);
    expect(html).toContain(`content="${MCP_SANDBOX_CSP}"`);
  });
  it('allows framing by the portal only in its header form', () => {
    expect(MCP_SANDBOX_HEADER_CSP).toBe(
      `${MCP_SANDBOX_CSP}; frame-ancestors 'self'`,
    );
    expect(MCP_SANDBOX_CSP).not.toContain('frame-ancestors');
  });
  it('is a static, noindex file that loads nothing external', () => {
    expect(MCP_SANDBOX_FILE).toBe('mcp-sandbox.html');
    expect(html).toContain('noindex');
    expect(html).not.toMatch(/<script[^>]+src=|<link|<img|https?:\/\//);
  });
  it('relays only between its parent and the inner frame, without allow-same-origin', () => {
    expect(html).toContain('event.source === window.parent');
    expect(html).toContain('event.source === inner.contentWindow');
    expect(html).toContain("'allow-scripts allow-forms'");
    expect(html).not.toContain('allow-same-origin');
  });
});
