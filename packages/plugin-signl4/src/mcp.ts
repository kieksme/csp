import { localJson, type McpTool, type ServerContext } from '@kieksme/csp-sdk';

export const mcpTools = (ctx: ServerContext): McpTool[] => [
  {
    name: 'signl4_get_team',
    description: 'Öffentliche Teamprofile.',
    handler: () => localJson(ctx, '/api/v1/team'),
  },
  {
    name: 'signl4_get_schedule',
    description: 'Bereitschaftsschichten.',
    handler: () => localJson(ctx, '/api/v1/schedule'),
  },
  {
    name: 'signl4_get_alerts',
    description: 'Aktuelle Alerts.',
    handler: () => localJson(ctx, '/api/v1/alerts'),
  },
];
