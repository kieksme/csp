import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

const DEMO = 'http://127.0.0.1:3001/admin/';
const OIDC = 'http://127.0.0.1:3019/admin/';
const IDP = 'http://127.0.0.1:3020';
const IDP_PUBLIC = 'https://idp.example.invalid';

const storage = (page: Page) =>
  page.evaluate(() => ({
    local: localStorage.length,
    session: JSON.stringify({ ...sessionStorage }),
  }));
const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

test.describe('demo sign-in', () => {
  test('signs in, shows the shell, works by keyboard and signs out', async ({
    page,
  }, info) => {
    const consoleMessages: string[] = [];
    page.on('console', (m) => consoleMessages.push(m.text()));
    const response = await page.goto(DEMO);
    expect(response?.headers()['content-security-policy']).toContain(
      "script-src 'self'",
    );
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Anmeldung',
    );
    const demoButton = page.getByRole('button', {
      name: 'Demo-Anmeldung (synthetisch)',
    });
    await expect(demoButton).toBeVisible();
    await expect(page.locator('input, textarea, form')).toHaveCount(0);
    await axe(page);

    await demoButton.click();
    const account = page.locator('.account-trigger');
    await expect(page.getByRole('banner')).toContainText('Administration');
    await expect(page.getByRole('banner')).toContainText(
      'Demo, synthetische Daten',
    );
    await expect(account).toContainText('Demo-Administrator (synthetisch)');
    const toggle = page.getByRole('button', { name: 'Navigation' });
    if (info.project.name === 'mobile') {
      // Below 768 px the navigation sits behind a menu button.
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByRole('link', { name: 'Startseite' })).toBeHidden();
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    } else await expect(toggle).toBeHidden();
    const home = page.getByRole('navigation').getByRole('link', {
      name: 'Startseite',
    });
    await expect(home).toHaveAttribute('aria-current', 'page');
    // The demo instance carries the admin part of Kuma: one section, no empty state.
    await expect(
      page.getByRole('navigation').getByRole('link', { name: 'Status' }),
    ).toBeVisible();
    await expect(
      page.getByText('Wählen Sie einen Bereich in der Navigation.'),
    ).toBeVisible();
    await expect(page.getByText('Noch keine Module installiert')).toBeHidden();
    expect((await storage(page)).local).toBe(0);
    expect((await storage(page)).session).not.toContain('csp-demo-admin');
    await axe(page);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
    ).toBe(true);

    // Account menu by keyboard.
    await account.focus();
    await page.keyboard.press('Enter');
    const signOut = page.getByRole('button', { name: 'Abmelden' });
    await expect(signOut).toBeVisible();
    await expect(page.locator('#account-menu')).toContainText('demo');
    await page.keyboard.press('Escape');
    await expect(signOut).toBeHidden();
    await expect(account).toBeFocused();
    await page.keyboard.press('Space');
    await expect(signOut).toBeVisible();
    await page.mouse.click(1, 1);
    await expect(signOut).toBeHidden();

    // Unknown path inside the SPA.
    await page.goto(`${DEMO}gibts-nicht`);
    await page.getByRole('button', { name: /Demo-Anmeldung/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Seite nicht gefunden' }),
    ).toBeVisible();
    await page
      .getByRole('main')
      .getByRole('link', { name: 'Zur Startseite' })
      .click();
    await expect(page).toHaveURL(DEMO);

    await account.click();
    await page.getByRole('button', { name: 'Abmelden' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Anmeldung',
    );
    expect((await storage(page)).local).toBe(0);
    expect(
      consoleMessages.filter((m) => m.includes('Content Security Policy')),
    ).toEqual([]);
    expect(await page.locator('[style]').count()).toBe(0);
  });
});

/** Steers the mock IdP (Node side) and what it saw. */
const idp = {
  control: (body: Record<string, unknown>) =>
    fetch(`${IDP}/__control`, {
      method: 'POST',
      body: JSON.stringify(body),
    }).then((r) => r.json()),
  seen: () => fetch(`${IDP}/__control`).then((r) => r.json()),
};

