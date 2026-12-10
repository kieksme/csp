import { mkdtemp, writeFile, rm, realpath } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { expect, it } from 'vitest';
import { portalBuild, publicConfig } from '../packages/core/src/build.js';
import { createServer } from '../packages/core/src/server.js';
import {
  MCP_SANDBOX_FILE,
  MCP_SANDBOX_HEADER_CSP,
  mcpSandboxHtml,
} from '../packages/sdk/src/mcp-sandbox.js';

it.each(['/', '/pilot/'])(
  'emits crawler policy in initial HTML and static artifacts at %s',
  async (basePath) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'csp-search-')));
    try {
      await writeFile(
        join(root, 'index.html'),
        '<html><head><meta name="robots" content="index, follow"></head><body>Portal</body></html>',
      );
      const result = await build({
        configFile: false,
        root,
        logLevel: 'silent',
        plugins: [portalBuild(publicConfig({ CSP_BASE_PATH: basePath }))],
        build: { write: false },
      });
      if (Array.isArray(result) || !('output' in result))
        throw new Error('Expected build output');
      const asset = (name: string) => {
        const item = result.output.find((entry) => entry.fileName === name);
        if (!item || item.type !== 'asset') throw new Error(`Missing ${name}`);
        return String(item.source);
      };
      expect(asset('index.html')).toContain(
        '<meta name="robots" content="noindex, nofollow">',
      );
      expect(asset('index.html').match(/name="robots"/g)).toHaveLength(1);
      expect(asset('robots.txt')).toBe('User-agent: *\nDisallow: /\n');
      expect(asset('sw.js')).not.toContain('_headers');
      expect(asset('sw.js')).not.toContain('robots.txt');
      // The crawler policy stays exactly as before; the MCP App proxy page only adds its own block.
      expect(asset('_headers')).toBe(
        '/*\n  X-Robots-Tag: noindex, nofollow\n' +
          `/${MCP_SANDBOX_FILE}\n  Content-Security-Policy: ${MCP_SANDBOX_HEADER_CSP}\n`,
      );
      expect(asset(MCP_SANDBOX_FILE)).toBe(mcpSandboxHtml());
      expect(asset(MCP_SANDBOX_FILE)).toContain('noindex');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);

it('sets API crawler headers on success and errors and serves root robots as text', async () => {
  const app = await createServer({ plugins: [], config: publicConfig({}) });
  try {
    for (const url of ['/health', '/missing', '/robots.txt']) {
      const response = await app.inject({ url });
      expect(response.headers['x-robots-tag']).toBe('noindex, nofollow');
    }
    const response = await app.inject({ url: '/robots.txt' });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toBe('User-agent: *\nDisallow: /\n');
  } finally {
    await app.close();
  }
});

it.each([
  ['/', '/admin', false],
  ['/', '/admin/', false],
  ['/', '/admin/auth/callback', false],
  ['/', '/administrator', true],
  ['/', '/', true],
  ['/pilot/', '/pilot/admin/', false],
  ['/pilot/', '/pilot/administrator', true],
  ['/pilot/', '/pilot/', true],
])(
  'service worker at %s leaves %s alone only for the admin area (handled: %s)',
  async (basePath, path, handled) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'csp-sw-')));
    try {
      await writeFile(
        join(root, 'index.html'),
        '<html><body>Portal</body></html>',
      );
      const result = await build({
        configFile: false,
        root,
        logLevel: 'silent',
        plugins: [portalBuild(publicConfig({ CSP_BASE_PATH: basePath }))],
        build: { write: false },
      });
      if (Array.isArray(result) || !('output' in result))
        throw new Error('Expected build output');
      const sw = result.output.find((entry) => entry.fileName === 'sw.js');
      if (!sw || sw.type !== 'asset') throw new Error('Missing sw.js');
      // Run the generated worker with a stub scope and dispatch one navigation.
      const listeners: Record<string, (event: unknown) => void> = {};
      let responded = false;
      const scope = {
        addEventListener: (type: string, fn: (event: unknown) => void) =>
          (listeners[type] = fn),
        location: { origin: 'https://portal.example.invalid' },
        URL,
        caches: {},
        fetch: () => new Promise(() => {}),
        Response,
      };
      runInNewContext(String(sw.source), { ...scope, self: scope, ...scope });
      listeners.fetch({
        request: {
          method: 'GET',
          mode: 'navigate',
          url: 'https://portal.example.invalid' + path,
        },
        respondWith: () => (responded = true),
        waitUntil: () => {},
      });
      expect(responded).toBe(handled);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
