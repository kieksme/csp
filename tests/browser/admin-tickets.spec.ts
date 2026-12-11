import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

// Demo server (port 3001): synthetic tickets of `demo-tickets` and the demo alert of SIGNL4.
const DEMO = 'http://127.0.0.1:3001/admin/';

const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
const noOverflow = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

/** Opens `/admin/tickets` and signs in with the synthetic demo login. */
async function signIn(page: Page) {
  await page.goto(`${DEMO}tickets`);
  await page.getByRole('button', { name: /Demo-Anmeldung/ }).click();
  await expect(page.locator('.account-trigger')).toBeVisible();
}

test.describe('admin tickets', () => {
  test('shows the navigation entry and the tickets page', async ({
    page,
  }, info) => {
    await signIn(page);
    // Below 768 px the navigation sits behind a menu button.
    const toggle = page.getByRole('button', { name: 'Navigation' });
    if (info.project.name === 'mobile') await toggle.click();
    const link = page
      .getByRole('navigation')
      .getByRole('link', { name: 'Tickets' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('aria-current', 'page');
    if (info.project.name === 'mobile') await toggle.click();

    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tickets');
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', {
        level: 2,
        name: 'Tickets der letzten 24 Stunden',
      }),
    ).toBeVisible();
    await expect(main.getByText('Gesamt:')).toBeVisible();
    // The total and the counts per source.
    await expect(main.getByText('Demo-Tickets (synthetisch):')).toBeVisible();
    await expect(main.getByText('SIGNL4:')).toBeVisible();
    await expect(main.getByText('Keine Ticketquelle konfiguriert')).toHaveCount(
      0,
    );

    const list = main.getByRole('list').last();
    await expect(list.getByRole('listitem')).not.toHaveCount(0);
    expect(await list.getByRole('listitem').count()).toBeGreaterThanOrEqual(5);

    // A ticket with a link: opens in a new tab and never leaks the opener.
    const linked = list
      .getByRole('listitem')
      .filter({ hasText: 'Zertifikat für portal.example.invalid' });
    const anchor = linked.getByRole('link', { name: 'Ticket öffnen' });
    await expect(anchor).toHaveAttribute(
      'href',
      'https://tickets.example.invalid/DEMO-1001',
    );
    await expect(anchor).toHaveAttribute('target', '_blank');
    await expect(anchor).toHaveAttribute('rel', 'noopener noreferrer');

    // A ticket without a link has none.
    const plain = list
      .getByRole('listitem')
      .filter({ hasText: 'Anmeldung am Kundenportal' });
    await expect(plain).toHaveCount(1);
    await expect(plain.getByRole('link')).toHaveCount(0);

    // The strict CSP forbids inline styles; the module adds none.
    expect(await page.locator('[style]').count()).toBe(0);
    expect(await noOverflow(page)).toBe(true);
    await axe(page);
  });

  test('keeps the page after a reload on the section route', async ({
    page,
  }) => {
    await signIn(page);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tickets');
    // The demo login lives in memory only: a reload asks for it again.
    await page.reload();
    await page.getByRole('button', { name: /Demo-Anmeldung/ }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tickets');
  });
});