/** The browser asks the synthetic public host; this hands it to the mock IdP. */
async function routeIdp(page: Page) {
  await page.route(`${IDP_PUBLIC}/**`, async (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
        },
      });
    const response = await route.fetch({
      url: route.request().url().replace(IDP_PUBLIC, IDP),
      maxRedirects: 0,
    });
    await route.fulfill({ response });
  });
}

test.describe('OIDC sign-in against a mock identity provider', () => {
  test.beforeEach(async ({ page }) => {
    await idp.control({ reset: true });
    await routeIdp(page);
  });

  test('signs in with PKCE, survives a reload and signs out at the IdP', async ({
    page,
  }) => {
    await page.goto(OIDC);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    await expect(page.locator('input, textarea, form')).toHaveCount(0);
    await expect(page.getByText(/demo/i)).toHaveCount(0);
    await axe(page);

    const callback = page.waitForURL(/\/admin\/auth\/callback\?code=/);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await callback;
    await expect(page.locator('.account-trigger')).toContainText('Ada Example');
    await expect(page).toHaveURL(OIDC);
    expect(page.url()).not.toMatch(/code=|state=/);
    await expect(page.getByRole('banner')).toContainText('Example Portal');
    await expect(page).toHaveTitle('Example Portal – Administration');
    const toggle = page.getByRole('button', { name: 'Navigation' });
    if (await toggle.isVisible()) await toggle.click();
    await expect(
      page.getByRole('navigation').getByRole('link', { name: 'Home' }),
    ).toHaveAttribute('aria-current', 'page');
    const authorize = new URLSearchParams((await idp.seen()).authorize[0]);
    expect(authorize.get('response_type')).toBe('code');
    expect(authorize.get('code_challenge_method')).toBe('S256');
    expect(authorize.get('redirect_uri')).toBe(`${OIDC}auth/callback`);
    expect((await storage(page)).local).toBe(0);
    await axe(page);

    // Tokens live in sessionStorage: a reload keeps the session.
    await page.reload();
    await expect(page.locator('.account-trigger')).toContainText('Ada Example');

    await page.locator('.account-trigger').click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');
    const { logout } = await idp.seen();
    expect(logout).toHaveLength(1);
    expect(logout[0]).toContain('id_token_hint=');
    expect(logout[0]).toContain(encodeURIComponent(OIDC));
    expect((await storage(page)).local).toBe(0);
  });

  test('shows "No access" without navigation for an identity without the role', async ({
    page,
  }) => {
    await idp.control({ identity: 'guest' });
    await page.goto(OIDC);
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

  test('shows "Sign-in failed" for an error response of the IdP', async ({
    page,
  }) => {
    await idp.control({ authorizeError: true });
    await page.goto(OIDC);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Sign-in failed',
    );
    await expect(page).toHaveURL(OIDC);
    await expect(
      page.getByRole('button', { name: 'Sign in again' }),
    ).toBeVisible();
  });

  test('shows "Sign-in currently unavailable" when discovery fails, then recovers', async ({
    page,
  }) => {
    await page.route(`${IDP_PUBLIC}/**/.well-known/*`, (route) =>
      route.abort(),
    );
    await page.goto(OIDC);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Sign-in currently unavailable',
    );
    await page.unroute(`${IDP_PUBLIC}/**/.well-known/*`);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.locator('.account-trigger')).toContainText('Ada Example');
  });
});

test.describe('configuration errors', () => {
  test('offers no login for an incomplete configuration', async ({ page }) => {
    await page.route('**/admin/client-config.json', (route) =>
      route.fulfill({ json: { mode: 'oidc' } }),
    );
    await page.goto(DEMO);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Anmeldung nicht eingerichtet',
    );
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(page.getByRole('alert')).toBeVisible();
    await axe(page);
  });

  test('offers a retry when the configuration cannot be loaded', async ({
    page,
  }) => {
    let fail = true;
    await page.route('**/admin/client-config.json', (route) =>
      fail ? route.fulfill({ status: 500, body: 'x' }) : route.fallback(),
    );
    await page.goto(DEMO);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Konfiguration nicht ladbar',
    );
    await expect(page.getByRole('button', { name: /Anmeld/ })).toHaveCount(0);
    fail = false;
    await page.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Anmeldung',
    );
  });
});
