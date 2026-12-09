import { describe, expect, it } from 'vitest';
import { LOCALES, messageParams, type Catalogs } from '@kieksme/csp-sdk';
import { signl4Messages } from '../packages/plugin-signl4/src/messages';
import { kumaMessages } from '../packages/plugin-kuma/src/messages';
import { datadogMessages } from '../packages/plugin-datadog/src/messages';

const catalogs: Record<string, Catalogs> = {
  signl4: signl4Messages,
  kuma: kumaMessages,
  datadog: datadogMessages,
};

describe.each(Object.entries(catalogs))('%s messages', (id, catalog) => {
  const reference = Object.keys(catalog['de-Sie']).sort();
  it.each(LOCALES)('%s has the same keys as de-Sie', (locale) => {
    expect(Object.keys(catalog[locale]).sort()).toEqual(reference);
  });
  it.each(LOCALES)('%s has namespaced, non-empty messages', (locale) => {
    for (const [key, value] of Object.entries(catalog[locale])) {
      expect(key.startsWith(id + '.')).toBe(true);
      expect(value.trim(), key).not.toBe('');
    }
  });
  it.each(LOCALES)('%s keeps the placeholders of de-Sie', (locale) => {
    for (const key of reference)
      expect(messageParams(catalog[locale][key]), key).toEqual(
        messageParams(catalog['de-Sie'][key]),
      );
  });
});
