import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';

// Host with `admin`, `admin-realtime` and `kuma` on a mocked Kuma (port 3022,
// poll interval 5 s). The mock changes through POST /__kuma.
const ORIGIN = 'http://127.0.0.1:3022';
const HOME = `${ORIGIN}/admin/`;
const INTERVAL_MS = 5000;

const axe = async (page: Page) =>
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

const noOverflow = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth,
  );

const setKuma = (
  page: Page,
  state: { mode?: 'ok' | 'fail'; portal?: number; incident?: string | null },
) => page.request.post(`${ORIGIN}/__kuma`, { data: state });

/** Opens the status section and signs in with the synthetic demo login. */
async function signIn(page: Page) {
  await page.goto(`${HOME}status`);
  await page.getByRole('button', { name: /Demo-Anmeldung/ }).click();
  await expect(page.locator('.account-trigger')).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 2, name: 'Systemstatus' }),
  ).toBeVisible();
}

const overall = (page: Page) => page.locator('.status-overall');
const live = (page: Page) => page.locator('.status-view [aria-live="polite"]');

test.describe('kuma admin part', () => {
  test.describe.configure({ timeout: 60000 });
  test.beforeEach(async ({ page }) => {
    await setKuma(page, { mode: 'ok', portal: 1, incident: null });
    // The poller sees the reset with its next poll; the tests wait for it.
  });

  test('shows the state live and turns to an outage without reload', async ({
    page,
  }) => {
    await signIn(page);
    await expect(overall(page)).toContainText('Gesamtstatus: Verfügbar', {
      timeout: INTERVAL_MS + 2000,
    });
    await expect(page.getByText('Verbindung: live')).toBeVisible();
    const monitors = page.getByRole('list', { name: 'Monitore' });
    await expect(monitors.getByRole('listitem')).toHaveCount(2);
    await expect(
      monitors.getByText('Kundenportal (synthetisch)'),
    ).toBeVisible();
    await expect(monitors.getByText('99.91 % / 24 h')).toBeVisible();
    await expect(page.getByText(/^Datenstand: /)).toBeVisible();
    // The symbol is hidden from assistive technology; the state is text.
    await expect(
      monitors.locator('[aria-hidden="true"]').first(),
    ).toBeVisible();
    // The first render announces nothing.
    await expect(live(page)).toHaveText('');
    await axe(page);
    expect(await noOverflow(page)).toBe(true);

    await setKuma(page, {
      portal: 0,
      incident: 'Störung im Portal (synthetisch)',
    });
    await expect(overall(page)).toContainText('Gesamtstatus: Störung', {
      timeout: INTERVAL_MS + 1000,
    });
    await expect(live(page)).toContainText(
      'Kundenportal (synthetisch): Störung',
    );
    await expect(page.locator('.status-incident')).toContainText(
      'Störung im Portal (synthetisch)',
    );
    await expect(page.locator('.status-item.status-changed')).toHaveCount(1);
    await expect(page.getByText('Verbindung: live')).toBeVisible();
    await axe(page);
    expect(await noOverflow(page)).toBe(true);
  });

  test('marks outdated data when Kuma fails and recovers', async ({ page }) => {
    await signIn(page);
    await expect(overall(page)).toContainText('Verfügbar', {
      timeout: INTERVAL_MS + 2000,
    });
    await expect(page.locator('.status-stale')).toHaveCount(0);

    await setKuma(page, { mode: 'fail' });
    await expect(page.locator('.status-stale')).toContainText('veraltet', {
      timeout: INTERVAL_MS + 1000,
    });
    // The list stays.
    await expect(page.locator('.status-item')).toHaveCount(2);
    await axe(page);

    await setKuma(page, { mode: 'ok' });
    await expect(page.locator('.status-stale')).toHaveCount(0, {
      timeout: INTERVAL_MS + 1000,
    });
  });

  test('polls when the live connection is closed', async ({ page }) => {
    await page.routeWebSocket('**/admin/ws', (ws) => ws.close());
    await signIn(page);
    await expect(page.getByText(/Keine Live-Verbindung/)).toBeVisible();
    await expect(overall(page)).toContainText('Verfügbar', {
      timeout: INTERVAL_MS * 2 + 1000,
    });
    await axe(page);
    expect(await noOverflow(page)).toBe(true);

    await setKuma(page, {
      portal: 0,
      incident: 'Störung im Portal (synthetisch)',
    });
    await expect(overall(page)).toContainText('Störung', {
      timeout: INTERVAL_MS * 2 + 1000,
    });
    await expect(live(page)).toContainText(
      'Kundenportal (synthetisch): Störung',
    );
  });

  test('shows a hint when the status source is not configured', async ({
    page,
  }) => {
    await page.routeWebSocket('**/admin/ws', (ws) => ws.close());
    await page.route('**/admin/api/v1/kuma/status', (route) =>
      route.fulfill({
        json: {
          configured: false,
          overall: 'unknown',
          monitors: [],
          url: '',
          stale: true,
          updatedAt: null,
          intervalSeconds: 30,
        },
      }),
    );
    await signIn(page);
    await expect(
      page.getByText('Statusquelle nicht konfiguriert'),
    ).toBeVisible();
    await expect(page.locator('.status-item')).toHaveCount(0);
    await axe(page);
    expect(await noOverflow(page)).toBe(true);
  });
});
