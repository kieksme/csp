import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import fastifyStatic from '@fastify/static';
import type { ServerContext } from '@kieksme/csp-sdk';

/** CSP of the SPA responses; the issuer origin is the only extra host. */
export function spaCsp(issuer?: string) {
  const connect = ["'self'", ...(issuer ? [new URL(issuer).origin] : [])];
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

/**
 * Serves the built SPA below `/admin` and falls back to `index.html` for every
 * path that is not a file. `/admin/api` never reaches the fallback. Returns
 * false (and serves nothing) when the build output is missing.
 */
export async function registerSpa(
  app: ServerContext['app'],
  assetsDir: string | URL,
  served: WeakSet<object>,
) {
  const root =
    typeof assetsDir === 'string' ? assetsDir : fileURLToPath(assetsDir);
  if (!(await stat(root + '/index.html').catch(() => undefined))?.isFile())
    return false;
  await app.register(async (scope) => {
    // Only decorates `reply.sendFile`; the routes below decide what is served.
    await scope.register(fastifyStatic, {
      root,
      serve: false,
      cacheControl: false,
      etag: false,
      lastModified: false,
      dotfiles: 'ignore',
    });
    for (const url of ['/admin', '/admin/', '/admin/*'])
      scope.get(url, async (request, reply) => {
        const rest = (request.params as { '*'?: string })['*'] ?? '';
        const segments = rest.split('/');
        // Decoded once by the router: anything still encoded or escaping is refused.
        if (
          segments[0].toLowerCase() === 'api' ||
          /[%\\\0]/.test(rest) ||
          segments.includes('..')
        )
          return reply.callNotFound();
        served.add(reply);
        const file = segments[segments.length - 1].includes('.');
        return reply.sendFile(file ? rest : 'index.html');
      });
  });
  return true;
}
