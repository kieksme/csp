import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { McpHub, readUiMeta } from '../packages/plugin-chat/src/mcp-client.js';
import {
  mcpServersEnvSchema,
  mcpServersSchema,
} from '../packages/plugin-chat/src/mcp-config.js';
import {
  APP_HTML,
  FAKE_TOKEN,
  startFakeMcp,
  type FakeMcp,
} from './helpers/fake-mcp.js';

let fake: FakeMcp;
beforeAll(async () => {
  fake = await startFakeMcp();
});
afterAll(() => fake.close());

const limits = { timeoutMs: 5000, maxResultChars: 1000, maxUiBytes: 10_000 };
const hub = (allowed = ['show_weather', 'refresh', 'big', 'bad_mime']) =>
  new McpHub(
    [
      {
        id: 'fake',
        url: fake.url,
        allowedTools: allowed,
        tokenEnv: 'CSP_CHAT_MCP_TOKEN_FAKE',
      },
    ],
    { CSP_CHAT_MCP_TOKEN_FAKE: FAKE_TOKEN },
    fetch,
    limits,
  );

describe('mcp config', () => {
  const base = {
    id: 'crm',
    url: 'https://mcp.example.com/mcp',
    allowedTools: ['a'],
  };
  it('accepts https and loopback http, rejects everything else', () => {
    expect(mcpServersSchema.safeParse([base]).success).toBe(true);
    expect(
      mcpServersSchema.safeParse([
        { ...base, url: 'http://127.0.0.1:8080/mcp' },
      ]).success,
    ).toBe(true);
    for (const url of [
      'http://mcp.example.com/mcp',
      'https://user:pw@mcp.example.com/mcp',
      'https://mcp.example.com/mcp?token=1',
      'https://mcp.example.com/mcp#x',
      'ftp://mcp.example.com',
    ])
      expect(mcpServersSchema.safeParse([{ ...base, url }]).success).toBe(
        false,
      );
  });
  it('requires a non-empty allowlist, safe names and unique ids', () => {
    expect(
      mcpServersSchema.safeParse([{ ...base, allowedTools: [] }]).success,
    ).toBe(false);
    expect(
      mcpServersSchema.safeParse([{ ...base, allowedTools: ['a.b'] }]).success,
    ).toBe(false);
    expect(mcpServersSchema.safeParse([base, base]).success).toBe(false);
    expect(
      mcpServersSchema.safeParse([{ ...base, token: 'secret' }]).success,
    ).toBe(false);
  });
  it('only takes the token env name, never a token value', () => {
    expect(
      mcpServersSchema.safeParse([
        { ...base, tokenEnv: 'CSP_CHAT_MCP_TOKEN_CRM' },
      ]).success,
    ).toBe(true);
    expect(
      mcpServersSchema.safeParse([{ ...base, tokenEnv: 'SOME_OTHER_ENV' }])
        .success,
    ).toBe(false);
  });
  it('parses the JSON runtime env', () => {
    expect(mcpServersEnvSchema.safeParse(JSON.stringify([base])).success).toBe(
      true,
    );
    expect(mcpServersEnvSchema.safeParse('{not json').success).toBe(false);
  });
});

describe('readUiMeta', () => {
  it('reads nested and legacy keys, defaults visibility, ignores non-ui URIs', () => {
    expect(
      readUiMeta({ ui: { resourceUri: 'ui://a/b', visibility: ['app'] } }),
    ).toEqual({
      uiResourceUri: 'ui://a/b',
      visibility: ['app'],
    });
    expect(readUiMeta({ 'ui/resourceUri': 'ui://a/b' }).uiResourceUri).toBe(
      'ui://a/b',
    );
    expect(
      readUiMeta({ ui: { resourceUri: 'https://evil.example' } }).uiResourceUri,
    ).toBeUndefined();
    expect(readUiMeta(undefined).visibility).toEqual(['model', 'app']);
  });
});

