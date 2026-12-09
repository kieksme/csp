import { cspPlugin } from '../package.json';
import { adminMessages } from './messages.js';
import { adminSettings, configSchema } from './config.js';
import { IdpUnavailable, createKeyResolver, verifyToken } from './oidc.js';
import { openAdminDatabase } from './db.js';
import {
  StorageNotConfiguredError,
  isStorageNotConfigured,
  type AdminContext,
  type AdminDatabase,
  type AdminIdentity,
  type ServerContext,
  type ServerPlugin,
} from '@kieksme/csp-sdk';

export { configSchema } from './config.js';
export const ADMIN_DEMO_TOKEN = 'csp-demo-admin';

const MODULE_ID = /^[a-z][a-z0-9-]*$/;
const BEARER = /^Bearer ([A-Za-z0-9\-._~+/]+=*)$/i;
const MAX_TRACKED_CLIENTS = 10000;
const WINDOW_MS = 60 * 1000;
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

export default {
  id: 'admin',
  sdkVersion: cspPlugin.sdkVersion,
  messages: adminMessages,
  configSchema,
  async setup(ctx: ServerContext) {
    const settings = adminSettings(ctx.env);
    const { oidc } = settings;
    const keys = oidc && createKeyResolver(oidc, ctx.fetch);
    const identities = new WeakMap<object, AdminIdentity>();
    const windows = new Map<string, { count: number; resetAt: number }>();
    if (!oidc)
      ctx.app.log.warn(
        'Admin demo login is active (CSP_DEMO=true without CSP_ADMIN_OIDC_*). Never use it in production.',
      );

    // Fixed window per client IP, bounded in memory.
    const limited = (ip: string) => {
      const now = Date.now();
      let entry = windows.get(ip);
      if (!entry || entry.resetAt <= now) {
        windows.delete(ip);
        if (windows.size >= MAX_TRACKED_CLIENTS) {
          for (const [key, value] of windows)
            if (value.resetAt <= now) windows.delete(key);
          while (windows.size >= MAX_TRACKED_CLIENTS)
            windows.delete(windows.keys().next().value!);
        }
        entry = { count: 0, resetAt: now + WINDOW_MS };
        windows.set(ip, entry);
      }
      entry.count++;
      return entry.count > settings.rateLimitPerMinute
        ? Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
        : 0;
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
        return reply.code(403).send({ error: ctx.t('admin.error.forbidden') });
      identities.set(request, {
        id: verified.id,
        name: (verified.name ?? ctx.t('admin.user.default')).slice(0, 200),
        provider: oidc.preset === 'generic' ? 'oidc' : (oidc.preset as 'entra'),
        ...(verified.oid ? { oid: verified.oid } : {}),
      });
    });
    ctx.app.addHook('onSend', async (request, reply) => {
      if (under(pathOf(request.url), '/admin')) reply.headers(ADMIN_HEADERS);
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
    const admin: AdminContext = {
      async registerModule(module) {
        if (
          !MODULE_ID.test(module.id) ||
          module.id === 'me' ||
          claimed.has(module.id)
        )
          throw new Error(`Invalid or duplicate admin module: ${module.id}`);
        claimed.add(module.id);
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
      publish: () => {},
      db,
      demo: ctx.demo,
      requireDb(module) {
        if (!db) throw new StorageNotConfiguredError(module);
        return db;
      },
    };
    ctx.admin = admin;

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
} satisfies ServerPlugin;
