import type { McpTool, ServerContext } from '@kieksme/csp-sdk';

export const mcpTools = (ctx: ServerContext): McpTool[] => [
  {
    name: 'content_get_faq',
    description: 'Fragen und Antworten des Portals.',
    handler: () => ctx.config.content.faq,
  },
  {
    name: 'content_get_processes',
    description: 'Serviceprozesse des Portals.',
    handler: () => ctx.config.content.processes,
  },
  {
    name: 'content_get_tickets',
    description: 'Ticketlinks und Vorlagen lesen. Erstellt keine Tickets.',
    handler: () => ctx.config.content.tickets,
  },
];
