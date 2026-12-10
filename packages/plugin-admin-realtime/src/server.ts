import websocket from '@fastify/websocket';
import type { ServerContext, ServerPlugin } from '@kieksme/csp-sdk';
import { cspPlugin } from '../package.json';
import { configSchema, realtimeSettings } from './config.js';
import { createHub } from './hub.js';

export { configSchema } from './config.js';

export function createAdminRealtimePlugin(): ServerPlugin {
  return {
    id: 'admin-realtime',
    sdkVersion: cspPlugin.sdkVersion,
    optionalRequires: ['admin'],
    configSchema,
    async setup(ctx: ServerContext) {
      // Without the admin plugin there is nothing to serve.
      const { admin } = ctx;
      if (!admin) return;
      const settings = realtimeSettings(ctx.env);
      const hub = createHub(ctx.app, admin, settings);
      await ctx.app.register(websocket, {
        options: { maxPayload: settings.maxMessageBytes },
        errorHandler: hub.onSocketError,
        // Replaces the default, which would close sockets with 1000.
        preClose: (done: () => void) => {
          hub.shutdown().then(done, done);
        },
      });
      ctx.app.get(
        '/admin/ws',
        {
          websocket: true,
          // Before the upgrade, so a refusal is a plain HTTP response.
          onRequest: async (request, reply) => {
            const origin = request.headers.origin?.toLowerCase();
            const own = `${request.protocol}://${request.host}`.toLowerCase();
            if (
              origin === undefined ||
              (origin !== own && !settings.allowedOrigins.has(origin))
            )
              return reply.code(403).send();
          },
        },
        (socket, request) => hub.accept(socket, request.ip),
      );
      ctx.app.addHook('onClose', hub.shutdown);
      admin.attachTransport({ publish: hub.publish });
    },
  };
}

export default createAdminRealtimePlugin();
