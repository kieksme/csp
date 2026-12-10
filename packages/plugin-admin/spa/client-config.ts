import { DEFAULT_LOCALE, isLocale, type Locale } from '@kieksme/csp-sdk';

export type ClientConfig =
  | { mode: 'demo'; locale: Locale }
  | {
      mode: 'oidc';
      locale: Locale;
      issuer: string;
      clientId: string;
      scope: string;
    };

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

/** Locale for the texts shown when the configuration itself is unusable. */
export function localeOf(input: unknown): Locale {
  const locale = record(input)?.locale;
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
}

/**
 * Validates the answer of `GET /admin/config.json`. Anything unexpected yields
 * `undefined`, and the SPA then offers no login at all.
 */
export function parseClientConfig(input: unknown): ClientConfig | undefined {
  const data = record(input);
  if (!data || !isLocale(data.locale)) return undefined;
  if (data.mode === 'demo') return { mode: 'demo', locale: data.locale };
  if (data.mode !== 'oidc') return undefined;
  const { issuer, clientId, scope } = data;
  if (!nonEmpty(issuer) || !nonEmpty(clientId) || !nonEmpty(scope))
    return undefined;
  try {
    const url = new URL(issuer);
    if (url.protocol !== 'https:' || url.username || url.password)
      return undefined;
  } catch {
    return undefined;
  }
  return { mode: 'oidc', locale: data.locale, issuer, clientId, scope };
}
