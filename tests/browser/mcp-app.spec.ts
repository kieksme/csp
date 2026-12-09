import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { FAKE_TOKEN, startFakeMcp, type FakeMcp } from '../helpers/fake-mcp.js';

/**
 * End to end: real demo API with the real chat plugin, a fake OpenAI Responses
 * endpoint and a fake MCP server with an interactive MCP App. The demo frontend
 * (preview on :4173) is pointed at this API by routing its chat requests.
 */
const API_PORT = 3041;
const ORIGIN = 'http://127.0.0.1:4173';
const sse = (type: string, data: object) =>
  `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
const completed = sse('response.completed', { response: { id: 'r' } });

let mcp: FakeMcp;
let openai: http.Server;
let api: ChildProcess;
let apiLog = '';
const modelRequests: any[] = [];

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  modelRequests.length = 0;
  mcp = await startFakeMcp();
  openai = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    modelRequests.push(body);
    const answered = body.input?.some(
      (item: { type?: string }) => item.type === 'function_call_output',
    );
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(
      answered
        ? sse('response.output_text.delta', {
            delta: 'Es sind 21 Grad in Teststadt.',
          }) + completed
        : sse('response.output_item.done', {
            item: {
              type: 'function_call',
              call_id: 'c1',
              name: 'fake__show_weather',
              arguments: '{"city":"Teststadt"}',
            },
          }) + completed,
    );
  });
  await new Promise<void>((r) => openai.listen(0, '127.0.0.1', r));
  api = spawn(
    'node',
    ['--import', '@kieksme/csp-core/tracing-register', 'dist-api/server.js'],
    {
      cwd: new URL('../../apps/demo', import.meta.url).pathname,
      env: {
        ...process.env,
        OTEL_SDK_DISABLED: 'true',
        CSP_DEMO: 'true',
        CSP_CHAT_DEMO: 'false',
        CSP_CONTACT_PHONE: '+49000',
        CSP_HOST: '127.0.0.1',
        CSP_PORT: String(API_PORT),
        CSP_ALLOWED_ORIGINS: ORIGIN,
        CSP_CHAT_PROVIDER: 'openai',
        CSP_CHAT_MODEL: 'test-model',
        CSP_CHAT_OPENAI_API_KEY: 'test-key',
        CSP_CHAT_OPENAI_URL: `http://127.0.0.1:${(openai.address() as AddressInfo).port}/v1`,
        CSP_CHAT_RATE_LIMIT: '100',
        CSP_CHAT_MCP_TOKEN_FAKE: FAKE_TOKEN,
        CSP_CHAT_MCP_SERVERS: JSON.stringify([
          {
            id: 'fake',
            url: mcp.url,
            allowedTools: ['show_weather', 'refresh'],
            tokenEnv: 'CSP_CHAT_MCP_TOKEN_FAKE',
          },
        ]),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  api.stdout?.on('data', (d) => (apiLog += d));
  api.stderr?.on('data', (d) => (apiLog += d));
  for (let i = 0; i < 75; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${API_PORT}/health`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('API did not start:\n' + apiLog);
});
test.afterAll(async () => {
  api?.kill();
  await mcp?.close();
  await new Promise((r) => openai?.close(r));
});

test('renders an MCP App from a tool call in a sandboxed iframe and proxies its tool calls', async ({
  page,
}) => {
  const cors = {
    'access-control-allow-origin': ORIGIN,
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
  };
  await page.route('http://localhost:3001/api/v1/chat**', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors });
    const response = await route.fetch({
      url: request
        .url()
        .replace('http://localhost:3001', `http://127.0.0.1:${API_PORT}`),
      headers: { ...request.headers(), origin: ORIGIN },
    });
    await route.fulfill({
      response,
      headers: { ...response.headers(), ...cors },
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const panel = page.locator('.chat-panel');
  const input = panel.getByRole('textbox');
  await input.fill('Wie ist das Wetter in Teststadt?');
  await input.press('Enter');

  await expect(panel.getByText('Es sind 21 Grad in Teststadt.')).toBeVisible();
  await expect(panel.getByText('show_weather abgefragt')).toBeVisible();
  const outer = page.locator('iframe[title^="Interaktive Ansicht"]');
  await expect(outer).toBeVisible();
  // opaque origin: the app can never read the portal, its storage or cookies
  await expect(outer).toHaveAttribute('sandbox', 'allow-scripts allow-forms');
  const app = page
    .frameLocator('iframe[title^="Interaktive Ansicht"]')
    .frameLocator('iframe');
  await expect(app.locator('#v')).toHaveText('Temperatur: 21');
  // the app-only tool goes through host bridge and proxy route
  await app.locator('#b').click();
  await expect(app.locator('#v')).toHaveText('Aktualisiert: 22');

  const first = modelRequests[0];
  const offered = first.tools.map((t: { name: string }) => t.name);
  expect(offered).toContain('fake__show_weather');
  expect(offered).not.toContain('fake__refresh'); // app-only, never shown to the model
  expect(JSON.stringify(modelRequests)).not.toContain(FAKE_TOKEN);
  expect(errors).toEqual([]);
});
