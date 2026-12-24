import { localJson, type McpTool, type ServerContext } from '@kieksme/csp-sdk';

export const mcpTools = (ctx: ServerContext): McpTool[] => [
  {
    name: 'kuma_get_status',
    description: 'Aktueller Systemstatus.',
    handler: () => localJson(ctx, '/api/v1/status'),
  },
];
