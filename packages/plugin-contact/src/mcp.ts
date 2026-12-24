import type { McpTool, ServerContext } from '@kieksme/csp-sdk';

export const mcpTools = (ctx: ServerContext): McpTool[] => [
  {
    name: 'contact_get_hotline',
    description: 'Öffentliche Service-Hotline.',
    handler: () => ({
      phone: ctx.config.phone,
      label: ctx.config.phoneLabel,
    }),
  },
];
