import { CONVERSATION_CHARS, MAX_MESSAGES, MESSAGE_CHARS } from './limits.js';

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
// Country code, check digits, then groups of four; every group holds a digit, so words stay.
const IBAN =
  /\b[A-Za-z]{2}\d{2}(?: ?(?=[A-Za-z0-9]{0,3}\d)[A-Za-z0-9]{4}){2,7}(?: ?(?=[A-Za-z0-9]{0,2}\d)[A-Za-z0-9]{1,3})?\b/g;
const IPV4 =
  /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
// 13 to 19 digits, optionally in groups separated by a space or hyphen.
const CARD = /(?<![\d])\d(?:[ -]?\d){12,18}(?![\d])/g;
// Candidate runs of digits with phone separators; only runs of 7 or more digits count.
const PHONE = /(?<![\w@])\+?\(?\d[\d ()/-]{5,}\d(?!\w)/g;

const digits = (text: string) => text.replace(/\D/g, '').length;

/**
 * Replaces e-mail addresses, IBANs, IPv4 addresses, card-like digit runs and
 * phone numbers by placeholders. Names and postal addresses are not detected.
 */
export function maskText(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(IBAN, '[iban]')
    .replace(IPV4, '[ip]')
    .replace(CARD, '[card]')
    .replace(PHONE, (m) => (digits(m) >= 7 ? '[phone]' : m));
}

/**
 * What may leave the server for one conversation: user messages only, masked
 * first, then cut to 300 characters each, at most 5 messages and 1000
 * characters in total. Empty results are dropped.
 */
export function prepareMessages(userMessages: string[]): string[] {
  const out: string[] = [];
  let remaining = CONVERSATION_CHARS;
  for (const raw of userMessages.slice(0, MAX_MESSAGES)) {
    if (remaining <= 0) break;
    const text = maskText(raw.replaceAll('\u0000', ''))
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, Math.min(MESSAGE_CHARS, remaining));
    if (!text) continue;
    out.push(text);
    remaining -= text.length;
  }
  return out;
}
