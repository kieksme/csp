import { stateForStatus, type FailureState } from './status.js';

export interface Me {
  name: string;
  demo: boolean;
}

/** Asks the API who the bearer is; the result is the next screen. */
export async function fetchMe(
  token: string,
): Promise<{ me: Me } | { failure: FailureState }> {
  let response: Response;
  try {
    response = await fetch('/admin/api/v1/me', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    return { failure: stateForStatus('network') };
  }
  if (!response.ok) return { failure: stateForStatus(response.status) };
  try {
    const body = (await response.json()) as { name?: unknown; demo?: unknown };
    if (typeof body.name !== 'string') throw new Error('Unexpected answer');
    return { me: { name: body.name, demo: body.demo === true } };
  } catch {
    return { failure: stateForStatus('network') };
  }
}
