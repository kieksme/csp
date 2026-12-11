import { safeTicketHref } from './href.js';
import { DAY_MS, type TicketRecord } from './store.js';

export const MAX_EXTERNAL_ID = 200;
export const MAX_TITLE = 200;
export const MAX_STATUS = 64;
export const MAX_FUTURE_MS = 5 * 60_000;
const INT32 = 2_147_483_647;
// NUL and other control characters never belong in a title or status line.
const CONTROL = /\s*[\u0000-\u001f\u007f-\u009f]+\s*/g;

/** A run of control characters (with the blanks around it) becomes one space; the text is trimmed. */
const tidy = (text: string) => text.replace(CONTROL, ' ').trim();
/** Cuts by code points so that a character is never split. */
const truncate = (text: string, max: number) =>
  text.length <= max ? text : [...text].slice(0, max).join('');

/**
 * Checks one event of a provider before it is stored. Returns `undefined` for
 * an invalid event (the caller drops it); only an unusable link is dropped
 * from an otherwise valid event.
 */
export function validateEvent(
  event: unknown,
  options: { source: string; now: number; retentionDays: number },
): TicketRecord | undefined {
  if (typeof event !== 'object' || event === null) return undefined;
  const e = event as Record<string, unknown>;
  const { externalId, createdAt, title, severity, status, href } = e;
  if (e.source !== options.source) return undefined;
  if (
    typeof externalId !== 'string' ||
    externalId.length < 1 ||
    externalId.length > MAX_EXTERNAL_ID ||
    externalId.includes('\u0000')
  )
    return undefined;
  if (
    typeof createdAt !== 'number' ||
    !Number.isFinite(createdAt) ||
    createdAt < options.now - options.retentionDays * DAY_MS ||
    createdAt > options.now + MAX_FUTURE_MS
  )
    return undefined;
  if (typeof title !== 'string') return undefined;
  const cleanTitle = truncate(tidy(title), MAX_TITLE);
  if (cleanTitle === '') return undefined;
  if (
    severity !== undefined &&
    (typeof severity !== 'number' ||
      !Number.isInteger(severity) ||
      Math.abs(severity) > INT32)
  )
    return undefined;
  let cleanStatus: string | undefined;
  if (status !== undefined) {
    if (typeof status !== 'string' || status.length > MAX_STATUS)
      return undefined;
    cleanStatus = tidy(status) || undefined;
  }
  const link = href === undefined ? undefined : safeTicketHref(href);
  return {
    source: options.source,
    externalId,
    createdAt: Math.floor(createdAt),
    title: cleanTitle,
    ...(severity !== undefined ? { severity } : {}),
    ...(cleanStatus !== undefined ? { status: cleanStatus } : {}),
    ...(link !== undefined ? { href: link } : {}),
  };
}
