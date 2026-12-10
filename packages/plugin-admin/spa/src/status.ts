/** Non-ready outcomes after the sign-in, each with its own screen. */
export type FailureState =
  | 'forbidden'
  | 'idp-unavailable'
  | 'expired'
  | 'signin-failed'
  | 'rate-limited'
  | 'error';

/** Maps the status of `GET /admin/api/v1/me` (or a network failure). */
export function stateForStatus(status: number | 'network'): FailureState {
  if (status === 403) return 'forbidden';
  if (status === 503) return 'idp-unavailable';
  if (status === 401) return 'expired';
  if (status === 429) return 'rate-limited';
  return 'error';
}

/** Failure of a step that talks to the identity provider. */
export class AuthError extends Error {
  constructor(readonly state: FailureState) {
    super(state);
  }
}

/**
 * Network failure, timeout or HTTP error status while reaching the IdP, as
 * opposed to an OAuth error response (`ErrorResponse`) or a state mismatch.
 */
function unreachable(error: unknown) {
  if (error instanceof TypeError) return true;
  const { name, message } = error as { name?: string; message?: string };
  return name === 'ErrorTimeout' || /\(\d{3}\)/.test(message ?? '');
}

/** The step of the flow that failed decides which screen fits. */
export function classifyAuthError(
  error: unknown,
  step: 'start' | 'callback' | 'refresh',
): FailureState {
  if (unreachable(error)) return 'idp-unavailable';
  if (step === 'callback') return 'signin-failed';
  return step === 'refresh' ? 'expired' : 'error';
}