describe('McpHub', () => {
  it('lists only allowlisted tools and sends the bearer token', async () => {
    const tools = await hub().tools();
    expect(tools.map((t) => t.qualified).sort()).toEqual(
      [
        'fake__big',
        'fake__bad_mime',
        'fake__refresh',
        'fake__show_weather',
      ].sort(),
    );
    expect(tools.find((t) => t.name === 'show_weather')?.uiResourceUri).toBe(
      'ui://fake/weather.html',
    );
    expect(fake.authorizations.every((a) => a === `Bearer ${FAKE_TOKEN}`)).toBe(
      true,
    );
  });

  it('fails closed when the configured token is missing', async () => {
    const noToken = new McpHub(
      [
        {
          id: 'fake',
          url: fake.url,
          allowedTools: ['show_weather'],
          tokenEnv: 'CSP_CHAT_MCP_TOKEN_FAKE',
        },
      ],
      {},
      fetch,
      limits,
    );
    // listTools failures degrade to an empty catalogue instead of crashing the chat.
    expect(await noToken.tools()).toEqual([]);
    await expect(
      noToken.callTool('fake', 'show_weather', {}, 'model'),
    ).rejects.toThrow();
  });

  it('calls allowed tools and returns structured content', async () => {
    const result = await hub().callTool(
      'fake',
      'show_weather',
      { city: 'Teststadt' },
      'model',
    );
    expect(result.isError).toBe(false);
    expect(JSON.parse(result.text)).toMatchObject({ city: 'Teststadt' });
    expect(result.structuredContent).toMatchObject({ temp: 21 });
  });

  it('rejects tools outside the allowlist without calling them', async () => {
    const before = fake.calls.length;
    await expect(hub().callTool('fake', 'secret', {}, 'model')).rejects.toThrow(
      'Tool not allowed',
    );
    await expect(
      hub().callTool('other', 'show_weather', {}, 'model'),
    ).rejects.toThrow('Tool not allowed');
    expect(fake.calls.length).toBe(before);
  });

  it('enforces visibility per caller', async () => {
    const h = hub();
    const model = (await h.tools())
      .filter((t) => t.visibility.includes('model'))
      .map((t) => t.name);
    expect(model).not.toContain('refresh');
    await expect(h.callTool('fake', 'refresh', {}, 'model')).rejects.toThrow(
      'Tool not allowed',
    );
    expect((await h.callTool('fake', 'refresh', {}, 'app')).isError).toBe(
      false,
    );
  });

  it('clips oversized results and marks them truncated', async () => {
    const result = await hub().callTool('fake', 'big', {}, 'model');
    expect(result.text.length).toBe(limits.maxResultChars);
    expect(result.truncated).toBe(true);
  });

  it('serves only ui:// resources that an allowed tool points to', async () => {
    const h = hub();
    expect(await h.readUi('fake', 'ui://fake/weather.html')).toBe(APP_HTML);
    // exists on the server, but no allowed tool references it
    await expect(h.readUi('fake', 'ui://fake/orphan.html')).rejects.toThrow(
      'Resource not allowed',
    );
    await expect(h.readUi('fake', 'https://evil.example/x')).rejects.toThrow(
      'Resource not allowed',
    );
    await expect(h.readUi('nope', 'ui://fake/weather.html')).rejects.toThrow(
      'Resource not allowed',
    );
    // wrong MIME type and the tool that references it is allowlisted
    await expect(h.readUi('fake', 'ui://fake/bad.html')).rejects.toThrow(
      'Not an MCP App resource',
    );
  });

  it('rejects UI resources above the size limit', async () => {
    const small = new McpHub(
      hub().servers,
      { CSP_CHAT_MCP_TOKEN_FAKE: FAKE_TOKEN },
      fetch,
      { ...limits, maxUiBytes: 10 },
    );
    await expect(
      small.readUi('fake', 'ui://fake/weather.html'),
    ).rejects.toThrow('too large');
  });

  it('never follows redirects', async () => {
    const redirecting = new McpHub(
      [
        {
          id: 'fake',
          url: `${fake.url}/redirect`,
          allowedTools: ['show_weather'],
        },
      ],
      {},
      fetch,
      limits,
    );
    expect(await redirecting.tools()).toEqual([]);
  });
});
