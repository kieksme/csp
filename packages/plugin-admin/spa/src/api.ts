import { stateForStatus, type FailureState } from './status.js';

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
    response = await fetch(`/admin/api/v1${path}`, {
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
