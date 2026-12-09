import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface UiTokenClaims {
  /** MCP server id from the profile. */
  s: string;
  /** Tool whose result the app renders. */
  t: string;
  /** `ui://` resource the app was loaded from. */
  u: string;
  /** Expiry, ms since epoch. */
  e: number;
}

const TTL_MS = 30 * 60_000;

/**
 * Signs short-lived capabilities for MCP App iframes. The legacy chat route is
 * public, so the UI/tool proxy must not become an open gateway to the MCP
 * servers: a token is only issued after the model actually called that tool.
 *
 * Without `CSP_CHAT_MCP_SECRET` a random per-process key is used; with several
 * API replicas all of them need the same secret.
 */
export function createUiTokens(secret?: string, now = () => Date.now()) {
  const key = secret ?? randomBytes(32).toString('hex');
  const sign = (body: string) =>
    createHmac('sha256', key).update(body).digest('base64url');
  return {
    issue(claims: Omit<UiTokenClaims, 'e'>) {
      const body = Buffer.from(
        JSON.stringify({ ...claims, e: now() + TTL_MS }),
      ).toString('base64url');
      return `${body}.${sign(body)}`;
    },
    verify(token: unknown): UiTokenClaims | undefined {
      if (typeof token !== 'string' || token.length > 2000) return undefined;
      const [body, signature, extra] = token.split('.');
      if (!body || !signature || extra !== undefined) return undefined;
      const expected = Buffer.from(sign(body));
      const actual = Buffer.from(signature);
      if (
        expected.length !== actual.length ||
        !timingSafeEqual(expected, actual)
      )
        return undefined;
      try {
        const claims = JSON.parse(
          Buffer.from(body, 'base64url').toString(),
        ) as UiTokenClaims;
        return typeof claims.s === 'string' &&
          typeof claims.t === 'string' &&
          typeof claims.u === 'string' &&
          typeof claims.e === 'number' &&
          claims.e > now()
          ? claims
          : undefined;
      } catch {
        return undefined;
      }
    },
  };
}
export type UiTokens = ReturnType<typeof createUiTokens>;
