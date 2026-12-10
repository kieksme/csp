import { readFile, readdir } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** CSP of the SPA responses; the issuer origin is the only extra host. */
export function spaCsp(issuer?: string) {
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    "font-src 'self'",
    `connect-src 'self'${issuer ? ' ' + new URL(issuer).origin : ''}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  json: 'application/json; charset=utf-8',
  woff2: 'font/woff2',
  txt: 'text/plain; charset=utf-8',
};
const EXTENSION = /\.([A-Za-z0-9]+)$/;

export interface SpaFile {
  body: Buffer;
  type: string;
}
/** Relative path (`index.html`, `assets/app.js`) to file content and type. */
export type SpaIndex = Map<string, SpaFile>;

/**
 * Reads the built SPA once into memory. There is no file system access per
 * request, so no request path can reach a file outside the index.
 */
export async function loadSpa(assetsDir: string | URL): Promise<SpaIndex> {
  const root =
    typeof assetsDir === 'string' ? assetsDir : fileURLToPath(assetsDir);
  const index: SpaIndex = new Map();
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) {
        const relative = path.slice(root.length).split(sep).join('/');
        index.set(relative.replace(/^\/+/, ''), {
          body: await readFile(path),
          type:
            TYPES[EXTENSION.exec(entry.name)?.[1].toLowerCase() ?? ''] ??
            'application/octet-stream',
        });
      }
    }
  };
  await walk(root).catch(() => index.clear());
  return index;
}

/**
 * Picks the answer for a request below `/admin` (path without query, decoded
 * once): `index.html`, an indexed file, the SPA fallback, or nothing (404).
 */
export function resolveSpa(
  index: SpaIndex,
  decodedPath: string,
): SpaFile | undefined {
  const html = index.get('index.html');
  if (!html) return undefined;
  const rest = decodedPath.replace(/^\/admin\/?/, '');
  if (rest === '' || rest === 'index.html') return html;
  const file = index.get(rest);
  if (file) return file;
  // A file name that is not indexed is a miss, never the HTML shell.
  return EXTENSION.test(rest.split('/').pop()!) ? undefined : html;
}
