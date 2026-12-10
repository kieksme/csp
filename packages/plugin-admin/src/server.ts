import { cspPlugin } from '../package.json';
import { adminMessages } from './messages.js';
import { ADMIN_DEMO_TOKEN } from './demo-token.js';
import { adminSettings, clientConfig, configSchema } from './config.js';
import { createRateLimiter } from './limiter.js';
import { registerSpa, spaCsp } from './ui.js';
import { IdpUnavailable, createKeyResolver, verifyToken } from './oidc.js';
import type {
  AdminContext,
  AdminIdentity,
  ServerContext,
  ServerPlugin,
} from '@kieksme/csp-sdk';

export { configSchema } from './config.js';
export { ADMIN_DEMO_TOKEN };

const MODULE_ID = /^[a-z][a-z0-9-]*$/;
const BEARER = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/i;
const ADMIN_HEADERS = {
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Robots-Tag': 'noindex, nofollow',
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
};

/** Lowercased, decoded path without query, so no encoding trick escapes a prefix match. */
function pathOf(url: string) {
  const raw = url.split(/[?#]/, 1)[0];
  try {
    return decodeURIComponent(raw).toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}
const under = (path: string, prefix: string) =>
  path === prefix || path.startsWith(prefix + '/');

export interface AdminPluginOptions {
  /** Directory with the built SPA; defaults to `spa/` next to the built `server.js`. */
  assetsDir?: string | URL;
}

export function createAdminPlugin(
  options: AdminPluginOptions = {},
): ServerPlugin {
  return {
    id: 'admin',
    sdkVersion: cspPlugin.sdkVersion,
    messages: adminMessages,
    configSchema,
    async setup(ctx: ServerContext) {
      const settings = adminSettings(ctx.env);
      const { oidc } = settings;
      const keys = oidc && createKeyResolver(oidc, ctx.fetch);
      const identities = new WeakMap<object, AdminIdentity>();
      const apiLimited = createRateLimiter(settings.rateLimitPerMinute);
      const configLimited = createRateLimiter(settings.rateLimitPerMinute);
      if (!oidc)
        ctx.app.log.warn(
          'Admin demo login is active (CSP_DEMO=true without CSP_ADMIN_OIDC_*). Never use it in production.',
        );

      // Root-level guard: covers every route below /admin/api, whoever registers it.
      ctx.app.addHook('onRequest', async (request, reply) => {
        if (!under(pathOf(request.url), '/admin/api')) return;
        const retryAfter = apiLimited(request.ip);
        if (retryAfter)
          return reply
            .code(429)
            .header('Retry-After', String(retryAfter))
            .send({ error: ctx.t('admin.error.rateLimited') });
        const unauthorized = () =>
          reply
            .code(401)
            .header('WWW-Authenticate', 'Bearer')
            .send({ error: ctx.t('admin.error.unauthorized') });
        const token = BEARER.exec(request.headers.authorization ?? '')?.[1];
        if (!token) return unauthorized();
        if (!oidc) {
          if (token !== ADMIN_DEMO_TOKEN) return unauthorized();
          identities.set(request, {
            id: 'demo-admin',
            name: ctx.t('admin.user.demo'),
            provider: 'demo',
            demo: true,
          });
          return;
        }
        let verified;
        try {
          verified = await verifyToken(oidc, keys!, token);
        } catch (err) {
          if (!(err instanceof IdpUnavailable)) return unauthorized();
          // Log the failure kind only, never token content.
          request.log.warn({ reason: err.message }, 'Admin IdP unavailable');
          return reply
            .code(503)
            .send({ error: ctx.t('admin.error.unavailable') });
        }
        const allowed =
          oidc.allowedSubjects.has(
            oidc.preset === 'entra' ? verified.id.toLowerCase() : verified.id,
          ) ||
          (oidc.requiredRole !== undefined &&
            verified.roles.includes(oidc.requiredRole));
        if (!allowed)
          return reply
            .code(403)
            .send({ error: ctx.t('admin.error.forbidden') });
        identities.set(request, {
          id: verified.id,
          name: (verified.name ?? ctx.t('admin.user.default')).slice(0, 200),
          provider:
            oidc.preset === 'generic' ? 'oidc' : (oidc.preset as 'entra'),
          ...(verified.oid ? { oid: verified.oid } : {}),
        });
      });
      // Replies served by the SPA routes; only successful ones get the SPA CSP.
      const served = new WeakSet<object>();
      const spa = spaCsp(oidc?.issuer);
      ctx.app.addHook('onSend', async (request, reply) => {
        if (!under(pathOf(request.url), '/admin')) return;
        reply.headers(ADMIN_HEADERS);
        if (served.has(reply) && reply.statusCode < 400)
          reply.header('Content-Security-Policy', spa);
      });

      const claimed = new Set<string>();
      const registered = new Set<string>();
      const admin: AdminContext = {
        async registerModule(module) {
          if (
            !MODULE_ID.test(module.id) ||
            module.id === 'me' ||
            claimed.has(module.id)
          )
            throw new Error(`Invalid or duplicate admin module: ${module.id}`);
          claimed.add(module.id);
          await ctx.app.register((scope) => module.routes(scope), {
            prefix: `/admin/api/v1/${module.id}`,
          });
          registered.add(module.id);
        },
        modules: { has: (id) => registered.has(id) },
        identity(request) {
          const identity = identities.get(request);
          if (!identity) throw new Error('No admin identity on this request');
          return identity;
        },
        publish: () => {},
      };
      ctx.admin = admin;

      const config = clientConfig(settings, ctx.locale);
      ctx.app.get('/admin/config.json', async (request, reply) => {
        const retryAfter = configLimited(request.ip);
        if (retryAfter)
          return reply
            .code(429)
            .header('Retry-After', String(retryAfter))
            .send({ error: ctx.t('admin.error.rateLimited') });
        return config;
      });
      const assetsDir = options.assetsDir ?? new URL('./spa/', import.meta.url);
      if (!(await registerSpa(ctx.app, assetsDir, served)))
        // At startup of the host (not during setup): no built SPA is no failure.
        ctx.app.addHook('onReady', async () => {
          ctx.app.log.warn(
            'Admin UI not found (package not built); /admin serves nothing.',
          );
        });

      await ctx.app.register(
        async (scope) => {
          scope.get('/me', async (request) => {
            const { id, name, provider, oid, demo } = admin.identity(request);
            return {
              id,
              name,
              provider,
              ...(oid ? { oid } : {}),
              ...(demo ? { demo } : {}),
            };
          });
        },
        { prefix: '/admin/api/v1' },
      );
    },
  };
}

export default createAdminPlugin();
