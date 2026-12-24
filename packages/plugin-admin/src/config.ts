import { z } from 'zod';
import {
  ADMIN_ROLES,
  type AdminRole,
  type Env,
  type PublicConfig,
} from '@kieksme/csp-sdk';

export type Preset = 'entra' | 'keycloak' | 'generic';
export const GUID = /^[a-f0-9-]{36}$/i;
const FORBIDDEN_SEGMENTS = ['__proto__', 'constructor', 'prototype'];
const OIDC_KEYS = [
  'CSP_ADMIN_OIDC_PRESET',
  'CSP_ADMIN_OIDC_TENANT_ID',
  'CSP_ADMIN_OIDC_ISSUER',
  'CSP_ADMIN_OIDC_CLIENT_ID',
  'CSP_ADMIN_OIDC_AUDIENCE',
  'CSP_ADMIN_OIDC_SCOPE',
  'CSP_ADMIN_OIDC_ROLES_CLAIM',
] as const;
// Empty strings count as unset.
const text = z.preprocess(
  (v) => (v === '' ? undefined : v),
  z.string().optional(),
);
/** Parses `CSP_ADMIN_ROLE_MAP`; `undefined` if it is not a valid map. Never echoes the input. */
export function parseRoleMap(
  value: string,
): Map<string, AdminRole> | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return undefined;
  const entries = Object.entries(parsed);
  if (
    entries.length === 0 ||
    entries.length > 100 ||
    entries.some(
      ([key, role]) =>
        key.length === 0 ||
        key.length > 200 ||
        !ADMIN_ROLES.includes(role as AdminRole),
    )
  )
    return undefined;
  return new Map(entries as [string, AdminRole][]);
}
export const configSchema = z
  .object({
    CSP_DEMO: text,
    CSP_ADMIN_OIDC_PRESET: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.enum(['entra', 'keycloak', 'generic']).optional(),
    ),
    CSP_ADMIN_OIDC_TENANT_ID: text,
    CSP_ADMIN_OIDC_ISSUER: text,
    CSP_ADMIN_OIDC_CLIENT_ID: text,
    CSP_ADMIN_OIDC_AUDIENCE: text,
    CSP_ADMIN_OIDC_SCOPE: text,
    CSP_ADMIN_OIDC_ROLES_CLAIM: text,
    CSP_ADMIN_ROLE_MAP: text,
    CSP_ADMIN_RATE_LIMIT_PER_MINUTE: text,
    CSP_ADMIN_DATABASE_URL: text,
  })
  .superRefine((e, ctx) => {
    const issue = (path: keyof typeof e, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    const preset = e.CSP_ADMIN_OIDC_PRESET;
    if (
      e.CSP_ADMIN_OIDC_TENANT_ID !== undefined &&
      !GUID.test(e.CSP_ADMIN_OIDC_TENANT_ID)
    )
      issue('CSP_ADMIN_OIDC_TENANT_ID', 'Must be a GUID');
    if (e.CSP_ADMIN_OIDC_ISSUER !== undefined) {
      try {
        const u = new URL(e.CSP_ADMIN_OIDC_ISSUER);
        if (
          u.protocol !== 'https:' ||
          u.username ||
          u.password ||
          /[?#]/.test(e.CSP_ADMIN_OIDC_ISSUER)
        )
          throw new Error('invalid');
      } catch {
        issue(
          'CSP_ADMIN_OIDC_ISSUER',
          'Must be an https URL without credentials, query or fragment',
        );
      }
    }
    if (
      e.CSP_ADMIN_OIDC_SCOPE !== undefined &&
      !/^\S+$/.test(e.CSP_ADMIN_OIDC_SCOPE)
    )
      issue('CSP_ADMIN_OIDC_SCOPE', 'Must be a single scope without spaces');
    if (e.CSP_ADMIN_OIDC_ROLES_CLAIM !== undefined) {
      const segments = e.CSP_ADMIN_OIDC_ROLES_CLAIM.split('.');
      if (segments.some((s) => !s || FORBIDDEN_SEGMENTS.includes(s)))
        issue(
          'CSP_ADMIN_OIDC_ROLES_CLAIM',
          'Must be a dot-separated path without empty or forbidden segments',
        );
    }
    if (
      e.CSP_ADMIN_ROLE_MAP !== undefined &&
      !parseRoleMap(e.CSP_ADMIN_ROLE_MAP)
    )
      issue(
        'CSP_ADMIN_ROLE_MAP',
        `Must be a JSON object of at most 100 group or role values mapped to ${ADMIN_ROLES.join(', ')}`,
      );
    const limit = e.CSP_ADMIN_RATE_LIMIT_PER_MINUTE;
    if (
      limit !== undefined &&
      (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 10000)
    )
      issue(
        'CSP_ADMIN_RATE_LIMIT_PER_MINUTE',
        'Must be an integer from 1 to 10000',
      );
    if (e.CSP_ADMIN_DATABASE_URL !== undefined) {
      // Never echo the value or the URL exception: both contain the input.
      let protocol: string | undefined;
      try {
        protocol = new URL(e.CSP_ADMIN_DATABASE_URL).protocol;
      } catch {
        protocol = undefined;
      }
      if (protocol !== 'postgres:' && protocol !== 'postgresql:')
        issue(
          'CSP_ADMIN_DATABASE_URL',
          'Must be a postgres:// or postgresql:// URL',
        );
    }
    const idpSet = OIDC_KEYS.some((k) => e[k] !== undefined);
    if (e.CSP_DEMO === 'true' && !idpSet) return;
    if (!preset)
      issue(
        'CSP_ADMIN_OIDC_PRESET',
        'Required: entra, keycloak or generic (set CSP_DEMO=true without any CSP_ADMIN_OIDC_* value for the demo login)',
      );
    if (preset === 'entra') {
      if (!e.CSP_ADMIN_OIDC_TENANT_ID)
        issue('CSP_ADMIN_OIDC_TENANT_ID', 'Required for preset entra');
      if (e.CSP_ADMIN_OIDC_ISSUER)
        issue('CSP_ADMIN_OIDC_ISSUER', 'Not allowed for preset entra');
    } else if (preset) {
      if (!e.CSP_ADMIN_OIDC_ISSUER)
        issue('CSP_ADMIN_OIDC_ISSUER', `Required for preset ${preset}`);
      if (e.CSP_ADMIN_OIDC_TENANT_ID)
        issue('CSP_ADMIN_OIDC_TENANT_ID', 'Only allowed for preset entra');
    }
    if (!e.CSP_ADMIN_OIDC_CLIENT_ID)
      issue('CSP_ADMIN_OIDC_CLIENT_ID', 'Required');
    if (!e.CSP_ADMIN_ROLE_MAP)
      issue(
        'CSP_ADMIN_ROLE_MAP',
        'Required: maps groups or roles of the identity provider to viewer, configurator or operator',
      );
  });

export interface OidcSettings {
  preset: Preset;
  issuer: string;
  tenantId?: string;
  clientId: string;
  audience: string;
  scope?: string;
  rolesClaim: string[];
  /** Group or role value from the token claim to admin role. */
  roleMap: Map<string, AdminRole>;
}
export interface AdminSettings {
  /** `undefined` means demo mode: no IdP, no authorization rule. */
  oidc?: OidcSettings;
  rateLimitPerMinute: number;
  /** Runtime secret; never log it. */
  databaseUrl?: string;
}
const DEFAULT_ROLES_CLAIM: Record<Preset, string> = {
  entra: 'roles',
  keycloak: 'realm_access.roles',
  generic: 'roles',
};
export function adminSettings(env: Env): AdminSettings {
  const e = configSchema.parse(env);
  const rateLimitPerMinute = Number(e.CSP_ADMIN_RATE_LIMIT_PER_MINUTE ?? 120);
  const preset = e.CSP_ADMIN_OIDC_PRESET;
  const databaseUrl = e.CSP_ADMIN_DATABASE_URL;
  if (!preset) return { rateLimitPerMinute, databaseUrl };
  return {
    rateLimitPerMinute,
    databaseUrl,
    oidc: {
      preset,
      issuer:
        preset === 'entra'
          ? `https://login.microsoftonline.com/${e.CSP_ADMIN_OIDC_TENANT_ID}/v2.0`
          : e.CSP_ADMIN_OIDC_ISSUER!,
      tenantId: e.CSP_ADMIN_OIDC_TENANT_ID,
      clientId: e.CSP_ADMIN_OIDC_CLIENT_ID!,
      audience: e.CSP_ADMIN_OIDC_AUDIENCE ?? e.CSP_ADMIN_OIDC_CLIENT_ID!,
      scope:
        e.CSP_ADMIN_OIDC_SCOPE ??
        (preset === 'entra' ? 'Admin.Access' : undefined),
      rolesClaim: (
        e.CSP_ADMIN_OIDC_ROLES_CLAIM ?? DEFAULT_ROLES_CLAIM[preset]
      ).split('.'),
      roleMap: parseRoleMap(e.CSP_ADMIN_ROLE_MAP!)!,
    },
  };
}

/** Scope string for the browser's authorization request. */
function clientScope(oidc: OidcSettings) {
  const entra = oidc.preset === 'entra';
  return [
    'openid',
    'profile',
    // Refresh tokens: Entra needs the scope, Keycloak issues them without it.
    ...(entra ? ['offline_access'] : []),
    ...(oidc.scope
      ? [entra ? `${oidc.audience}/${oidc.scope}` : oidc.scope]
      : []),
  ].join(' ');
}

/** Exactly what the unauthenticated `GET /admin/client-config.json` returns. */
export function clientConfig(
  settings: AdminSettings,
  { locale, name }: Pick<PublicConfig, 'locale' | 'name'>,
) {
  const { oidc } = settings;
  return oidc
    ? {
        mode: 'oidc' as const,
        locale,
        name,
        issuer: oidc.issuer,
        clientId: oidc.clientId,
        scope: clientScope(oidc),
      }
    : { mode: 'demo' as const, locale, name };
}
