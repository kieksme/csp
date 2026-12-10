import type { AdminBrowserPlugin } from '@kieksme/csp-sdk';

// The server module `fixture-missing` is never registered.
export const MARKER = 'csp-admin-fixture-unconfigured';

export default {
  id: 'fixture-unconfigured',
  sdkVersion: '^1.1.0',
  module: 'fixture-missing',
  sections: [
    {
      id: 'unconfigured',
      label: 'Nicht konfiguriert (Fixture)',
      order: 30,
      component: () => <p data-fixture={MARKER}>Never rendered</p>,
    },
  ],
} satisfies AdminBrowserPlugin;
