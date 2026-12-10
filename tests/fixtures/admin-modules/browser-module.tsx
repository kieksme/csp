import { useEffect, useState } from 'react';
import type {
  AdminBrowserContext,
  AdminBrowserPlugin,
  Catalogs,
} from '@kieksme/csp-sdk';

// Shape of a `csp-plugin-admin-*` package: its `./browser` export is the admin part.
export const MARKER = 'csp-admin-fixture-browser';

const messages: Catalogs = {
  'de-Sie': {
    'fixture-browser.nav': 'Browser-Modul',
    'fixture-browser.loading': 'Daten werden geladen …',
    'fixture-browser.error': 'Die Daten konnten nicht geladen werden.',
    'fixture-browser.hello': 'Angemeldet als {name} (synthetische Daten)',
  },
  'de-Du': {
    'fixture-browser.nav': 'Browser-Modul',
    'fixture-browser.loading': 'Daten werden geladen …',
    'fixture-browser.error': 'Die Daten konnten nicht geladen werden.',
    'fixture-browser.hello': 'Angemeldet als {name} (synthetische Daten)',
  },
  en: {
    'fixture-browser.nav': 'Browser module',
    'fixture-browser.loading': 'Loading data …',
    'fixture-browser.error': 'The data could not be loaded.',
    'fixture-browser.hello': 'Signed in as {name} (synthetic data)',
  },
};

function Items({ api, identity, t }: AdminBrowserContext) {
  const [items, setItems] = useState<string[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<{ items: string[] }>('/fixture-browser/items', {
      signal: controller.signal,
    }).then(
      (data) => setItems(data.items),
      () => !controller.signal.aborted && setFailed(true),
    );
    return () => controller.abort();
  }, [api]);
  return (
    <div data-fixture={MARKER}>
      <p>{t('fixture-browser.hello', { name: identity.name })}</p>
      {failed ? (
        <p role="alert">{t('fixture-browser.error')}</p>
      ) : items ? (
        <ul>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : (
        <p role="status">{t('fixture-browser.loading')}</p>
      )}
    </div>
  );
}

export default {
  id: 'fixture-browser',
  sdkVersion: '^1.1.0',
  module: 'fixture-browser',
  messages,
  sections: [
    {
      id: 'fixture-browser',
      label: 'fixture-browser.nav',
      order: 20,
      component: Items,
    },
  ],
} satisfies AdminBrowserPlugin;
