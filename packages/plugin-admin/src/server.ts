import { join } from 'node:path';
import { cspPlugin } from '../package.json';
import { adminMessages } from './messages.js';
import { ADMIN_DEMO_TOKEN } from './demo-token.js';
import { adminSettings, clientConfig, configSchema } from './config.js';
import { createRateLimiter } from './limiter.js';
import { loadSpa, resolveSpa, spaCsp } from './ui.js';
import { IdpUnavailable, createKeyResolver, verifyToken } from './oidc.js';
import { openAdminDatabase } from './db.js';
import {
  StorageNotConfiguredError,
  isStorageNotConfigured,
  isAdminTopic,
  type AdminAuthResult,
  type AdminContext,
  type AdminDatabase,
  ADMIN_ROLES,
  hasAdminRole,
  type AdminIdentity,
  type AdminRole,
  type AdminTopicOptions,
  type AdminTransport,
  type ServerContext,
  type ServerPlugin,
} from '@kieksme/csp-sdk';

export { configSchema } from './config.js';
export { ADMIN_DEMO_TOKEN };

const MODULE_ID = /^[a-z][a-z0-9-]*$/;
// Routes of the admin plugin itself below `/admin/api/v1`.
const RESERVED_MODULES = new Set(['me', 'modules']);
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
  /**
   * Directory with the built SPA. Defaults to `<cwd>/dist-api/admin/` (the
   * instance build of `csp build-admin`) when it holds an `index.html`, else
   * to `../dist/spa/` relative to the built `server.js`.
   */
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
      const writeRoles = new Map<string, AdminRole>();
      const limited = createRateLimiter(settings.rateLimitPerMinute);
      if (!oidc)
        ctx.app.log.warn(
          'Admin demo login is active (CSP_DEMO=true without CSP_ADMIN_OIDC_*). Never use it in production.',
        );

      /**
       * The one verification path of the REST guard and `AdminContext.authenticate`:
       * OIDC verification, authorization rule, demo token. Never throws for token problems.
       */
      const verify = async (
        token: string,
        log: { warn: (obj: object, msg: string) => void },
      ): Promise<AdminAuthResult> => {
        if (!oidc) {
          if (token !== ADMIN_DEMO_TOKEN)
            return { ok: false, reason: 'unauthorized' };
          return {
            ok: true,
            identity: {
              id: 'demo-admin',
              name: ctx.t('admin.user.demo'),
              provider: 'demo',
              role: 'operator',
              demo: true,
            },
          };
        }
        let verified;
        try {
          verified = await verifyToken(oidc, keys!, token);
        } catch (err) {
          if (!(err instanceof IdpUnavailable))
            return { ok: false, reason: 'unauthorized' };
          // Log the failure kind only, never token content.
          log.warn({ reason: err.message }, 'Admin IdP unavailable');
          return { ok: false, reason: 'unavailable' };
        }
        // The highest mapped role counts; no match means no access.
        const role = verified.roles
          .map((value) => oidc.roleMap.get(value))
          .filter((r): r is AdminRole => r !== undefined)
          .sort((a, b) => ADMIN_ROLES.indexOf(b) - ADMIN_ROLES.indexOf(a))[0];
        if (!role) return { ok: false, reason: 'forbidden' };
        return {
          ok: true,
          identity: {
            id: verified.id,
            name: (verified.name ?? ctx.t('admin.user.default')).slice(0, 200),
            provider:
              oidc.preset === 'generic' ? 'oidc' : (oidc.preset as 'entra'),
            role,
            ...(verified.oid ? { oid: verified.oid } : {}),
          },
          expiresAt: verified.exp * 1000,
        };
      };

      // Root-level guard: covers every route below /admin/api, whoever registers it.
      ctx.app.addHook('onRequest', async (request, reply) => {
        if (!under(pathOf(request.url), '/admin/api')) return;
        const retryAfter = limited(request.ip);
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
        const result = await verify(token, request.log);
        if (!result.ok) {
          if (result.reason === 'unavailable')
            return reply
              .code(503)
              .send({ error: ctx.t('admin.error.unavailable') });
          if (result.reason === 'forbidden')
            return reply
              .code(403)
              .send({ error: ctx.t('admin.error.forbidden') });
          return unauthorized();
        }
        // Reading needs `viewer`; other methods need the write role of the module.
        const segments = pathOf(request.url).split('/');
        const module = segments[4];
        const writes = !['GET', 'HEAD'].includes(request.method);
        const minimum: AdminRole =
          writes && module && !RESERVED_MODULES.has(module)
            ? (writeRoles.get(module) ?? 'operator')
            : 'viewer';
        if (!hasAdminRole(result.identity.role, minimum))
          return reply
            .code(403)
            .send({ error: ctx.t('admin.error.forbidden') });
        identities.set(request, result.identity);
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

      let db: AdminDatabase | undefined;
      if (settings.databaseUrl && ctx.demo)
        // Demo data stays synthetic: a demo server must never reach a real database.
        ctx.app.log.warn(
          'CSP_ADMIN_DATABASE_URL is ignored in demo mode (CSP_DEMO=true).',
        );
      else if (settings.databaseUrl) {
        const opened = await openAdminDatabase(settings.databaseUrl);
        db = opened.db;
        ctx.app.addHook('onClose', opened.close);
      }

      const claimed = new Set<string>();
      const registered = new Set<string>();
      const topics = new Map<string, AdminTopicOptions>();
      const services = new Map<string, unknown>();
      let transport: AdminTransport | undefined;
      const admin: AdminContext = {
        async registerModule(module) {
          if (
            !MODULE_ID.test(module.id) ||
            RESERVED_MODULES.has(module.id) ||
            claimed.has(module.id)
          )
            throw new Error(`Invalid or duplicate admin module: ${module.id}`);
          claimed.add(module.id);
          if (module.writeRole) writeRoles.set(module.id, module.writeRole);
          await ctx.app.register(
            (scope) => {
              // Scoped to this module; every other error reaches the parent handler.
              scope.setErrorHandler((err, _request, reply) => {
                if (!isStorageNotConfigured(err)) throw err;
                return reply
                  .code(503)
                  .send({ error: ctx.t('admin.error.storageNotConfigured') });
              });
              return module.routes(scope);
            },
            { prefix: `/admin/api/v1/${module.id}` },
          );
          registered.add(module.id);
        },
        modules: { has: (id) => registered.has(id) },
        identity(request) {
          const identity = identities.get(request);
          if (!identity) throw new Error('No admin identity on this request');
          return identity;
        },
        publish(topic, payload) {
          try {
            transport?.publish(topic, payload);
          } catch {
            // Never let a transport error reach the publishing module.
            ctx.app.log.warn({ topic }, 'Admin transport failed to publish');
          }
        },
        async authenticate(token, client) {
          if (client?.ip !== undefined && limited(client.ip))
            return { ok: false, reason: 'rateLimited' };
          return verify(token, ctx.app.log);
        },
        registerTopic(topic, options = {}) {
          if (!isAdminTopic(topic) || topics.has(topic))
            throw new Error(`Invalid or duplicate admin topic: ${topic}`);
          topics.set(topic, { ...options });
        },
        topic: (topic) => topics.get(topic),
        attachTransport(next) {
          if (transport)
            throw new Error('An admin realtime transport is already attached');
          transport = next;
        },
        db,
        demo: ctx.demo,
        requireDb(module) {
          if (!db) throw new StorageNotConfiguredError(module);
          return db;
        },
        provideService(name, service) {
          if (!MODULE_ID.test(name) || services.has(name))
            throw new Error(`Invalid or duplicate admin service: ${name}`);
          services.set(name, service);
        },
        service: <T>(name: string) => services.get(name) as T | undefined,
      };
      ctx.admin = admin;

      // Outside the guard (public), but counted like the API per client IP.
      const config = clientConfig(settings, ctx.config);
      ctx.app.get('/admin/client-config.json', async (request, reply) => {
        const retryAfter = limited(request.ip);
        if (retryAfter)
          return reply
            .code(429)
            .header('Retry-After', String(retryAfter))
            .send({ error: ctx.t('admin.error.rateLimited') });
        return config;
      });
      let spaFiles = await loadSpa(
        options.assetsDir ?? join(process.cwd(), 'dist-api', 'admin'),
      );
      if (!options.assetsDir && !spaFiles.has('index.html'))
        spaFiles = await loadSpa(new URL('../dist/spa/', import.meta.url));
      if (!spaFiles.has('index.html'))
        // At startup of the host (not during setup): no built SPA is no failure.
        ctx.app.addHook('onReady', async () => {
          ctx.app.log.warn(
            'Admin UI not built (dist/spa/index.html missing): run `pnpm build`. /admin serves nothing.',
          );
        });
      for (const url of ['/admin', '/admin/', '/admin/*'])
        ctx.app.get(url, async (request, reply) => {
          if (under(pathOf(request.url), '/admin/api'))
            return reply.callNotFound();
          let decoded: string;
          try {
            decoded = decodeURIComponent(request.url.split(/[?#]/, 1)[0]);
          } catch {
            return reply.callNotFound();
          }
          const file = resolveSpa(spaFiles, decoded);
          if (!file) return reply.callNotFound();
          served.add(reply);
          return reply.type(file.type).send(file.body);
        });

      await ctx.app.register(
        async (scope) => {
          scope.get('/modules', async () => ({ modules: [...registered] }));
          scope.get('/me', async (request) => {
            const { id, name, provider, role, oid, demo } =
              admin.identity(request);
            return {
              id,
              name,
              provider,
              role,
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
