import { describe, expect, it } from 'vitest';
import { LOCALES, createTranslator, messageParams } from '@kieksme/csp-sdk';
import {
  mergeCatalogs,
  supportMessages,
} from '../packages/core/src/support/messages.js';
import { ChatError, requestNotice } from '../packages/core/src/support.js';

describe('support catalogs', () => {
  const keys = Object.keys(supportMessages['de-Sie']);
  it.each(LOCALES)('%s defines exactly the same keys', (locale) => {
    expect(Object.keys(supportMessages[locale]).sort()).toEqual(
      [...keys].sort(),
    );
  });
  it.each(LOCALES)('%s has no empty text and equal placeholders', (locale) => {
    for (const key of keys) {
      const text = supportMessages[locale][key];
      expect(text.trim(), key).not.toBe('');
      expect(messageParams(text), key).toEqual(
        messageParams(supportMessages['de-Sie'][key]),
      );
    }
  });
  it('uses informal address for de-Du and English for en', () => {
    expect(supportMessages['de-Du']['support.msg.taken']).toContain('Du ');
    expect(supportMessages.en['support.error.closed']).toBe(
      'Conversation already closed',
    );
  });
  it('translates ChatError keys and leaves plain text untouched', () => {
    const { t } = createTranslator('en', [supportMessages]);
    expect(t(new ChatError(404, 'support.error.notFound').message)).toBe(
      'Conversation not found',
    );
    expect(t('Plain text')).toBe('Plain text');
  });
  it('localizes request notices', () => {
    const c = { status: 'bot' } as Parameters<typeof requestNotice>[0];
    expect(requestNotice(c, createTranslator('en', [supportMessages]).t)).toBe(
      'The conversation was handed back to the digital assistant.',
    );
  });
  it('merges catalogs per locale', () => {
    const merged = mergeCatalogs(supportMessages, {
      'de-Sie': { a: '1' },
      'de-Du': { a: '2' },
      en: { a: '3' },
    });
    expect(merged.en.a).toBe('3');
    expect(merged.en['support.error.closed']).toBeDefined();
  });
});
