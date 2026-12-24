import { cspPlugin } from '../package.json';
import { z } from 'zod';
import type { ServerPlugin } from '@kieksme/csp-sdk';
import { contactMessages } from './messages.js';
import { mcpTools } from './mcp.js';
export default {
  id: 'contact',
  sdkVersion: cspPlugin.sdkVersion,
  messages: contactMessages,
  configSchema: z.object({ CSP_CONTACT_PHONE: z.string().min(3) }),
  optionalRequires: ['mcp'],
  setup(ctx) {
    for (const tool of mcpTools(ctx))
      ctx.capabilities.get('mcp-tools')?.register(tool);
  },
} satisfies ServerPlugin;
