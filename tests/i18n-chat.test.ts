import { describe, expect, it } from 'vitest';
import {
  LOCALES,
  messageParams,
  type Source,
} from '../packages/sdk/src/index.js';
import {
  chatMessages,
  chatTranslator,
} from '../packages/plugin-chat/src/messages.js';
import {
  chatContext,
  relevantStatus,
  servicePrompt,
} from '../packages/plugin-chat/src/context.js';
import { answerParts } from '../packages/plugin-chat/src/answer.js';

describe('chat catalog', () => {
  const keys = Object.keys(chatMessages['de-Sie']);
  it.each(LOCALES)('%s defines exactly the same keys', (locale) => {
    expect(Object.keys(chatMessages[locale]).sort()).toEqual([...keys].sort());
  });
  it('has non-empty messages with matching placeholders in every locale', () => {
    for (const key of keys) {
      const expected = messageParams(chatMessages['de-Sie'][key]);
      for (const locale of LOCALES) {
        const message = chatMessages[locale][key];
        expect(message.trim(), `${locale} ${key}`).not.toBe('');
        expect(messageParams(message), `${locale} ${key}`).toEqual(expected);
      }
    }
  });
  it.each(LOCALES)('%s shows the source count in the label', (locale) => {
    expect(
      chatTranslator(locale).t('chat.sources.label', { count: 3 }),
    ).toContain('(3)');
  });
  it('namespaces every key under chat.', () => {
    expect(keys.every((k) => k.startsWith('chat.'))).toBe(true);
  });
});

describe('system prompt register and language', () => {
  const context = chatContext([], Date.parse('2026-10-06T08:00:00Z'));
  const prompt = (locale: 'de-Sie' | 'de-Du' | 'en') =>
    servicePrompt('Acme', '+49 000 000000', context, [], { locale });
  it('addresses de-Sie formally', () => {
    expect(prompt('de-Sie')).toContain('Sie-Anrede');
    expect(prompt('de-Sie')).toContain(
      'Sie sind der digitale Service-Assistent',
    );
  });
  it('addresses de-Du informally without any Sie-Anrede instruction', () => {
    const p = prompt('de-Du');
    expect(p).toContain('Du-Anrede (duzen)');
    expect(p).not.toContain('Sie-Anrede');
    expect(p).toContain('Du bist der digitale Service-Assistent');
  });
  it('answers in English for en', () => {
    const p = prompt('en');
    expect(p).toContain('You are the digital service assistant of "Acme"');
    expect(p).not.toContain('Sie-Anrede');
    expect(p).not.toContain('duzen');
  });
  it('quotes the ticket source and phone in every locale', () => {
    const sources: Source[] = [
      { id: 'ticket:1', title: 'Support', text: '', href: 'https://x.test/' },
    ];
    for (const locale of LOCALES) {
      const p = servicePrompt('Acme', '+49 1', context, sources, { locale });
      expect(p).toContain('[ticket:1]');
      expect(p).toContain('"+49 1"');
    }
  });
});

describe('locale-aware helpers', () => {
  it('recognises English status overview questions', () => {
    const status = {
      monitors: [{ id: '1', name: 'Mail', status: 'up' as const }],
    };
    expect(relevantStatus(status, 'system status overview', 'en')).toBe(status);
    expect(relevantStatus(status, 'systemstatus übersicht', 'de-Du')).toBe(
      status,
    );
    expect(relevantStatus(status, 'systemstatus übersicht', 'en')).toEqual({
      monitors: [],
    });
  });
  it('labels ticket sources and stale markers per locale', () => {
    const sources = [
      { id: 'ticket:1', title: 'Support', stale: true, href: '#faq' },
    ];
    const label = (locale: 'de-Sie' | 'de-Du' | 'en') =>
      answerParts('[ticket:1]', sources, false, chatTranslator(locale).t)[0]
        .text;
    expect(label('de-Sie')).toBe('Support-Ticket erstellen (veraltet)');
    expect(label('en')).toBe('Create support ticket (outdated)');
  });
  it('formats the next shift hint in the configured locale', () => {
    const sources: Source[] = [
      {
        id: 'schedule',
        kind: 'schedule',
        title: 'Schedule',
        text: JSON.stringify({
          timezone: 'Europe/Berlin',
          shifts: [
            {
              userId: 'u',
              name: 'Lena',
              start: '2026-10-07T08:00:00+02:00',
              end: '2026-10-07T16:00:00+02:00',
            },
          ],
        }),
      },
    ];
    const now = Date.parse('2026-10-06T06:00:00Z');
    expect(chatContext(sources, now, '', { locale: 'en' }).nextShift).toContain(
      'tomorrow',
    );
    expect(
      chatContext(sources, now, '', { locale: 'de-Du' }).nextShift,
    ).toContain('für dich da');
  });
});
