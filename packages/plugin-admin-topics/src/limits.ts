// Fixed limits of the classification run; deliberately not configurable.
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
const MINUTE_MS = 60_000;

/** A topic enters the trend when it reaches this count in one of the two windows. */
export const MIN_COUNT = 3;
export const MAX_TOPICS = 50;
export const MAX_NEW_TOPICS_PER_RUN = 5;
export const MAX_TOPIC_CHARS = 40;

/** Only conversations that started within this period are classified. */
export const LOOKBACK_MS = 48 * HOUR_MS;
/** A conversation counts as finished after this much quiet time. */
export const SETTLE_MS = 5 * MINUTE_MS;
export const PAGE_SIZE = 100;
export const MAX_CONVERSATIONS_PER_RUN = 200;
export const BATCH_SIZE = 10;
export const MAX_CONCURRENT_CALLS = 2;

export const MAX_MESSAGES = 5;
export const MESSAGE_CHARS = 300;
export const CONVERSATION_CHARS = 1000;
export const MAX_OUTPUT_TOKENS = 600;
export const CALL_TIMEOUT_MS = 30_000;
/** Conservative token estimate: characters divided by this, rounded up. */
export const CHARS_PER_TOKEN = 3;

export const BREAKER_FAILURES = 3;
export const BREAKER_OPEN_MS = 15 * MINUTE_MS;

export const FIRST_RUN_DELAY_MS = 5000;
export const PURGE_INTERVAL_MS = HOUR_MS;
export const SHUTDOWN_WAIT_MS = 5000;
/** Retention of `admin-chats` when it offers no reader. */
export const DEFAULT_RETENTION_DAYS = 30;
export const USAGE_RETENTION_DAYS = 35;
