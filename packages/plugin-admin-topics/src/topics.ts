import { MAX_TOPIC_CHARS } from './limits.js';

/** A new topic must match this; no line breaks, URLs, `@` or markup. */
export const NEW_TOPIC = /^[\p{L}\p{N}][\p{L}\p{N} &/.,'+-]{0,39}$/u;
const EDGE = /^[\p{P}\s]+|[\p{P}\s]+$/gu;

/** NFKC, collapsed white space, punctuation at the edges removed, at most 40 characters. */
export function cleanLabel(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/\s+/g, ' ')
    .replace(EDGE, '')
    .slice(0, MAX_TOPIC_CHARS)
    .replace(EDGE, '');
}
/** Unique key of a topic: the cleaned label in lower case, so spelling variants merge. */
export const topicKey = (label: string) =>
  label.toLowerCase().slice(0, MAX_TOPIC_CHARS);
