const MAX_HREF_LENGTH = 2048;
// Control characters and whitespace never belong in a link that comes from another system.
const FORBIDDEN = /[\u0000- \u007f-\u009f]/;

/**
 * Returns `value` unchanged when it is an absolute `http:` or `https:` URL
 * without credentials (at most 2048 characters), otherwise `undefined`. The
 * server and the browser part use this same rule.
 */
export function safeTicketHref(value: unknown): string | undefined {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > MAX_HREF_LENGTH ||
    FORBIDDEN.test(value)
  )
    return undefined;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) return undefined;
    if (url.username || url.password) return undefined;
    return value;
  } catch {
    return undefined;
  }
}
