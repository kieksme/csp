import { AdminApiError, type AdminApiClient } from '@kieksme/csp-sdk';
import { AuthError, stateForStatus, type FailureState } from './status.js';

const API = '/admin/api/v1';

export interface Me {
  name: string;
  provider: string;
  demo: boolean;
}

/** Authenticated GET below `/admin/api/v1`; failures map to the next screen. */
export async function api<T>(
  token: string,
  path: string,
): Promise<{ data: T } | { failure: FailureState }> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    return { failure: stateForStatus('network') };
  }
  if (!response.ok) return { failure: stateForStatus(response.status) };
  try {
    return { data: (await response.json()) as T };
  } catch {
    return { failure: stateForStatus('network') };
  }
}

/** Asks the API who the bearer is. */
export async function fetchMe(
  token: string,
): Promise<{ me: Me } | { failure: FailureState }> {
  const result = await api<{
    name?: unknown;
    provider?: unknown;
    demo?: unknown;
  }>(token, '/me');
  if ('failure' in result) return result;
  const { name, provider, demo } = result.data;
  if (typeof name !== 'string' || typeof provider !== 'string')
    return { failure: stateForStatus('network') };
  return { me: { name, provider, demo: demo === true } };
}

/** Ids of the server modules that are registered (`GET /admin/api/v1/modules`). */
export async function fetchModules(
  token: string,
): Promise<{ modules: string[] } | { failure: FailureState }> {
  const result = await api<{ modules?: unknown }>(token, '/modules');
  if ('failure' in result) return result;
  const { modules } = result.data;
  if (!Array.isArray(modules) || !modules.every((id) => typeof id === 'string'))
    return { failure: stateForStatus('network') };
  return { modules };
}

/**
 * Resolves a module path below `/admin/api/v1/` on the own origin, or
 * returns `undefined`. Dot segments and `//` never get through.
 */
export function resolveApiPath(path: unknown, origin: string): URL | undefined {
  if (typeof path !== 'string' || !path.startsWith('/')) return undefined;
  if (/^[^?#]*(\/\/|\\)/.test(path)) return undefined;
  let url: URL;
  try {
    url = new URL(API + path, origin);
  } catch {
    return undefined;
  }
  return url.origin === origin && url.pathname.startsWith(`${API}/`)
    ? url
    : undefined;
}

/**
 * API client for module code. It fetches the token anew for every call and
 * never hands it out; a missing or rejected token ends the session.
 */
export function createModuleApi(options: {
  token: () => Promise<string>;
  /** Called when the session is gone (no token or 401). */
  onUnauthorized: () => void;
  origin?: string;
}): AdminApiClient {
  return async <T>(
    path: string,
    init: Parameters<AdminApiClient>[1] = {},
  ): Promise<T> => {
    const { method = 'GET', body, signal } = init;
    const url = resolveApiPath(path, options.origin ?? location.origin);
    if (!url) throw new Error('Invalid admin API path');
    if (method !== 'GET' && method !== 'POST')
      throw new Error('Invalid admin API method');
    let token: string;
    try {
      token = await options.token();
    } catch (error) {
      if (!(error instanceof AuthError)) throw error;
      options.onUnauthorized();
      throw new AdminApiError(401);
    }
    const response = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      credentials: 'omit',
      cache: 'no-store',
      signal,
    });
    if (!response.ok) {
      if (response.status === 401) options.onUnauthorized();
      throw new AdminApiError(response.status);
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  };
}
