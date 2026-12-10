import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

// Host with the test modules of tests/fixtures/admin-modules (port 3021).
const ORIGIN = 'http://127.0.0.1:3021';
const HOME = `${ORIGIN}/admin/`;
const TOKEN = 'csp-demo-admin';

const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

/** Opens `path` and signs in with the synthetic demo login. */
async function signIn(page: Page, path = '') {
  await page.goto(HOME + path);
  await page.getByRole('button', { name: /Demo-Anmeldung/ }).click();
  await expect(page.locator('.account-trigger')).toBeVisible();
}

/** Below 768 px the navigation sits behind a menu button. */
async function nav(page: Page) {
  const toggle = page.getByRole('button', { name: 'Navigation' });
  if (
    (await toggle.isVisible()) &&
    (await toggle.getAttribute('aria-expanded')) === 'false'
  )
    await toggle.click();
  return page.getByRole('navigation').getByRole('link');
}

const noOverflow = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

test.describe('admin modules', () => {
  test('lists the sections in the order of `order`', async ({ page }) => {
    await signIn(page);
    await expect(await nav(page)).toHaveText([
      'Startseite',
      'Admin-Teil',
      'Browser-Modul',
      'Nicht konfiguriert (Fixture)',
    ]);
    await expect(
      page.getByRole('navigation').getByRole('link', { name: 'Startseite' }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(
      page.getByText('Wählen Sie einen Bereich in der Navigation.'),
    ).toBeVisible();
    await expect(page.getByText('Noch keine Module installiert')).toBeHidden();
    await axe(page);
    expect(await noOverflow(page)).toBe(true);
  });

  for (const section of [
    { id: 'fixture-part', label: 'Admin-Teil', item: 'Synthetic part entry A' },
    {
      id: 'fixture-browser',
      label: 'Browser-Modul',
      item: 'Synthetic browser entry A',
    },
  ])
    test(`shows data of the protected API in ${section.id}`, async ({
      page,
    }) => {
      await signIn(page);
      const answered = page.waitForResponse(
        (response) =>
          response.url() === `${ORIGIN}/admin/api/v1/${section.id}/items`,
      );
      await (await nav(page)).filter({ hasText: section.label }).click();
      const response = await answered;
      expect(response.status()).toBe(200);
      expect(await response.request().headerValue('authorization')).toBe(
        `Bearer ${TOKEN}`,
      );
      await expect(page).toHaveURL(`${HOME}${section.id}`);
      await expect(
        page.getByRole('heading', { level: 1, name: section.label }),
      ).toBeVisible();
      await expect(page.getByText(section.item)).toBeVisible();
      await expect(
        page.getByText('Angemeldet als Demo-Administrator (synthetisch)'),
      ).toBeVisible();
      await expect(
        (await nav(page)).filter({ hasText: section.label }),
      ).toHaveAttribute('aria-current', 'page');
      await axe(page);
      expect(await noOverflow(page)).toBe(true);

      // The demo token lives in memory: after a reload the sign-in returns to the same page.
      await signIn(page, section.id);
      await expect(page).toHaveURL(`${HOME}${section.id}`);
      await expect(page.getByText(section.item)).toBeVisible();
    });

  test('hints at a missing server module and a module that cannot load', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await signIn(page);
    // The test module that fails on import is named on the start page.
    await expect(page.getByRole('alert')).toContainText('fixture-broken');
    await axe(page);

    await (await nav(page)).filter({ hasText: 'Nicht konfiguriert' }).click();
    await expect(page).toHaveURL(`${HOME}unconfigured`);
    await expect(
      page.getByRole('heading', { name: 'Modul nicht konfiguriert' }),
    ).toBeVisible();
    await axe(page);

    // Navigation, account menu and sign-out keep working.
    await (await nav(page)).filter({ hasText: 'Startseite' }).click();
    await expect(page).toHaveURL(HOME);
    await page.locator('.account-trigger').click();
    await page.getByRole('button', { name: 'Abmelden' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Anmeldung',
    );
    expect(errors.filter((text) => !text.includes('fixture-broken'))).toEqual(
      [],
    );
  });

  test('keeps the token away from module code and the strict CSP', async ({
    page,
  }) => {
    const response = await page.goto(HOME);
    expect(response?.headers()['content-security-policy']).toContain(
      "script-src 'self'",
    );
    await signIn(page, 'fixture-part');
    await expect(page.getByText('Synthetic part entry A')).toBeVisible();
    const stored = await page.evaluate(() => ({
      local: JSON.stringify({ ...localStorage }),
      session: JSON.stringify({ ...sessionStorage }),
    }));
    expect(stored.local).not.toContain(TOKEN);
    expect(stored.session).not.toContain(TOKEN);
    expect(await page.locator('[style]').count()).toBe(0);
  });
});
