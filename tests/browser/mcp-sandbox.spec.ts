import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import {
  MCP_SANDBOX_FILE,
  MCP_SANDBOX_HEADER_CSP,
  mcpSandboxHtml,
} from '../../packages/sdk/src/mcp-sandbox.js';

/**
 * Real-browser check of the MCP Apps double-iframe sandbox against a host with
 * a strict CSP (modelled on a hardened private deployment). The host page is a
 * minimal stand-in for the chat; the sandbox page is the real one.
 */
const HOST_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

// An untrusted app: inline script, tries network, host DOM and storage.
const appHtml = `<!doctype html><body><p id="v">app</p><script>
const send = (method, params) =>
  window.parent.postMessage({ jsonrpc: '2.0', method, params }, '*');
document.getElementById('v').textContent = 'inline-ran';
send('probe/inline', { ok: true });
fetch('/net-probe').then(() => send('probe/net', { ok: true }), () => send('probe/net', { ok: false }));
try { void window.top.document.title; send('probe/dom', { ok: true }); } catch { send('probe/dom', { ok: false }); }
try { void localStorage.length; send('probe/storage', { ok: true }); } catch { send('probe/storage', { ok: false }); }
window.parent.postMessage({ jsonrpc: '2.0', id: 1, method: 'ui/initialize', params: {} }, '*');
</script></body>`;

const hostScript = `
window.__rpc = [];
const f = document.createElement('iframe');
f.setAttribute('sandbox', 'allow-scripts allow-forms');
f.src = '/${MCP_SANDBOX_FILE}';
document.body.appendChild(f);
window.addEventListener('message', (e) => {
  if (e.source !== f.contentWindow) return;
  if (e.data?.kind === 'ready')
    f.contentWindow.postMessage({ csp: 'host', kind: 'load', html: ${JSON.stringify(appHtml)} }, '*');
  else if (e.data?.kind === 'rpc') window.__rpc.push(e.data.rpc);
});
`;

type SandboxHeaders = 'own' | 'host-policy';
let server: http.Server;
let mode: SandboxHeaders = 'own';
let origin = '';
let netProbeHits = 0;
test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? '';
    if (url === '/') {
      res.writeHead(200, {
        'content-type': 'text/html',
        'content-security-policy': HOST_CSP,
      });
      res.end('<!doctype html><body><script src="/host.js"></script></body>');
    } else if (url === '/host.js') {
      res.writeHead(200, {
        'content-type': 'text/javascript',
        'content-security-policy': HOST_CSP,
      });
      res.end(hostScript);
    } else if (url === '/' + MCP_SANDBOX_FILE) {
      res.writeHead(200, {
        'content-type': 'text/html',
        'content-security-policy':
          mode === 'own' ? MCP_SANDBOX_HEADER_CSP : HOST_CSP,
      });
      res.end(mcpSandboxHtml());
    } else if (url === '/net-probe') {
      netProbeHits++;
      res.writeHead(200, { 'access-control-allow-origin': '*' }).end('x');
    } else res.writeHead(404).end();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterAll(() => new Promise((r) => server.close(r)));

const rpc = (page: import('@playwright/test').Page) =>
  page.evaluate(
    () => (window as any).__rpc as { method?: string; params?: any }[],
  );

test('runs an inline-script app under the portal CSP, without network, host access or storage', async ({
  page,
}) => {
  mode = 'own';
  netProbeHits = 0;
  await page.goto(origin + '/');
  await expect
    .poll(async () => (await rpc(page)).length)
    .toBeGreaterThanOrEqual(5);
  const received = await rpc(page);
  const probe = (name: string) =>
    received.find((m) => m.method === name)?.params?.ok;
  // inline code ran although the host policy is script-src 'self'
  expect(probe('probe/inline')).toBe(true);
  expect(received.some((m) => m.method === 'ui/initialize')).toBe(true);
  // no network, no host DOM, no storage: opaque origin + connect-src 'none'
  expect(probe('probe/net')).toBe(false);
  expect(netProbeHits).toBe(0);
  expect(probe('probe/dom')).toBe(false);
  expect(probe('probe/storage')).toBe(false);
});

test('a gateway that applies the host policy to the proxy page breaks it', async ({
  page,
}) => {
  // Documents the deployment requirement: frame-ancestors 'none' on every
  // response blocks framing the sandbox page, so no message ever arrives.
  mode = 'host-policy';
  await page.goto(origin + '/');
  await page.waitForTimeout(800);
  expect(await rpc(page)).toEqual([]);
});
