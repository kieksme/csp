import type {
  AdminChatsReaderV1,
  ChatCompletionInput,
  Locale,
} from '@kieksme/csp-sdk';
import { DAY_MS, DEFAULT_RETENTION_DAYS, HOUR_MS } from './limits.js';

type Language = 'de' | 'en';
// Synthetic demo topics: keyword (matched by the fake model), label and text per language,
// number of conversations in the last 24 hours and in the 24 hours before.
const TOPICS: {
  keyword: Record<Language, string>;
  label: Record<Language, string>;
  text: Record<Language, string>;
  current: number;
  previous: number;
}[] = [
  {
    keyword: { de: 'vpn', en: 'vpn' },
    label: { de: 'VPN-Zugang', en: 'VPN access' },
    text: {
      de: 'Synthetische Beispielfrage: Der VPN-Zugang funktioniert nicht.',
      en: 'Synthetic sample question: The VPN access does not work.',
    },
    current: 7,
    previous: 4,
  },
  {
    keyword: { de: 'passwort', en: 'password' },
    label: { de: 'Passwort zurücksetzen', en: 'Password reset' },
    text: {
      de: 'Synthetische Beispielfrage: Passwort zurücksetzen, aber wie?',
      en: 'Synthetic sample question: How do I do a password reset?',
    },
    current: 3,
    previous: 6,
  },
  {
    keyword: { de: 'drucker', en: 'printer' },
    label: { de: 'Druckerstörung', en: 'Printer fault' },
    text: {
      de: 'Synthetische Beispielfrage: Der Drucker im Büro meldet einen Fehler.',
      en: 'Synthetic sample question: The office printer reports an error.',
    },
    current: 0,
    previous: 4,
  },
  {
    keyword: { de: 'ausfall', en: 'outage' },
    label: { de: 'Ausfall Cloud-Dienst', en: 'Cloud service outage' },
    text: {
      de: 'Synthetische Beispielfrage: Gibt es einen Ausfall des Cloud-Dienstes?',
      en: 'Synthetic sample question: Is there an outage of the cloud service?',
    },
    current: 5,
    previous: 0,
  },
  {
    keyword: { de: 'rechnung', en: 'invoice' },
    label: { de: 'Rechnungsfrage', en: 'Invoice question' },
    text: {
      de: 'Synthetische Beispielfrage: Frage zu einer Rechnung.',
      en: 'Synthetic sample question: A question about an invoice.',
    },
    current: 2,
    previous: 1,
  },
  {
    keyword: { de: '', en: '' },
    label: { de: '', en: '' },
    text: {
      de: 'Synthetische Beispielfrage ohne klares Thema.',
      en: 'Synthetic sample question without a clear subject.',
    },
    current: 1,
    previous: 0,
  },
];
const SPACING_MS = 2.5 * HOUR_MS;
const language = (locale: Locale): Language => (locale === 'en' ? 'en' : 'de');
const uuid = (n: number) =>
  `00000000-0000-4000-8000-${(0x300000000000 + n).toString(16)}`;

type Conversation = Awaited<
  ReturnType<AdminChatsReaderV1['listForClassification']>
>['items'][number];

/**
 * Synthetic conversations relative to `now`, offered like the `chats` service.
 * Clearly artificial text, no real data.
 */
export function demoSource(now: number, locale: Locale): AdminChatsReaderV1 {
  const lang = language(locale);
  const all: Conversation[] = [];
  for (const topic of TOPICS)
    for (const [count, base] of [
      [topic.current, HOUR_MS],
      [topic.previous, DAY_MS + HOUR_MS],
    ] as const)
      for (let i = 0; i < count; i++) {
        const startedAt = now - base - i * SPACING_MS - all.length * 60_000;
        all.push({
          id: uuid(all.length + 1),
          startedAt,
          lastActivityAt: startedAt + 4 * 60_000,
          userMessages: [topic.text[lang]],
        });
      }
  all.sort(
    (a, b) => a.lastActivityAt - b.lastActivityAt || (a.id < b.id ? -1 : 1),
  );
  return {
    version: 1,
    contentStored: true,
    retentionDays: DEFAULT_RETENTION_DAYS,
    async listForClassification(query) {
      const items = all
        .filter(
          (c) =>
            c.lastActivityAt >= query.lastActivityFrom &&
            c.lastActivityAt <= query.lastActivityTo &&
            (!query.after ||
              c.lastActivityAt > query.after.at ||
              (c.lastActivityAt === query.after.at && c.id > query.after.id)),
        )
        .slice(0, query.limit);
      const last = items.at(-1);
      return {
        items,
        next:
          last && items.length === query.limit
            ? { at: last.lastActivityAt, id: last.id }
            : null,
      };
    },
  };
}

/**
 * Deterministic stand-in for the model in demo mode: matches keywords, never
 * touches the network and follows the same contract as `ChatEngine.complete`.
 */
export function createFakeModel(locale: Locale) {
  const lang = language(locale);
  return async ({
    messages,
  }: Pick<ChatCompletionInput, 'messages'>): Promise<string> => {
    const conversations = JSON.parse(messages.at(-1)!.content) as {
      id: number;
      messages: string[];
    }[];
    const results = conversations.map(({ id, messages: texts }) => {
      const text = texts.join(' ').toLowerCase();
      const hit = TOPICS.find(
        (t) => t.keyword[lang] && text.includes(t.keyword[lang]),
      );
      return { id, topic: hit ? hit.label[lang] : null };
    });
    return JSON.stringify({ results });
  };
}
