import {
  createRemoteJWKSet,
  customFetch,
  errors,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import { jsonRequest } from '@kieksme/csp-sdk';
import { GUID, type OidcSettings } from './config.js';

/** The token is not acceptable: bad signature, claims, scope or identity. */
export class TokenRejected extends Error {}
/** The IdP could not be reached or answered with unusable data. */
export class IdpUnavailable extends Error {}

const DISCOVERY_TTL = 60 * 60 * 1000;
const FAILURE_TTL = 30 * 1000;

/** Lazy OIDC discovery with a positive and a short negative cache. */
export function createKeyResolver(
  oidc: OidcSettings,
  fetcher: typeof fetch,
): JWTVerifyGetKey {
  let state:
    { until: number; jwksUri?: string; keys?: JWTVerifyGetKey } | undefined;
  let pending: Promise<JWTVerifyGetKey> | undefined;
  const discover = async (): Promise<JWTVerifyGetKey> => {
    if (state && Date.now() < state.until) {
      if (state.keys) return state.keys;
      throw new IdpUnavailable('Discovery failed recently');
    }
    try {
      const doc = await jsonRequest<{ issuer?: unknown; jwks_uri?: unknown }>(
        fetcher,
        oidc.issuer.replace(/\/$/, '') + '/.well-known/openid-configuration',
        { redirect: 'error' },
      );
      if (doc.issuer !== oidc.issuer)
        throw new Error('Discovery issuer mismatch');
      if (
        typeof doc.jwks_uri !== 'string' ||
        new URL(doc.jwks_uri).protocol !== 'https:'
      )
        throw new Error('Discovery jwks_uri is not https');
      // Keep jose's key cache while the JWKS location is unchanged.
      const keys =
        state?.jwksUri === doc.jwks_uri && state.keys
          ? state.keys
          : createRemoteJWKSet(new URL(doc.jwks_uri), {
              [customFetch]: (url, options) => fetcher(url, options),
            });
      state = {
        until: Date.now() + DISCOVERY_TTL,
        jwksUri: doc.jwks_uri,
        keys,
      };
      return keys;
    } catch (err) {
      state = { until: Date.now() + FAILURE_TTL };
      throw new IdpUnavailable(
        err instanceof Error ? err.message : 'Discovery failed',
      );
    }
  };
  return async (header, token) => {
    pending ??= discover().finally(() => {
      pending = undefined;
    });
    const keys = await pending;
    try {
      return await keys(header, token);
    } catch (err) {
      // An unknown key id is the token's problem; anything else is the IdP's.
      if (
        err instanceof errors.JWKSNoMatchingKey ||
        err instanceof errors.JWKSMultipleMatchingKeys
      )
        throw err;
      throw new IdpUnavailable(
        err instanceof Error ? err.name : 'Key fetch failed',
      );
    }
  };
}

export interface VerifiedToken {
  id: string;
  name?: string;
  oid?: string;
  roles: string[];
  /** Token expiry in epoch seconds (`exp` is a required claim). */
  exp: number;
}

/** Own-property walk, so inherited properties never match. */
function claimAt(payload: JWTPayload, path: string[]): unknown {
  let current: unknown = payload;
  for (const segment of path) {
    if (
      current === null ||
      typeof current !== 'object' ||
      !Object.hasOwn(current, segment)
    )
      return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

export async function verifyToken(
  oidc: OidcSettings,
  keys: JWTVerifyGetKey,
  token: string,
): Promise<VerifiedToken> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, keys, {
      issuer: oidc.issuer,
      audience: oidc.audience,
      algorithms: ['RS256', 'PS256', 'ES256'],
      requiredClaims:
        oidc.preset === 'entra'
          ? ['exp', 'iat', 'sub', 'tid', 'oid']
          : ['exp', 'iat', 'sub'],
      clockTolerance: 60,
    }));
  } catch (err) {
    if (err instanceof IdpUnavailable) throw err;
    throw new TokenRejected('Invalid token');
  }
  const entra = oidc.preset === 'entra';
  if (
    typeof payload.sub !== 'string' ||
    (entra &&
      (payload.tid !== oidc.tenantId ||
        typeof payload.oid !== 'string' ||
        !GUID.test(payload.oid)))
  )
    throw new TokenRejected('Invalid identity');
  if (oidc.scope) {
    const granted = payload[entra ? 'scp' : 'scope'];
    if (typeof granted !== 'string' || !granted.split(' ').includes(oidc.scope))
      throw new TokenRejected('Missing scope');
  }
  const claim = claimAt(payload, oidc.rolesClaim);
  const name = [payload.name, payload.preferred_username].find(
    (v) => typeof v === 'string' && v !== '',
  ) as string | undefined;
  return {
    id: entra ? (payload.oid as string) : payload.sub,
    name,
    oid: entra ? (payload.oid as string) : undefined,
    roles:
      Array.isArray(claim) && claim.every((r) => typeof r === 'string')
        ? claim
        : [],
    exp: payload.exp as number,
  };
}
