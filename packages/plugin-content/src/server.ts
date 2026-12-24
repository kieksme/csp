import { cspPlugin } from '../package.json';
import { z } from 'zod';
import type { ServerPlugin } from '@kieksme/csp-sdk';
import { contentMessages } from './messages.js';
import { resolveContent } from './resolve.js';
import { mcpTools } from './mcp.js';
export default {
  id: 'content',
  sdkVersion: cspPlugin.sdkVersion,
  optionalRequires: ['mcp'],
  messages: contentMessages,
  configSchema: z.object({ CSP_CONTENT_PATH: z.string().min(1) }),
  setup(ctx) {
    for (const tool of mcpTools(ctx))
      ctx.capabilities.get('mcp-tools')?.register(tool);
    // Resolve once at startup: an unknown id without explicit text fails here.
    resolveContent(ctx.config.content, ctx.config, ctx.t);
    ctx.knowledge.set('content', async () => {
      const content = resolveContent(ctx.config.content, ctx.config, ctx.t);
      return [
        ...content.faq.map((f) => ({
          id: 'faq:' + f.id,
          title: f.question,
          text: f.answer,
          href: '#faq',
        })),
        ...content.processes.map((p) => ({
          id: 'process:' + p.id,
          title: p.title,
          text: p.text,
          href: p.href ?? '#help',
        })),
        ...content.tickets.map((t, i) => ({
          id: 'ticket:' + (t.id ?? i),
          title: t.title,
          text: t.description + '\n' + (t.template ?? ''),
          href: t.href,
        })),
      ];
    });
  },
} satisfies ServerPlugin;
