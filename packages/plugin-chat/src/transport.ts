import { ProxyAgent } from 'undici';
import { z } from 'zod';

// The sidecar is an unauthenticated, internal HTTP CONNECT proxy. Never put
// credentials in its URL, where configuration errors could expose them.
export const proxyUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.protocol === 'http:' &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    );
  }, 'Expected an internal HTTP proxy origin without credentials, path, query or fragment');

/** A private dispatcher per chat instance; no global or environment proxy. */
export function createProviderTransport(
  proxyUrl: string | undefined,
  fetcher: typeof fetch = fetch,
) {
  if (!proxyUrl) return { fetch: fetcher, close: async () => undefined };
  const dispatcher = new ProxyAgent(proxyUrlSchema.parse(proxyUrl));
  return {
    fetch: Object.assign(
      ((input, init) =>
        fetcher(input, { ...init, dispatcher } as RequestInit)) as typeof fetch,
      fetcher,
    ),
    // Destroy also cancels a provider connection that did not finish shutdown.
    close: async () => {
      await dispatcher.destroy();
    },
  };
}
