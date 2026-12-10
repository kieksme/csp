import { useEffect, useState } from 'react';
import type {
  AdminBrowserContext,
  AdminBrowserPlugin,
  Catalogs,
} from '@kieksme/csp-sdk';

// Shape of the `./admin` export of an existing plugin (`cspPlugin.admin`).
export const MARKER = 'csp-admin-fixture-part';

const messages: Catalogs = {
  'de-Sie': {
    'fixture-part.nav': 'Admin-Teil',
    'fixture-part.loading': 'Daten werden geladen …',
    'fixture-part.error': 'Die Daten konnten nicht geladen werden.',
    'fixture-part.hello': 'Angemeldet als {name} (synthetische Daten)',
  },
  'de-Du': {
    'fixture-part.nav': 'Admin-Teil',
    'fixture-part.loading': 'Daten werden geladen …',
    'fixture-part.error': 'Die Daten konnten nicht geladen werden.',
    'fixture-part.hello': 'Angemeldet als {name} (synthetische Daten)',
  },
  en: {
    'fixture-part.nav': 'Admin part',
    'fixture-part.loading': 'Loading data …',
    'fixture-part.error': 'The data could not be loaded.',
    'fixture-part.hello': 'Signed in as {name} (synthetic data)',
  },
};

function Items({ api, identity, t }: AdminBrowserContext) {
  const [items, setItems] = useState<string[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<{ items: string[] }>('/fixture-part/items', {
      signal: controller.signal,
    }).then(
      (data) => setItems(data.items),
      () => !controller.signal.aborted && setFailed(true),
    );
    return () => controller.abort();
  }, [api]);
  return (
    <div data-fixture={MARKER}>
      <p>{t('fixture-part.hello', { name: identity.name })}</p>
      {failed ? (
        <p role="alert">{t('fixture-part.error')}</p>
      ) : items ? (
        <ul>
          {items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : (
        <p role="status">{t('fixture-part.loading')}</p>
      )}
    </div>
  );
}

export default {
  id: 'fixture-part',
  sdkVersion: '^1.1.0',
  module: 'fixture-part',
  messages,
  sections: [
    {
      id: 'fixture-part',
      label: 'fixture-part.nav',
      order: 10,
      component: Items,
    },
  ],
} satisfies AdminBrowserPlugin;
