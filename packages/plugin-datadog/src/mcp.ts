import { z } from 'zod';
import { localJson, type McpTool, type ServerContext } from '@kieksme/csp-sdk';

export const mcpTools = (ctx: ServerContext): McpTool[] => [
  {
    name: 'datadog_get_monitors',
    description: 'Datadog-Monitore.',
    handler: () => localJson(ctx, '/api/v1/datadog/monitors'),
  },
  {
    name: 'datadog_get_slos',
    description: 'Datadog-SLOs.',
    handler: () => localJson(ctx, '/api/v1/datadog/slos'),
  },
  {
    name: 'datadog_get_schedule',
    description: 'Datadog-Bereitschaften.',
    handler: () => localJson(ctx, '/api/v1/datadog/schedule'),
  },
  {
    name: 'datadog_get_team',
    description: 'Datadog-Team.',
    handler: () => localJson(ctx, '/api/v1/datadog/team'),
  },
  {
    name: 'datadog_get_cases',
    description: 'Datadog-Cases lesen, nach Status und Seite filtern.',
    inputSchema: {
      page: z.number().int().min(0).max(1000).optional(),
      status: z.enum(['OPEN', 'IN_PROGRESS', 'CLOSED']).optional(),
    },
    handler: ({ page, status }) => {
      const query = new URLSearchParams();
      if (page !== undefined) query.set('page', String(page));
      if (status) query.set('status', String(status));
      return localJson(ctx, '/api/v1/datadog/cases?' + query);
    },
  },
];
