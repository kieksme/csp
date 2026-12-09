/**
 * Instance-wide localisation. One build serves exactly one locale, chosen in
 * the portal profile (`locale`) or via `CSP_LOCALE`. There is no runtime switch.
 *
 * `de-Sie` and `de-Du` are both German; they differ only in register (formal
 * vs. informal address) and therefore ship as separate catalogs.
 */
export const LOCALES = ['de-Sie', 'de-Du', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'de-Sie';

/** Flat message catalog: `namespace.key` → template with `{param}` slots. */
export type Catalog = Record<string, string>;
/** A module's messages for every supported locale. */
export type Catalogs = Record<Locale, Catalog>;
export type MessageParams = Record<string, string | number>;
export type Translate = (key: string, params?: MessageParams) => string;

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
  );
}

/** Parses a configured locale; unknown or empty values fall back to the default. */
export function resolveLocale(value: unknown): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** Language subtag for `<html lang>`, the PWA manifest and `og:locale`. */
export function htmlLang(locale: Locale): 'de' | 'en' {
  return locale === 'en' ? 'en' : 'de';
}

/** BCP-47 tag for `Intl`/`toLocale*String`. */
export function intlLocale(locale: Locale): string {
  return locale === 'en' ? 'en-GB' : 'de-DE';
}

/** Open Graph locale (`og:locale`). */
export function ogLocale(locale: Locale): string {
  return locale === 'en' ? 'en_GB' : 'de_DE';
}

/** Identity helper that gives catalog files full type checking. */
export function defineMessages(catalogs: Catalogs): Catalogs {
  return catalogs;
}

export function formatMessage(template: string, params: MessageParams = {}) {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** Placeholder names used by a template, e.g. `{brand}` → `brand`. */
export function messageParams(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

export interface Translator {
  locale: Locale;
  t: Translate;
  /** True when a catalog defines the key for the active locale. */
  has: (key: string) => boolean;
}

/**
 * Merges module catalogs (later catalogs win) and returns a translator for one
 * locale. A missing key falls back to `de-Sie`, then to the key itself, so
 * strings that are not keys (legacy plain text) pass through unchanged.
 */
export function createTranslator(
  locale: Locale,
  catalogs: (Catalogs | undefined)[],
  defaults: MessageParams = {},
): Translator {
  const merged = (l: Locale): Catalog =>
    Object.assign({}, ...catalogs.filter(Boolean).map((c) => c![l] ?? {}));
  const active = merged(locale);
  const fallback = locale === DEFAULT_LOCALE ? active : merged(DEFAULT_LOCALE);
  return {
    locale,
    has: (key) => key in active,
    t: (key, params) => {
      const template = active[key] ?? fallback[key];
      return template === undefined
        ? key
        : formatMessage(template, { ...defaults, ...params });
    },
  };
}

/**
 * Translator for a whole portal: SDK + core + every plugin catalog, with
 * `{brand}` defaulting to the instance name.
 */
export function createPortalTranslator(
  config: { locale: Locale; name: string },
  catalogs: (Catalogs | undefined)[],
): Translator {
  return createTranslator(config.locale, catalogs, { brand: config.name });
}
