import { describe, expect, it } from 'vitest';
import {
  LOCALES,
  createPortalTranslator,
  createTranslator,
  defineMessages,
  htmlLang,
  intlLocale,
  messageParams,
  nextShiftLabel,
  resolveLocale,
  sdkMessages,
  type Catalogs,
} from '../packages/sdk/src/index.js';
import { coreMessages } from '../packages/core/src/messages.js';
import { contentMessages } from '../packages/plugin-content/src/messages.js';
import { adminMessages } from '../packages/plugin-admin/src/messages.js';
import { adminChatsMessages } from '../packages/plugin-admin-chats/src/messages.js';
import { adminTicketsMessages } from '../packages/plugin-admin-tickets/src/messages.js';
import { adminTicketsUiMessages } from '../packages/plugin-admin-tickets/src/ui-messages.js';
import { adminTopicsMessages } from '../packages/plugin-admin-topics/src/messages.js';
import { contactMessages } from '../packages/plugin-contact/src/messages.js';
import { resolveContent } from '../packages/plugin-content/src/resolve.js';
import { publicConfig } from '../packages/core/src/config.js';

export const catalogs: Record<string, Catalogs> = {
  sdk: sdkMessages,
  core: coreMessages,
  content: contentMessages,
  contact: contactMessages,
  admin: adminMessages,
  'admin-chats': adminChatsMessages,
  'admin-tickets': adminTicketsMessages,
  'admin-tickets-ui': adminTicketsUiMessages,
  'admin-topics': adminTopicsMessages,
};

/** Every key exists in every locale with the same placeholders and non-empty text. */
export function expectComplete(name: string, c: Catalogs) {
  const reference = Object.keys(c['de-Sie']).sort();
  for (const locale of LOCALES) {
    expect(Object.keys(c[locale]).sort(), `${name} ${locale} keys`).toEqual(
      reference,
    );
    for (const key of reference) {
      const text = c[locale][key];
      expect(text.trim(), `${name} ${locale} ${key} empty`).not.toBe('');
      expect(messageParams(text), `${name} ${locale} ${key} params`).toEqual(
        messageParams(c['de-Sie'][key]),
      );
    }
  }
}

describe('locale helpers', () => {
  it('maps register to language tags', () => {
    expect(LOCALES).toEqual(['de-Sie', 'de-Du', 'en']);
    expect(htmlLang('de-Sie')).toBe('de');
    expect(htmlLang('de-Du')).toBe('de');
    expect(htmlLang('en')).toBe('en');
    expect(intlLocale('de-Du')).toBe('de-DE');
    expect(intlLocale('en')).toBe('en-GB');
  });
  it('falls back to de-Sie for unknown values', () => {
    expect(resolveLocale('fr')).toBe('de-Sie');
    expect(resolveLocale(undefined)).toBe('de-Sie');
    expect(resolveLocale('en')).toBe('en');
  });
});

describe('translator', () => {
  const c = defineMessages({
    'de-Sie': { 'x.a': 'Hallo {name}', 'x.only': 'nur de' },
    'de-Du': { 'x.a': 'Hallo {name}' },
    en: { 'x.a': 'Hello {name}' },
  });
  it('interpolates, falls back to de-Sie, then to the key', () => {
    expect(createTranslator('en', [c]).t('x.a', { name: 'Ada' })).toBe(
      'Hello Ada',
    );
    expect(createTranslator('en', [c]).t('x.only')).toBe('nur de');
    expect(createTranslator('en', [c]).t('plain text')).toBe('plain text');
    expect(createTranslator('en', [c]).has('x.only')).toBe(false);
  });
  it('defaults {brand} to the instance name', () => {
    const { t } = createPortalTranslator({ locale: 'en', name: 'Acme' }, [
      coreMessages,
    ]);
    expect(t('core.default.contactLabel')).toBe('Acme support hotline');
  });
});

describe('catalogs', () => {
  for (const [name, c] of Object.entries(catalogs))
    it(`${name} is complete in all locales`, () => expectComplete(name, c));
  it('de-Du addresses informally and de-Sie formally', () => {
    expect(coreMessages['de-Sie']['core.session.expired']).toContain('Ihre');
    expect(coreMessages['de-Du']['core.session.expired']).toContain('Deine');
  });
});

describe('instance defaults', () => {
  it('uses translated defaults and brand placeholders', () => {
    const c = publicConfig({ CSP_NAME: 'Thinkport' });
    expect(c.locale).toBe('de-Sie');
    expect(c.tagline).toBe('Ihr direkter Draht zum Thinkport Service-Team.');
    expect(c.phoneLabel).toBe('Thinkport Support-Hotline');
    const du = publicConfig({ CSP_NAME: 'Thinkport', CSP_LOCALE: 'de-Du' });
    expect(du.tagline).toBe('Dein direkter Draht zum Thinkport Service-Team.');
    const en = publicConfig({ CSP_NAME: 'Thinkport', CSP_LOCALE: 'en' });
    expect(en.tagline).toBe('Your direct line to the Thinkport service team.');
  });
  it('keeps explicit text as override', () => {
    expect(
      publicConfig({ CSP_NAME: 'X', CSP_TAGLINE: 'Eigener Text' }).tagline,
    ).toBe('Eigener Text');
  });
  it('rejects unknown locales', () => {
    expect(() => publicConfig({ CSP_LOCALE: 'fr' })).toThrow();
  });
});

describe('content resolution', () => {
  const content = {
    processes: [{ id: 'incident' }],
    tickets: [{ id: 'support', href: 'https://t.example/s' }],
    faq: [{ id: 'urgent' }],
  };
  it.each(LOCALES)('resolves ids from the catalog (%s)', (locale) => {
    const config = publicConfig({ CSP_NAME: 'Acme', CSP_LOCALE: locale });
    const { t } = createPortalTranslator(config, [contentMessages]);
    const r = resolveContent(content as never, config, t);
    expect(r.tickets[0].title).toContain('Acme');
    expect(r.faq[0].answer).toContain(config.phoneLabel);
    expect(r.processes[0].title).not.toBe('content.process.incident.title');
  });
  it('lets explicit text win and fails on unknown ids', () => {
    const config = publicConfig({});
    const { t } = createPortalTranslator(config, [contentMessages]);
    const r = resolveContent(
      { processes: [{ id: 'x', title: 'T', text: 'B' }], tickets: [], faq: [] },
      config,
      t,
    );
    expect(r.processes[0].title).toBe('T');
    expect(() =>
      resolveContent(
        { processes: [{ id: 'nope' }], tickets: [], faq: [] },
        config,
        t,
      ),
    ).toThrow(/Missing translation/);
  });
});

describe('shift label', () => {
  const start = '2030-01-02T09:00:00Z';
  const now = Date.parse('2030-01-01T10:00:00Z');
  it('is localised', () => {
    expect(nextShiftLabel(start, now, 'UTC', { locale: 'de-Sie' })).toBe(
      'Ab morgen um 9 Uhr sind wir wieder für Sie da.',
    );
    expect(nextShiftLabel(start, now, 'UTC', { locale: 'de-Du' })).toContain(
      'für dich da',
    );
    expect(nextShiftLabel(start, now, 'UTC', { locale: 'en' })).toContain(
      'tomorrow',
    );
  });
});
