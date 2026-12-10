import AxeBuilder from '@axe-core/playwright';
import { createHash, randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';

const DEMO = 'http://127.0.0.1:3017';
const OIDC = 'http://127.0.0.1:3019';
const IDP = 'https://idp.example.invalid';
const CLIENT_ID = 'admin-spa';

async function storage(page: Page) {
  return page.evaluate(() => ({
    local: JSON.stringify({ ...localStorage }),
    session: JSON.stringify({ ...sessionStorage }),
  }));
}

test.describe('demo sign-in', () => {
  test('signs in, navigates by keyboard and signs out', async ({
    page,
  }, info) => {
    await page.goto(`${DEMO}/admin`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Anmeldung',
    );
    await expect(page.getByText('Demo-Modus:')).toBeVisible();
    await expect(page.locator('input')).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.getByRole('button', { name: /Demo/ }).click();
    const account = page.locator('.account-trigger');
    await expect(account).toContainText('Demo-Administrator (synthetisch)');
    await expect(account).toContainText('Demo');
    const nav = page.getByRole('navigation');
    await expect(nav.getByRole('link', { name: 'Start' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByText('Noch keine Module installiert')).toBeVisible();
    expect((await storage(page)).local).toBe('{}');
    expect((await storage(page)).session).not.toContain('csp-demo-admin');
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    if (info.project.name === 'mobile')
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth,
        ),
      ).toBe(true);

    // Unknown path inside the SPA.
    await page.goto(`${DEMO}/admin/gibt-es-nicht`);
    await page.getByRole('button', { name: /Demo/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Seite nicht gefunden' }),
    ).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Start' })).not.toHaveAttribute(
      'aria-current',
      'page',
    );
    await page
      .getByRole('main')
      .getByRole('link', { name: 'Zurück zu Start' })
      .click();
    await expect(page).toHaveURL(`${DEMO}/admin/`);
    await expect(page.getByRole('heading', { name: 'Start' })).toBeFocused();

    // Account menu by keyboard.
    await account.focus();
    await page.keyboard.press('Enter');
    const signOut = page.getByRole('button', { name: 'Abmelden' });
    await expect(signOut).toBeVisible();
    await expect(signOut).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(signOut).toBeHidden();
    await expect(account).toBeFocused();
    await page.keyboard.press('Space');
    await expect(signOut).toBeVisible();
    await signOut.click();
    await expect(
      page.getByRole('heading', { name: 'Anmeldung' }),
    ).toBeVisible();
    expect((await storage(page)).local).toBe('{}');
  });

  test('has no inline script or style and a strict CSP', async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (m) => {
      if (m.text().includes('Content Security Policy'))
        violations.push(m.text());
    });
    const response = await page.goto(`${DEMO}/admin/`);
    expect(response?.headers()['content-security-policy']).toContain(
      "script-src 'self'",
    );
    await page.getByRole('button', { name: /Demo/ }).click();
    await expect(page.getByRole('navigation')).toBeVisible();
    expect(await page.locator('[style]').count()).toBe(0);
    expect(violations).toEqual([]);
  });
});

type Identity = { subject: string; name: string; roles: string[] };
const ADA: Identity = {
  subject: 'ada',
  name: 'Ada Example',
  roles: ['portal-admin'],
};
const GUEST: Identity = { subject: 'guest', name: 'Guest Example', roles: [] };

/**
 * Mock identity provider behind page.route: discovery, authorize (redirects
 * back with a code), token (checks PKCE, tokens signed by the fixture server)
 * and end_session. Records what it saw.
 */
