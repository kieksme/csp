import { afterEach, expect, it, vi } from 'vitest';
import { getAccount, publishAccount } from '../packages/sdk/src/account.js';
import { createRequire } from 'node:module';
import {
  AccountMenuPanel,
  initials,
} from '../packages/core/src/account-menu.js';
import { coreMessages } from '../packages/core/src/messages.js';
import {
  createPortalTranslator,
  type BrowserContext,
} from '../packages/sdk/src/index.js';
import { chatMessages } from '../packages/plugin-chat/src/messages.js';
import { supportSession } from '../packages/plugin-chat/src/support-session.js';
import { publicConfig } from '../packages/core/src/config.js';
afterEach(() => {
  publishAccount(null);
  vi.unstubAllGlobals();
});
it('publishes and clears the account', () => {
  expect(getAccount()).toBeNull();
  publishAccount({ name: 'Ada Lovelace' });
  expect(getAccount()?.name).toBe('Ada Lovelace');
  publishAccount(null);
  expect(getAccount()).toBeNull();
});
it('derives initials from first and last name', () => {
  expect(initials('Ada Lovelace')).toBe('AL');
  expect(initials('  ada   king  lovelace ')).toBe('AL');
  expect(initials('Ada')).toBe('A');
  expect(initials('')).toBe('?');
  expect(initials('Émile Zola')).toBe('ÉZ');
});
function sessionContext(logoutUrl?: string): BrowserContext {
  const base = publicConfig({});
  return {
    locale: base.locale,
    t: createPortalTranslator(base, [chatMessages]).t,
    config: {
      ...base,
      apiUrl: 'https://portal.example.org',
      chatSupport: {
        mode: 'teams',
        auth: 'session',
        tenantId: 't',
        clientId: 'c',
        scope: 's',
        logoutUrl,
      },
    },
    request: async () => Response.json({ name: 'Ada Lovelace' }),
  } as unknown as BrowserContext;
}
it('publishes the API-confirmed identity with a logout for session auth', async () => {
  const assign = vi.fn();
  vi.stubGlobal('window', { location: { assign } });
  const session = await supportSession(sessionContext('/oauth2/sign_out'));
  expect(getAccount()).toBeNull();
  await session.token();
  const account = getAccount();
  expect(account?.name).toBe('Ada Lovelace');
  await account?.logout?.();
  expect(assign).toHaveBeenCalledWith('/oauth2/sign_out');
  expect(getAccount()).toBeNull();
});
it('offers no logout without a configured logoutUrl', async () => {
  const session = await supportSession(sessionContext());
  await session.token();
  expect(getAccount()?.logout).toBeUndefined();
});

// react is a dependency of the core package only; resolve it from there so the
// component and the test share one React instance without a new root dependency.
const fromCore = createRequire(
  new URL('../packages/core/package.json', import.meta.url),
);
const { createElement } = fromCore('react') as typeof import('react');
const { renderToStaticMarkup } = fromCore(
  'react-dom/server',
) as typeof import('react-dom/server');

function renderPanel(
  locale: 'de-Du' | 'de-Sie' | 'en',
  props: { dark?: boolean; logout?: boolean },
) {
  const { t } = createPortalTranslator({ locale, name: 'Acme' }, [
    coreMessages,
  ]);
  return renderToStaticMarkup(
    createElement(AccountMenuPanel, {
      t,
      name: 'Ada Lovelace',
      dark: props.dark ?? false,
      onToggleTheme: () => {},
      onLogout: props.logout ? () => {} : undefined,
    }),
  );
}
it('shows theme switch and sign-out icon button side by side', () => {
  const html = renderPanel('de-Sie', { logout: true });
  expect(html).toContain('Ada Lovelace');
  const row = html.slice(html.indexOf('account-actions'));
  expect(row.indexOf('account-theme')).toBeGreaterThan(-1);
  expect(row.indexOf('account-logout')).toBeGreaterThan(
    row.indexOf('account-theme'),
  );
  expect(html).toContain('aria-label="Abmelden"');
  expect(html).toContain('title="Abmelden"');
  // Icon only: the visible text of the button is the SVG, never the word.
  expect(html).not.toMatch(/>\s*Abmelden\s*</);
  expect(html).toContain('<svg');
});
it('offers only the theme switch without a sign-out', () => {
  const html = renderPanel('de-Sie', {});
  expect(html).toContain('account-theme');
  expect(html).not.toContain('account-logout');
  expect(html).not.toContain('<svg');
});
it('labels the theme switch by the target theme', () => {
  expect(renderPanel('en', { dark: false })).toContain(
    'aria-label="Switch to dark theme"',
  );
  const dark = renderPanel('en', { dark: true });
  expect(dark).toContain('aria-label="Switch to light theme"');
  expect(dark).toContain('☀');
});
it('localises the sign-out label in every locale', () => {
  expect(renderPanel('de-Du', { logout: true })).toContain(
    'aria-label="Abmelden"',
  );
  expect(renderPanel('en', { logout: true })).toContain(
    'aria-label="Sign out"',
  );
});