async function mockIdp(page: Page, identity: Identity) {
  const seen = { logout: [] as string[], tokens: [] as string[] };
  const codes = new Map<string, { challenge: string; nonce: string }>();
  const cors = {
    'access-control-allow-origin': OIDC,
    'access-control-allow-headers': '*',
  };
  await page.route(`${IDP}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === '/.well-known/openid-configuration')
      return route.fulfill({
        headers: cors,
        json: {
          issuer: IDP,
          authorization_endpoint: `${IDP}/authorize`,
          token_endpoint: `${IDP}/token`,
          end_session_endpoint: `${IDP}/logout`,
          jwks_uri: `${IDP}/keys`,
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
        },
      });
    if (url.pathname === '/authorize') {
      const q = url.searchParams;
      expect(q.get('response_type')).toBe('code');
      expect(q.get('code_challenge_method')).toBe('S256');
      expect(q.get('client_id')).toBe(CLIENT_ID);
      expect(q.get('scope')).toBe('openid profile');
      const code = randomUUID();
      codes.set(code, {
        challenge: q.get('code_challenge')!,
        nonce: q.get('nonce')!,
      });
      return route.fulfill({
        status: 302,
        headers: {
          location: `${q.get('redirect_uri')}?code=${code}&state=${q.get('state')}`,
        },
      });
    }
    if (url.pathname === '/token') {
      const body = new URLSearchParams(request.postData() ?? '');
      const entry = codes.get(body.get('code') ?? '');
      const verifier = createHash('sha256')
        .update(body.get('code_verifier') ?? '')
        .digest('base64url');
      if (!entry || entry.challenge !== verifier)
        return route.fulfill({
          status: 400,
          headers: cors,
          json: { error: 'invalid_grant' },
        });
      const tokens = await fetch(`${OIDC}/__fixture/tokens`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...identity, nonce: entry.nonce }),
      }).then((r) => r.json());
      seen.tokens.push(tokens.access_token, tokens.refresh_token);
      return route.fulfill({ headers: cors, json: tokens });
    }
    if (url.pathname === '/logout') {
      seen.logout.push(url.search);
      return route.fulfill({
        status: 302,
        headers: {
          location: url.searchParams.get('post_logout_redirect_uri') ?? '/',
        },
      });
    }
    return route.fulfill({ status: 404, headers: cors });
  });
  return seen;
}

test.describe('OIDC sign-in against a mock identity provider', () => {
  test('signs in with PKCE, keeps tokens out of storage and signs out at the IdP', async ({
    page,
  }) => {
    const seen = await mockIdp(page, ADA);
    await page.goto(`${OIDC}/admin/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    await expect(page.getByText('Demo', { exact: false })).toHaveCount(0);
    await expect(page.locator('input')).toHaveCount(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    const callback = page.waitForURL(/\/admin\/callback\?code=/);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await callback;
    await expect(page.locator('.account-trigger')).toContainText('Ada Example');
    await expect(page).toHaveURL(`${OIDC}/admin/`);
    await expect(
      page.getByRole('navigation').getByRole('link', { name: 'Home' }),
    ).toHaveAttribute('aria-current', 'page');
    expect(page.url()).not.toMatch(/code=|state=/);

    const { local, session } = await storage(page);
    expect(local).toBe('{}');
    expect(seen.tokens).toHaveLength(2);
    for (const token of seen.tokens) {
      expect(local).not.toContain(token);
      expect(session).not.toContain(token);
    }
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

    await page.locator('.account-trigger').click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    expect(seen.logout).toHaveLength(1);
    expect(seen.logout[0]).toContain('id_token_hint=');
    expect(seen.logout[0]).toContain(encodeURIComponent(`${OIDC}/admin/`));
    expect((await storage(page)).local).toBe('{}');
  });

  test('shows the 403 state without navigation for an identity without the role', async ({
    page,
  }) => {
    await mockIdp(page, GUEST);
    await page.goto(`${OIDC}/admin/`);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'No access',
    );
    await expect(
      page.getByText('You do not have access to this area.'),
    ).toBeVisible();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  test('shows the unreachable state when discovery fails, then recovers', async ({
    page,
  }) => {
    await mockIdp(page, ADA);
    let fail = true;
    await page.route(`${IDP}/.well-known/openid-configuration`, (route) =>
      fail ? route.abort() : route.fallback(),
    );
    await page.goto(`${OIDC}/admin/`);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Sign-in service unreachable',
    );
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.account-trigger')).toContainText('Ada Example');
  });

  test('shows the failed state for an error response at the callback', async ({
    page,
  }) => {
    await mockIdp(page, ADA);
    await page.goto(`${OIDC}/admin/callback?error=access_denied&state=unknown`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Sign-in failed',
    );
    await expect(page).toHaveURL(`${OIDC}/admin/`);
    await expect(
      page.getByRole('button', { name: 'Sign in again' }),
    ).toBeVisible();
  });
});
